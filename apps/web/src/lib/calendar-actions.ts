"use server";

import {
  CALENDAR_REMINDERS,
  checkCalendarDecision,
  checkCalendarEvent,
  emsCan,
  isCalendarReminder,
} from "@shelby/core/site";
import {
  cancelCalendarEvent,
  createCalendarEvent,
  decideCalendarEvent,
  getCalendarEvent,
  setCalendarReminders,
  setCalendarRsvp,
  updateCalendarEvent,
  writeEmsAudit,
} from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { calendarAccess, calendarReviewers, canCreateEvents, scopeLabel, viewerName } from "./calendar";
import { getDb } from "./db";
import { getGrants } from "./rights";
import { getViewer } from "./viewer";

export type CalendarActionResult =
  { ok: true; message: string; id?: number } | { ok: false; message: string };

const fail = (message: string) => ({ ok: false as const, message });
const refresh = (id?: number) => {
  revalidatePath("/calendar");
  if (id) revalidatePath(`/calendar/${id}`);
};

/** Техадминистратор тронул чужое личное событие (№77): в журнал — без названия, его читает руководство. */
const auditPersonal = (
  me: string,
  e: { id: number; authorId: string; authorName: string },
  what: "изменено" | "отменено",
) =>
  writeEmsAudit(getDb(), {
    actorId: me,
    action: what === "изменено" ? "calendar.update" : "calendar.cancel",
    objectType: "calendar_event",
    objectId: String(e.id),
    summary: `Личное событие №${e.id} (${e.authorName}) ${what} техадминистратором`,
  });

/**
 * Создать (id null) или изменить событие. Личное — сразу; служебное — сразу, если можно публиковать в
 * этой видимости, иначе уходит на согласование. Чужое событие правит только тот, кто может его
 * публиковать; сделать чужое личным нельзя.
 */
export async function saveCalendarEvent(id: number | null, raw: unknown): Promise<CalendarActionResult> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  if (!me || !viewer.access.signedIn) return fail("Войдите на сайт.");
  if (!canCreateEvents(viewer)) return fail("События создают сотрудники EMS.");
  const draft = checkCalendarEvent(raw);
  if (typeof draft === "string") return fail(draft);
  const db = getDb();
  const existing = id === null ? null : await getCalendarEvent(db, id);
  if (id !== null) {
    if (!existing || !Number.isInteger(id)) return fail("Событие не найдено.");
    if (!(await calendarAccess(viewer, existing)).edit) return fail("Это событие править нельзя.");
  }
  const own = !existing || existing.authorId === me;

  let status: "published" | "pending" = "published";
  if (draft.scope === "personal") {
    if (!own && existing.scope !== "personal") return fail("Чужое событие нельзя сделать личным.");
  } else if (!own && existing.scope === "personal") {
    return fail("Чужое личное событие остаётся личным.");
  } else {
    const a = viewer.actor;
    const grants = await getGrants();
    const r = { object: "events" as const, eventScope: draft.scope, department: draft.department };
    const publish = !!a && emsCan(a, { ...r, permission: "publish" }, grants).allowed;
    const propose = !!a && emsCan(a, { ...r, permission: "create" }, grants).allowed;
    if (!publish && (!own || !propose))
      return fail(
        draft.scope === "open"
          ? "Открытые события публикует руководство."
          : "Такое событие вам нельзя ни опубликовать, ни предложить.",
      );
    status = publish ? "published" : "pending";
  }
  const authorId = existing?.authorId ?? me;
  const reviewers =
    status === "pending"
      ? await calendarReviewers({ scope: draft.scope, department: draft.department ?? "", authorId })
      : [];
  const row = existing
    ? await updateCalendarEvent(db, { id: existing.id, draft, status, reviewers })
    : await createCalendarEvent(db, {
        draft,
        status,
        authorId: me,
        authorName: await viewerName(viewer),
        reviewers,
      });
  if (row === "missing") return fail("Событие уже отменено.");
  if (row.scope === "personal") {
    if (!own) await auditPersonal(me, row, "изменено");
  } else
    await writeEmsAudit(db, {
      actorId: me,
      action: existing ? "calendar.update" : "calendar.create",
      objectType: "calendar_event",
      objectId: String(row.id),
      newValue: { title: row.title, scope: row.scope, department: row.department, status: row.status },
      summary: `${existing ? "Событие изменено" : "Событие создано"}: ${row.title} (${scopeLabel(row)})`,
    });
  refresh(row.id);
  return {
    ok: true,
    id: row.id,
    message:
      status === "pending"
        ? reviewers.length
          ? "Отправлено на согласование HighStaff отдела или руководству."
          : "Отправлено на согласование. Согласующих сейчас нет на сервере — событие подождёт."
        : existing
          ? "Сохранено."
          : "Событие добавлено.",
  };
}

