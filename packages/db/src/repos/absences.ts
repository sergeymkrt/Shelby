/**
 * Отсутствия (Г5б, В8, §10.3): перерыв, IC- и OOC-отпуск. Переходы — под блокировкой строки
 * (SELECT … FOR UPDATE), пересечения своих отсутствий проверяются под блокировкой строк сотрудника.
 * Каждое решение — в историю (ems_absence_events) и журнал служебных действий (ems_actions).
 */
import {
  decisionTone,
  type AbsenceSlot,
  absenceActionKey,
  ABSENCE_SLOTS,
  ABSENCE_SLOT_TITLE,
  nextAbsenceSlot,
  isLongBreak,
  toMskLocal,
} from "@shelby/core/site";
import { and, asc, count, desc, eq, gt, inArray, isNotNull, like, lt, lte, ne, or, sql } from "drizzle-orm";
import type { Db } from "../client";
import { emsAbsenceApprovals, emsAbsenceEvents, emsAbsences } from "../schema";
import { recordEmsAction } from "./actions";
import { notify, settleNotifications } from "./site";

export type EmsAbsenceRow = typeof emsAbsences.$inferSelect;
export type EmsAbsenceEventRow = typeof emsAbsenceEvents.$inferSelect;
export type EmsAbsenceApprovalRow = typeof emsAbsenceApprovals.$inferSelect;

const link = (id: number) => `/ems/work/absences/${id}`;
const OPEN = ["pending", "approved"] as const;

async function event(
  db: Db,
  e: {
    absenceId: number;
    actorId: string | null;
    action: string;
    from?: string | null;
    to?: string | null;
    comment?: string | null;
  },
  now: Date,
) {
  await db.insert(emsAbsenceEvents).values({
    absenceId: e.absenceId,
    at: now,
    actorId: e.actorId,
    action: e.action,
    fromStatus: e.from ?? null,
    toStatus: e.to ?? null,
    comment: e.comment?.slice(0, 1000) ?? null,
  });
}

/** Пересекается ли период с другими открытыми отсутствиями сотрудника (строки блокируются). */
async function overlapsOthers(
  tx: Db,
  subjectId: string,
  startsAt: Date,
  endsAt: Date,
  exceptId: number | null,
): Promise<boolean> {
  const rows = await tx
    .select({ id: emsAbsences.id })
    .from(emsAbsences)
    .where(
      and(
        eq(emsAbsences.subjectId, subjectId),
        inArray(emsAbsences.status, [...OPEN]),
        lt(emsAbsences.startsAt, endsAt),
        gt(emsAbsences.endsAt, startsAt),
        exceptId ? ne(emsAbsences.id, exceptId) : undefined,
      ),
    )
    .for("update");
  return rows.length > 0;
}

export const getEmsAbsence = async (db: Db, id: number): Promise<EmsAbsenceRow | null> =>
  (await db.select().from(emsAbsences).where(eq(emsAbsences.id, id)))[0] ?? null;

const summaryOf = (a: { id: number; subjectName: string }, kindTitle: string) =>
  `${kindTitle} №${a.id} — ${a.subjectName}`;

export interface NewEmsAbsence {
  subjectId: string;
  subjectName: string;
  staticId: string | null;
  department: string;
  rank: number | null;
  highStaff: boolean;
  kind: string;
  startsAt: Date;
  endsAt: Date;
  reason: string;
  /** JSON доказательств `{files, links}`. */
  evidence: string;
  /** Перерыв короче часа: одобрен сразу. */
  immediate: boolean;
  /** Отпуск Dep Head или Head без куратора отдела — отмечается в истории (№96). */
  noCurator?: boolean;
  /** Кому сообщить о новой заявке (рассматривающие). */
  reviewers: readonly string[];
  kindTitle: string;
}

