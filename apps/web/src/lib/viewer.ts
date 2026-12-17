import "server-only";

import {
  type EmsActor,
  emsAdminTools,
  type FamilyActor,
  EMS_ENABLED,
  NO_FAMILY,
  resolveFamilyActor,
  GUEST,
  isEmsStaff,
  resolveEmsActor,
  type SiteViewer,
} from "@shelby/core/site";
import {
  type EmsMember,
  type EmsRoleMapRow,
  type FamilyMember,
  getDiscordAccount,
  getEmsMember,
  getFamilyMember,
  listEmsRoleMap,
} from "@shelby/db/site";
import { cookies, headers } from "next/headers";
import { after, connection } from "next/server";
import { cache } from "react";
import { getAuth } from "./auth";
import { getFamilyRoleSettings } from "./family";
import { getDb } from "./db";
import { MEMBER_SCOPE, SYNC_MS, syncEmsMember } from "./ems-member-sync";
import { emsServerId, missingEnv, readEnv } from "./env";
import { getGrants } from "./rights";
import { VIEW_AS_USER_COOKIE } from "./view-as";

/** Что показываем в Header: ник с сервера EMS и аватар. */
export interface ViewerProfile {
  nick: string;
  initials: string;
  avatarUrl: string | null;
}

export interface Viewer {
  access: SiteViewer;
  profile: ViewerProfile | null;
  discordId: string | null;
  /** Запись в кэше сервера EMS (в том числе ушедшего), null — на сервере не был. */
  member: EmsMember | null;
  /** Запись в кэше сервера семьи (в том числе ушедшего), null — на сервере не был. */
  familyMember: FamilyMember | null;
  /** Кто человек для семьи: участник, руководство. */
  family: FamilyActor;
  /** Роли сайта по ролям Discord; null — гость. Права на действия — `emsCan(actor, …)` (lib/rights.ts). */
  actor: EmsActor | null;
  /** Сопоставлена ли роли Discord роль «Сотрудник EMS» (Ж2). */
  employeeRoleSet: boolean;
  /** Техадминистратор по SITE_ADMIN_IDS — даже если сейчас смотрит без своих прав. */
  realAdmin: boolean;
  /** Техадминистратор смотрит сайт без своих прав — только по ролям Discord (cookie `view_as_user`). */
  viewAsUser: boolean;
  /** Вошёл без разрешения видеть карточку на сервере EMS: роли не узнать, нужно войти заново. */
  needsConsent: boolean;
}

const GUEST_VIEWER: Viewer = {
  access: GUEST,
  profile: null,
  discordId: null,
  member: null,
  familyMember: null,
  family: NO_FAMILY,
  actor: null,
  employeeRoleSet: false,
  realAdmin: false,
  viewAsUser: false,
  needsConsent: false,
};

/** Таблица «роль Discord → роль сайта» — один раз на запрос. */
export const getRoleMap = cache(async (): Promise<EmsRoleMapRow[]> => listEmsRoleMap(getDb()));

/** Инициалы для аватара без картинки: «Томас Шелби» → «ТШ». */
export function initialsOf(name: string): string {
  const letters = name
    .replace(/[|]/g, " ")
    .split(/\s+/)
    .filter((w) => /\p{L}/u.test(w) && !/^[A-Z]{2,5}$/.test(w))
    .map((w) => Array.from(w)[0]!.toUpperCase());
  return (letters.slice(0, 2).join("") || "?").slice(0, 2);
}

/**
 * Кто открыл страницу — один раз на запрос. Права решает `canOpen` из @shelby/core по этому результату.
 * Роли сайта — из ролей на сервере EMS по таблице Ж2 (`resolveEmsActor`). Бота на сервере EMS нет: роли
 * сайт спрашивает у Discord сам от имени человека (`syncEmsMember`) при входе и раз в 15 минут, пока он
 * ходит по сайту, — после ответа страницы, поэтому снятая в Discord роль закрывает доступ с опозданием. Семья — по кэшу сервера семьи, который
 * ведёт бот семьи: семейная роль и роли руководства из его настроек (`resolveFamilyActor`).
 */
export const getViewer = cache(async (): Promise<Viewer> => {
  // Страница зависит от того, кто вошёл: не пререндерить её при сборке, даже если env ещё не задан.
  await connection();
  if (missingEnv().length) return GUEST_VIEWER;
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session?.user.discordId) return GUEST_VIEWER;

  const discordId = String(session.user.discordId);
  const [member, roleMap, grants, familyMember, familyRoles, account] = await Promise.all([
    getEmsMember(getDb(), discordId),
    getRoleMap(),
    getGrants(),
    getFamilyMember(getDb(), discordId),
    getFamilyRoleSettings(),
    getDiscordAccount(getDb(), session.user.id),
  ]);
  // EMS выключен (`EMS_ENABLED`): роли сервера EMS не спрашиваем и повторного входа не просим.
  const needsConsent = EMS_ENABLED && emsServerId() !== null && !account?.scopes.includes(MEMBER_SCOPE);
  // Роли давно не сверяли — спросить Discord после ответа: страница не ждёт, новые роли — со следующей.
  if (EMS_ENABLED && !needsConsent && (!member || Date.now() - member.updatedAt.getTime() > SYNC_MS))
    after(() =>
      syncEmsMember(session.user.id, discordId).then(
        () => undefined,
        () => undefined,
      ),
    );
  const onServer = member !== null && member.leftAt === null;
  const onFamilyServer = familyMember !== null && familyMember.leftAt === null;
  const realAdmin = readEnv().adminIds.has(discordId);
  // Просмотр без прав техадминистратора: права — только по ролям Discord, как у сотрудника.
  const viewAsUser = realAdmin && (await cookies()).get(VIEW_AS_USER_COOKIE)?.value === "1";
  const admin = realAdmin && !viewAsUser;
  const actor = resolveEmsActor({
    discordId,
    roleIds: onServer ? member.roleIds : [],
    offServer: !onServer,
    mappings: roleMap,
    admin,
  });

  // Семья — только по ролям сервера семьи; техадминистратор видит её разделы через `admin` в canOpen.
  const family = onFamilyServer
    ? resolveFamilyActor({ roleIds: familyMember.roleIds, discordId, ...familyRoles })
    : NO_FAMILY;

  const nick = onServer
    ? (member.serverNick ?? member.globalName ?? member.username)
    : onFamilyServer
      ? (familyMember.serverNick ?? familyMember.globalName ?? familyMember.username)
      : session.user.name;
  const nameForInitials =
    onServer && member.firstName ? [member.firstName, member.lastName].filter(Boolean).join(" ") : nick;

  return {
    access: {
      signedIn: true,
      // EMS выключен (`EMS_ENABLED`) — для сайта человек не сотрудник EMS.
      ems: EMS_ENABLED && actor.employee,
      emsStaff: EMS_ENABLED && isEmsStaff(actor),
      emsHad: EMS_ENABLED && actor.employee && actor.departments.has("HAD"),
      family: family.member,
      familyLead: family.lead,
      botAdmin: family.botAdmin,
      adminTools: EMS_ENABLED ? emsAdminTools(actor, grants) : [],
      admin,
    },
    profile: {
      nick,
      initials: initialsOf(nameForInitials),
      avatarUrl:
        (onServer ? member.avatarUrl : null) ??
        (onFamilyServer ? familyMember.avatarUrl : null) ??
        session.user.image ??
        null,
    },
    discordId,
    member,
    familyMember,
    family,
    actor,
    employeeRoleSet: roleMap.some((m) => m.siteRole === "employee"),
    realAdmin,
    viewAsUser,
    needsConsent,
  };
});
