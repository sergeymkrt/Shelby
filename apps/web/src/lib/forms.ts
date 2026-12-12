import "server-only";

import {
  canFillPromotion,
  canSeeForm,
  EMS_RANK,
  type EmsActor,
  type EmsPermission,
  type EmsRightsRequest,
  emsCan,
  type FormAnswers,
  type FormReportKind,
  type FormRightsObject,
  type FormSchema,
  isEmsDepartment,
  isIntern,
  isLeadership,
  isStaffFormKind,
  isTakeStale,
  parseFormSchema,
  positionOf,
  positionOption,
  primaryDepartment,
  promotionOptions,
  resolveEmsActor,
  type SubmissionStatus,
  trackDepartment,
  trackTitle,
  isSeniorWeekly,
  weeklyState,
  weeklyTerms,
} from "@shelby/core/site";
import {
  type EmsFormRow,
  type EmsSubmissionRow,
  getEmsFormVersion,
  getEmsMember,
  getEmsRank,
  listEmsVacancies,
} from "@shelby/db/site";
import { getDb } from "./db";
import { formatMsk } from "./format";
import { readEnv } from "./env";
import { staffActors } from "./punishments";
import { promotionActions } from "./ranks";
import { getGrants } from "./rights";
import { getRoleMap, type Viewer } from "./viewer";

/** Схема из JSON базы. Опубликованная схема уже проверена, поэтому ошибок тут не ждём. */
export function schemaOf(json: string): FormSchema {
  try {
    return parseFormSchema(JSON.parse(json)).schema;
  } catch {
    return { questions: [] };
  }
}

export function answersOf(json: string): FormAnswers {
  try {
    const v = JSON.parse(json) as unknown;
    return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as FormAnswers) : {};
  } catch {
    return {};
  }
}

/** Версия формы, по которой подана заявка (приёмка 22). */
export async function submissionSchema(s: EmsSubmissionRow) {
  const version = await getEmsFormVersion(getDb(), s.formId, s.formVersion);
  return { title: version?.title ?? "Форма", schema: schemaOf(version?.schema ?? "{}") };
}

/** Роли сайта любого человека по кэшу сервера EMS: автор и проверявший для правил прав. */
export async function actorOf(discordId: string | null): Promise<EmsActor | null> {
  if (!discordId) return null;
  const [member, mappings] = await Promise.all([getEmsMember(getDb(), discordId), getRoleMap()]);
  return resolveEmsActor({
    discordId,
    roleIds: member && member.leftAt === null ? member.roleIds : [],
    mappings,
    admin: readEnv().adminIds.has(discordId),
  });
}

/** Чем форма является для прав (§7.5). */
export function formRequest(
  form: EmsFormRow,
  permission: EmsPermission,
  extra: Partial<EmsRightsRequest> = {},
): EmsRightsRequest {
  return {
    permission,
    object: form.rightsObject as FormRightsObject,
    department: isEmsDepartment(form.department) ? form.department : null,
    reportKind: (form.reportKind as FormReportKind | null) ?? undefined,
    staffForm: isStaffFormKind(form.staffKind) ? form.staffKind : undefined,
    // Форма для тех, кто не в EMS, — на рассмотрение руководству (№141).
    outsideForm: form.audience === "outside" || undefined,
    ...extra,
  };
}

/**
 * Кадровое заявление решается по своему отделу (перевод — куда, блат — отдел автора), а не по отделу
 * формы; помощь старшего состава — ещё и «о ком» (помогавший не решает сам), на должность — по должности.
 */
export function staffRequestOf(form: EmsFormRow, s: EmsSubmissionRow): Partial<EmsRightsRequest> {
  if (!isStaffFormKind(form.staffKind)) return {};
  return {
    department: isEmsDepartment(s.department) ? s.department : null,
    subjectId: s.subjectId ?? undefined,
    vacancy: form.staffKind === "position" ? positionOf(answersOf(s.answers))?.title : undefined,
  };
}

export const staffKindOf = (form: EmsFormRow) => (isStaffFormKind(form.staffKind) ? form.staffKind : null);

/** Открытые вакансии вариантами вопроса «На какую вакансию?». */
export const openVacancyOptions = async () =>
  (await listEmsVacancies(getDb(), { open: true })).map(positionOption);

export const isPromotionForm = (form: EmsFormRow) =>
  form.rightsObject === "reports" && form.reportKind === "promotion";

export interface SubmitCheck {
  ok: boolean;
  reason: string;
  /** Отчёт на повышение: текущий и целевой ранг — их подставляет сайт. */
  rank?: { from: number; to: number };
  /** Кадровое заявление: текущий ранг и отдел автора — подставляет сайт. */
  staff?: { rank: number | null; department: string | null };
}

/**
 * Отчёт на повышение (§9.1): подаёт только тот, чей это отчёт — по рангу, отделу и должности
 * (`promotionOptions`); ранги в заявку пишет сайт. HighStaff отдела и руководство подают и без своего
 * трека (`canFillPromotion`) — тогда без рангов.
 */
