/**
 * Выключатель EMS-части сайта (2026-12-17). Выключено — у сайта нет раздела EMS: меню, главная, поиск,
 * календарь и админка без EMS, адреса `/ems/*` и заявки `/r/…` отдают 404, права EMS (`checkEms`) — отказ,
 * роли сервера EMS при входе не спрашиваются; бот EMS не доставляет очередь и не крутит таймеры.
 * Код и данные (`ems_*`) остаются: включить обратно — `true`.
 */
export const EMS_ENABLED = false;

/** Разделы админки, которые относятся только к EMS: при выключенном EMS их нет. */
export const EMS_ADMIN_PATHS: readonly string[] = [
  "/admin/roles",
  "/admin/forms",
  "/admin/norms",
  "/admin/discord",
  "/admin/audit",
  "/admin/cleanup",
];

/** Адрес только для EMS: при выключенном EMS — 404 и нет в меню. */
export function isEmsPath(path: string): boolean {
  return (
    path === "/ems" ||
    path.startsWith("/ems/") ||
    path === "/r" ||
    path.startsWith("/r/") ||
    EMS_ADMIN_PATHS.some((p) => path === p || path.startsWith(`${p}/`))
  );
}
