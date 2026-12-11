/**
 * Проверка на прогулы | HAD: маршруты, брони, отчёты, решения и посты в канал «Проверка на прогулы».
 *
 * Пост о проверке — одно сообщение (postKey `truancy:<id>`): бронь, смена фазы (идёт, просрочено), отчёт и
 * решение правят его. Смену фазы по времени замечает бот EMS (`tickTruancyChecks`), он же через час после
 * начала напоминает автору об отчёте. Выговоры — проекты обычных взысканий (`truancy_check_id`), один на
 * сотрудника и проверку (batch_key `truancy-<id>`): повторное одобрение дублей не создаёт.
 */
import {
  type FormMediaAnswer,
  parseTruancyRules,
  parseVerdicts,
  TRUANCY_LIMITS,
  TRUANCY_RULES_SCOPE,
  type TruancyBookingProblem,
  truancyBookingProblem,
  truancyFinish,
  truancyLink,
  type TruancyPhase,
  truancyPhase,
  truancyPlannedEnd,
  truancyPost,
  type TruancyRouteDraft,
  type TruancyRules,
  truancyTimeRange,
  type TruancyVerdict,
} from "@shelby/core/site";
import { and, asc, desc, eq, gte, inArray, isNull, lt, lte, ne, or } from "drizzle-orm";
import type { Db } from "../client";
import { emsAbsences, emsPunishments, emsTruancyChecks, emsTruancyEvents, emsTruancyRoutes } from "../schema";
import { getEmsNorms } from "./norms";
import { createEmsPunishment, type NewEmsPunishment } from "./punishments";
import { enqueueOutbox, getDiscordPost, notify } from "./site";

export type EmsTruancyRouteRow = typeof emsTruancyRoutes.$inferSelect;
export type EmsTruancyCheckRow = typeof emsTruancyChecks.$inferSelect;
export type EmsTruancyEventRow = typeof emsTruancyEvents.$inferSelect;

export const TRUANCY_PAGE = "/ems/truancy";
const MIN = 60_000;
const HOUR = 60 * MIN;

/** Настройки (канал, статья, пояснение); не задавали — по умолчанию, версия 0. */
export async function getTruancyRules(db: Db): Promise<{ version: number; rules: TruancyRules }> {
  const row = await getEmsNorms(db, TRUANCY_RULES_SCOPE);
  return { version: row?.version ?? 0, rules: parseTruancyRules(row?.data) };
}

const parseEvidence = (json: string | null): FormMediaAnswer | null => {
  if (!json) return null;
  try {
    const v = JSON.parse(json) as FormMediaAnswer;
    return { files: Array.isArray(v.files) ? v.files : [], links: Array.isArray(v.links) ? v.links : [] };
  } catch {
    return null;
  }
};

/** Ключ поста проверки в канале. */
const postKey = (id: number) => `truancy:${id}`;

/**
 * Поставить в очередь пост о проверке (новый или правку прежнего) и запомнить фазу. Без канала и без
 * прежнего поста — только фаза.
 */
async function syncPost(db: Db, c: EmsTruancyCheckRow, now: Date): Promise<void> {
  const phase = truancyPhase(c, now);
  const existing = await getDiscordPost(db, postKey(c.id));
  const channelId = existing?.channelId ?? (await getTruancyRules(db)).rules.channelId;
  if (channelId) {
    const evidence = parseEvidence(c.evidence);
    const message = truancyPost({
      id: c.id,
      phase,
      authorId: c.authorId,
      authorName: c.authorName,
      authorStatic: c.authorStatic,
      routeNumber: c.routeNumber,
      startsAt: c.startsAt,
      endsAt: c.finishedAt ?? truancyPlannedEnd(c.startsAt),
      evidence,
      verdicts: evidence ? parseVerdicts(c.verification) : null,
      reviewerId: c.reviewerId,
      rejectReason: c.rejectReason,
    });
    await enqueueOutbox(
      db,
      {
        kind: "channel",
        target: channelId,
        message: { ...message, postKey: postKey(c.id) },
        dedupeKey: `truancy:${c.id}:${phase}:${now.getTime()}`,
      },
      now,
    );
  }
  await db.update(emsTruancyChecks).set({ postedPhase: phase }).where(eq(emsTruancyChecks.id, c.id));
}