/** Согласовать или отклонить предложенное событие (отказ — с причиной). */
export async function decideCalendar(id: number, raw: unknown): Promise<CalendarActionResult> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  if (!me || !Number.isInteger(id)) return fail("Обновите страницу.");
  const db = getDb();
  const e = await getCalendarEvent(db, id);
  if (!e) return fail("Событие не найдено.");
  if (!(await calendarAccess(viewer, e)).decide) return fail("Согласовать это событие вам нельзя.");
  const d = checkCalendarDecision(raw);
  if (typeof d === "string") return fail(d);
  const row = await decideCalendarEvent(db, { id, ...d, actorId: me });
  if (row === "missing") return fail("Событие уже рассмотрено.");
  await writeEmsAudit(db, {
    actorId: me,
    action: d.approve ? "calendar.approve" : "calendar.reject",
    objectType: "calendar_event",
    objectId: String(id),
    newValue: { comment: d.comment },
    summary: `${d.approve ? "Событие согласовано" : "Событие не согласовано"}: ${e.title}`,
  });
  refresh(id);
  return { ok: true, message: d.approve ? "Событие опубликовано." : "Отклонено, автор получит причину." };
}

export async function cancelCalendar(id: number): Promise<CalendarActionResult> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  if (!me || !Number.isInteger(id)) return fail("Обновите страницу.");
  const db = getDb();
  const e = await getCalendarEvent(db, id);
  if (!e) return fail("Событие не найдено.");
  if (!(await calendarAccess(viewer, e)).cancel) return fail("Отменить это событие вам нельзя.");
  const row = await cancelCalendarEvent(db, { id, actorId: me });
  if (row === "missing") return fail("Событие уже отменено.");
  if (e.scope === "personal") {
    if (e.authorId !== me) await auditPersonal(me, e, "отменено");
  } else
    await writeEmsAudit(db, {
      actorId: me,
      action: "calendar.cancel",
      objectType: "calendar_event",
      objectId: String(id),
      summary: `Событие отменено: ${e.title} (${scopeLabel(e)})`,
    });
  refresh(id);
  return { ok: true, message: "Событие отменено." };
}

export async function rsvpCalendar(id: number, going: boolean): Promise<CalendarActionResult> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  if (!me || !Number.isInteger(id)) return fail("Войдите на сайт.");
  const db = getDb();
  const e = await getCalendarEvent(db, id);
  if (!e) return fail("Событие не найдено.");
  const access = await calendarAccess(viewer, e);
  if (!access.rsvp) return fail("Отметиться на это событие нельзя.");
  await setCalendarRsvp(db, {
    eventId: id,
    userId: me,
    userName: await viewerName(viewer),
    going,
    author: access.own,
  });
  refresh(id);
  return { ok: true, message: going ? "Вы идёте." : "Отметка снята." };
}

export async function remindCalendar(id: number, minutes: unknown): Promise<CalendarActionResult> {
  const viewer = await getViewer();
  const me = viewer.discordId;
  if (!me || !Number.isInteger(id)) return fail("Войдите на сайт.");
  if (!Array.isArray(minutes) || !minutes.every(isCalendarReminder))
    return fail("Выберите время напоминания.");
  const db = getDb();
  const e = await getCalendarEvent(db, id);
  if (!e) return fail("Событие не найдено.");
  if (!(await calendarAccess(viewer, e)).remind)
    return fail("Напоминание — на своё событие или то, куда вы идёте.");
  const list = CALENDAR_REMINDERS.filter((m) => minutes.includes(m));
  await setCalendarReminders(db, { eventId: id, userId: me, minutes: list });
  refresh(id);
  return { ok: true, message: list.length ? "Напоминания сохранены." : "Напоминания сняты." };
}
