import "server-only";

import { type EmsActor, type EmsDepartment, emsCan, isChief, resolveEmsActor } from "@shelby/core/site";
import { getEmsMembersByIds, listEmsMembersWithRoles } from "@shelby/db/site";
import { getDb } from "./db";
import { getGrants } from "./rights";
import { getRoleMap, type Viewer } from "./viewer";

/** Устав правят CD/DCD и техадминистратор (решено 2026-12-04); точечным правом — кому дадут. */
export async function canEditCharter(viewer: Viewer): Promise<boolean> {
  if (!viewer.actor || !viewer.access.signedIn) return false;
  return emsCan(
    viewer.actor,
    { permission: "configure", object: "charter", department: null },
    await getGrants(),
  ).allowed;
}

/** Прейскурант — так же: CD/DCD и техадминистратор. */
export async function canEditPrices(viewer: Viewer): Promise<boolean> {
  if (!viewer.actor || !viewer.access.signedIn) return false;
  return emsCan(
    viewer.actor,
    { permission: "configure", object: "prices", department: null },
    await getGrants(),
  ).allowed;
}

export interface LeaderCard {
  discordId: string;
  name: string;
  avatarUrl: string | null;
  staticId: string | null;
  /** Должности: «Chief Doctor», «Куратор PM», «High Staff». */
  positions: string[];
  departments: EmsDepartment[];
  /** Порядок на странице: CD, DCD, ACD, кураторы, Head, Dep Head, остальной HighStaff. */
  rank: number;
}

const POSITION_TITLE = { curator: "Куратор", head: "Head", dep_head: "Dep Head" } as const;

function cardOf(actor: EmsActor): Omit<LeaderCard, "discordId" | "name" | "avatarUrl" | "staticId"> | null {
  const found: [title: string, rank: number][] = [];
  if (actor.cd) found.push(["Chief Doctor", 0]);
  if (actor.dcd) found.push(["Deputy Chief Doctor", 1]);
  if (actor.acd) found.push(["Assistant Chief Doctor", 2]);
  (["curator", "head", "dep_head"] as const).forEach((p, i) => {
    for (const [d, set] of actor.positions) if (set.has(p)) found.push([`${POSITION_TITLE[p]} ${d}`, 3 + i]);
  });
  if (actor.highStaff && !found.length) found.push(["High Staff", 6]);
  if (!found.length) return null;
  return {
    positions: found.map(([t]) => t),
    departments: [...actor.departments],
    rank: Math.min(...found.map(([, r]) => r)),
  };
}

/**
 * Б7: руководство (CD, DCD, ACD) и старший состав (кураторы, Head, Dep Head, High Staff) — по ролям
 * на сервере EMS из кэша бота. Список ведётся сам: сменились роли в Discord — сменился и он.
 */
export async function listLeadership(): Promise<LeaderCard[]> {
  const db = getDb();
  const [members, mappings] = await Promise.all([listEmsMembersWithRoles(db), getRoleMap()]);
  const details = await listMemberDetails(members.map((m) => m.discordId));
  const out: LeaderCard[] = [];
  for (const m of members) {
    const actor = resolveEmsActor({ discordId: m.discordId, roleIds: m.roleIds, mappings, admin: false });
    if (!actor.employee && !isChief(actor)) continue;
    const card = cardOf(actor);
    if (!card) continue;
    const d = details.get(m.discordId);
    out.push({
      discordId: m.discordId,
      name: d?.name || m.name,
      avatarUrl: d?.avatarUrl ?? null,
      staticId: d?.staticId ?? null,
      ...card,
    });
  }
  return out.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name, "ru"));
}

/** Имя «Имя Фамилия» из ника, аватар и Static по участникам. */
export async function listMemberDetails(ids: string[]) {
  const rows = await getEmsMembersByIds(getDb(), ids);
  return new Map(
    rows.map((m) => [
      m.discordId,
      {
        name:
          [m.firstName, m.lastName].filter(Boolean).join(" ") || m.serverNick || m.globalName || m.username,
        avatarUrl: m.avatarUrl,
        staticId: m.staticId,
      },
    ]),
  );
}
