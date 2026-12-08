/**
 * Что показывать человеку как его личные дела (решено 2026-12-08): кнопки главной, вкладки меню и формы —
 * только тем, кто ими пользуется. Это не права: страница и форма по прямой ссылке открываются как раньше.
 */
import { type EmsActor, isChief, isIntern, isLeadership } from "./ems-roles";
import { hasWeekly } from "./norms";
import { canSeeForm, promotionOptions, trackDepartment } from "./ranks";

export interface PersonalTools {
  /** CD или DCD: личных отчётов, экзаменов, отпусков и смен нет — только управление. */
  chief: boolean;
  /** Есть куда повышаться отчётом. */
  promotion: boolean;
  weekly: boolean;
  /** Сдаёт экзамены сам: не HighStaff, не Head, Dep Head или куратор, не руководство. */
  exams: boolean;
  absences: boolean;
  duty: boolean;
  /** Может получить квалификацию «Терапевт». */
  therapist: boolean;
}

/** Отделы, чей недельник человек сдаёт; "" — High Staff. */
export function weeklyDepartments(actor: EmsActor): string[] {
  if (isChief(actor)) return [];
  return [...[...actor.departments].filter(hasWeekly), ...(actor.highStaff ? [""] : [])];
}

const sitsExams = (a: EmsActor): boolean =>
  !a.highStaff &&
  !isLeadership(a) &&
  ![...a.positions.values()].some((p) => p.has("head") || p.has("dep_head") || p.has("curator"));

export function personalTools(actor: EmsActor, rank: number | null): PersonalTools {
  const chief = isChief(actor);
  const own = actor.employee && !chief;
  return {
    chief,
    promotion: own && promotionOptions(actor, rank).some((o) => o.to !== null),
    weekly: own && weeklyDepartments(actor).length > 0,
    exams: own && sitsExams(actor),
    absences: own,
    duty: own,
    therapist: own && !isIntern({ ...actor, admin: false }),
  };
}

/**
 * Нужна ли человеку форма сотрудников для себя. Руководство, HighStaff и техадминистратор могут открыть и
 * другие (`canSeeForm`) — на сайте они отдельно, свёрнутыми.
 */
export function needsForm(
  actor: EmsActor,
  form: Parameters<typeof canSeeForm>[1],
  rank: number | null,
): boolean {
  if (!actor.employee || isChief(actor)) return false;
  if (form.reportKind === "weekly") return weeklyDepartments(actor).includes(form.department);
  if (form.reportKind === "promotion")
    return promotionOptions(actor, rank).some(
      (o) => o.to !== null && trackDepartment(o.track) === form.department,
    );
  return canSeeForm({ ...actor, admin: false, acd: false }, form, rank);
}
