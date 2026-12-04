import "server-only";

import { GUEST, type SiteViewer } from "@shelby/core/site";
import { EMS_SETTING, type EmsMember, getEmsMember, getEmsSetting } from "@shelby/db/site";
import { headers } from "next/headers";
import { connection } from "next/server";
import { cache } from "react";
import { getAuth } from "./auth";
import { getDb } from "./db";
import { missingEnv, readEnv } from "./env";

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
  /** Задана ли роль «сотрудник EMS» в настройках (Ж2). */
  employeeRoleSet: boolean;
}

const GUEST_VIEWER: Viewer = {
  access: GUEST,
  profile: null,
  discordId: null,
  member: null,
  employeeRoleSet: false,
};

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
 * Сотрудник EMS — на сервере EMS и с ролью из настройки «Роль сотрудника EMS». Снятие роли в Discord
 * бот EMS пишет в кэш сразу, поэтому доступ закрывается на следующем запросе.
 * Служебные роли (emsStaff) и семья появятся с таблицей ролей на этапе 3 и с разделом семьи.
 */
export const getViewer = cache(async (): Promise<Viewer> => {
  // Страница зависит от того, кто вошёл: не пререндерить её при сборке, даже если env ещё не задан.
  await connection();
  if (missingEnv().length) return GUEST_VIEWER;
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session?.user.discordId) return GUEST_VIEWER;

  const discordId = String(session.user.discordId);
  const db = getDb();
  const [member, employeeRoleId] = await Promise.all([
    getEmsMember(db, discordId),
    getEmsSetting<string>(db, EMS_SETTING.employeeRoleId),
  ]);
  const onServer = member !== null && member.leftAt === null;
  const ems = onServer && employeeRoleId !== null && member.roleIds.includes(employeeRoleId);
  const admin = readEnv().adminIds.has(discordId);

  const nick = onServer ? (member.serverNick ?? member.globalName ?? member.username) : session.user.name;
  const nameForInitials =
    onServer && member.firstName ? [member.firstName, member.lastName].filter(Boolean).join(" ") : nick;

  return {
    access: { signedIn: true, ems, emsStaff: false, family: false, admin },
    profile: {
      nick,
      initials: initialsOf(nameForInitials),
      avatarUrl: (onServer ? member.avatarUrl : null) ?? session.user.image ?? null,
    },
    discordId,
    member,
    employeeRoleSet: employeeRoleId !== null,
  };
});
