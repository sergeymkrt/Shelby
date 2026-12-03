/**
 * Ник на сервере EMS: `ОТДЕЛ | Имя Фамилия | Static`, например `PM | Томас Шелби | 104233`.
 * Решено 2026-12-04 (docs/site-plan.md): части делим по `|`, пробелы вокруг обрезаем; имя меняют только в Discord.
 * Префикс отдела на совпадение с ролью не проверяем (у старшего состава он другой). Ник не по формату
 * не мешает входу: разбираем что можем, а несоответствия возвращаем списком — профиль с пометкой.
 */

export type EmsNickIssue =
  /** Ника на сервере нет (только имя пользователя Discord). */
  | "empty"
  /** Нет последней части из цифр. */
  | "no-static"
  /** Одна часть без `|`: нет префикса отдела. */
  | "no-prefix"
  /** В имени одно слово. */
  | "no-surname"
  /** Частей больше трёх. */
  | "extra-parts";

export interface EmsNick {
  /** Префикс: отдел или должность (`PM`, `CD`), как написан. */
  prefix: string | null;
  firstName: string | null;
  lastName: string | null;
  /** Static ID — только цифры, строкой. */
  staticId: string | null;
  issues: EmsNickIssue[];
}

const STATIC = /^\d{1,10}$/;

export function parseEmsNick(nick: string | null | undefined): EmsNick {
  const parts = (nick ?? "")
    .split("|")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) {
    return { prefix: null, firstName: null, lastName: null, staticId: null, issues: ["empty"] };
  }

  const issues: EmsNickIssue[] = [];
  let staticId: string | null = null;
  if (parts.length > 1 && STATIC.test(parts.at(-1)!)) staticId = parts.pop()!;
  else issues.push("no-static");

  let prefix: string | null = null;
  let name: string;
  if (parts.length === 1) {
    name = parts[0]!;
    issues.unshift("no-prefix");
  } else {
    prefix = parts[0]!;
    name = parts[1]!;
    if (parts.length > 2) issues.push("extra-parts");
  }

  const [firstName = null, ...rest] = name.split(/\s+/).filter(Boolean);
  const lastName = rest.length ? rest.join(" ") : null;
  if (!lastName) issues.push("no-surname");

  return { prefix, firstName, lastName, staticId, issues };
}

/** Тексты для профиля и списка «ник не по формату». */
export const EMS_NICK_ISSUE_TEXT: Record<EmsNickIssue, string> = {
  empty: "ника на сервере нет",
  "no-static": "нет Static",
  "no-prefix": "нет отдела",
  "no-surname": "нет фамилии",
  "extra-parts": "лишние части",
};

/** «Томас Шелби» или null, если имени нет. */
export function emsDisplayName(nick: Pick<EmsNick, "firstName" | "lastName">): string | null {
  return [nick.firstName, nick.lastName].filter(Boolean).join(" ") || null;
}
