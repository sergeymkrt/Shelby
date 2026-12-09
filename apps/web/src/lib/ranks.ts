import "server-only";

import {
  type EmsActor,
  type EmsDepartment,
  emsCan,
  isEmptyNorm,
  promotionActionsNeeded,
  promotionDue,
  promotionNormScope,
  type PromotionOption,
  isSeniorSubject,
  type PromotionTerms,
  promotionOptions,
  type RankNorm,
  rankNorm,
  resolveEmsActor,
  trackDepartment,
  trackTitle,
  weeklyDepartments,
} from "@shelby/core/site";
import {
  countEmsActionsSince,
  findPromotionForm,
  findReportForm,
  getEmsRank,
  listEmsMembersWithRoles,
  listEmsRanksSince,
} from "@shelby/db/site";
import { getDb } from "./db";
import { readEnv } from "./env";
import { currentNorms, currentPromotionTerms } from "./norms";
import { listMemberDetails } from "./public-ems";
import { staffActors } from "./punishments";
import { getGrants } from "./rights";
import { getRoleMap, type Viewer } from "./viewer";

/**
 * Можно ли выдать или сменить ранг этому человеку (§9.2, решено 2026-12-04): ACD — всем, HighStaff —
 * сотрудникам своего отдела, CD/DCD и техадминистратор — всем. Себе — нельзя (жёсткий запрет).
 */
export async function canAssignRank(viewer: Viewer, subject: EmsActor): Promise<boolean> {
  if (!viewer.actor || !viewer.access.signedIn) return false;
  const grants = await getGrants();
  const departments: (EmsDepartment | null)[] = subject.departments.size ? [...subject.departments] : [null];
  return departments.some(
    (department) =>
      emsCan(
        viewer.actor!,
        { permission: "assign", object: "ranks", department, subjectId: subject.discordId },
        grants,
      ).allowed,
  );
}

/** Может ли человек вообще выдавать ранги — хоть кому-то: для раздела «Ранги» в кадровых действиях. */
export async function canManageRanks(viewer: Viewer): Promise<boolean> {
  if (!viewer.actor || !viewer.access.signedIn) return false;
  const grants = await getGrants();
  const departments: (EmsDepartment | null)[] = [null, ...viewer.actor.departments];
  return departments.some(
    (department) =>
      emsCan(viewer.actor!, { permission: "assign", object: "ranks", department }, grants).allowed,
  );
}

export interface PromotionChoice extends PromotionOption {
  title: string;
  /** Форма отчёта; null — её ещё не создали в конструкторе. */
  form: { slug: string; title: string } | null;
  /** Норматив на целевой ранг (Ж4); null — не задан. */
  norm: RankNorm | null;
  /** С должностью (№121): сколько действий нужно с прошлого повышения и сколько уже есть; null — правила нет. */
  actions: PromotionActions | null;
}

export interface PromotionActions {
  needed: number;
  done: number;
}

/**
 * №121: сколько служебных действий нужно человеку с должностью для отчёта на повышение (у инструктора —
 * из нормативов его отдела) и сколько он сделал с прошлого изменения ранга. null — правило не действует.
 */
export async function promotionActions(actor: EmsActor, to: number | null): Promise<PromotionActions | null> {
  const { norms } = await currentNorms(promotionNormScope(actor, "", to));
  const needed = promotionActionsNeeded(actor, norms.instructorActions);
  if (needed === null) return null;
  const since = (await listEmsRanksSince(getDb(), [actor.discordId])).get(actor.discordId)?.since;
  if (!since) return null;
  return { needed, done: await countEmsActionsSince(getDb(), actor.discordId, since) };
}

export interface WeeklyChoice {
  /** Отдел; "" — High Staff. */
  department: string;
  title: string;
  form: { slug: string; title: string } | null;
  minPoints: number | null;
}

