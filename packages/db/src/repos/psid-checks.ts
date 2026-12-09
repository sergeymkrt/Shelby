/**
 * Недельный график проверок PSID (Г4, Q10; этап 10, часть 2).
 *
 * Проверка в графике (ems_psid_slots) повторяется каждую неделю. Изменение дня, времени, фракции или
 * ответственного закрывает старую запись (deleted_at) и заводит новую: прошедшие разы остаются за старой
 * и их результат по-прежнему можно отметить. Раз проверки существует, если created_at ≤ раз < deleted_at.
 * Результат — ems_psid_checks, один на раз; служебное действие ответственного (ems_actions).
 * Ответственному — уведомления; в канал PSID (настройка) — посты через очередь бота EMS.
 */
import {
  minuteText,
  mskWeekStart,
  nextSlotAt,
  type OutboxMessage,
  PSID_LIMITS,
  PSID_RULES_SCOPE,
  type PsidRules,
  type PsidSlotDraft,
  parsePsidRules,
  psidCheckActionKey,
  slotAt,
  slotText,
  WEEK_MS,
  WEEKDAY_FULL,
} from "@shelby/core/site";
import { and, asc, desc, eq, gt, gte, isNull, lte, or } from "drizzle-orm";
import type { Db } from "../client";
import { emsPsidChecks, emsPsidSlots } from "../schema";
import { recordEmsAction } from "./actions";
import { listEmsRoleMap } from "./ems";
import { getEmsNorms } from "./norms";
import { enqueueOutbox, notify } from "./site";

export type EmsPsidSlotRow = typeof emsPsidSlots.$inferSelect;
export type EmsPsidCheckRow = typeof emsPsidChecks.$inferSelect;

