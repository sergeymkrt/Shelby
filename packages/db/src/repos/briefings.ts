/**
 * Брифинги (№119): создание и согласование, объявление в канал, скриншоты во время брифинга, завершение —
 * запросы отчётов тем, кто был, и проекты взысканий тем, кто был в онлайне, но не пришёл. Долгий брифинг
 * помечает бот EMS (flagOverrunBriefings). Переходы — под блокировкой строки.
 */
import {
  BRIEFING_RULES_SCOPE,
  type BriefingRules,
  briefingActionKey,
  type EmsDepartment,
  isBriefingOverrun,
  isLeadership,
  type OutboxMessage,
  parseBriefingRules,
  resolveEmsActor,
} from "@shelby/core/site";
import { and, desc, eq, gte, inArray, isNull, lt, type SQL } from "drizzle-orm";
import type { Db } from "../client";
import { emsBriefings, emsPunishments, emsWorkRequests } from "../schema";
import { recordEmsAction } from "./actions";
import { listEmsMembersWithRoles, listEmsRoleMap } from "./ems";
import { getEmsNorms } from "./norms";
import { createEmsPunishment, type NewEmsPunishment } from "./punishments";
import { enqueueOutbox, notify, settleNotifications } from "./site";

export type EmsBriefingRow = typeof emsBriefings.$inferSelect;

export const briefingLink = (id: number) => `/ems/briefings/${id}`;
const MY_WORK = "/ems/me/work";

export const getEmsBriefing = async (db: Db, id: number): Promise<EmsBriefingRow | null> =>
  (await db.select().from(emsBriefings).where(eq(emsBriefings.id, id)))[0] ?? null;

/** Настройки брифингов (Ж4); не задавали — по умолчанию, версия 0. */
export async function getBriefingRules(db: Db): Promise<{ version: number; rules: BriefingRules }> {
  const row = await getEmsNorms(db, BRIEFING_RULES_SCOPE);
  return { version: row?.version ?? 0, rules: parseBriefingRules(row?.data) };
}

export interface BriefingFilters {
  statuses?: readonly string[];
  organizerId?: string;
  from?: Date;
  to?: Date;
  limit?: number;
}

/** Брифинги: новые сверху. */
export async function listEmsBriefings(db: Db, f: BriefingFilters = {}): Promise<EmsBriefingRow[]> {
  const where: SQL[] = [];
  if (f.statuses?.length) where.push(inArray(emsBriefings.status, [...f.statuses]));
  if (f.organizerId) where.push(eq(emsBriefings.organizerId, f.organizerId));
  if (f.from) where.push(gte(emsBriefings.startsAt, f.from));
  if (f.to) where.push(lt(emsBriefings.startsAt, f.to));
  return db
    .select()
    .from(emsBriefings)
    .where(where.length ? and(...where) : undefined)
    .orderBy(desc(emsBriefings.startsAt), desc(emsBriefings.id))
    .limit(Math.min(f.limit ?? 100, 500));
}

/** Запросы отчётов после брифинга. */
export async function listBriefingRequests(db: Db, briefingId: number) {
  return db.select().from(emsWorkRequests).where(eq(emsWorkRequests.briefingId, briefingId));
}

/** Выговоры за неявку на брифинг. */
export async function listBriefingPunishments(db: Db, briefingId: number) {
  return db
    .select({
      id: emsPunishments.id,
      subjectName: emsPunishments.subjectName,
      staticId: emsPunishments.staticId,
      status: emsPunishments.status,
    })
    .from(emsPunishments)
    .where(eq(emsPunishments.briefingId, briefingId));
}

/** Объявление в канал: куда и что. */
export interface BriefingPost {
  channelId: string;
  message: OutboxMessage;
}

async function post(db: Db, id: number, what: string, p: BriefingPost | null, now: Date) {
  if (!p) return;
  await enqueueOutbox(
    db,
    { kind: "channel", target: p.channelId, message: p.message, dedupeKey: `briefing:${id}:${what}` },
    now,
  );
}

