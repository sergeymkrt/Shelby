/**
 * Б5 «Лицензии парамедика» (решено 2026-12-04): номер — по порядку выдачи, срок по умолчанию 30 дней
 * (меняется в админке, ключ `licenses.term_days`), напоминаний об истечении нет. Выдают и продлевают
 * старший состав и руководство, отзывает только руководство. Продление — та же лицензия с новым сроком.
 */

export const LICENSE_TERM_KEY = "licenses.term_days";
export const LICENSE_TERM = { default: 30, min: 1, max: 365 } as const;

export const LICENSE_LIMITS = { name: 64, note: 500 } as const;

export const LICENSE_STATUSES = ["valid", "expired", "revoked"] as const;
export type LicenseStatus = (typeof LICENSE_STATUSES)[number];

export const LICENSE_STATUS_TITLE: Record<LicenseStatus, string> = {
  valid: "Действительна",
  expired: "Истекла",
  revoked: "Отозвана",
};

const DAY = 24 * 60 * 60 * 1000;

export function licenseStatus(
  l: { expiresAt: Date; revokedAt: Date | null },
  now = new Date(),
): LicenseStatus {
  if (l.revokedAt) return "revoked";
  return l.expiresAt.getTime() <= now.getTime() ? "expired" : "valid";
}

/** Номер для людей: 1 → «0001». */
export const licenseNumber = (id: number): string => String(id).padStart(4, "0");

/** Срок из настройки: всё неверное — по умолчанию. */
export function licenseTermDays(value: unknown): number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= LICENSE_TERM.min &&
    value <= LICENSE_TERM.max
    ? value
    : LICENSE_TERM.default;
}

/** До какого времени лицензия: при выдаче — от сейчас; при продлении — от конца срока, если он ещё не прошёл. */
export function licenseExpiry(termDays: number, now: Date, currentExpiry: Date | null = null): Date {
  const base = currentExpiry && currentExpiry.getTime() > now.getTime() ? currentExpiry : now;
  return new Date(base.getTime() + termDays * DAY);
}

export interface LicenseHolderInput {
  name: string;
  staticId: string;
  /** Discord ID владельца: чтобы он сам скачал лицензию. Необязательно. */
  discordId: string | null;
  note: string;
}

/** Данные владельца при выдаче. Строка — текст ошибки. */
export function checkLicenseHolder(raw: {
  name: unknown;
  staticId: unknown;
  discordId: unknown;
  note: unknown;
}): LicenseHolderInput | string {
  const str = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");
  const name = str(raw.name);
  if (name.length < 2 || name.length > LICENSE_LIMITS.name)
    return `Имя и фамилия — от 2 до ${LICENSE_LIMITS.name} знаков.`;
  const staticId = str(raw.staticId);
  if (!/^\d{1,10}$/.test(staticId)) return "Static ID — только цифры.";
  const discordId = str(raw.discordId);
  if (discordId && !/^\d{17,20}$/.test(discordId)) return "Discord ID — 17–20 цифр или пусто.";
  const note = typeof raw.note === "string" ? raw.note.trim() : "";
  if (note.length > LICENSE_LIMITS.note) return `Основание — не больше ${LICENSE_LIMITS.note} знаков.`;
  return { name, staticId, discordId: discordId || null, note };
}
