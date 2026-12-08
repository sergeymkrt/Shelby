import "server-only";

import { hasWeekly, isLeadership } from "@shelby/core/site";
import { absenceRights } from "./absences";
import { examRights } from "./exams";
import { canSeeManagement } from "./management";
import { psidRights } from "./psid-checks";
import { canManageRanks } from "./ranks";
import { ratingRights } from "./ratings";
import { getGrants } from "./rights";
import type { Viewer } from "./viewer";

/**
 * Служебные страницы, которые по уровню доступа (`canOpen`) подходят, а по правам этому человеку закрыты
 * или пусты: в меню и на страницах отделов их не показываем. Доступ решает сама страница.
 */
export async function closedPages(viewer: Viewer): Promise<string[]> {
  const a = viewer.actor;
  if (!a || a.admin) return [];
  const closed: string[] = [];
  // Видны рейтинги только отделов без недельника (интерн) — смотреть нечего.
  const ratings = await ratingRights(viewer);
  if (!ratings.premiums && !ratings.honor.length && !ratings.view.some(hasWeekly))
    closed.push("/ems/work/ratings");
  const [exams, psid] = await Promise.all([examRights(viewer), psidRights(viewer)]);
  if (!exams.conduct.length) closed.push("/ems/work/exams");
  if (!psid.view) closed.push("/ems/psid/checks");
  if (!viewer.access.emsStaff) return closed;
  const positions = [...a.positions.values()];
  const senior = a.highStaff || isLeadership(a);
  const [management, ranks, absences, grants] = await Promise.all([
    canSeeManagement(viewer),
    canManageRanks(viewer),
    absenceRights(viewer),
    getGrants(),
  ]);
  if (!senior) closed.push("/ems/work/highstaff");
  if (!management) closed.push("/ems/work/management");
  // Куратор согласует отпуска старшего состава, даже если реестр ему не виден.
  if (!absences.view.length && !positions.some((p) => p.has("curator"))) closed.push("/ems/work/absences");
  const personnel =
    senior ||
    ranks ||
    positions.some((p) => p.has("curator") || p.has("head") || p.has("dep_head")) ||
    grants.some(
      (g) =>
        g.effect === "allow" &&
        g.object === "staff" &&
        (g.subject === "user" ? g.subjectId === a.discordId : a.roleIds.has(g.subjectId)),
    );
  if (!personnel) closed.push("/ems/work/personnel");
  return closed;
}