async function event(
  db: Db,
  e: {
    checkId: number;
    actorId: string;
    action: string;
    toStatus?: string | null;
    comment?: string | null;
    data?: unknown;
  },
  now: Date,
) {
  await db.insert(emsTruancyEvents).values({
    checkId: e.checkId,
    actorId: e.actorId,
    action: e.action,
    toStatus: e.toStatus ?? null,
    comment: e.comment?.slice(0, 1000) ?? null,
    data: e.data === undefined ? null : JSON.stringify(e.data),
    createdAt: now,
  });
}

const getCheck = async (db: Db, id: number, lock = false): Promise<EmsTruancyCheckRow | null> => {
  const q = db.select().from(emsTruancyChecks).where(eq(emsTruancyChecks.id, id));
  return ((lock ? await q.for("update") : await q)[0] as EmsTruancyCheckRow | undefined) ?? null;
};

export const getEmsTruancyCheck = (db: Db, id: number) => getCheck(db, id);

// ---------------- Маршруты ----------------

/** Действующие маршруты по номеру. */
export async function listTruancyRoutes(db: Db): Promise<EmsTruancyRouteRow[]> {
  return db
    .select()
    .from(emsTruancyRoutes)
    .where(isNull(emsTruancyRoutes.deletedAt))
    .orderBy(asc(emsTruancyRoutes.number), asc(emsTruancyRoutes.id));
}

/**
 * Добавить или изменить маршрут. Правка точек обновляет брони и идущие проверки (не завершённые); тем, кто
 * проверяет сейчас, — уведомление.
 */
export async function saveTruancyRoute(
  db: Db,
  input: { id?: number; draft: TruancyRouteDraft; actorId: string },
  now = new Date(),
): Promise<EmsTruancyRouteRow | "missing" | "duplicate" | "limit"> {
  return db.transaction(async (tx) => {
    const routes = await tx
      .select()
      .from(emsTruancyRoutes)
      .where(isNull(emsTruancyRoutes.deletedAt))
      .for("update");
    if (routes.some((r) => r.number === input.draft.number && r.id !== input.id)) return "duplicate";
    const points = JSON.stringify(input.draft.points);
    let id = input.id;
    if (id) {
      const old = routes.find((r) => r.id === id);
      if (!old) return "missing";
      await tx
        .update(emsTruancyRoutes)
        .set({ number: input.draft.number, points, updatedAt: now })
        .where(eq(emsTruancyRoutes.id, id));
      const live = (
        await tx
          .select()
          .from(emsTruancyChecks)
          .where(
            and(
              eq(emsTruancyChecks.routeId, id),
              eq(emsTruancyChecks.status, "booked"),
              gte(emsTruancyChecks.startsAt, new Date(now.getTime() - TRUANCY_LIMITS.duration * MIN)),
            ),
          )
      ).filter((c) => truancyPhase(c, now) !== "overdue");
      for (const c of live) {
        await tx
          .update(emsTruancyChecks)
          .set({ routeNumber: input.draft.number, points, updatedAt: now })
          .where(eq(emsTruancyChecks.id, c.id));
        const fresh = { ...c, routeNumber: input.draft.number, points };
        await event(
          tx,
          { checkId: c.id, actorId: input.actorId, action: "route", data: input.draft.points },
          now,
        );
        if (truancyPhase(c, now) === "active")
          await notify(
            tx,
            {
              recipients: [c.authorId],
              category: "discipline",
              group: "truancy",
              title: `Маршрут №${input.draft.number} изменён во время вашей проверки`,
              body: `Точки сейчас:\n${input.draft.points.map((p, i) => `${i + 1}. ${p}`).join("\n")}`.slice(
                0,
                1800,
              ),
              link: truancyLink(c.id),
              dedupeKey: `truancy:${c.id}:route:${now.getTime()}`,
            },
            now,
          );
        if (c.routeNumber !== input.draft.number) await syncPost(tx, fresh, now);
      }
    } else {
      if (routes.length >= TRUANCY_LIMITS.routes) return "limit";
      const [res] = await tx.insert(emsTruancyRoutes).values({
        number: input.draft.number,
        points,
        createdBy: input.actorId,
        createdAt: now,
        updatedAt: now,
      });
      id = res.insertId;
    }
    return (await tx.select().from(emsTruancyRoutes).where(eq(emsTruancyRoutes.id, id)))[0]!;
  });
}

