import "server-only";

import {
  ABSENCE_KIND_TITLE,
  type AbsenceKind,
  type EmsActor,
  emsCan,
  holds,
  isLeadership,
  type TruancyAbsence,
  type TruancyRules,
  type TruancyVerdict,
  verifyTruants,
} from "@shelby/core/site";
import { type EmsTruancyCheckRow, getTruancyRules, listAbsencesOverlapping } from "@shelby/db/site";
import { cache } from "react";
import { getDb } from "./db";
import { formatMsk } from "./format";
import { employeeOptions, staffActors } from "./punishments";
import { getGrants } from "./rights";
import type { Viewer } from "./viewer";

/** Настройки проверки на прогулы: канал, статья, пояснение. */
export const currentTruancyRules = cache(async (): Promise<{ version: number; rules: TruancyRules }> =>
  getTruancyRules(getDb()),
);

/**
 * Что человек может в разделе: видеть и бронировать (HAD и руководство), править маршруты и настройки,
 * отменять чужую бронь (куратор HAD и руководство).
 */
export async function truancyRights(viewer: Viewer) {
  const a = viewer.actor;
  if (!a || !viewer.discordId || !viewer.access.signedIn)
    return { view: false, book: false, configure: false, revoke: false };
  const grants = await getGrants();
  const can = (permission: "view" | "create" | "configure" | "revoke") =>
    emsCan(a, { object: "truancy", department: "HAD", permission }, grants).allowed;
  return { view: can("view"), book: can("create"), configure: can("configure"), revoke: can("revoke") };
}

/** Роли автора проверки (по Discord ID): для иерархии рассмотрения. */
async function authorActor(authorId: string): Promise<EmsActor | null> {
  return (await staffActors()).find(({ m }) => m.discordId === authorId)?.actor ?? null;
}

/** Можно ли рассмотреть отчёт (review) или сменить решение в архиве (override). */
export async function canDecideTruancy(
  viewer: Viewer,
  c: Pick<EmsTruancyCheckRow, "authorId">,
  permission: "approve" | "override_decision",
): Promise<boolean> {
  const a = viewer.actor;
  if (!a || !viewer.discordId) return false;
  return emsCan(
    a,
    {
      object: "truancy",
      department: "HAD",
      permission,
      authorId: c.authorId,
      author: await authorActor(c.authorId),
    },
    await getGrants(),
  ).allowed;
}

/** Куратор HAD: получает неизвестные Static. Нет куратора — руководство. */
export async function truancyCurators(): Promise<string[]> {
  const staff = await staffActors();
  const curators = staff.filter(({ actor }) => holds(actor, "curator", "HAD")).map(({ m }) => m.discordId);
  return curators.length
    ? curators
    : staff.filter(({ actor }) => isLeadership(actor)).map(({ m }) => m.discordId);
}

/** Кто одобряет проекты выговора: Dep Head, Head, куратор HAD и CD/DCD/ACD. */
export async function truancyApprovers(): Promise<string[]> {
  return (await staffActors())
    .filter(
      ({ actor }) =>
        isLeadership(actor) ||
        holds(actor, "dep_head", "HAD") ||
        holds(actor, "head", "HAD") ||
        holds(actor, "curator", "HAD"),
    )
    .map(({ m }) => m.discordId);
}

const describeAbsence = (a: TruancyAbsence) =>
  `${ABSENCE_KIND_TITLE[a.kind as AbsenceKind] ?? a.kind}: ${formatMsk(a.startsAt)} – ${formatMsk(a.endsAt)} МСК`;

/**
 * Сверка Static за время проверки: сотрудник EMS по Static, его одобренные отпуска и перерывы за [from, to],
 * старший состав (как во взысканиях) и инструкторы — у них свободное посещение.
 */
export async function verifyTruancy(
  statics: readonly string[],
  period: { from: Date; to: Date; authorId: string },
): Promise<TruancyVerdict[]> {
  if (!statics.length) return [];
  const [people, staff] = await Promise.all([employeeOptions(), staffActors()]);
  // Свободное посещение: старший состав и инструкторы любого отдела.
  const instructors = new Set(
    staff
      .filter(({ actor }) => [...actor.positions.values()].some((p) => p.has("instructor")))
      .map(({ m }) => m.discordId),
  );
  const found = people.filter((p) => p.staticId && statics.includes(p.staticId));
  const absences = await listAbsencesOverlapping(
    getDb(),
    found.map((p) => p.discordId),
    period.from,
    period.to,
  );
  return verifyTruants(
    statics,
    period,
    people.map((p) => ({
      discordId: p.discordId,
      name: p.name,
      staticId: p.staticId,
      senior: p.senior || p.leader || instructors.has(p.discordId),
    })),
    absences,
    describeAbsence,
  );
}
