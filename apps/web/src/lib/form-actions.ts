"use server";

import { randomBytes } from "node:crypto";
import {
  answerMediaKeys,
  checkAnswers,
  DECISION_COMMENT_MAX,
  DECISION_COMMENT_REQUIRED,
  FORM_MEDIA,
  type FormAnswers,
  type FormMediaKind,
  type NotificationCategory,
  nextStatus,
  SUBMISSION_STATUS_TITLE,
  type SubmissionStatus,
  submissionEmbed,
} from "@shelby/core/site";
import {
  changeEmsSubmission,
  countRecentEmsMedia,
  createEmsSubmission,
  type EmsFormRow,
  foreignEmsMedia,
  getEmsForm,
  getEmsFormVersion,
  getEmsSubmission,
  getEmsSubmissionByToken,
  registerEmsMedia,
  saveEmsFillDraft,
  writeEmsAudit,
} from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { getDb } from "./db";
import {
  authorIdentity,
  canSubmit,
  schemaOf,
  submissionAccess,
  submissionLink,
  submissionSchema,
} from "./forms";
import { getStorage } from "./media";
import { getViewer } from "./viewer";

/** Сколько файлов человек может загрузить за сутки: защита бакета, не норма формы. */
const DAILY_UPLOADS = 2000;

async function publishedForm(formId: number) {
  const form = await getEmsForm(getDb(), formId);
  if (!form?.publishedVersion) return null;
  const version = await getEmsFormVersion(getDb(), form.id, form.publishedVersion);
  return version ? { form, version, schema: schemaOf(version.schema) } : null;
}

/** Прошлая попытка для новой связанной заявки: своя, отклонённая, той же формы. */
async function parentFor(
  parentId: number | null,
  form: EmsFormRow,
  authorId: string,
): Promise<number | null> {
  if (!parentId) return null;
  const parent = await getEmsSubmission(getDb(), parentId);
  return parent && parent.authorId === authorId && parent.formId === form.id && parent.status === "rejected"
    ? parent.id
    : null;
}

// ---------------- Заполнение ----------------

export type DraftResult = { ok: true; savedAt: string } | { ok: false; message: string };

/** Автосохранение черновика (§8.1 п. 4): сохраняет то, что можно, без проверки обязательности. */
export async function saveFillDraft(
  formId: number,
  raw: unknown,
  parentId: number | null,
): Promise<DraftResult> {
  const viewer = await getViewer();
  const found = await publishedForm(formId);
  if (!found || !viewer.discordId) return { ok: false, message: "Форма недоступна." };
  const allowed = await canSubmit(viewer, found.form);
  if (!allowed.ok) return { ok: false, message: allowed.reason };
  const { answers } = checkAnswers(found.schema, raw, false);
  const parent = await parentFor(parentId, found.form, viewer.discordId);
  await saveEmsFillDraft(getDb(), formId, viewer.discordId, answers, parent);
  return { ok: true, savedAt: new Date().toISOString() };
}

export type UploadTicket =
  { ok: true; key: string; url: string; contentType: string } | { ok: false; message: string };

/**
 * Ссылка на загрузку файла в бакет (§8.1 п. 3): проверяются форма, вопрос, тип и размер. Браузер грузит
 * файл прямо в бакет; в заявку файл попадёт, только если его загрузил этот же человек (ems_media).
 */
export async function requestUpload(
  formId: number,
  questionId: string,
  file: { type: string; size: number },
): Promise<UploadTicket> {
  const viewer = await getViewer();
  const found = await publishedForm(formId);
  if (!found || !viewer.discordId) return { ok: false, message: "Форма недоступна." };
  const allowed = await canSubmit(viewer, found.form);
  if (!allowed.ok) return { ok: false, message: allowed.reason };
  const q = found.schema.questions.find((x) => x.id === questionId);
  if (!q || (q.type !== "photo" && q.type !== "video"))
    return { ok: false, message: "В этом вопросе нет файлов." };
  const kind: FormMediaKind = q.type;
  const rules = FORM_MEDIA[kind];
  const ext = rules.types[file.type];
  if (!ext) return { ok: false, message: `Формат не подходит: ${rules.label}.` };
  if (!Number.isInteger(file.size) || file.size <= 0 || file.size > rules.maxBytes)
    return { ok: false, message: `Файл слишком большой: ${rules.label}.` };
  const storage = getStorage();
  if (!storage) return { ok: false, message: "Хранилище файлов не настроено (S3_* в apps/web/.env)." };
  if ((await countRecentEmsMedia(getDb(), viewer.discordId)) >= DAILY_UPLOADS)
    return {
      ok: false,
      message: "Слишком много файлов за сутки. Попробуйте завтра или напишите в поддержку.",
    };

  const key = `forms/${randomBytes(12).toString("hex")}.${ext}`;
  await registerEmsMedia(getDb(), { key, ownerId: viewer.discordId, kind, mime: file.type, size: file.size });
  return { ok: true, key, url: await storage.uploadUrl(key, file.type, file.size), contentType: file.type };
}