/** Удалить маршрут: новые брони на него нельзя, проверки по нему остаются. */
export async function deleteTruancyRoute(
  db: Db,
  input: { id: number },
  now = new Date(),
): Promise<EmsTruancyRouteRow | "missing"> {
  const [old] = await db.select().from(emsTruancyRoutes).where(eq(emsTruancyRoutes.id, input.id));
  if (!old || old.deletedAt) return "missing";
  await db
    .update(emsTruancyRoutes)
    .set({ deletedAt: now, updatedAt: now })
    .where(and(eq(emsTruancyRoutes.id, input.id), isNull(emsTruancyRoutes.deletedAt)));
  return { ...old, deletedAt: now };
}

// ---------------- Бронь и отмена ----------------

/**
 * Забронировать маршрут. Брони идут по очереди (блокировка маршрутов): две одновременные не обойдут КД и
 * предел броней. Проблема — с ближайшим доступным временем.
 */
export async function bookTruancyCheck(
  db: Db,
  input: {
    routeId: number;
    startsAt: Date;
    authorId: string;
    authorName: string;
    authorStatic: string | null;
  },
  now = new Date(),
): Promise<EmsTruancyCheckRow | "route" | TruancyBookingProblem> {
  return db.transaction(async (tx) => {
    const routes = await tx.select().from(emsTruancyRoutes).for("update");
    const route = routes.find((r) => r.id === input.routeId && !r.deletedAt);
    if (!route) return "route";
    const span = TRUANCY_LIMITS.sameRouteCd * MIN;
    const existing = await tx
      .select()
      .from(emsTruancyChecks)
      .where(
        and(
          ne(emsTruancyChecks.status, "cancelled"),
          gte(emsTruancyChecks.startsAt, new Date(now.getTime() - span - HOUR)),
          lte(emsTruancyChecks.startsAt, new Date(now.getTime() + TRUANCY_LIMITS.maxAhead * MIN + span)),
        ),
      );
    // Отменённые после начала тоже дают КД.
    const cancelled = await tx
      .select()
      .from(emsTruancyChecks)
      .where(
        and(
          eq(emsTruancyChecks.status, "cancelled"),
          gte(emsTruancyChecks.startsAt, new Date(now.getTime() - span - HOUR)),
        ),
      );
    const problem = truancyBookingProblem(
      { authorId: input.authorId, routeId: route.id, startsAt: input.startsAt },
      [...existing, ...cancelled],
      now,
    );
    if (problem) return problem;
    const [res] = await tx.insert(emsTruancyChecks).values({
      routeId: route.id,
      routeNumber: route.number,
      points: route.points,
      authorId: input.authorId,
      authorName: input.authorName.slice(0, 100),
      authorStatic: input.authorStatic,
      startsAt: input.startsAt,
      status: "booked",
      createdAt: now,
      updatedAt: now,
    });
    const row = (await getCheck(tx, res.insertId))!;
    await event(tx, { checkId: row.id, actorId: input.authorId, action: "book", toStatus: "booked" }, now);
    await syncPost(tx, row, now);
    return row;
  });
}

/** Отменить бронь или идущую проверку (до отчёта). До начала КД не остаётся, после — остаётся. */
export async function cancelTruancyCheck(
  db: Db,
  input: { id: number; actorId: string },
  now = new Date(),
): Promise<EmsTruancyCheckRow | "status"> {
  return db.transaction(async (tx) => {
    const c = await getCheck(tx, input.id, true);
    if (!c || c.status !== "booked") return "status";
    await tx
      .update(emsTruancyChecks)
      .set({ status: "cancelled", cancelledAt: now, cancelledBy: input.actorId, updatedAt: now })
      .where(eq(emsTruancyChecks.id, c.id));
    const started = now.getTime() >= c.startsAt.getTime();
    await event(
      tx,
      {
        checkId: c.id,
        actorId: input.actorId,
        action: "cancel",
        toStatus: "cancelled",
        comment: started ? "После начала: КД сохраняется." : "До начала: КД не применяется.",
      },
      now,
    );
    const row = (await getCheck(tx, c.id))!;
    await syncPost(tx, row, now);
    if (input.actorId !== c.authorId)
      await notify(
        tx,
        {
          recipients: [c.authorId],
          category: "discipline",
          group: "truancy",
          tone: "bad",
          title: `Ваша проверка маршрута №${c.routeNumber} отменена`,
          body: `Проверка ${truancyTimeRange(c.startsAt, truancyPlannedEnd(c.startsAt))} МСК отменена руководством.`,
          link: truancyLink(c.id),
          dedupeKey: `truancy:${c.id}:cancel`,
        },
        now,
      );
    return row;
  });
}