async function promotionCheck(viewer: Viewer, form: EmsFormRow): Promise<SubmitCheck> {
  const rank = await getEmsRank(getDb(), viewer.discordId!);
  const staff = (await staffActors()).map((x) => x.actor);
  const options = promotionOptions(viewer.actor!, rank, staff);
  const mine = options.find((o) => trackDepartment(o.track) === form.department);
  if (mine && mine.to !== null) {
    // №121: с должностью — N любых служебных действий с прошлого повышения.
    const actions =
      mine.track.kind === "high_staff" && !viewer.access.admin
        ? await promotionActions(viewer.actor!, mine.to)
        : null;
    if (actions && actions.done < actions.needed)
      return {
        ok: false,
        reason: `Для отчёта на повышение нужно ${actions.needed} служебных действий с прошлого повышения, у вас — ${actions.done}.`,
      };
    return { ok: true, reason: "", rank: { from: mine.from, to: mine.to } };
  }
  // Выше 13 ранга или на занятую должность отчёта нет (№91) — и без рангов его не подать.
  if (
    mine?.track.kind === "high_staff" &&
    mine.blocked &&
    !isLeadership(viewer.actor!) &&
    !viewer.access.admin
  )
    return { ok: false, reason: mine.blocked };
  if (canFillPromotion(viewer.actor!, form.department)) return { ok: true, reason: "" };
  if (rank === null)
    return {
      ok: false,
      reason: "Ранг на сайте ещё не выдан: попросите старший состав отдела его поставить.",
    };
  if (!mine) {
    const other = options[0];
    return {
      ok: false,
      reason: other
        ? `Это не ваш отчёт на повышение. Ваш — «${trackTitle(other.track)}».`
        : "Отчёт на повышение подаёт сотрудник отдела.",
    };
  }
  return { ok: false, reason: mine.blocked ?? "Повышаться дальше этим отчётом нельзя." };
}

/** Человек не из EMS (или гость); техадминистратор видит и подаёт всё. */
const forOutsider = (viewer: Viewer) => !viewer.access.ems || viewer.access.admin;

/** Видна ли форма в списках: для всех — всем, «не из EMS» — им, форма сотрудников — по `canSeeForm`. */
export function isFormListed(viewer: Viewer, form: EmsFormRow, rank: number | null): boolean {
  if (form.audience === "outside") return forOutsider(viewer);
  if (form.audience !== "ems") return true;
  return (viewer.access.ems || viewer.access.admin) && !!viewer.actor && canSeeForm(viewer.actor, form, rank);
}

/** Можно ли подать форму: войти нужно всегда; форма сотрудников — по правам на создание. */
export async function canSubmit(viewer: Viewer, form: EmsFormRow): Promise<SubmitCheck> {
  if (!viewer.discordId || !viewer.actor)
    return { ok: false, reason: "Войдите через Discord, чтобы подать." };
  if (form.archivedAt || !form.publishedVersion)
    return { ok: false, reason: "Форма сейчас не принимает заявки." };
  if (form.audience === "outside" && !forOutsider(viewer))
    return { ok: false, reason: "Форма для тех, кто не состоит в EMS." };
  if (form.audience !== "ems") return { ok: true, reason: "" };
  if (!viewer.access.ems && !viewer.access.admin)
    return { ok: false, reason: "Форма для сотрудников EMS: нужна роль сотрудника на сервере EMS." };
  const d = emsCan(
    viewer.actor,
    formRequest(form, "create", { subjectId: viewer.discordId }),
    await getGrants(),
  );
  if (!d.allowed) return { ok: false, reason: d.reason };
  if (!canSeeForm(viewer.actor, form, await getEmsRank(getDb(), viewer.discordId)))
    return {
      ok: false,
      reason:
        form.slug === "therapist-application" && isIntern(viewer.actor)
          ? "Интерн не подаёт на квалификацию «Терапевт»."
          : form.staffKind === "transfer"
            ? `Заявление не нужно: на ${EMS_RANK.internMax} ранге интерна переводят в PM.`
            : form.department
              ? `Это форма отдела ${form.department}.`
              : "Этот отчёт подаёт старший состав.",
    };
  if (form.staffKind === "position" && !(await openVacancyOptions()).length)
    return { ok: false, reason: "Открытых вакансий сейчас нет." };
  if (isStaffFormKind(form.staffKind)) {
    const department = primaryDepartment(viewer.actor);
    if (form.staffKind === "blat" && !department && !isLeadership(viewer.actor))
      return { ok: false, reason: "Блат запрашивает сотрудник отдела: роли отдела у вас нет." };
    return { ok: true, reason: "", staff: { rank: await getEmsRank(getDb(), viewer.discordId), department } };
  }
  if (form.rightsObject === "reports" && form.reportKind === "weekly") {
    const closed = weeklyClosedReason(form.department);
    if (closed) return { ok: false, reason: closed };
  }
  return isPromotionForm(form) ? promotionCheck(viewer, form) : { ok: true, reason: "" };
}