/** Подать отсутствие. "overlap" — пересекается с другим своим. */
export async function createEmsAbsence(
  db: Db,
  input: NewEmsAbsence,
  now = new Date(),
): Promise<EmsAbsenceRow | "overlap"> {
  return db.transaction(async (tx) => {
    if (await overlapsOthers(tx, input.subjectId, input.startsAt, input.endsAt, null)) return "overlap";
    const status = input.immediate ? "approved" : "pending";
    const [res] = await tx.insert(emsAbsences).values({
      subjectId: input.subjectId,
      subjectName: input.subjectName.slice(0, 100),
      staticId: input.staticId,
      department: input.department,
      rank: input.rank,
      highStaff: input.highStaff,
      kind: input.kind,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      reason: input.reason,
      evidence: input.evidence,
      status,
      createdAt: now,
      updatedAt: now,
    });
    const id = Number(res.insertId);
    await event(tx, { absenceId: id, actorId: input.subjectId, action: "create", to: status }, now);
    if (input.noCurator) await event(tx, { absenceId: id, actorId: null, action: "no_curator" }, now);
    if (input.immediate) await event(tx, { absenceId: id, actorId: null, action: "auto", to: status }, now);
    const reviewers = input.reviewers.filter((r) => r !== input.subjectId);
    if (!input.immediate && reviewers.length)
      await notify(
        tx,
        {
          recipients: reviewers,
          category: "absences",
          group: "rv_absences",
          title: `Заявка: ${summaryOf({ id, subjectName: input.subjectName }, input.kindTitle)}`,
          body: input.noCurator
            ? "Ждёт рассмотрения. Куратора отдела нет — решают CD/DCD."
            : "Ждёт рассмотрения.",
          link: link(id),
          dedupeKey: `absence:${id}:new`,
        },
        now,
      );
    return (await getEmsAbsence(tx, id))!;
  });
}

export type AbsenceDecision =
  { ok: true; row: EmsAbsenceRow; done: boolean } | { ok: false; error: "status" | "slot" | "overlap" };

/**
 * Решение по отсутствию. Отклонить можно заявку на рассмотрении и одобренный перерыв (HAD отклоняет
 * перерыв, который уже действует). Одобрить: без этапов (route пуст) — сразу; с этапами — согласование slot
 * в свою очередь, после последнего — одобрено. Отказ — отказ всей заявки.
 */
export async function decideEmsAbsence(
  db: Db,
  input: {
    id: number;
    actorId: string;
    approve: boolean;
    comment: string | null;
    /** Какое согласование даёт человек. */
    slot: AbsenceSlot | null;
    /** Этапы согласования по порядку; пусто — одно решение. */
    route?: readonly AbsenceSlot[];
    /** Кому сообщить, если согласование не последнее. */
    nextReviewers?: readonly string[];
    kindTitle: string;
  },
  now = new Date(),
): Promise<AbsenceDecision> {
  return db.transaction(async (tx) => {
    const [a] = await tx.select().from(emsAbsences).where(eq(emsAbsences.id, input.id)).for("update");
    if (!a) return { ok: false, error: "status" } as const;
    const canReject = a.status === "pending" || (a.status === "approved" && a.kind === "break");
    if (!input.approve && !canReject) return { ok: false, error: "status" } as const;
    if (input.approve && a.status !== "pending") return { ok: false, error: "status" } as const;

    // До любой записи: возврат из транзакции её не откатывает.
    if (input.approve && (await overlapsOthers(tx, a.subjectId, a.startsAt, a.endsAt, a.id)))
      return { ok: false, error: "overlap" } as const;
    let done = true;
    let result: string = input.approve ? "approved" : "rejected";
    const route = input.route ?? [];
    if (input.approve && a.kind !== "break" && route.length) {
      if (!input.slot) return { ok: false, error: "slot" } as const;
      const given = (
        await tx
          .select({ slot: emsAbsenceApprovals.slot })
          .from(emsAbsenceApprovals)
          .where(eq(emsAbsenceApprovals.absenceId, a.id))
      ).map((x) => x.slot);
      if (nextAbsenceSlot(route, given) !== input.slot) return { ok: false, error: "slot" } as const;
      const [res] = await tx
        .insert(emsAbsenceApprovals)
        .ignore()
        .values({ absenceId: a.id, slot: input.slot, actorId: input.actorId, at: now });
      if (!res.affectedRows) return { ok: false, error: "slot" } as const;
      done = nextAbsenceSlot(route, [...given, input.slot]) === null;
      result = done ? "approved" : "agreed";
      await event(tx, { absenceId: a.id, actorId: input.actorId, action: "slot", comment: input.slot }, now);
    }

    const to = !input.approve ? "rejected" : done ? "approved" : "pending";
    if (to !== "pending")
      await tx
        .update(emsAbsences)
        .set({
          status: to,
          decidedBy: input.actorId,
          decidedAt: now,
          decisionComment: input.comment?.slice(0, 1000) ?? null,
          pendingEndsAt: null,
          updatedAt: now,
        })
        .where(eq(emsAbsences.id, a.id));
    if (to !== "pending")
      await event(
        tx,
        {
          absenceId: a.id,
          actorId: input.actorId,
          action: input.approve ? "approve" : "reject",
          from: a.status,
          to,
          comment: input.comment,
        },
        now,
      );
    await recordEmsAction(
      tx,
      {
        actorId: input.actorId,
        kind: "absence_review",
        objectKey: absenceActionKey(a.id),
        result,
        subjectId: a.subjectId,
        department: a.department,
        summary: summaryOf(a, input.kindTitle),
        link: link(a.id),
      },
      now,
    );
    if (to !== "pending")
      await notify(
        tx,
        {
          recipients: [a.subjectId],
          category: "absences",
          group: "mine_absences",
          tone: decisionTone(to === "approved"),
          title: `${input.kindTitle} №${a.id}: ${to === "approved" ? "одобрено" : "отклонено"}`,
          body: input.comment ?? (to === "approved" ? "Заявка одобрена." : "Заявка отклонена."),
          link: `/ems/me/absences`,
          dedupeKey: `absence:${a.id}:${to}`,
        },
        now,
      );
    // Решение или согласование: просьбы, отправленные раньше, больше не новые.
    await settleRequests(tx, a, now);
    const next = (input.nextReviewers ?? []).filter((r) => r !== a.subjectId && r !== input.actorId);
    if (to === "pending" && next.length)
      await notify(
        tx,
        {
          recipients: next,
          category: "absences",
          group: "rv_absences",
          title: `Заявка: ${summaryOf(a, input.kindTitle)}`,
          body: input.slot
            ? `Согласовано (${ABSENCE_SLOT_TITLE[input.slot]}): ждёт вашего решения.`
            : "Ждёт вашего решения.",
          link: link(a.id),
          dedupeKey: `absence:${a.id}:after:${input.slot}`,
        },
        now,
      );
    return { ok: true, row: (await getEmsAbsence(tx, a.id))!, done } as const;
  });
}