// ---------------- Отчёт ----------------

/**
 * Отправить отчёт (бронь после начала, в т. ч. просроченная) или исправленный после отклонения. Конец
 * проверки — первый отчёт, но не позже 30 минут от начала; исправление его не меняет. Неизвестные Static —
 * куратору HAD.
 */
export async function submitTruancyReport(
  db: Db,
  input: {
    id: number;
    actorId: string;
    evidence: FormMediaAnswer;
    statics: string[];
    comment: string;
    /** Сверка за время проверки: считает сайт по concluded period (`truancyFinish`). */
    verify: (period: { from: Date; to: Date }) => Promise<TruancyVerdict[]>;
    curators: readonly string[];
  },
  now = new Date(),
): Promise<EmsTruancyCheckRow | "status" | "early"> {
  const peek = await getCheck(db, input.id);
  if (!peek || (peek.status !== "booked" && peek.status !== "rejected")) return "status";
  if (now.getTime() < peek.startsAt.getTime()) return "early";
  const to = peek.finishedAt ?? truancyFinish(peek.startsAt, now);
  const verdicts = await input.verify({ from: peek.startsAt, to });
  return db.transaction(async (tx) => {
    const c = await getCheck(tx, input.id, true);
    if (!c || c.authorId !== input.actorId || (c.status !== "booked" && c.status !== "rejected"))
      return "status";
    const resubmit = c.status === "rejected";
    const finishedAt = c.finishedAt ?? truancyFinish(c.startsAt, now);
    await tx
      .update(emsTruancyChecks)
      .set({
        status: "review",
        finishedAt,
        submittedAt: c.submittedAt ?? now,
        evidence: JSON.stringify(input.evidence),
        statics: input.statics.join(" "),
        verification: JSON.stringify(verdicts),
        comment: input.comment.slice(0, 1000),
        updatedAt: now,
      })
      .where(eq(emsTruancyChecks.id, c.id));
    await event(
      tx,
      {
        checkId: c.id,
        actorId: input.actorId,
        action: resubmit ? "resubmit" : "submit",
        toStatus: "review",
        data: { evidence: input.evidence, statics: input.statics, comment: input.comment },
      },
      now,
    );
    const row = (await getCheck(tx, c.id))!;
    await syncPost(tx, row, now);
    const unknown = verdicts.filter((v) => v.outcome === "unknown");
    if (unknown.length && input.curators.length) {
      const ev = [
        ...input.evidence.links,
        input.evidence.files.length ? `файлов на сайте: ${input.evidence.files.length}` : "",
      ].filter(Boolean);
      await notify(
        tx,
        {
          recipients: [...input.curators],
          category: "discipline",
          group: "truancy",
          title: `Неизвестный Static в проверке на прогулы: ${unknown.map((v) => v.staticId).join(", ")}`,
          body: [
            `Автор отчёта: ${c.authorName}${c.authorStatic ? ` (${c.authorStatic})` : ""}`,
            `Маршрут: №${c.routeNumber}`,
            `Время проверки: ${truancyTimeRange(c.startsAt, finishedAt)} МСК`,
            `Доказательства: ${ev.join(", ") || "—"}`,
          ].join("\n"),
          link: truancyLink(c.id),
          dedupeKey: `truancy:${c.id}:unknown:${unknown.map((v) => v.staticId).join(",")}`,
        },
        now,
      );
    }
    return row;
  });
}

// ---------------- Решение ----------------

export type TruancyPunishmentDraft = Omit<NewEmsPunishment, "truancyCheckId" | "batchKey">;

