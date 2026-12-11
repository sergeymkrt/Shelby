"use server";

import {
  canOpen,
  FEEDBACK_KIND_TITLE,
  FEEDBACK_LIMITS,
  FEEDBACK_STATUS_TITLE,
  feedbackReplyError,
  isFeedbackStatus,
  parseFeedback,
} from "@shelby/core/site";
import {
  countRecentFeedback,
  createFeedback,
  foreignEmsMedia,
  getFeedback,
  notify,
  setFeedbackStatus,
  settleNotifications,
  writeEmsAudit,
} from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { getDb } from "./db";
import { readEnv } from "./env";
import { issueMediaUpload, type UploadTicket } from "./uploads";
import { getViewer, type Viewer } from "./viewer";

/** Карточка замечания в админке — она же ключ, по которому гаснут уведомления о закрытом. */
const adminLink = (id: number) => `/admin/feedback#f${id}`;

export type FeedbackResult = { ok: true; id: number } | { ok: false; message: string };

/**
 * Кто может писать замечания: участник сервера EMS или семьи и техадминистратор. Войти на сайт может любой
 * аккаунт Discord — чужим нельзя ни грузить файлы, ни слать техадминистраторам ЛС.
 */
async function feedbackAuthor(): Promise<{ viewer: Viewer; id: string } | string> {
  const viewer = await getViewer();
  if (!viewer.discordId) return "Нужно войти через Discord.";
  const onServer =
    (viewer.member !== null && viewer.member.leftAt === null) ||
    (viewer.familyMember !== null && viewer.familyMember.leftAt === null);
  if (!onServer && !viewer.realAdmin) return "Замечания отправляют участники серверов EMS и семьи.";
  if ((await countRecentFeedback(getDb(), viewer.discordId)) >= FEEDBACK_LIMITS.perDay)
    return `Не больше ${FEEDBACK_LIMITS.perDay} замечаний в сутки. Попробуйте завтра.`;
  return { viewer, id: viewer.discordId };
}

/** Ссылка на загрузку скриншота к замечанию: участник сервера EMS или семьи. */
export async function requestFeedbackUpload(file: { type: string; size: number }): Promise<UploadTicket> {
  const a = await feedbackAuthor();
  if (typeof a === "string") return { ok: false, message: a };
  return issueMediaUpload(a.id, "photo", file);
}

/** Отправить замечание: участник сервера EMS или семьи. Техадминистраторам — уведомление (на сайте и в ЛС). */
export async function submitFeedback(raw: {
  kind: string;
  page: string;
  text: string;
  files: string[];
}): Promise<FeedbackResult> {
  const a = await feedbackAuthor();
  if (typeof a === "string") return { ok: false, message: a };
  const { viewer, id: me } = a;
  const input = parseFeedback(raw);
  if (typeof input === "string") return { ok: false, message: input };
  const db = getDb();
  if ((await foreignEmsMedia(db, me, input.files)).length)
    return { ok: false, message: "Скриншот не загрузился — прикрепите его ещё раз." };
  const authorName = viewer.profile?.nick ?? me;
  const id = await createFeedback(db, { ...input, authorId: me, authorName });
  await notify(db, {
    recipients: [...readEnv().adminIds],
    category: "system",
    group: "rv_feedback",
    title: `${FEEDBACK_KIND_TITLE[input.kind].title} №${id} от ${authorName}`,
    body: `${input.page ? `Страница ${input.page}\n` : ""}${input.text.slice(0, 500)}`,
    link: adminLink(id),
  });
  revalidatePath("/help");
  revalidatePath("/admin/feedback");
  return { ok: true, id };
}

/** Статус и ответ автору: техадминистратор и CD/DCD. Автору — уведомление, если что-то изменилось. */
export async function updateFeedback(form: FormData): Promise<{ ok: boolean; message?: string }> {
  const viewer = await getViewer();
  if (!canOpen(viewer.access, "admin-feedback") || !viewer.discordId)
    return { ok: false, message: "Нет доступа." };
  const id = Number(form.get("id"));
  const status = form.get("status");
  const reply = String(form.get("reply") ?? "")
    .trim()
    .slice(0, FEEDBACK_LIMITS.reply + 1);
  if (!Number.isSafeInteger(id) || !isFeedbackStatus(status))
    return { ok: false, message: "Нет такого статуса." };
  const error = feedbackReplyError(status, reply);
  if (error) return { ok: false, message: error };
  const db = getDb();
  const before = await getFeedback(db, id);
  if (!before) return { ok: false, message: "Замечание не найдено." };
  const newReply = reply || null;
  if (before.status === status && (before.reply ?? null) === newReply) return { ok: true };
  await setFeedbackStatus(db, id, { status, reply: newReply }, viewer.discordId);
  if (status === "done" || status === "wontfix") await settleNotifications(db, { link: adminLink(id) });
  await writeEmsAudit(db, {
    actorId: viewer.discordId,
    action: "feedback.status",
    objectType: "feedback",
    objectId: String(id),
    oldValue: { status: before.status, reply: before.reply },
    newValue: { status, reply: newReply },
    summary: `Замечание №${id}: ${FEEDBACK_STATUS_TITLE[status]}`,
  });
  if (before.authorId !== viewer.discordId)
    await notify(db, {
      recipients: [before.authorId],
      category: "system",
      group: "feedback",
      tone: status === "done" ? "good" : null,
      title: `Ваше замечание №${id}: ${FEEDBACK_STATUS_TITLE[status].toLowerCase()}`,
      body: newReply ?? before.text.slice(0, 200),
      link: `/help#f${id}`,
      // Автор мог уйти с сервера EMS: тогда ответ только на сайте.
      dmMembersOnly: true,
    });
  revalidatePath("/admin/feedback");
  revalidatePath("/help");
  return { ok: true };
}