/** Заявка или продление решены либо отменены: уведомления рассматривающим больше не новые. */
const settleRequests = (tx: Db, a: { id: number; subjectId: string }, now: Date) =>
  settleNotifications(
    tx,
    {
      keys: [
        `absence:${a.id}:new`,
        `absence:${a.id}:chief`,
        ...ABSENCE_SLOTS.map((s) => `absence:${a.id}:after:${s}`),
      ],
      prefixes: [`absence:${a.id}:ext:`],
      except: a.subjectId,
    },
    now,
  );

type OwnResult = EmsAbsenceRow | "status" | "overlap";

/** Сотрудник отменяет своё: заявку на рассмотрении или одобренное, которое ещё не началось. */
export async function cancelEmsAbsence(
  db: Db,
  input: { id: number; subjectId: string },
  now = new Date(),
): Promise<OwnResult> {
  return db.transaction(async (tx) => {
    const [a] = await tx.select().from(emsAbsences).where(eq(emsAbsences.id, input.id)).for("update");
    if (!a || a.subjectId !== input.subjectId) return "status";
    const ok = a.status === "pending" || (a.status === "approved" && a.startsAt.getTime() > now.getTime());
    if (!ok) return "status";
    await tx
      .update(emsAbsences)
      .set({ status: "cancelled", pendingEndsAt: null, updatedAt: now })
      .where(eq(emsAbsences.id, a.id));
    await settleRequests(tx, a, now);
    await event(
      tx,
      { absenceId: a.id, actorId: input.subjectId, action: "cancel", from: a.status, to: "cancelled" },
      now,
    );
    return (await getEmsAbsence(tx, a.id))!;
  });
}

/**
 * Старший отменяет одобренный отпуск, который ещё не кончился (№90): причина — сотруднику и в историю.
 * Перерыв так не отменяют: его отклоняют (decideEmsAbsence).
 */
