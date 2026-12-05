import "server-only";

import { emsCan, type PsidRules } from "@shelby/core/site";
import { getPsidRules, listEmsChannels } from "@shelby/db/site";
import { cache } from "react";
import { getDb } from "./db";
import { employeeOptions } from "./punishments";
import { getGrants } from "./rights";
import type { Viewer } from "./viewer";

/** Настройки графика проверок PSID (Ж4); не задавали — по умолчанию, версия 0. */
export const currentPsidRules = cache(async (): Promise<{ version: number; rules: PsidRules }> =>
  getPsidRules(getDb()),
);

/**
 * Что можно с графиком: видеть (PSID и руководство), править график и настройки (куратор PSID),
 * отмечать результат любой проверки (HighStaff и куратор PSID, ACD); свою отмечает ответственный.
 */
export async function psidRights(viewer: Viewer) {
  const a = viewer.actor;
  const me = viewer.discordId;
  if (!a || !me || !viewer.access.signedIn) return { view: false, configure: false, recordAny: false };
  const grants = await getGrants();
  const can = (r: Parameters<typeof emsCan>[1]) => emsCan(a, r, grants).allowed;
  const base = { object: "checks" as const, department: "PSID" as const };
  return {
    view: can({ ...base, permission: "view" }),
    configure: can({ ...base, permission: "configure" }),
    // Чужой ответственный: проходит только тот, кому можно любую.
    recordAny: can({ ...base, permission: "create", organizerId: "0" }),
  };
}

/** Можно ли отметить раз с ответственным responsibleId. */
export async function canRecordPsid(viewer: Viewer, responsibleId: string): Promise<boolean> {
  const a = viewer.actor;
  if (!a || !viewer.discordId) return false;
  return emsCan(
    a,
    { object: "checks", department: "PSID", permission: "create", organizerId: responsibleId },
    await getGrants(),
  ).allowed;
}

/** Сотрудники EMS (участники) и сотрудники PSID (ответственные). */
export const psidPeople = cache(async () => {
  const all = await employeeOptions();
  const employees = all.map((e) => ({
    discordId: e.discordId,
    name: e.name,
    staticId: e.staticId,
    departments: e.departments,
  }));
  return { employees, psid: employees.filter((e) => e.departments.includes("PSID")) };
});

/** Текстовые каналы сервера EMS из кэша бота (для настройки канала PSID). */
export const textChannels = cache(async () =>
  (await listEmsChannels(getDb(), "text")).map((c) => ({
    channelId: c.channelId,
    name: c.name,
    parentName: c.parentName,
  })),
);