/**
 * Одобрить или отклонить отчёт; override — сменить решение в архиве. Одобрение — проекты выговора прошедшим
 * сверку (уже созданные не повторяются); отклонение — причина автору в ЛС, проекты не создаются.
 */
export async function decideTruancyCheck(
  db: Db,
  input: {
    id: number;
    actorId: string;
    approve: boolean;
    reason: string;
    override: boolean;
    punishments: readonly TruancyPunishmentDraft[];
    approvers: readonly string[];
  },
  now = new Date(),
): Promise<{ check: EmsTruancyCheckRow; created: number[] } | "status"> {
  return db.transaction(async (tx) => {
    const c = await getCheck(tx, input.id, true);
    if (!c) return "status";
    const from = c.status;
    const to = input.approve ? "approved" : "rejected";
    if (input.override ? !["approved", "rejected"].includes(from) || from === to : from !== "review")
      return "status";
    await tx
      .update(emsTruancyChecks)
      .set({
        status: to,
        reviewerId: input.actorId,
        decidedAt: now,
        rejectReason: input.approve ? null : input.reason.slice(0, 1000),
        updatedAt: now,
      })
      .where(eq(emsTruancyChecks.id, c.id));
    await event(
      tx,
      {
        checkId: c.id,
        actorId: input.actorId,
        action: input.override ? "override" : input.approve ? "approve" : "reject",
        toStatus: to,
        comment: input.approve ? null : input.reason,
      },
      now,
    );
    const created: number[] = [];
    if (input.approve)
      for (const p of input.punishments) {
        const row = await createEmsPunishment(
          tx,
          { ...p, truancyCheckId: c.id, batchKey: `truancy-${c.id}` },
          now,
        );
        if (row) created.push(row.id);
      }
    if (created.length)
      await notify(
        tx,
        {
          recipients: [...input.approvers],
          category: "discipline",
          group: "rv_discipline",
          title: `Проверка на прогулы №${c.id}: проектов выговора — ${created.length}`,
          body: `Маршрут №${c.routeNumber}, проверял(а) ${c.authorName}. Проверьте и одобрите или отклоните.`,
          link: "/ems/work/discipline?tab=pending",
          dedupeKey: `truancy:${c.id}:projects:${now.getTime()}`,
        },
        now,
      );
    if (!input.approve)
      await notify(
        tx,
        {
          recipients: [c.authorId],
          category: "discipline",
          group: "truancy",
          tone: "bad",
          title: `Отчёт о проверке маршрута №${c.routeNumber} отклонён`,
          body: `Причина: ${input.reason}\nИсправьте отчёт и отправьте его снова.`,
          link: truancyLink(c.id),
          dedupeKey: `truancy:${c.id}:reject:${now.getTime()}`,
        },
        now,
      );
    const row = (await getCheck(tx, c.id))!;
    await syncPost(tx, row, now);
    return { check: row, created };
  });
}

// ---------------- Выборки ----------------

/** Проверки автора за последние days дней и будущие, новые сверху. */
export async function listMyTruancyChecks(db: Db, authorId: string, now = new Date(), days = 7) {
  return db
    .select()
    .from(emsTruancyChecks)
    .where(
      and(
        eq(emsTruancyChecks.authorId, authorId),
        gte(emsTruancyChecks.startsAt, new Date(now.getTime() - days * 24 * HOUR)),
      ),
    )
    .orderBy(desc(emsTruancyChecks.startsAt));
}

/** Брони и проверки вокруг «сейчас»: кто какой маршрут занял (для подсказки в форме). */
export async function listTruancyBoard(db: Db, now = new Date()) {
  return db
    .select()
    .from(emsTruancyChecks)
    .where(
      and(
        ne(emsTruancyChecks.status, "cancelled"),
        gte(emsTruancyChecks.startsAt, new Date(now.getTime() - 2 * HOUR)),
        lte(emsTruancyChecks.startsAt, new Date(now.getTime() + TRUANCY_LIMITS.maxAhead * MIN)),
      ),
    )
    .orderBy(asc(emsTruancyChecks.startsAt));
}