export async function revokeEmsAbsence(
  db: Db,
  input: { id: number; actorId: string; comment: string; kindTitle: string },
  now = new Date(),
): Promise<EmsAbsenceRow | "status"> {
  return db.transaction(async (tx) => {
    const [a] = await tx.select().from(emsAbsences).where(eq(emsAbsences.id, input.id)).for("update");
    if (!a || a.status !== "approved" || a.kind === "break" || a.endsAt.getTime() <= now.getTime())
      return "status";
    await tx
      .update(emsAbsences)
      .set({
        status: "cancelled",
        decidedBy: input.actorId,
        decidedAt: now,
        decisionComment: input.comment.slice(0, 1000),
        pendingEndsAt: null,
        updatedAt: now,
      })
      .where(eq(emsAbsences.id, a.id));
    await settleRequests(tx, a, now);
    await event(
      tx,
      {
        absenceId: a.id,
        actorId: input.actorId,
        action: "revoke",
        from: a.status,
        to: "cancelled",
        comment: input.comment,
      },
      now,
    );
    await recordEmsAction(
      tx,
      {
        actorId: input.actorId,
        kind: "absence_review",
        objectKey: absenceActionKey(a.id, "revoke"),
        result: "cancelled",
        subjectId: a.subjectId,
        department: a.department,
        summary: summaryOf(a, input.kindTitle),
        link: link(a.id),
      },
      now,
    );
    await notify(
      tx,
      {
        recipients: [a.subjectId],
        category: "absences",
        group: "mine_absences",
        tone: "bad",
        title: `${input.kindTitle} №${a.id}: отменено`,
        body: input.comment,
        link: "/ems/me/absences",
        dedupeKey: `absence:${a.id}:revoke`,
      },
      now,
    );
    return (await getEmsAbsence(tx, a.id))!;
  });
}

/** Завершить досрочно: одобренное, которое идёт сейчас, кончается в этот момент. */
export async function endEmsAbsence(
  db: Db,
  input: { id: number; subjectId: string },
  now = new Date(),
): Promise<OwnResult> {
  return db.transaction(async (tx) => {
    const [a] = await tx.select().from(emsAbsences).where(eq(emsAbsences.id, input.id)).for("update");
    if (!a || a.subjectId !== input.subjectId || a.status !== "approved") return "status";
    const t = now.getTime();
    if (a.startsAt.getTime() > t || a.endsAt.getTime() <= t) return "status";
    await tx
      .update(emsAbsences)
      .set({ endsAt: now, originalEndsAt: a.originalEndsAt ?? a.endsAt, pendingEndsAt: null, updatedAt: now })
      .where(eq(emsAbsences.id, a.id));
    await settleRequests(tx, a, now);
    await event(tx, { absenceId: a.id, actorId: input.subjectId, action: "end" }, now);
    return (await getEmsAbsence(tx, a.id))!;
  });
}

/**
 * Продлить своё одобренное: перерыв, если он и теперь короче часа, — сразу, остальное — запрос (pending_ends_at), его одобряет
 * рассматривающий. Новое окончание проверяет вызывающий (checkExtension).
 */
export async function extendEmsAbsence(
  db: Db,
  input: { id: number; subjectId: string; endsAt: Date; reviewers: readonly string[]; kindTitle: string },
  now = new Date(),
): Promise<OwnResult> {
  return db.transaction(async (tx) => {
    const [a] = await tx.select().from(emsAbsences).where(eq(emsAbsences.id, input.id)).for("update");
    if (!a || a.subjectId !== input.subjectId || a.status !== "approved") return "status";
    if (a.endsAt.getTime() <= now.getTime() || input.endsAt.getTime() <= a.endsAt.getTime()) return "status";
    if (await overlapsOthers(tx, a.subjectId, a.startsAt, input.endsAt, a.id)) return "overlap";
    const comment = `до ${toMskLocal(input.endsAt).replace("T", " ")} МСК`;
    if (a.kind === "break" && !isLongBreak({ ...a, endsAt: input.endsAt })) {
      await tx
        .update(emsAbsences)
        .set({ endsAt: input.endsAt, originalEndsAt: a.originalEndsAt ?? a.endsAt, updatedAt: now })
        .where(eq(emsAbsences.id, a.id));
      await event(tx, { absenceId: a.id, actorId: input.subjectId, action: "extend", comment }, now);
    } else {
      await tx
        .update(emsAbsences)
        .set({ pendingEndsAt: input.endsAt, updatedAt: now })
        .where(eq(emsAbsences.id, a.id));
      await event(tx, { absenceId: a.id, actorId: input.subjectId, action: "extend_request", comment }, now);
      const reviewers = input.reviewers.filter((r) => r !== a.subjectId);
      if (reviewers.length)
        await notify(
          tx,
          {
            recipients: reviewers,
            category: "absences",
            group: "rv_absences",
            title: `Продление: ${summaryOf(a, input.kindTitle)}`,
            body:
              a.kind === "break" ? "Сотрудник просит продлить перерыв." : "Сотрудник просит продлить отпуск.",
            link: link(a.id),
            dedupeKey: `absence:${a.id}:ext:${input.endsAt.getTime()}`,
          },
          now,
        );
    }
    return (await getEmsAbsence(tx, a.id))!;
  });
}