/** Недельник вне срока не принимается (№127). */
export function weeklyClosedReason(department: string, now = new Date()): string | null {
  if (weeklyState(department, now) !== "closed") return null;
  const t = weeklyTerms(department, now);
  const next = now < t.start ? t.start : weeklyTerms(department, new Date(t.start.getTime() + 7 * DAY)).start;
  const span = isSeniorWeekly(department)
    ? "Недельник старшего состава принимается с четверга 00:00 до воскресенья 23:59 МСК (после 08:00 воскресенья — с отметкой «Поздно»)."
    : "Недельник принимается с четверга 00:00 до субботы 23:59 МСК.";
  return `${span} Откроется ${formatMsk(next)} МСК.`;
}
const DAY = 24 * 60 * 60 * 1000;

/** Что тот, кто открыл заявку, может с ней сделать и что видеть. Всё решает сервер (§8.3). */
export interface SubmissionAccess {
  isAuthor: boolean;
  /** Ответы и файлы. Анонимная форма — только автору, техадминистратору и проверяющим. */
  answers: boolean;
  /** Кто подал: имя, Static. Анонимная — только автору и техадминистратору. */
  author: boolean;
  /** Внутреннее: проверяющий, комментарии к решению, имена в истории. */
  internal: boolean;
  take: boolean;
  /** Решения по взятой заявке: только тому, кто её взял, и только с правом. */
  approve: boolean;
  reject: boolean;
  return: boolean;
  override: boolean;
  edit: boolean;
  withdraw: boolean;
  resubmit: boolean;
  /** Перехватить бронь: прошло 30 минут, а решения нет. */
  takeover: boolean;
  /** Снять бронь: свой проверяющий или руководство. */
  release: boolean;
  /** Оценивать доказательства 👍/👎: свой проверяющий, пока заявка на рассмотрении. */
  rate: boolean;
  /** Своё, а чужое такое человек рассматривает: подсказать, почему нет кнопок решения. */
  ownReview: boolean;
  /** Подать новую связанную попытку после отказа. */
  retry: boolean;
}

export async function submissionAccess(
  viewer: Viewer,
  form: EmsFormRow,
  s: EmsSubmissionRow,
): Promise<SubmissionAccess> {
  const isAuthor = viewer.discordId !== null && viewer.discordId === s.authorId;
  const admin = viewer.access.admin;
  const actor = viewer.actor;
  const status = s.status as SubmissionStatus;
  let can = (_p: EmsPermission, _extra: Partial<EmsRightsRequest> = {}) => false;
  if (actor && viewer.access.signedIn) {
    const [grants, author] = await Promise.all([getGrants(), actorOf(s.authorId)]);
    can = (p, extra = {}) =>
      emsCan(
        actor,
        formRequest(form, p, {
          authorId: s.authorId,
          author,
          createdAt: s.createdAt,
          ...staffRequestOf(form, s),
          ...extra,
        }),
        grants,
      ).allowed;
  }
  const reviewer = can("review") || can("approve") || can("reject");
  const mine = s.reviewerId !== null && s.reviewerId === viewer.discordId;
  const decided = status === "approved" || status === "rejected";
  const override =
    decided && s.reviewerId !== viewer.discordId
      ? can("override_decision", { reviewer: await actorOf(s.reviewerId) })
      : false;
  const internal = isAuthor || admin || reviewer || can("view") || override;

  // Отчёт о помощи старшего состава по ссылке видят только автор и руководство (№68).
  const help = staffKindOf(form) === "hs_help";

  return {
    isAuthor,
    // Ответы по ссылке — только вошедшим сотрудникам EMS: ссылки уходят в каналы Discord, и гость или
    // уволенный по ним не должен читать заявку и открывать её файлы.
    answers: (!form.anonymous && !help && (viewer.access.ems || admin)) || internal,
    author: form.anonymous ? isAuthor || admin : !help || internal,
    internal,
    take: status === "pending" && can("review"),
    takeover: status === "taken" && !mine && isTakeStale(s.takenAt) && can("review"),
    release:
      status === "taken" && (mine || admin || (actor !== null && isLeadership(actor) && can("review"))),
    rate: status === "taken" && mine && (can("approve") || can("reject")),
    approve: status === "taken" && mine && can("approve"),
    reject: status === "taken" && mine && can("reject"),
    return: status === "taken" && mine && can("return_for_revision"),
    override: override && !help,
    ownReview:
      isAuthor &&
      (status === "pending" || status === "taken") &&
      !reviewer &&
      can("review", { authorId: "0", subjectId: undefined }),
    edit: isAuthor && status === "pending",
    withdraw: isAuthor && status === "pending",
    resubmit: isAuthor && status === "revision",
    retry: isAuthor && status === "rejected" && !form.archivedAt && !!form.publishedVersion,
  };
}

/** Имя и Static автора из ника на сервере EMS — в заявку при подаче (§8.1 п. 2). */
export function authorIdentity(viewer: Viewer): { name: string | null; staticId: string | null } {
  const m = viewer.member;
  if (!m || m.leftAt !== null) return { name: viewer.profile?.nick ?? null, staticId: null };
  const name =
    [m.firstName, m.lastName].filter(Boolean).join(" ") || m.serverNick || m.globalName || m.username;
  return { name, staticId: m.staticId };
}

export const submissionLink = (token: string) => `/r/${token}`;