/** Отчёты на рассмотрении, старые сверху. */
export async function listTruancyForReview(db: Db) {
  return db
    .select()
    .from(emsTruancyChecks)
    .where(eq(emsTruancyChecks.status, "review"))
    .orderBy(asc(emsTruancyChecks.submittedAt));
}

/** Архив: завершённые проверки (отчёт, решение, отмена, просрочка), новые сверху. */
export async function listTruancyArchive(db: Db, now = new Date(), limit = 100) {
  return db
    .select()
    .from(emsTruancyChecks)
    .where(
      or(
        inArray(emsTruancyChecks.status, ["review", "approved", "rejected", "cancelled"]),
        and(
          eq(emsTruancyChecks.status, "booked"),
          lt(emsTruancyChecks.startsAt, new Date(now.getTime() - TRUANCY_LIMITS.duration * MIN)),
        ),
      ),
    )
    .orderBy(desc(emsTruancyChecks.startsAt))
    .limit(limit);
}

export async function listTruancyEvents(db: Db, checkId: number): Promise<EmsTruancyEventRow[]> {
  return db
    .select()
    .from(emsTruancyEvents)
    .where(eq(emsTruancyEvents.checkId, checkId))
    .orderBy(asc(emsTruancyEvents.id));
}

/** Проекты выговора по проверке. */
export async function listTruancyPunishments(db: Db, checkId: number) {
  return db
    .select({
      id: emsPunishments.id,
      subjectId: emsPunishments.subjectId,
      subjectName: emsPunishments.subjectName,
      staticId: emsPunishments.staticId,
      status: emsPunishments.status,
      kind: emsPunishments.kind,
    })
    .from(emsPunishments)
    .where(eq(emsPunishments.truancyCheckId, checkId))
    .orderBy(asc(emsPunishments.id));
}

/** Одобренные отпуска и перерывы людей, пересекающие [from, to]. */
export async function listAbsencesOverlapping(db: Db, subjectIds: readonly string[], from: Date, to: Date) {
  if (!subjectIds.length) return [];
  return db
    .select({
      subjectId: emsAbsences.subjectId,
      kind: emsAbsences.kind,
      startsAt: emsAbsences.startsAt,
      endsAt: emsAbsences.endsAt,
    })
    .from(emsAbsences)
    .where(
      and(
        inArray(emsAbsences.subjectId, [...subjectIds]),
        eq(emsAbsences.status, "approved"),
        lt(emsAbsences.startsAt, to),
        gte(emsAbsences.endsAt, from),
      ),
    );
}

// ---------------- Бот EMS ----------------

/**
 * Раз в минуту (бот EMS): фаза брони сменилась по времени (идёт, просрочено) — правка поста; через час
 * после начала без отчёта — напоминание автору в ЛС (один раз). Возвращает, сколько сделано.
 */
export async function tickTruancyChecks(db: Db, now = new Date()): Promise<number> {
  const rows = await db
    .select()
    .from(emsTruancyChecks)
    .where(
      and(
        eq(emsTruancyChecks.status, "booked"),
        lte(emsTruancyChecks.startsAt, now),
        gte(emsTruancyChecks.startsAt, new Date(now.getTime() - 48 * HOUR)),
      ),
    );
  let n = 0;
  for (const c of rows) {
    const phase: TruancyPhase = truancyPhase(c, now);
    if (c.postedPhase !== phase) {
      await syncPost(db, c, now);
      n++;
    }
    if (!c.remindedAt && now.getTime() - c.startsAt.getTime() >= TRUANCY_LIMITS.remindAfter * MIN) {
      await db.update(emsTruancyChecks).set({ remindedAt: now }).where(eq(emsTruancyChecks.id, c.id));
      const range = truancyTimeRange(c.startsAt, truancyPlannedEnd(c.startsAt));
      await notify(
        db,
        {
          recipients: [c.authorId],
          category: "discipline",
          group: "truancy",
          title: "Напоминание о проверке маршрута",
          body: `Вы не отправили отчёт о проверке маршрута №${c.routeNumber}, запланированной на ${range} МСК.\nПожалуйста, предоставьте отчёт на сайте.`,
          link: truancyLink(c.id),
          dedupeKey: `truancy:${c.id}:remind`,
        },
        now,
      );
      n++;
    }
  }
  return n;
}
