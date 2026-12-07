import "server-only";

import {
  type EmsActor,
  emsAdminTools,
  GUEST,
  isEmsStaff,
  resolveEmsActor,
  type SiteViewer,
} from "@shelby/core/site";
import { type EmsMember, type EmsRoleMapRow, getEmsMember, listEmsRoleMap } from "@shelby/db/site";
import { cookies, headers } from "next/headers";
import { connection } from "next/server";
import { cache } from "react";
import { getAuth } from "./auth";
import { getDb } from "./db";
import { missingEnv, readEnv } from "./env";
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
  /** Роли сайта по ролям Discord; null — гость. Права на действия — `emsCan(actor, …)` (lib/rights.ts). */
  actor: EmsActor | null;
  /** Сопоставлена ли роли Discord роль «Сотрудник EMS» (Ж2). */
  employeeRoleSet: boolean;
  /** Техадминистратор по SITE_ADMIN_IDS — даже если сейчас смотрит без своих прав. */
  realAdmin: boolean;
  /** Техадминистратор смотрит сайт без своих прав — только по ролям Discord (cookie `view_as_user`). */
  viewAsUser: boolean;
}

const GUEST_VIEWER: Viewer = {
  access: GUEST,
  profile: null,
  discordId: null,
  member: null,
  actor: null,
  employeeRoleSet: false,
  realAdmin: false,
  viewAsUser: false,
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
 * Роли сайта — из ролей на сервере EMS по таблице Ж2 (`resolveEmsActor`). Снятие роли в Discord бот EMS
 * пишет в кэш сразу, поэтому доступ закрывается на следующем запросе. Семья появится с разделом семьи.
 */
export const getViewer = cache(async (): Promise<Viewer> => {
  // Страница зависит от того, кто вошёл: не пререндерить её при сборке, даже если env ещё не задан.
  await connection();
  if (missingEnv().length) return GUEST_VIEWER;
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session?.user.discordId) return GUEST_VIEWER;

  const discordId = String(session.user.discordId);
  const [member, roleMap, grants] = await Promise.all([
    getEmsMember(getDb(), discordId),
    getRoleMap(),
    getGrants(),
  ]);
  const onServer = member !== null && member.leftAt === null;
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

  const nick = onServer ? (member.serverNick ?? member.globalName ?? member.username) : session.user.name;
  const nameForInitials =
    onServer && member.firstName ? [member.firstName, member.lastName].filter(Boolean).join(" ") : nick;

  return {
    access: {
      signedIn: true,
      ems: actor.employee,
      emsStaff: isEmsStaff(actor),
      emsHad: actor.employee && actor.departments.has("HAD"),
      family: false,
      adminTools: emsAdminTools(actor, grants),
      admin,
    },
    profile: {
      nick,
      initials: initialsOf(nameForInitials),
      avatarUrl: (onServer ? member.avatarUrl : null) ?? session.user.image ?? null,
    },
    discordId,
    member,
    actor,
    employeeRoleSet: roleMap.some((m) => m.siteRole === "employee"),
    realAdmin,
    viewAsUser,
  };
});
