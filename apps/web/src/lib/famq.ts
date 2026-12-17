import "server-only";

import { FAMILY_RANK_PERSON } from "@shelby/core/site";
import {
  famqContractRating,
  famqGameEvents,
  famqMemberPayouts,
  famqMemberSummary,
  famqMovement,
  famqNickHistory,
  famqProfiles,
  listContractReports,
  listFamilyMembersWithRoles,
  memberPoints,
  memberWarnings,
} from "@shelby/db/site";
import { cache } from "react";
import { loadCatalog } from "./contracts-admin";
import { getDb } from "./db";
import { getFamilyRoster } from "./family";

/**
 * Раздел семьи для участников (этап 13, Е2–Е6): кабинет, свои контракты и выплаты, рейтинг, игры, состав.
 * Только чтение данных бота семьи; подача отчётов и управление составом остаются в Discord.
 */

const DAY = 86_400_000;

/** Имена участников сервера семьи по ID (кэш бота) — один раз на запрос. */
export const familyNames = cache(async () => {
  const members = await listFamilyMembersWithRoles(getDb());
  return new Map(members.map((m) => [m.discordId, { name: m.name, avatarUrl: m.avatarUrl }]));
});

/** Ранг участника из состава (самый высокий ранг с ролью), по ID. */
export const familyRanks = cache(async () => {
  const { groups } = await getFamilyRoster();
  const ranks = new Map<string, string>();
  for (const g of groups)
    for (const p of g.people) ranks.set(p.discordId, FAMILY_RANK_PERSON[g.key] ?? g.title);
  return ranks;
});

export const nameOf = (names: Map<string, { name: string }>, id: string | null | undefined) =>
  id ? (names.get(id)?.name ?? `ID ${id}`) : "—";

/** Рейтинг по контрактам за период: только те, кто сейчас на сервере семьи. Место участника — отдельно. */
export async function loadContractRating(memberId: string | null, days: number | null, top = 20) {
  const [rows, names] = await Promise.all([
    famqContractRating(getDb(), days ? new Date(Date.now() - days * DAY) : null, 500),
    familyNames(),
  ]);
  const list = rows
    .filter((r) => names.has(r.memberId))
    .map((r, i) => ({ ...r, place: i + 1, name: nameOf(names, r.memberId) }));
  return {
    top: list.slice(0, top),
    mine: memberId ? (list.find((r) => r.memberId === memberId) ?? null) : null,
    total: list.length,
  };
}

/** Кабинет участника (Е2). */
export async function loadCabinet(memberId: string) {
  const db = getDb();
  const [summary, reports, payouts, games, rating, ranks] = await Promise.all([
    famqMemberSummary(db, memberId, new Date(Date.now() - 30 * DAY)),
    listContractReports(db, { memberId }, 5),
    famqMemberPayouts(db, memberId, 3),
    famqGameEvents(db, true, 3),
    loadContractRating(memberId, 30, 5),
    familyRanks(),
  ]);
  return { summary, reports: reports.rows, payouts, games, rating, rank: ranks.get(memberId) ?? null };
}

/** Свои отчёты (Е3) и прайс: активные категории и опции. */
export async function loadMyContracts(memberId: string, status: string | null, page: number) {
  const db = getDb();
  const size = 25;
  const st = status === "PENDING" || status === "APPROVED" || status === "REJECTED" ? status : null;
  const [reports, catalog, summary] = await Promise.all([
    listContractReports(db, { memberId, status: st }, size, (page - 1) * size),
    loadCatalog().then((cats) =>
      cats
        .filter((c) => c.active)
        .map((c) => ({ ...c, options: c.options.filter((o) => o.active) }))
        .filter((c) => c.options.length),
    ),
    famqMemberSummary(db, memberId, new Date(Date.now() - 30 * DAY)),
  ]);
  return { reports, size, status: st, catalog, summary };
}

/** Свои выплаты (Е4): начислено, ожидает, выплачено, история выплат. */
export async function loadMyPayouts(memberId: string) {
  const db = getDb();
  const [summary, payouts, names] = await Promise.all([
    famqMemberSummary(db, memberId, new Date(Date.now() - 30 * DAY)),
    famqMemberPayouts(db, memberId, 50),
    familyNames(),
  ]);
  return { summary, payouts: payouts.map((p) => ({ ...p, actor: nameOf(names, p.actorId) })) };
}

/** Игры (Е5): ближайшие и прошедшие, с именами записавшихся. */
export async function loadGames() {
  const db = getDb();
  const [upcoming, past, names] = await Promise.all([
    famqGameEvents(db, true, 30),
    famqGameEvents(db, false, 15),
    familyNames(),
  ]);
  const named = (list: typeof upcoming) =>
    list.map((g) => ({
      ...g,
      author: nameOf(names, g.authorId),
      people: g.participants.map((id) => ({ id, name: nameOf(names, id) })),
    }));
  return { upcoming: named(upcoming), past: named(past) };
}

/** Состав (Е6): по рангам, с делами бота (Static, ник, дата приёма); движение за 30 дней. */
export async function loadMembers() {
  const db = getDb();
  const roster = await getFamilyRoster();
  const ids = roster.groups.flatMap((g) => g.people.map((p) => p.discordId));
  const [profiles, movement] = await Promise.all([
    famqProfiles(db, ids),
    famqMovement(db, new Date(Date.now() - 30 * DAY)),
  ]);
  const byId = new Map(profiles.map((p) => [p.discordId, p]));
  return {
    total: roster.total,
    groups: roster.groups.map((g) => ({
      ...g,
      people: g.people.map((p) => ({ ...p, profile: byId.get(p.discordId) ?? null })),
    })),
    movement: movement.map((m) => ({ ...m, name: m.serverNick ?? m.globalName ?? m.username })),
  };
}

/** Карточка участника (Е6): ранг, дело, ники, контракты; баллы и выговоры — только руководству. */
export async function loadMemberCard(memberId: string, lead: boolean) {
  const db = getDb();
  const [names, ranks, summary, nicks, reports, points, warns] = await Promise.all([
    familyNames(),
    familyRanks(),
    famqMemberSummary(db, memberId, new Date(Date.now() - 30 * DAY)),
    famqNickHistory(db, memberId, 20),
    listContractReports(db, { memberId }, 10),
    lead ? memberPoints(db, memberId, 20) : Promise.resolve(null),
    lead ? memberWarnings(db, memberId, 20) : Promise.resolve(null),
  ]);
  const person = names.get(memberId);
  if (!person && !summary.nick) return null;
  return {
    name: person?.name ?? summary.nick ?? `ID ${memberId}`,
    avatarUrl: person?.avatarUrl ?? null,
    onServer: !!person,
    rank: ranks.get(memberId) ?? null,
    summary,
    nicks,
    reports: reports.rows,
    reportsTotal: reports.total,
    points,
    warnings: warns?.map((w) => ({ ...w, author: nameOf(names, w.authorId) })) ?? null,
  };
}