/** В4: мой ранг, какой отчёт на повышение мне подавать, нормативы и недельники. */
export async function myPromotion(viewer: Viewer): Promise<{
  rank: number | null;
  choices: PromotionChoice[];
  weekly: WeeklyChoice[];
  /** Крайний срок повышения (№78); null — срока нет. */
  dueAt: Date | null;
}> {
  if (!viewer.discordId || !viewer.actor) return { rank: null, choices: [], weekly: [], dueAt: null };
  const db = getDb();
  const actor = viewer.actor;
  const rank = await getEmsRank(db, viewer.discordId);
  const staff = (await staffActors()).map((x) => x.actor);
  const choices = await Promise.all(
    promotionOptions(actor, rank, staff).map(async (o) => {
      const department = trackDepartment(o.track);
      const [form, { norms }] = await Promise.all([
        findPromotionForm(db, department),
        currentNorms(promotionNormScope(actor, department as "" | EmsDepartment, o.to)),
      ]);
      const norm = o.to === null ? null : rankNorm(norms, o.to);
      return {
        ...o,
        title: trackTitle(o.track),
        form: form ? { slug: form.slug, title: form.title } : null,
        norm: isEmptyNorm(norm) ? null : norm,
        actions: o.track.kind === "high_staff" && o.to !== null ? await promotionActions(actor, o.to) : null,
      };
    }),
  );
  const weeklyScopes = weeklyDepartments(actor) as ("" | EmsDepartment)[];
  const weekly = await Promise.all(
    weeklyScopes.map(async (department) => {
      const [form, { norms }] = await Promise.all([
        findReportForm(db, department, "weekly"),
        currentNorms(department),
      ]);
      return {
        department,
        title: department ? `Недельник ${department}` : "Недельник High Staff",
        form: form ? { slug: form.slug, title: form.title } : null,
        minPoints: norms.weeklyMinPoints,
      };
    }),
  );
  return { rank, choices, weekly, dueAt: await myPromotionDue(viewer) };
}

/** Крайний срок: есть у тех, кому ещё повышаться отчётом (не интерну на 3 ранге и не старшему составу, №87). */
const dueOf = (actor: EmsActor, r: { rank: number; since: Date } | undefined, terms: PromotionTerms) =>
  r && !isSeniorSubject(actor, r.rank) && promotionOptions(actor, r.rank).some((o) => o.to !== null)
    ? promotionDue(r.rank, r.since, terms)
    : null;

export async function myPromotionDue(viewer: Viewer): Promise<Date | null> {
  const me = viewer.discordId;
  if (!me || !viewer.actor) return null;
  const [ranks, { terms }] = await Promise.all([listEmsRanksSince(getDb(), [me]), currentPromotionTerms()]);
  return dueOf(viewer.actor, ranks.get(me), terms);
}

export interface RosterRow {
  discordId: string;
  name: string;
  staticId: string | null;
  avatarUrl: string | null;
  departments: EmsDepartment[];
  rank: number | null;
  /** Крайний срок повышения; null — срока нет. */
  dueAt: Date | null;
  /** Может ли тот, кто смотрит, выдать или сменить ранг этому человеку. */
  editable: boolean;
}

/** Сотрудники EMS (роль «Сотрудник EMS») с рангами: для раздела «Ранги». */
export async function rankRoster(viewer: Viewer): Promise<RosterRow[]> {
  const db = getDb();
  const [members, mappings, ranks, { terms }] = await Promise.all([
    listEmsMembersWithRoles(db),
    getRoleMap(),
    listEmsRanksSince(db),
    currentPromotionTerms(),
  ]);
  const admins = readEnv().adminIds;
  const staff = members
    .map((m) => ({
      m,
      actor: resolveEmsActor({
        discordId: m.discordId,
        roleIds: m.roleIds,
        mappings,
        admin: admins.has(m.discordId),
      }),
    }))
    .filter(({ actor }) => actor.employee);
  const details = await listMemberDetails(staff.map(({ m }) => m.discordId));
  const rows = await Promise.all(
    staff.map(async ({ m, actor }) => {
      const d = details.get(m.discordId);
      return {
        discordId: m.discordId,
        name: d?.name || m.name,
        staticId: d?.staticId ?? null,
        avatarUrl: d?.avatarUrl ?? null,
        departments: [...actor.departments],
        rank: ranks.get(m.discordId)?.rank ?? null,
        dueAt: dueOf(actor, ranks.get(m.discordId), terms),
        editable: await canAssignRank(viewer, actor),
      };
    }),
  );
  return rows.sort((a, b) => (b.rank ?? 0) - (a.rank ?? 0) || a.name.localeCompare(b.name, "ru"));
}