export type SubmitResult =
  { ok: true; token: string } | { ok: false; message: string; errors?: Record<string, string> };

/**
 * Отправить форму (§8.1 п. 5): строгая проверка по опубликованной версии, файлы только свои, повторное
 * нажатие с тем же ключом вернёт ту же заявку. Копия — в канал формы через очередь.
 */
export async function submitForm(
  formId: number,
  raw: unknown,
  submitKey: string,
  parentId: number | null,
): Promise<SubmitResult> {
  const viewer = await getViewer();
  const found = await publishedForm(formId);
  if (!found || !viewer.discordId) return { ok: false, message: "Форма недоступна." };
  const allowed = await canSubmit(viewer, found.form);
  if (!allowed.ok) return { ok: false, message: allowed.reason };
  if (!/^[\w-]{16,64}$/.test(submitKey))
    return { ok: false, message: "Обновите страницу и отправьте снова." };

  const { answers, errors } = checkAnswers(found.schema, raw, true);
  if (Object.keys(errors).length) return { ok: false, message: "Проверьте ответы.", errors };
  const keys = answerMediaKeys(answers);
  const foreign = await foreignEmsMedia(getDb(), viewer.discordId, keys);
  if (foreign.length) return { ok: false, message: "Часть файлов не найдена: загрузите их заново." };

  const { form, version, schema } = found;
  const identity = authorIdentity(viewer);
  const result = await createEmsSubmission(getDb(), {
    formId: form.id,
    formVersion: version.version,
    authorId: viewer.discordId,
    authorName: identity.name,
    staticId: identity.staticId,
    answers,
    mediaKeys: keys,
    submitKey,
    parentId: await parentFor(parentId, form, viewer.discordId),
    rankFrom: allowed.rank?.from ?? null,
    rankTo: allowed.rank?.to ?? null,
    channelId: form.channelId,
    embed: (number, token) =>
      submissionEmbed({
        formTitle: version.title,
        number,
        link: submissionLink(token),
        anonymous: form.anonymous,
        author: { ...identity, discordId: viewer.discordId! },
        rank: allowed.rank ?? null,
        schema,
        answers,
      }),
  });
  revalidatePath("/ems/me/applications");
  return { ok: true, token: result.token };
}

// ---------------- Действия с заявкой ----------------

export type SubmissionCommand =
  | { action: "take" | "withdraw" }
  | { action: "approve" | "reject" | "return"; comment: string }
  | { action: "override"; to: "approved" | "rejected"; comment: string }
  | { action: "edit" | "resubmit"; answers: unknown };

export type CommandResult =
  { ok: true; message: string } | { ok: false; message: string; errors?: Record<string, string> };

/** Раздел уведомлений А5 по тому, чем форма является для прав. */
function categoryOf(form: EmsFormRow): NotificationCategory {
  if (form.rightsObject === "absences") return "absences";
  if (form.rightsObject === "punishments") return "discipline";
  if (form.rightsObject === "reports" && form.reportKind === "promotion") return "promotions";
  return "applications";
}

const DONE: Record<SubmissionCommand["action"], string> = {
  take: "Заявка взята на рассмотрение.",
  withdraw: "Заявление отозвано.",
  approve: "Одобрено.",
  reject: "Отклонено.",
  return: "Возвращено на доработку.",
  override: "Решение изменено.",
  edit: "Изменения сохранены.",
  resubmit: "Доработано и возвращено проверяющему.",
};