/**
 * Техадминистратор (№88): новое окончание или отмена (endsAt — null) любого отсутствия на рассмотрении
 * или одобренного, даже прошедшего. Сотруднику — уведомление.
 */
export async function adminChangeEmsAbsence(
  db: Db,
  input: { id: number; actorId: string; endsAt: Date | null; kindTitle: string },
  now = new Date(),
): Promise<OwnResult> {
  return db.transaction(async (tx) => {
    const { endsAt } = input;
    const [a] = await tx.select().from(emsAbsences).where(eq(emsAbsences.id, input.id)).for("update");
    if (!a || (a.status !== "pending" && a.status !== "approved")) return "status";
    if (endsAt && endsAt.getTime() <= a.startsAt.getTime()) return "status";
    if (endsAt && (await overlapsOthers(tx, a.subjectId, a.startsAt, endsAt, a.id))) return "overlap";
    const comment = endsAt ? `до ${toMskLocal(endsAt).replace("T", " ")} МСК` : null;
    await tx
      .update(emsAbsences)
      .set(
        endsAt
          ? { endsAt, originalEndsAt: a.originalEndsAt ?? a.endsAt, pendingEndsAt: null, updatedAt: now }
          : { status: "cancelled", pendingEndsAt: null, updatedAt: now },
      )
      .where(eq(emsAbsences.id, a.id));
    // Заявка с новым окончанием всё ещё ждёт решения: её уведомления остаются.
    if (!endsAt || a.status === "approved") await settleRequests(tx, a, now);
    await event(
      tx,
      endsAt
        ? { absenceId: a.id, actorId: input.actorId, action: "change", comment }
        : {
            absenceId: a.id,
            actorId: input.actorId,
            action: "admin_cancel",
            from: a.status,
            to: "cancelled",
          },
      now,
    );
    if (a.subjectId !== input.actorId)
      await notify(
        tx,
        {
          recipients: [a.subjectId],
          category: "absences",
          group: "mine_absences",
          tone: endsAt ? null : "bad",
          title: `${input.kindTitle} №${a.id}: ${endsAt ? "изменено окончание" : "отменено"}`,
          body: endsAt ? `Новое окончание — ${comment}.` : "Отменил администратор сайта.",
          link: "/ems/me/absences",
          dedupeKey: `absence:${a.id}:admin:${now.getTime()}`,
        },
        now,
      );
    return (await getEmsAbsence(tx, a.id))!;
  });
}

/** Решение по продлению отпуска. */
export async function decideEmsExtension(
  db: Db,
  input: { id: number; actorId: string; approve: boolean; comment: string | null; kindTitle: string },
  now = new Date(),
): Promise<OwnResult> {
  return db.transaction(async (tx) => {
    const [a] = await tx.select().from(emsAbsences).where(eq(emsAbsences.id, input.id)).for("update");
    if (!a || a.status !== "approved" || !a.pendingEndsAt) return "status";
    const newEnd = a.pendingEndsAt;
    if (input.approve && (await overlapsOthers(tx, a.subjectId, a.startsAt, newEnd, a.id))) return "overlap";
    await tx
      .update(emsAbsences)
      .set(
        input.approve
          ? {
              endsAt: newEnd,
              originalEndsAt: a.originalEndsAt ?? a.endsAt,
              pendingEndsAt: null,
              updatedAt: now,
            }
          : { pendingEndsAt: null, updatedAt: now },
      )
      .where(eq(emsAbsences.id, a.id));
    await settleRequests(tx, a, now);
    await event(
      tx,
      {
        absenceId: a.id,
        actorId: input.actorId,
        action: input.approve ? "extend_approve" : "extend_reject",
        comment: input.comment,
      },
      now,
    );
    await recordEmsAction(
      tx,
      {
        actorId: input.actorId,
        kind: "absence_review",
        objectKey: absenceActionKey(a.id, `ext:${newEnd.getTime()}`),
        result: input.approve ? "approved" : "rejected",
        subjectId: a.subjectId,
        department: a.department,
        summary: `Продление: ${summaryOf(a, input.kindTitle)}`,
        link: link(a.id),
      },
      now,
    );
    await notify(
      tx,
      {
        recipients: [a.subjectId],
        category: "absences",
        group: "mine_absences",
        tone: decisionTone(input.approve),
        title: `${input.kindTitle} №${a.id}: продление ${input.approve ? "одобрено" : "отклонено"}`,
        body: input.comment ?? (input.approve ? "Продлено." : "Продление отклонено."),
        link: "/ems/me/absences",
        dedupeKey: `absence:${a.id}:ext:${newEnd.getTime()}:${input.approve ? "ok" : "no"}`,
      },
      now,
    );
    return (await getEmsAbsence(tx, a.id))!;
  });
}

