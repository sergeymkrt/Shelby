/** Cookie с выбором ширины левой панели: сервер сразу рисует нужную, без мигания. Обычный модуль, а не
 * `"use client"`: из клиентского модуля сервер получил бы вместо строки ссылку на клиентский код. */
export const SIDEBAR_COOKIE = "sidebar";

/** Cookie со свёрнутыми и раскрытыми группами панели (№74): JSON «название группы → 1 (открыта) или 0». */
export const NAV_GROUPS_COOKIE = "nav_groups";
export type NavGroupsState = Record<string, 0 | 1>;

/** Значение cookie мог поменять кто угодно: берём только пары «строка → 0 или 1». */
export function parseNavGroups(raw: string | undefined): NavGroupsState {
  try {
    const v: unknown = JSON.parse(raw ?? "{}");
    if (!v || typeof v !== "object") return {};
    return Object.fromEntries(
      Object.entries(v).filter((e): e is [string, 0 | 1] => e[1] === 0 || e[1] === 1),
    );
  } catch {
    return {};
  }
}