/** Любое действие с заявкой со страницы /r/<token>: права — submissionAccess, статус — атомарно. */
export async function submissionCommand(token: string, cmd: SubmissionCommand): Promise<CommandResult> {
  const viewer = await getViewer();
  if (!viewer.discordId) return { ok: false, message: "Войдите через Discord." };
  const db = getDb();
  const s = await getEmsSubmissionByToken(db, token);
  const form = s ? await getEmsForm(db, s.formId) : null;
  if (!s || !form) return { ok: false, message: "Заявка не найдена." };
  const access = await submissionAccess(viewer, form, s);
  const from = s.status as SubmissionStatus;
  const { title, schema } = await submissionSchema(s);
  const link = submissionLink(s.token);
  const me = viewer.discordId;
  const denied = { ok: false as const, message: "Это действие вам недоступно или статус уже изменился." };

  const decisionNotice = (to: SubmissionStatus, comment: string | null) => ({
    recipients: [s.authorId],
    category: categoryOf(form),
    title: `${title} №${s.id}: ${SUBMISSION_STATUS_TITLE[to].toLowerCase()}`,
    body: comment ? `Комментарий: ${comment}` : "",
    link,
    dedupeKey: `submission:${s.id}:${to}:${Date.now()}`,
  });

  let ok = false;
  switch (cmd.action) {
    case "take": {
      if (!access.take) return denied;
      ok = await changeEmsSubmission(db, { id: s.id, actorId: me, action: "take", from, to: "taken" });
      if (!ok) return { ok: false, message: "Заявку уже взял другой проверяющий." };
      break;
    }
    case "withdraw": {
      if (!access.withdraw) return denied;
      ok = await changeEmsSubmission(db, {
        id: s.id,
        actorId: me,
        action: "withdraw",
        from,
        to: "withdrawn",
        authorId: me,
      });
      if (!ok) return { ok: false, message: "Заявку уже взяли на рассмотрение: отозвать нельзя." };
      break;
    }
    case "approve":
    case "reject":
    case "return": {
      if (!access[cmd.action]) return denied;
      const comment = cmd.comment.trim().slice(0, DECISION_COMMENT_MAX);
      if (DECISION_COMMENT_REQUIRED[cmd.action] && !comment)
        return { ok: false, message: "Напишите комментарий: без него отклонить или вернуть нельзя." };
      const to = nextStatus(from, cmd.action)!;
      ok = await changeEmsSubmission(db, {
        id: s.id,
        actorId: me,
        action: cmd.action,
        from,
        to,
        reviewerId: me,
        comment: comment || null,
        notify: decisionNotice(to, comment || null),
      });
      break;
    }
    case "override": {
      if (!access.override) return denied;
      const comment = cmd.comment.trim().slice(0, DECISION_COMMENT_MAX);
      if (!comment) return { ok: false, message: "Напишите, почему решение меняется." };
      const to = nextStatus(from, "override", cmd.to);
      if (!to) return { ok: false, message: "Новое решение совпадает с прежним." };
      ok = await changeEmsSubmission(db, {
        id: s.id,
        actorId: me,
        action: "override",
        from,
        to,
        comment,
        notify: decisionNotice(to, comment),
      });
      if (ok)
        await writeEmsAudit(db, {
          actorId: me,
          action: "submission.override",
          objectType: "submission",
          objectId: String(s.id),
          oldValue: { status: from, reviewerId: s.reviewerId, comment: s.decisionComment },
          newValue: { status: to, comment },
          summary: `${title} №${s.id}: решение изменено на «${SUBMISSION_STATUS_TITLE[to]}»`,
        });
      break;
    }
    case "edit":
    case "resubmit": {
      if (!access[cmd.action]) return denied;
      const { answers, errors } = checkAnswers(schema, cmd.answers, true);
      if (Object.keys(errors).length) return { ok: false, message: "Проверьте ответы.", errors };
      const keys = answerMediaKeys(answers);
      if ((await foreignEmsMedia(db, me, keys, s.id)).length)
        return { ok: false, message: "Часть файлов не найдена: загрузите их заново." };
      const to = nextStatus(from, cmd.action)!;
      ok = await changeEmsSubmission(db, {
        id: s.id,
        actorId: me,
        action: cmd.action,
        from,
        to,
        authorId: me,
        answers: answers satisfies FormAnswers,
        mediaKeys: keys,
        notify:
          cmd.action === "resubmit" && s.reviewerId
            ? {
                recipients: [s.reviewerId],
                category: categoryOf(form),
                title: `${title} №${s.id}: доработано`,
                body: "Автор доработал заявку и вернул её вам.",
                link,
                dedupeKey: `submission:${s.id}:resubmit:${Date.now()}`,
              }
            : undefined,
      });
      if (!ok) return { ok: false, message: "Заявку уже взяли на рассмотрение: изменить нельзя." };
      break;
    }
  }
  if (!ok) return denied;
  revalidatePath(link);
  revalidatePath("/ems/me/applications");
  return { ok: true, message: DONE[cmd.action] };
}
