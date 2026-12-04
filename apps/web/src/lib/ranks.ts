import "server-only";

import {
  type EmsActor,
  type EmsDepartment,
  emsCan,
  type PromotionOption,
  promotionOptions,
  resolveEmsActor,
  trackDepartment,
  trackTitle,
} from "@shelby/core/site";
import { findPromotionForm, getEmsRank, listEmsMembersWithRoles, listEmsRanks } from "@shelby/db/site";
import { getDb } from "./db";
import { readEnv } from "./env";
import { listMemberDetails } from "./public-ems";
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
}

/** В4: мой ранг и какой отчёт на повышение мне подавать. */
export async function myPromotion(
  viewer: Viewer,
): Promise<{ rank: number | null; choices: PromotionChoice[] }> {
  if (!viewer.discordId || !viewer.actor) return { rank: null, choices: [] };
  const db = getDb();
  const rank = await getEmsRank(db, viewer.discordId);
  const choices = await Promise.all(
    promotionOptions(viewer.actor, rank).map(async (o) => {
      const form = await findPromotionForm(db, trackDepartment(o.track));
      return { ...o, title: trackTitle(o.track), form: form ? { slug: form.slug, title: form.title } : null };
    }),
  );
  return { rank, choices };
}

export interface RosterRow {
  discordId: string;
  name: string;
  staticId: string | null;
  avatarUrl: string | null;
  departments: EmsDepartment[];
  rank: number | null;
  /** Может ли тот, кто смотрит, выдать или сменить ранг этому человеку. */
  editable: boolean;
}

/** Сотрудники EMS (роль «Сотрудник EMS») с рангами: для раздела «Ранги». */
export async function rankRoster(viewer: Viewer): Promise<RosterRow[]> {
  const db = getDb();
  const [members, mappings, ranks] = await Promise.all([
    listEmsMembersWithRoles(db),
    getRoleMap(),
    listEmsRanks(db),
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
        rank: ranks.get(m.discordId) ?? null,
        editable: await canAssignRank(viewer, actor),
      };
    }),
  );
  return rows.sort((a, b) => (b.rank ?? 0) - (a.rank ?? 0) || a.name.localeCompare(b.name, "ru"));
}