export const PSID_CHECKS_LINK = "/ems/psid/checks";
const DAY_MS = 24 * 3_600_000;
/** «05.12» по Москве. */
const mskDay = (at: Date) => {
  const d = new Date(at.getTime() + 3 * 3_600_000);
  return `${String(d.getUTCDate()).padStart(2, "0")}.${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};
/** Цвет постов — --primary дизайн-системы Shelby (amber-400). */
const POST_COLOR = 0xe3a857;

export interface PsidParticipant {
  id: string;
  name: string;
}

export const parseParticipants = (json: string): PsidParticipant[] => {
  try {
    const v: unknown = JSON.parse(json);
    return Array.isArray(v)
      ? v.filter(
          (p): p is PsidParticipant =>
            typeof p === "object" && p !== null && typeof p.id === "string" && typeof p.name === "string",
        )
      : [];
  } catch {
    return [];
  }
};

/** Настройки графика (Ж4); не задавали — по умолчанию, версия 0. */
export async function getPsidRules(db: Db): Promise<{ version: number; rules: PsidRules }> {
  const row = await getEmsNorms(db, PSID_RULES_SCOPE);
  return { version: row?.version ?? 0, rules: parsePsidRules(row?.data) };
}

/** Куда постить: канал из настроек и роль отдела PSID (если её надо упоминать); без канала — null. */
async function psidChannel(
  db: Db,
  rules: PsidRules,
): Promise<{ channelId: string; roleId: string | null } | null> {
  if (!rules.channelId) return null;
  if (!rules.mentionRole) return { channelId: rules.channelId, roleId: null };
  const role = (await listEmsRoleMap(db)).find((r) => r.siteRole === "department" && r.department === "PSID");
  return { channelId: rules.channelId, roleId: role?.discordRoleId ?? null };
}

function post(
  ch: { channelId: string; roleId: string | null },
  title: string,
  lines: string[],
): { target: string; message: OutboxMessage } {
  return {
    target: ch.channelId,
    message: {
      ...(ch.roleId ? { content: `<@&${ch.roleId}>`, mentionRoles: [ch.roleId] } : {}),
      embeds: [
        {
          title: title.slice(0, 256),
          description: lines.join("\n").slice(0, 4000),
          url: PSID_CHECKS_LINK,
          color: POST_COLOR,
        },
      ],
    },
  };
}

const slotLine = (s: {
  weekday: number;
  minute: number;
  faction: string;
  responsibleId: string;
  note: string;
}) =>
  `**${WEEKDAY_FULL[s.weekday]}, ${minuteText(s.minute)} МСК** — ${s.faction}, ответственный <@${s.responsibleId}>` +
  (s.note ? `\n${s.note}` : "");

// ---------------- График ----------------

/** Действующие проверки графика по дню и времени. */
export async function listEmsPsidSlots(db: Db): Promise<EmsPsidSlotRow[]> {
  return db
    .select()
    .from(emsPsidSlots)
    .where(isNull(emsPsidSlots.deletedAt))
    .orderBy(asc(emsPsidSlots.weekday), asc(emsPsidSlots.minute), asc(emsPsidSlots.id));
}

export const getEmsPsidSlot = async (db: Db, id: number): Promise<EmsPsidSlotRow | null> =>
  (await db.select().from(emsPsidSlots).where(eq(emsPsidSlots.id, id)))[0] ?? null;

/**
 * Добавить или изменить проверку. Правка дня, времени, фракции или ответственного — новая запись вместо
 * старой; правка только заметки — на месте. Ответственному (и прежнему) — уведомление, в канал — пост.
 */
export async function saveEmsPsidSlot(
  db: Db,
  input: { id?: number; draft: PsidSlotDraft; responsibleName: string; actorId: string },
  now = new Date(),
): Promise<EmsPsidSlotRow | "missing" | "same"> {
  const { rules } = await getPsidRules(db);
  const ch = await psidChannel(db, rules);
  return db.transaction(async (tx) => {
    const d = input.draft;
    let old: EmsPsidSlotRow | null = null;
    if (input.id) {
      [old = null] = await tx.select().from(emsPsidSlots).where(eq(emsPsidSlots.id, input.id)).for("update");
      if (!old || old.deletedAt) return "missing";
    }
    const moved =
      !old ||
      old.weekday !== d.weekday ||
      old.minute !== d.minute ||
      old.faction !== d.faction ||
      old.responsibleId !== d.responsibleId;
    if (old && !moved && old.note === d.note) return "same";
    let id: number;
    if (old && !moved) {
      await tx.update(emsPsidSlots).set({ note: d.note, updatedAt: now }).where(eq(emsPsidSlots.id, old.id));
      id = old.id;
    } else {
      if (old)
        await tx
          .update(emsPsidSlots)
          .set({ deletedAt: now, updatedAt: now })
          .where(eq(emsPsidSlots.id, old.id));
      const [res] = await tx.insert(emsPsidSlots).values({
        weekday: d.weekday,
        minute: d.minute,
        faction: d.faction,
        responsibleId: d.responsibleId,
        responsibleName: input.responsibleName.slice(0, 100),
        note: d.note,
        createdBy: input.actorId,
        createdAt: now,
        updatedAt: now,
      });
      id = res.insertId;
    }
    const row = (await getEmsPsidSlot(tx, id))!;
    const when = `${slotText(row)} МСК, ${row.faction}`;
    const next = nextSlotAt(row, now);
    await notify(
      tx,
      {
        recipients: [row.responsibleId],
        category: "calendar",
        group: "psid",
        title: old ? `Проверка PSID изменена: ${when}` : `Вы ответственный за проверку PSID: ${when}`,
        body: `Каждую неделю, ближайшая — ${mskDay(next)}.${row.note ? `\n${row.note}` : ""}`,
        link: PSID_CHECKS_LINK,
        dedupeKey: `psidslot:${id}:${now.getTime()}`,
      },
      now,
    );
    if (old && old.responsibleId !== row.responsibleId)
      await notify(
        tx,
        {
          recipients: [old.responsibleId],
          category: "calendar",
          group: "psid",
          title: `Вы больше не ответственный за проверку PSID: ${slotText(old)} МСК, ${old.faction}`,
          body: `Теперь проверку ведёт ${row.responsibleName}.`,
          link: PSID_CHECKS_LINK,
          dedupeKey: `psidslot:${old.id}:off:${now.getTime()}`,
        },
        now,
      );
    if (ch) {
      const p = post(ch, old ? "📅 Изменение в графике проверок PSID" : "📅 Новая проверка в графике PSID", [
        ...(old && moved
          ? [`~~${WEEKDAY_FULL[old.weekday]}, ${minuteText(old.minute)} МСК — ${old.faction}~~`]
          : []),
        slotLine(row),
      ]);
      await enqueueOutbox(
        tx,
        { kind: "channel", ...p, dedupeKey: `psidslot:${id}:post:${now.getTime()}` },
        now,
      );
    }
    return row;
  });
}

/** Удалить проверку из графика (прошедшие разы и результаты остаются). */
export async function deleteEmsPsidSlot(
  db: Db,
  input: { id: number; actorId: string },
  now = new Date(),
): Promise<EmsPsidSlotRow | "missing"> {
  const { rules } = await getPsidRules(db);
  const ch = await psidChannel(db, rules);
  return db.transaction(async (tx) => {
    const [old] = await tx.select().from(emsPsidSlots).where(eq(emsPsidSlots.id, input.id)).for("update");
    if (!old || old.deletedAt) return "missing";
    await tx.update(emsPsidSlots).set({ deletedAt: now, updatedAt: now }).where(eq(emsPsidSlots.id, old.id));
    const when = `${slotText(old)} МСК, ${old.faction}`;
    await notify(
      tx,
      {
        recipients: [old.responsibleId],
        category: "calendar",
        group: "psid",
        title: `Проверка PSID убрана из графика: ${when}`,
        body: "Больше её вести не нужно.",
        link: PSID_CHECKS_LINK,
        dedupeKey: `psidslot:${old.id}:del`,
      },
      now,
    );
    if (ch) {
      const p = post(ch, "📅 Проверка убрана из графика PSID", [
        `~~${WEEKDAY_FULL[old.weekday]}, ${minuteText(old.minute)} МСК — ${old.faction}~~`,
      ]);
      await enqueueOutbox(tx, { kind: "channel", ...p, dedupeKey: `psidslot:${old.id}:post:del` }, now);
    }
    return { ...old, deletedAt: now };
  });
}

// ---------------- Разы и результаты ----------------

export interface PsidOccurrence {
  slot: EmsPsidSlotRow;
  at: Date;
}

/** Существовал ли раз: проверка уже была в графике и ещё не убрана. */
export const occurrenceValid = (slot: EmsPsidSlotRow, at: Date) =>
  slot.createdAt.getTime() <= at.getTime() && (!slot.deletedAt || at.getTime() < slot.deletedAt.getTime());

/** Разы проверок в промежутке [from, to). Включает убранные позже проверки. */
export async function listPsidOccurrences(db: Db, from: Date, to: Date): Promise<PsidOccurrence[]> {
  const slots = await db
    .select()
    .from(emsPsidSlots)
    .where(
      and(
        lte(emsPsidSlots.createdAt, to),
        or(isNull(emsPsidSlots.deletedAt), gt(emsPsidSlots.deletedAt, from)),
      ),
    );
  const out: PsidOccurrence[] = [];
  for (let w = mskWeekStart(from).getTime(); w < to.getTime(); w += WEEK_MS)
    for (const slot of slots) {
      const at = slotAt(slot, new Date(w));
      if (at >= from && at < to && occurrenceValid(slot, at)) out.push({ slot, at });
    }
  return out.sort((a, b) => a.at.getTime() - b.at.getTime() || a.slot.id - b.slot.id);
}

/** Результаты за промежуток [from, to), новые сверху. */
export async function listEmsPsidChecks(db: Db, from: Date, to: Date): Promise<EmsPsidCheckRow[]> {
  return db
    .select()
    .from(emsPsidChecks)
    .where(and(gte(emsPsidChecks.occursAt, from), lte(emsPsidChecks.occursAt, to)))
    .orderBy(desc(emsPsidChecks.occursAt), desc(emsPsidChecks.id));
}

/** Прошедшие за 14 дней разы без результата: кому что отметить. */
export async function listPendingPsidChecks(db: Db, now = new Date()): Promise<PsidOccurrence[]> {
  const from = new Date(now.getTime() - PSID_LIMITS.resultDays * DAY_MS);
  const [occ, done] = await Promise.all([
    listPsidOccurrences(db, from, new Date(now.getTime() + 1)),
    listEmsPsidChecks(db, from, now),
  ]);
  const seen = new Set(done.map((c) => `${c.slotId}:${c.occursAt.getTime()}`));
  return occ.filter((o) => !seen.has(`${o.slot.id}:${o.at.getTime()}`));
}

/**
 * Отметить результат раза. Проверку раза делает сайт (resultOpen, права); здесь — что раз существовал
 * и что результата ещё нет. Служебное действие — за ответственным.
 */
export async function recordEmsPsidCheck(
  db: Db,
  input: {
    slotId: number;
    at: Date;
    conducted: boolean;
    participants: PsidParticipant[];
    evidence: string;
    comment: string;
    authorId: string;
    authorName: string;
  },
  now = new Date(),
): Promise<EmsPsidCheckRow | "missing" | "exists"> {
  return db.transaction(async (tx) => {
    const [slot] = await tx
      .select()
      .from(emsPsidSlots)
      .where(eq(emsPsidSlots.id, input.slotId))
      .for("update");
    if (!slot || !occurrenceValid(slot, input.at)) return "missing";
    if (slotAt(slot, mskWeekStart(input.at)).getTime() !== input.at.getTime()) return "missing";
    const [res] = await tx
      .insert(emsPsidChecks)
      .ignore()
      .values({
        slotId: slot.id,
        occursAt: input.at,
        faction: slot.faction,
        responsibleId: slot.responsibleId,
        responsibleName: slot.responsibleName,
        conducted: input.conducted,
        participants: JSON.stringify(input.participants.slice(0, PSID_LIMITS.participants)),
        evidence: input.evidence,
        comment: input.comment.slice(0, PSID_LIMITS.comment),
        authorId: input.authorId,
        authorName: input.authorName.slice(0, 100),
        createdAt: now,
      });
    if (!res.affectedRows) return "exists";
    const result = input.conducted ? "conducted" : "not_conducted";
    const title = `Проверка ${slot.faction}, ${slotText(slot)} МСК`;
    await recordEmsAction(
      tx,
      {
        actorId: slot.responsibleId,
        kind: "psid_check",
        objectKey: psidCheckActionKey(slot.id, input.at),
        result,
        department: "PSID",
        summary: `${title} (${mskDay(input.at)}): ${input.conducted ? "проведена" : "не проведена"}`,
        link: PSID_CHECKS_LINK,
      },
      now,
    );
    if (input.authorId !== slot.responsibleId)
      await notify(
        tx,
        {
          recipients: [slot.responsibleId],
          category: "calendar",
          group: "psid",
          title: `${title}: отмечено «${input.conducted ? "Проведена" : "Не проведена"}»`,
          body: `Отметил(а) ${input.authorName}.${input.comment ? `\n${input.comment}` : ""}`,
          link: PSID_CHECKS_LINK,
        },
        now,
      );
    return (await tx.select().from(emsPsidChecks).where(eq(emsPsidChecks.id, res.insertId)))[0]!;
  });
}

/**
 * Напоминание перед проверкой (бот EMS, раз в минуту): ответственному (отключаемое — «Напоминания
 * календаря») и пост в канал PSID. Один раз на раз проверки (dedupe). За сколько минут — настройка.
 */
export async function remindEmsPsidChecks(db: Db, now = new Date()): Promise<number> {
  const { rules } = await getPsidRules(db);
  if (!rules.remindMinutes) return 0;
  const soon = new Date(now.getTime() + rules.remindMinutes * 60_000);
  const due = (await listPsidOccurrences(db, now, soon)).filter((o) => o.at > now);
  if (!due.length) return 0;
  const ch = await psidChannel(db, rules);
  let sent = 0;
  for (const { slot, at } of due) {
    const key = `psid:${slot.id}:${at.getTime()}:remind`;
    const minutes = Math.max(1, Math.round((at.getTime() - now.getTime()) / 60_000));
    const title = `Проверка ${slot.faction} через ${minutes} мин`;
    const reached = await notify(
      db,
      {
        recipients: [slot.responsibleId],
        category: "calendar",
        group: "calendar",
        title,
        body: `${slotText(slot)} МСК — вы ответственный.${slot.note ? `\n${slot.note}` : ""}`,
        link: PSID_CHECKS_LINK,
        dedupeKey: key,
      },
      now,
    );
    const posted = ch
      ? await enqueueOutbox(
          db,
          { kind: "channel", ...post(ch, `⏰ ${title}`, [slotLine(slot)]), dedupeKey: key },
          now,
        )
      : false;
    if (reached || posted) sent++;
  }
  return sent;
}

/** Пост графика в канал PSID и строка проверки — для примера вида в Ж5. */
export { post as psidChannelPost, slotLine as psidSlotLine };