export interface NewEmsBriefing {
  organizerId: string;
  organizerName: string;
  departments: readonly EmsDepartment[];
  startsAt: Date;
  location: string;
  note: string;
  withReport: boolean;
  /** Средний состав HAD — для нескольких отделов: сначала согласование. */
  needsApproval: boolean;
  /** Кому согласовывать (старший состав HAD и руководство). */
  approvers: readonly string[];
  /** Объявление сразу (без согласования); null — канал не задан. */
  announce: BriefingPost | null;
  startsText: string;
}

/** Создать брифинг: объявить сразу или отправить на согласование. */
export async function createEmsBriefing(
  db: Db,
  input: NewEmsBriefing,
  now = new Date(),
): Promise<EmsBriefingRow> {
  return db.transaction(async (tx) => {
    const [res] = await tx.insert(emsBriefings).values({
      organizerId: input.organizerId,
      organizerName: input.organizerName.slice(0, 100),
      departments: input.departments.join(","),
      startsAt: input.startsAt,
      location: input.location,
      note: input.note,
      withReport: input.withReport,
      status: input.needsApproval ? "approval" : "scheduled",
      media: JSON.stringify({ tablet: [], formation: [] }),
      createdAt: now,
      updatedAt: now,
    });
    const id = Number(res.insertId);
    const summary = `Брифинг №${id} — ${input.departments.join(", ")}, ${input.startsText}`;
    await recordEmsAction(
      tx,
      {
        actorId: input.organizerId,
        kind: "briefing",
        objectKey: briefingActionKey(id),
        result: input.needsApproval ? "pending" : "created",
        subjectId: null,
        department: input.departments.length === 1 ? input.departments[0]! : "HAD",
        summary,
        link: briefingLink(id),
      },
      now,
    );
    if (input.needsApproval)
      await notify(
        tx,
        {
          recipients: input.approvers.filter((x) => x !== input.organizerId),
          category: "discipline",
          group: "rv_work",
          title: `Брифинг на согласование: ${input.departments.join(", ")}, ${input.startsText}`,
          body: `Проводит ${input.organizerName}. Согласуйте до начала брифинга.`,
          link: briefingLink(id),
          dedupeKey: `briefing:${id}:approval`,
        },
        now,
      );
    else await post(tx, id, "announce", input.announce, now);
    return (await getEmsBriefing(tx, id))!;
  });
}

/** Согласовать или отклонить брифинг до его начала. Согласован — объявление в канал. */
export async function decideEmsBriefing(
  db: Db,
  input: {
    id: number;
    actorId: string;
    approve: boolean;
    comment: string | null;
    announce: BriefingPost | null;
  },
  now = new Date(),
): Promise<EmsBriefingRow | "status"> {
  return db.transaction(async (tx) => {
    const [b] = await tx.select().from(emsBriefings).where(eq(emsBriefings.id, input.id)).for("update");
    if (!b || b.status !== "approval" || now.getTime() >= b.startsAt.getTime()) return "status";
    await tx
      .update(emsBriefings)
      .set({
        status: input.approve ? "scheduled" : "rejected",
        decidedBy: input.actorId,
        decidedAt: now,
        decisionComment: input.comment,
        updatedAt: now,
      })
      .where(eq(emsBriefings.id, b.id));
    await settleNotifications(tx, { keys: [`briefing:${b.id}:approval`] }, now);
    await notify(
      tx,
      {
        recipients: [b.organizerId],
        category: "discipline",
        group: "mine_work",
        tone: input.approve ? "good" : "bad",
        title: `Брифинг №${b.id}: ${input.approve ? "согласован" : "не согласован"}`,
        body: input.comment
          ? `Комментарий: ${input.comment}`
          : input.approve
            ? "Объявление ушло в канал."
            : "",
        link: briefingLink(b.id),
        dedupeKey: `briefing:${b.id}:decided`,
      },
      now,
    );
    if (input.approve) await post(tx, b.id, "announce", input.announce, now);
    return (await getEmsBriefing(tx, b.id))!;
  });
}

