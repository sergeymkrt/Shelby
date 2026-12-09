import "server-only";

import {
  type BriefingRules,
  briefingScope,
  briefingSupervisor,
  type EmsDepartment,
  parseDepartments,
} from "@shelby/core/site";
import { type EmsBriefingRow, getBriefingRules } from "@shelby/db/site";
import { cache } from "react";
import { getDb } from "./db";
import { staffActors } from "./punishments";
import { getRoleMap, type Viewer } from "./viewer";

/** Настройки брифингов: канал, статья за неявку, место по умолчанию. */
export const currentBriefingRules = cache(async (): Promise<{ version: number; rules: BriefingRules }> =>
  getBriefingRules(getDb()),
);

/**
 * Права на брифинги (№119): для каких отделов проводит (scope), видит ли раздел, решает ли за всех
 * (старший состав HAD, руководство, техадминистратор — согласование, завершение и отмена любого),
 * правит ли настройки (CD/DCD и техадминистратор).
 */
export function briefingRights(viewer: Viewer) {
  const a = viewer.actor;
  const none = {
    view: false,
    scope: { departments: [] as EmsDepartment[], approvalForMany: false },
    supervisor: false,
    configure: false,
  };
  if (!a || !viewer.discordId || !viewer.access.signedIn) return none;
  const scope = briefingScope(a);
  const supervisor = briefingSupervisor(a);
  return {
    view: supervisor || scope.departments.length > 0,
    scope,
    supervisor,
    configure: a.admin || a.cd || a.dcd,
  };
}

/** Видит ли брифинг в истории: решающий — все; остальные — свои и брифинги своих отделов. */
export function canSeeBriefing(viewer: Viewer, b: EmsBriefingRow): boolean {
  const r = briefingRights(viewer);
  if (!r.view) return false;
  if (r.supervisor || b.organizerId === viewer.discordId) return true;
  return parseDepartments(b.departments).some((d) => r.scope.departments.includes(d));
}

/** Завершить, отменить, приложить скриншоты: проводящий, старший состав HAD и руководство. */
export function canManageBriefing(viewer: Viewer, b: EmsBriefingRow): boolean {
  const r = briefingRights(viewer);
  return r.view && (r.supervisor || b.organizerId === viewer.discordId);
}

/** Кто согласовывает брифинг и одобряет взыскания за неявку: старший состав HAD и руководство. */
export const briefingApprovers = cache(async (): Promise<string[]> =>
  (await staffActors())
    .filter(({ actor }) => briefingSupervisor({ ...actor, admin: false }))
    .map(({ m }) => m.discordId),
);

/** Роль Discord каждого отдела — для упоминания в объявлении. */
export async function departmentRoles(): Promise<Partial<Record<EmsDepartment, string>>> {
  const out: Partial<Record<EmsDepartment, string>> = {};
  for (const row of await getRoleMap())
    if (row.siteRole === "department" && row.department && !out[row.department as EmsDepartment])
      out[row.department as EmsDepartment] = row.discordRoleId;
  return out;
}

/** Роль фракции — роль Discord, сопоставленная «Сотруднику EMS» (№124: упоминание для всех отделов). */
export async function factionRole(): Promise<string | null> {
  return (await getRoleMap()).find((r) => r.siteRole === "employee")?.discordRoleId ?? null;
}

/** Скриншоты брифинга: планшет и строй. */
export function parseBriefingMedia(json: string): { tablet: string[]; formation: string[] } {
  try {
    const v = JSON.parse(json) as { tablet?: unknown; formation?: unknown };
    const list = (x: unknown) =>
      Array.isArray(x) ? x.filter((k): k is string => typeof k === "string") : [];
    return { tablet: list(v.tablet), formation: list(v.formation) };
  } catch {
    return { tablet: [], formation: [] };
  }
}