export interface AbsenceFilters {
  subjectId?: string;
  /** Видимые отделы; undefined — все. */
  departments?: readonly string[];
  kind?: string;
  /** pending | upcoming | active | finished | rejected | cancelled | open (не архив) | archive. */
  phase?: string;
  /** Имя или Static ID. */
  q?: string;
  /** Период пересекает [from, to). */
  from?: Date;
  to?: Date;
  /** С запрошенным продлением. */
  extension?: boolean;
  limit?: number;
}

function phaseWhere(phase: string | undefined, now: Date) {
  const approved = eq(emsAbsences.status, "approved");
  switch (phase) {
    case "pending":
    case "rejected":
    case "cancelled":
      return eq(emsAbsences.status, phase);
    case "upcoming":
      return and(approved, gt(emsAbsences.startsAt, now));
    case "active":
      return and(approved, lte(emsAbsences.startsAt, now), gt(emsAbsences.endsAt, now));
    case "finished":
      return and(approved, lte(emsAbsences.endsAt, now));
    case "open":
      return or(eq(emsAbsences.status, "pending"), and(approved, gt(emsAbsences.endsAt, now)));
    case "archive":
      return or(
        inArray(emsAbsences.status, ["rejected", "cancelled"]),
        and(approved, lte(emsAbsences.endsAt, now)),
      );
    default:
      return undefined;
  }
}

export async function listEmsAbsences(db: Db, f: AbsenceFilters = {}, now = new Date()) {
  const q = f.q?.trim().replace(/[%_\\]/g, "");
  return db
    .select()
    .from(emsAbsences)
    .where(
      and(
        f.subjectId ? eq(emsAbsences.subjectId, f.subjectId) : undefined,
        f.departments
          ? f.departments.length
            ? inArray(emsAbsences.department, [...f.departments])
            : sql`false`
          : undefined,
        f.kind ? eq(emsAbsences.kind, f.kind) : undefined,
        phaseWhere(f.phase, now),
        q ? or(like(emsAbsences.subjectName, `%${q}%`), eq(emsAbsences.staticId, q)) : undefined,
        f.from ? gt(emsAbsences.endsAt, f.from) : undefined,
        f.to ? lt(emsAbsences.startsAt, f.to) : undefined,
        f.extension
          ? and(eq(emsAbsences.status, "approved"), isNotNull(emsAbsences.pendingEndsAt))
          : undefined,
      ),
    )
    .orderBy(desc(emsAbsences.startsAt), desc(emsAbsences.id))
    .limit(f.limit ?? 100);
}

export async function listEmsAbsenceApprovals(db: Db, ids: readonly number[]) {
  if (!ids.length) return [];
  return db
    .select()
    .from(emsAbsenceApprovals)
    .where(inArray(emsAbsenceApprovals.absenceId, [...ids]))
    .orderBy(asc(emsAbsenceApprovals.id));
}

export async function listEmsAbsenceEvents(db: Db, absenceId: number) {
  return db
    .select()
    .from(emsAbsenceEvents)
    .where(eq(emsAbsenceEvents.absenceId, absenceId))
    .orderBy(asc(emsAbsenceEvents.id));
}

/** Счётчики для реестра: на рассмотрении, продления, отсутствуют сейчас. */
export async function absenceDashboard(db: Db, departments?: readonly string[], now = new Date()) {
  const dep = departments
    ? departments.length
      ? inArray(emsAbsences.department, [...departments])
      : sql`false`
    : undefined;
  const n = async (w: ReturnType<typeof and>) =>
    Number((await db.select({ n: count() }).from(emsAbsences).where(and(dep, w)))[0]?.n ?? 0);
  const [pending, extensions, active] = await Promise.all([
    n(eq(emsAbsences.status, "pending")),
    n(and(eq(emsAbsences.status, "approved"), isNotNull(emsAbsences.pendingEndsAt))),
    n(phaseWhere("active", now)),
  ]);
  return { pending, extensions, active };
}