/** Отменить брифинг до завершения; объявленный — сообщение об отмене в тот же канал. */
export async function cancelEmsBriefing(
  db: Db,
  input: { id: number; actorId: string; notice: BriefingPost | null },
  now = new Date(),
): Promise<EmsBriefingRow | "status"> {
  return db.transaction(async (tx) => {
    const [b] = await tx.select().from(emsBriefings).where(eq(emsBriefings.id, input.id)).for("update");
    if (!b || (b.status !== "approval" && b.status !== "scheduled")) return "status";
    await tx
      .update(emsBriefings)
      .set({ status: "cancelled", decidedBy: input.actorId, decidedAt: now, updatedAt: now })
      .where(eq(emsBriefings.id, b.id));
    await settleNotifications(tx, { keys: [`briefing:${b.id}:approval`] }, now);
    if (b.status === "scheduled") await post(tx, b.id, "cancel", input.notice, now);
    if (b.organizerId !== input.actorId)
      await notify(
        tx,
        {
          recipients: [b.organizerId],
          category: "discipline",
          group: "mine_work",
          tone: "bad",
          title: `Брифинг №${b.id} отменён`,
          body: "",
          link: briefingLink(b.id),
          dedupeKey: `briefing:${b.id}:cancel`,
        },
        now,
      );
    return (await getEmsBriefing(tx, b.id))!;
  });
}

/** Скриншоты во время брифинга: планшет и строй (JSON `{tablet, formation}`). */
export async function saveEmsBriefingMedia(
  db: Db,
  input: { id: number; media: { tablet: string[]; formation: string[] } },
  now = new Date(),
): Promise<EmsBriefingRow | "status"> {
  return db.transaction(async (tx) => {
    const [b] = await tx.select().from(emsBriefings).where(eq(emsBriefings.id, input.id)).for("update");
    if (!b || b.status !== "scheduled") return "status";
    await tx
      .update(emsBriefings)
      .set({ media: JSON.stringify(input.media), updatedAt: now })
      .where(eq(emsBriefings.id, b.id));
    return (await getEmsBriefing(tx, b.id))!;
  });
}

export interface BriefingReporter {
  id: string;
  name: string;
  staticId: string | null;
  department: string;
}

export interface FinishEmsBriefing {
  id: number;
  actorId: string;
  present: readonly string[];
  online: readonly string[];
  absent: readonly string[];
  media: { tablet: string[]; formation: string[] };
  /** С отчётом: с кого (кто был на брифинге), период и срок. */
  report: {
    reporters: readonly BriefingReporter[];
    periodFrom: Date;
    periodTo: Date;
    dueAt: Date;
    text: string;
  } | null;
  /** Проекты за неявку: по одному на не пришедшего, от имени проводящего. */
  punishments: readonly Omit<NewEmsPunishment, "briefingId">[];
  /** Кому одобрять проекты: старший состав HAD и руководство. */
  approvers: readonly string[];
}

/**
 * Завершить брифинг: отметить, кто был и кто в онлайне; с отчётом — запросы тем, кто был (период — с
 * завершения, срок — 30 минут после его конца);
 * не пришедшим — проекты взысканий. Возвращает брифинг и номера проектов.
 */
