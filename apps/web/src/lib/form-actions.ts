"use server";

import {
  answerMediaKeys,
  checkAnswers,
  DECISION_COMMENT_MAX,
  DECISION_COMMENT_REQUIRED,
  type FormAnswers,
  type NotificationCategory,
  nextStatus,
  SUBMISSION_STATUS_TITLE,
  type SubmissionStatus,
  evidenceItems,
  isEvidenceVerdict,
  isNormScope,
  weeklyState,
  promotionNormScope,
  EVIDENCE_REASON_MAX,
  FORM_ARCHIVE,
  isEvidenceBundle,
  parseEvidenceCount,
  SUBMISSION_TAKE_TIMEOUT_MS,
  checkHelper,
  isEmsDepartment,
  POSITION_QUESTION,
  STAFF_FORM_KIND_TITLE,
  staffFormDepartment,
  submissionEmbed,
  tallyEvidence,
} from "@shelby/core/site";
import {
  changeEmsSubmission,
  createEmsSubmission,
  type EmsFormRow,
  foreignEmsMedia,
  getEmsForm,
  getEmsFormVersion,
  getEmsNorms,
  getEmsSubmission,
  getEmsSubmissionByToken,
  getEmsSubmissionRatings,
  rateEmsSubmissionItem,
  deleteEmsFillDraft,
  saveEmsFillDraft,
  writeEmsAudit,
} from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { getDb } from "./db";
import {
  authorIdentity,
  canSubmit,
  openVacancyOptions,
  schemaOf,
  staffKindOf,
  submissionAccess,
  submissionLink,
  submissionSchema,
} from "./forms";
import { seniorStaffOptions } from "./personnel";
import { issueMediaUpload, type UploadTicket } from "./uploads";
import { getViewer } from "./viewer";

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

export type DraftResult = { ok: true; savedAt: string; cleared?: boolean } | { ok: false; message: string };

/** Удалить свой черновик формы («Мои заявления»). */
export async function deleteFillDraft(formId: number): Promise<void> {
  const viewer = await getViewer();
  if (!viewer.discordId || !Number.isInteger(formId)) return;
  await deleteEmsFillDraft(getDb(), formId, viewer.discordId);
  revalidatePath("/ems/me/applications");
}

