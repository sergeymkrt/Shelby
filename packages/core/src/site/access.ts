/**
 * Доступ к разделам сайта. Одна функция, которую вызывает сервер перед показом страницы,
 * и та же — для скрытия пунктов меню (скрытие — только удобство).
 *
 * Этап 1: грубые уровни доступа, пока нет входа и ролей. На этапе 3 сюда придут разрешения §7.5
 * и жёсткие запреты; сигнатура `canOpen(viewer, audience)` останется точкой входа.
 */

/** Кто может открыть раздел. */
export type SiteAudience =
  /** Все, без входа: Б1–Б7, Е1, публичный результат формы. */
  | "public"
  /** Любой, кто вошёл: профиль, уведомления. */
  | "signed-in"
  /** Сотрудник EMS (есть роль EMS на сервере): кабинет В, отделы Г. */
  | "ems"
  /** Служебные инструменты EMS по роли: Д1–Д10. */
  | "ems-staff"
  /** Служебное, открытое ещё и среднему составу HAD: отчёты, дисциплина, отпуска, контроль работы. */
  | "ems-had"
  /** Участник семьи: кабинет FAMQ Е2–Е6. */
  | "family"
  /** Руководство семьи (`management_role_ids` на сервере семьи): настройки бота Е7. */
  | "family-lead"
  /** Администратор веб-панели бота (доверенные роли и список, `FamilyActor.botAdmin`). */
  | "bot-admin"
  /** Технический администратор: админка Ж. */
  | "admin"
  /** Раздел админки, открытый ещё и по правам EMS (`emsAdminTools`). */
  | `admin-${AdminTool}`;

/** Разделы админки не только для техадминистратора: формы, нормативы, каналы Discord, замечания. */
export const ADMIN_TOOLS = ["forms", "norms", "discord", "feedback"] as const;
export type AdminTool = (typeof ADMIN_TOOLS)[number];

/** Что сайт знает о человеке. Гость — все поля false. */
export interface SiteViewer {
  signedIn: boolean;
  ems: boolean;
  emsStaff: boolean;
  /** Отдел HAD, любой состав. */
  emsHad: boolean;
  family: boolean;
  /** Руководство семьи. */
  familyLead: boolean;
  /** Администратор веб-панели бота. */
  botAdmin?: boolean;
  /** Разделы админки по правам EMS. */
  adminTools: readonly AdminTool[];
  /** Технический администратор: заранее заданный список, не роли Discord. */
  admin: boolean;
  /** Адреса, закрытые человеку по правам, хотя уровень доступа подходит: меню их не показывает. */
  closed?: readonly string[];
  /** Отделы человека («PM»): меню ставит свои первыми. */
  departments?: readonly string[];
  /** CD или DCD: в меню — управление вместо личных разделов. */
  chief?: boolean;
}

export const GUEST: SiteViewer = {
  signedIn: false,
  ems: false,
  emsStaff: false,
  emsHad: false,
  family: false,
  familyLead: false,
  adminTools: [],
  admin: false,
};

export function canOpen(viewer: SiteViewer, audience: SiteAudience): boolean {
  if (audience === "public") return true;
  if (!viewer.signedIn) return false;
  if (viewer.admin) return true;
  switch (audience) {
    case "signed-in":
      return true;
    case "ems":
      return viewer.ems || viewer.emsStaff;
    case "ems-staff":
      return viewer.emsStaff;
    case "ems-had":
      return viewer.emsStaff || viewer.emsHad;
    case "family":
      return viewer.family || viewer.familyLead;
    case "family-lead":
      return viewer.familyLead;
    case "bot-admin":
      return viewer.botAdmin === true;
    case "admin":
      return false;
    default:
      return viewer.adminTools.some((t) => audience === `admin-${t}`);
  }
}

/** Куда ведёт пункт Header «EMS» (§1.2): без EMS-роли — Б1, сотруднику — В1. */
export function emsEntryPath(viewer: SiteViewer): "/ems/info" | "/ems/home" {
  return canOpen(viewer, "ems") ? "/ems/home" : "/ems/info";
}