export async function finishEmsBriefing(
  db: Db,
  input: FinishEmsBriefing,
  now = new Date(),
): Promise<{ briefing: EmsBriefingRow; punishments: number[] } | "status"> {
  return db.transaction(async (tx) => {
    const [b] = await tx.select().from(emsBriefings).where(eq(emsBriefings.id, input.id)).for("update");
    if (!b || b.status !== "scheduled" || now.getTime() < b.startsAt.getTime()) return "status";
    const { report } = input;
    await tx
      .update(emsBriefings)
      .set({
        status: "ended",
        endedAt: now,
        endedBy: input.actorId,
        present: input.present.join(" "),
        online: input.online.join(" "),
        absent: input.absent.join(" "),
        media: JSON.stringify(input.media),
        periodFrom: report?.periodFrom ?? null,
        periodTo: report?.periodTo ?? null,
        dueAt: report?.dueAt ?? null,
        updatedAt: now,
      })
      .where(eq(emsBriefings.id, b.id));
    await settleNotifications(tx, { keys: [`briefing:${b.id}:overrun`] }, now);

    if (report && report.reporters.length) {
      await tx.insert(emsWorkRequests).values(
        report.reporters.map((p) => ({
          briefingId: b.id,
          subjectId: p.id,
          subjectName: p.name.slice(0, 100),
          staticId: p.staticId,
          department: p.department,
          initiatorId: b.organizerId,
          initiatorName: b.organizerName,
          periodFrom: report.periodFrom,
          periodTo: report.periodTo,
          note: `Брифинг №${b.id}${b.note ? `. ${b.note}` : ""}`.slice(0, 1000),
          dueAt: report.dueAt,
          status: "open",
          createdAt: now,
          updatedAt: now,
        })),
      );
      const requests = await tx
        .select({ id: emsWorkRequests.id, subjectId: emsWorkRequests.subjectId })
        .from(emsWorkRequests)
        .where(and(eq(emsWorkRequests.briefingId, b.id), isNull(emsWorkRequests.reportId)));
      for (const r of requests)
        await notify(
          tx,
          {
            recipients: [r.subjectId],
            category: "discipline",
            group: "mine_work",
            title: `Отчёт после брифинга №${b.id}`,
            body: `Отчёт о работе за ${report.text} сдайте в течение 30 минут после конца периода — позже он не принимается.`,
            link: MY_WORK,
            dedupeKey: `work-request:${r.id}:new`,
          },
          now,
        );
    }

    const ids: number[] = [];
    for (const p of input.punishments) {
      const row = await createEmsPunishment(tx, { ...p, briefingId: b.id }, now);
      if (row) ids.push(row.id);
    }
    if (ids.length)
      await notify(
        tx,
        {
          recipients: [...input.approvers],
          category: "discipline",
          group: "rv_discipline",
          title: `Неявка на брифинг №${b.id}: проектов взысканий — ${ids.length}`,
          body: "Были в онлайне, но не пришли на брифинг. Проверьте доказательства и одобрите или отклоните.",
          link: `/ems/work/discipline?tab=pending`,
          dedupeKey: `briefing:${b.id}:absent`,
        },
        now,
      );
    await recordEmsAction(
      tx,
      {
        actorId: input.actorId,
        kind: "briefing",
        objectKey: `${briefingActionKey(b.id)}:end`,
        result: "ended",
        subjectId: null,
        department: "HAD",
        summary: `Брифинг №${b.id} завершён: на брифинге ${input.present.length}, не пришли ${input.absent.length}`,
        link: briefingLink(b.id),
      },
      now,
    );
    return { briefing: (await getEmsBriefing(tx, b.id))!, punishments: ids };
  });
}

/** Руководство EMS (CD, DCD, ACD) на сервере. */
export async function listEmsLeadershipIds(db: Db): Promise<string[]> {
  const [members, map] = await Promise.all([listEmsMembersWithRoles(db), listEmsRoleMap(db)]);
  return members
    .filter((m) =>
      isLeadership(resolveEmsActor({ discordId: m.discordId, roleIds: m.roleIds, mappings: map })),
    )
    .map((m) => m.discordId);
}

/** Брифинг идёт дольше 40 минут — уведомить руководство, один раз (бот EMS). */
export async function flagOverrunBriefings(db: Db, now = new Date()): Promise<number> {
  const rows = await db
    .select()
    .from(emsBriefings)
    .where(
      and(
        eq(emsBriefings.status, "scheduled"),
        isNull(emsBriefings.overrunAt),
        lt(emsBriefings.startsAt, now),
      ),
    )
    .limit(50);
  const late = rows.filter((b) => isBriefingOverrun(b, now));
  if (!late.length) return 0;
  const leaders = await listEmsLeadershipIds(db);
  let flagged = 0;
  for (const b of late) {
    const [res] = await db
      .update(emsBriefings)
      .set({ overrunAt: now, updatedAt: now })
      .where(
        and(eq(emsBriefings.id, b.id), eq(emsBriefings.status, "scheduled"), isNull(emsBriefings.overrunAt)),
      );
    if (!res.affectedRows) continue;
    await notify(
      db,
      {
        recipients: [...leaders],
        category: "discipline",
        group: "system",
        tone: "bad",
        title: `Брифинг №${b.id} идёт дольше 40 минут`,
        body: `Проводит ${b.organizerName}, отделы: ${b.departments.replace(/,/g, ", ")}.`,
        link: briefingLink(b.id),
        dedupeKey: `briefing:${b.id}:overrun`,
      },
      now,
    );
    flagged++;
  }
  return flagged;
}