/** Ответ без единого заполненного значения: пустые строки, массивы и объекты из них. */
const isBlank = (v: unknown): boolean =>
  v == null ||
  v === "" ||
  v === false ||
  (Array.isArray(v) ? v.every(isBlank) : typeof v === "object" && Object.values(v).every(isBlank));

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
  // Всё стёрли — черновик не нужен: иначе в «Моих заявлениях» висит пустая строка.
  if (isBlank(answers)) {
    await deleteEmsFillDraft(getDb(), formId, viewer.discordId);
    return { ok: true, savedAt: new Date().toISOString(), cleared: true };
  }
  const parent = await parentFor(parentId, found.form, viewer.discordId);
  await saveEmsFillDraft(getDb(), formId, viewer.discordId, answers, parent);
  return { ok: true, savedAt: new Date().toISOString() };
}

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
  // Вместо отдельных файлов можно приложить архив: его проверяют целиком.
  const kind = FORM_ARCHIVE.types[file?.type] ? "archive" : q.type;
  return issueMediaUpload(viewer.discordId, kind, file);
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
  extra: { helperId?: string } = {},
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
  // Кадровое заявление: отдел, по которому решается, и помогавший (помощь старшего состава).
  const kind = staffKindOf(form);
  let staff: { department: string | null; subjectId: string | null; subjectName: string | null } = {
    department: null,
    subjectId: null,
    subjectName: null,
  };
  if (kind) {
    const department = staffFormDepartment(kind, answers, viewer.actor!);
    if (department !== null && !isEmsDepartment(department)) return { ok: false, message: department };
    staff = { department, subjectId: null, subjectName: null };
    if (kind === "position" && !(await openVacancyOptions()).includes(String(answers[POSITION_QUESTION])))
      return { ok: false, message: "Эта вакансия уже закрыта: выберите другую." };
    if (kind === "hs_help") {
      const senior = await seniorStaffOptions();
      const bad = checkHelper(extra.helperId, viewer.discordId, new Set(senior.map((p) => p.discordId)));
      if (bad) return { ok: false, message: bad };
      const helper = senior.find((p) => p.discordId === extra.helperId)!;
      staff = { ...staff, subjectId: helper.discordId, subjectName: helper.name };
    }
  }
  const identity = authorIdentity(viewer);
  const helperId = kind === "hs_help" ? staff.subjectId : null;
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
    rankFrom: allowed.rank?.from ?? allowed.staff?.rank ?? null,
    rankTo: allowed.rank?.to ?? null,
    ...staff,
    late:
      form.rightsObject === "reports" &&
      form.reportKind === "weekly" &&
      weeklyState(form.department) !== "open",
    normsVersion:
      form.rightsObject === "reports"
        ? ((
            await getEmsNorms(
              getDb(),
              form.reportKind === "promotion" && isNormScope(form.department)
                ? promotionNormScope(viewer.actor, form.department, allowed.rank?.to ?? null)
                : form.department,
            )
          )?.version ?? null)
        : null,
    // Отчёт о помощи — благодарность: решения не ждёт, засчитывается помогавшему сразу (№69).
    accepted: helperId
      ? (id, token) => ({
          actorId: helperId,
          kind: "hs_help",
          summary: `${STAFF_FORM_KIND_TITLE.hs_help} — ${identity.name ?? "сотрудник"} (отчёт №${id})`,
          link: submissionLink(token),
          department: staff.department ?? "HAD",
          subjectId: viewer.discordId,
        })
      : undefined,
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
  | { action: "take" | "takeover" | "release" | "withdraw" }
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
  takeover: "Бронь перехвачена: заявка теперь у вас.",
  release: "Бронь снята: заявку может взять любой проверяющий.",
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
    group: "mine_forms" as const,
    tone: to === "approved" ? ("good" as const) : to === "rejected" ? ("bad" as const) : null,
    title: `${title} №${s.id}: ${SUBMISSION_STATUS_TITLE[to].toLowerCase()}`,
    body: comment ? `Комментарий: ${comment}` : "",
    link,
    dedupeKey: `submission:${s.id}:${to}:${Date.now()}`,
  });

  // Решение — служебное действие проверяющего (§9.6).
  const log = {
    kind: form.rightsObject === "reports" ? "report_review" : "form_review",
    summary: `${title} №${s.id}${s.authorName ? ` — ${s.authorName}` : ""}`,
    link: form.rightsObject === "reports" ? `/ems/work/reports/${s.id}` : link,
    department: s.department ?? form.department,
    subjectId: s.authorId,
  };
  // Помощь старшего состава, поданная до №69: одобренная засчитывается помогавшему (§9.6).
  const credit =
    staffKindOf(form) === "hs_help" && s.subjectId
      ? {
          actorId: s.subjectId,
          kind: "hs_help",
          summary: `${STAFF_FORM_KIND_TITLE.hs_help} — ${s.authorName ?? "сотрудник"} (заявка №${s.id})`,
          link,
          department: s.department ?? "HAD",
          subjectId: s.authorId,
        }
      : undefined;

  let ok = false;
  switch (cmd.action) {
    case "take": {
      if (!access.take) return denied;
      ok = await changeEmsSubmission(db, { id: s.id, actorId: me, action: "take", from, to: "taken" });
      if (!ok) return { ok: false, message: "Заявку уже взял другой проверяющий." };
      break;
    }
    case "takeover": {
      if (!access.takeover) return denied;
      ok = await changeEmsSubmission(db, {
        id: s.id,
        actorId: me,
        action: "takeover",
        from,
        to: "taken",
        takenBefore: new Date(Date.now() - SUBMISSION_TAKE_TIMEOUT_MS),
      });
      if (!ok) return { ok: false, message: "Заявку уже перехватили или по ней приняли решение." };
      break;
    }
    case "release": {
      if (!access.release) return denied;
      ok = await changeEmsSubmission(db, { id: s.id, actorId: me, action: "release", from, to: "pending" });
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
      if (cmd.action === "approve") {
        const tally = tallyEvidence(
          evidenceItems(schema, parseAnswers(s.answers)),
          await getEmsSubmissionRatings(db, s.id),
        );
        if (tally.unrated)
          return { ok: false, message: `Оцените все доказательства: осталось ${tally.unrated}.` };
      }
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
        log,
        credit,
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
        log,
        credit,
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
      // По ответу заявку уже направили в отдел: сменить его правкой нельзя.
      if (
        staffKindOf(form) === "position" &&
        answers[POSITION_QUESTION] !== parseAnswers(s.answers)[POSITION_QUESTION]
      )
        return { ok: false, message: "Вакансию сменить нельзя: отзовите заявление и подайте новое." };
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
                group: "rv_forms" as const,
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
  revalidatePath("/ems/work/reports", "layout");
  revalidatePath("/ems/work/actions");
  return { ok: true, message: DONE[cmd.action] };
}

const parseAnswers = (json: string): FormAnswers => {
  try {
    return JSON.parse(json) as FormAnswers;
  } catch {
    return {};
  }
};

/** Оценка доказательства 👍/👎 (Д4): только свой проверяющий заявки на рассмотрении; смена — с историей. */
export async function rateEvidence(
  token: string,
  item: string,
  verdict: unknown,
  reason: unknown,
  /** Ссылка или архив: сколько действий засчитано (1–500). */
  count?: unknown,
): Promise<CommandResult> {
  const viewer = await getViewer();
  if (!viewer.discordId || !isEvidenceVerdict(verdict)) return { ok: false, message: "Оценка не принята." };
  const db = getDb();
  const s = await getEmsSubmissionByToken(db, token);
  const form = s ? await getEmsForm(db, s.formId) : null;
  if (!s || !form) return { ok: false, message: "Заявка не найдена." };
  if (!(await submissionAccess(viewer, form, s)).rate)
    return { ok: false, message: "Оценивает тот, кто взял заявку на рассмотрение." };
  const { schema } = await submissionSchema(s);
  const found = evidenceItems(schema, parseAnswers(s.answers)).find((i) => i.id === item);
  if (!found) return { ok: false, message: "Такого доказательства в заявке нет." };
  let n: number | null = null;
  if (verdict === "up" && isEvidenceBundle(found.kind)) {
    n = parseEvidenceCount(count ?? 1);
    if (n === null) return { ok: false, message: "Сколько действий засчитано — целое число от 1 до 500." };
  }
  const text = typeof reason === "string" ? reason.trim().slice(0, EVIDENCE_REASON_MAX) : "";
  const r = await rateEmsSubmissionItem(db, {
    submissionId: s.id,
    item,
    verdict,
    count: n,
    reason: text || null,
    actorId: viewer.discordId,
  });
  if (!r.ok && r.reason === "not_reviewer")
    return { ok: false, message: "Заявка уже не у вас на рассмотрении." };
  if (!r.ok && r.reason === "same") return { ok: true, message: "Без изменений." };
  return { ok: true, message: verdict === "up" ? "Засчитано." : "Не засчитано." };
}
