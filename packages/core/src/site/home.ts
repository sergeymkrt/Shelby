/**
 * В1 «Главная EMS»: блоки в порядке ТЗ; человек переставляет и сворачивает их, состояние хранится на сайте
 * (`site_user_prefs`, ключ `EMS_HOME_PREF`) и одинаково на всех устройствах (решено 2026-12-04).
 */
export const EMS_HOME_BLOCKS = [
  "widgets",
  "duty",
  "events",
  "honor",
  "leadership",
  "highstaff",
  "highstaff-dept",
  "instructor",
  "department",
  "ems",
] as const;
export type EmsHomeBlock = (typeof EMS_HOME_BLOCKS)[number];
export const isEmsHomeBlock = (v: unknown): v is EmsHomeBlock =>
  typeof v === "string" && (EMS_HOME_BLOCKS as readonly string[]).includes(v);

export const EMS_HOME_PREF = "ems.home.layout";

export interface EmsHomeLayout {
  order: EmsHomeBlock[];
  collapsed: EmsHomeBlock[];
}

export const DEFAULT_EMS_HOME_LAYOUT: EmsHomeLayout = { order: [...EMS_HOME_BLOCKS], collapsed: [] };

/** Сохранённое состояние → годное: неизвестное выкидывается, недостающие блоки — на свои места по ТЗ. */
export function normalizeEmsHomeLayout(raw: unknown): EmsHomeLayout {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const list = (v: unknown) => [...new Set(Array.isArray(v) ? v.filter(isEmsHomeBlock) : [])];
  const order = list(obj.order);
  for (const [i, b] of EMS_HOME_BLOCKS.entries())
    if (!order.includes(b)) order.splice(Math.min(i, order.length), 0, b);
  return { order, collapsed: list(obj.collapsed) };
}
