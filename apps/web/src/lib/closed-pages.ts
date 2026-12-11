import "server-only";

import { EMS_DEPARTMENTS, hasWeekly, isLeadership, personalTools, seesDepartment } from "@shelby/core/site";
import { absenceRights } from "./absences";
import { briefingRights } from "./briefings";
import { examRights } from "./exams";
import { canSeeManagement } from "./management";
import { psidRights } from "./psid-checks";
import { canManageRanks } from "./ranks";
import { ratingRights } from "./ratings";
import { canSeeReports } from "./reports";
import { getGrants } from "./rights";
import { truancyRights } from "./truancy";
import type { Viewer } from "./viewer";

/**
 * Служебные страницы, которые по уровню доступа (`canOpen`) подходят, а по правам этому человеку закрыты
 * или пусты: в меню и на страницах отделов их не показываем. Доступ решает сама страница.
 */
export async function closedPages(viewer: Viewer): Promise<string[]> {
  const a = viewer.actor;
  if (!a || a.admin) return [];
  // Страницы чужих отделов (№94).
  const closed: string[] = EMS_DEPARTMENTS.filter((d) => !seesDepartment(a, d)).map(
    (d) => `/ems/${d.toLowerCase()}`,
  );
  // Видны рейтинги только отделов без недельника (интерн) — смотреть нечего.
  const ratings = await ratingRights(viewer);
  if (!ratings.premiums && !ratings.honor.length && !ratings.view.some(hasWeekly))
    closed.push("/ems/work/ratings");
  const [exams, psid] = await Promise.all([examRights(viewer), psidRights(viewer)]);
  if (!exams.conduct.length) closed.push("/ems/work/exams");
  if (!(await canSeeReports(viewer))) closed.push("/ems/work/reports");
  if (!psid.view) closed.push("/ems/psid/checks");
  // Проверка на прогулы: отдел HAD и руководство.
  if (!(await truancyRights(viewer)).view) closed.push("/ems/truancy");
  // Брифинги (№119): проводят HAD, старший состав отделов, сотрудники DI (для IN) и руководство.
  const briefings = briefingRights(viewer);
  if (!briefings.view) closed.push("/ems/briefings", "/ems/briefings/new");
  else if (!briefings.scope.departments.length) closed.push("/ems/briefings/new");
  if (!viewer.access.emsStaff) return closed;
  const positions = [...a.positions.values()];
  const senior = a.highStaff || isLeadership(a);
  const [management, ranks, absences, grants] = await Promise.all([
    canSeeManagement(viewer),
    canManageRanks(viewer),
    absenceRights(viewer),
    getGrants(),
  ]);
  if (!management) closed.push("/ems/work/management");
  // Куратор, Head и Dep Head согласуют отпуска отдела (№96), даже если реестр им не виден.
  if (!absences.view.length && !positions.some((p) => p.has("curator") || p.has("head") || p.has("dep_head")))
    closed.push("/ems/work/absences");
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

/** Личные страницы, которыми человек не пользуется: в меню их нет, по прямой ссылке открываются. */
export function unneededPages(viewer: Viewer): string[] {
  if (!viewer.actor?.employee) return [];
  // Ранг на список не влияет: страница ранга нужна и для недельника.
  const t = personalTools(viewer.actor, null);
  return [
    ...(t.chief ? ["/ems/me/rank", "/ems/me/discipline", "/ems/me/work"] : []),
    ...(t.exams ? [] : ["/ems/me/exams"]),
    ...(t.absences ? [] : ["/ems/me/absences"]),
    // CD и DCD выдают квалификацию: у них страница в управлении.
    ...(t.therapist || t.chief ? [] : ["/ems/work/therapist"]),
  ];
}
