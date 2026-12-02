/**
 * Настройки контрактов: один JSON под ключом `contracts` (ContractSettings и SPECS в cogs/contracts/domain.py).
 * Недостающие и битые поля берутся из дефолтов: новое поле не ломает старые записи.
 */
import { pyStr } from "../pyjson";
import { parseDigits, pyStrip, sanitizeSingleLine } from "../validators";
import { LINE_PLACEHOLDERS, NAME_PLACEHOLDERS, unknownPlaceholders } from "./payout";
import { isValidZone } from "./zone";

export interface ContractSettings {
  report_channel_id: string | null;
  dm_on_submit: boolean;
  dm_on_review: boolean;
  screenshot_required: boolean;
  allow_screenshot_link: boolean;
  static_id_label: string;
  static_id_pattern: string | null;
  submit_cooldown_sec: number;
  require_reject_reason: boolean;
  reject_reason_max_length: number;
  allow_self_review: boolean;
  admin_full_access: boolean;
  payout_file_header: string;
  payout_line_template: string;
  payout_file_name_pattern: string;
  multi_category_comment: string;
  group_by: string;
  delete_messages_on_payout: boolean;
  include_rejected_in_cleanup: boolean;
  currency_symbol: string;
  currency_position: string;
  number_locale: string;
  color_pending: number;
  color_approved: number;
  color_rejected: number;
  panel_title: string;
  panel_description: string;
  top_size: number;
  timezone: string;
}

export type SettingName = keyof ContractSettings;

export const DEFAULTS: Readonly<ContractSettings> = Object.freeze({
  report_channel_id: null,
  dm_on_submit: true,
  dm_on_review: true,
  screenshot_required: true,
  allow_screenshot_link: true,
  static_id_label: "Ваш статик",
  static_id_pattern: null,
  submit_cooldown_sec: 3,
  require_reject_reason: true,
  reject_reason_max_length: 500,
  allow_self_review: false,
  admin_full_access: true,
  payout_file_header: "staticId;amount;comment",
  payout_line_template: "{staticId};{amount};{comment}",
  payout_file_name_pattern: "{dd}.{MM}.{yy}-{HH}.{mm}.txt",
  multi_category_comment: "Массовая выплата",
  group_by: "staticId",
  delete_messages_on_payout: true,
  include_rejected_in_cleanup: true,
  currency_symbol: "$",
  currency_position: "prefix",
  number_locale: "en-US",
  color_pending: 0xe67e22,
  color_approved: 0x57f287,
  color_rejected: 0xed4245,
  panel_title: "📋 Контракты",
  panel_description:
    "Здесь сдаются отчёты о выполненных контрактах. Каждый отчёт проверяет руководство, " +
    "одобренные попадают в выплату.",
  top_size: 10,
  timezone: "Europe/Moscow",
});

/** Разделитель тысяч; у ru-RU — неразрывный пробел, как в старом боте. */
export const NUMBER_LOCALES: Record<string, string> = {
  "en-US": ",",
  "ru-RU": "\u00a0",
  "de-DE": ".",
  none: "",
};

export interface FieldSpec {
  label: string;
  /** bool / int / str / regex / template / filename / color / channel / choice / timezone */
  kind: string;
  min?: number;
  /** Для строк — максимальная длина. */
  max?: number;
  choices?: readonly string[];
  /** Пустая строка → null. */
  optional?: boolean;
}

export const SPECS: Record<SettingName, FieldSpec> = {
  report_channel_id: { label: "Канал отчётов", kind: "channel" },
  dm_on_submit: { label: "ЛС о подаче (по умолчанию)", kind: "bool" },
  dm_on_review: { label: "ЛС о решении (по умолчанию)", kind: "bool" },
  screenshot_required: { label: "Скриншот обязателен", kind: "bool" },
  allow_screenshot_link: { label: "Можно ссылкой на скриншот", kind: "bool" },
  static_id_label: { label: "Подпись поля статика", kind: "str", min: 1, max: 45 },
  static_id_pattern: { label: "Regex статика", kind: "regex", max: 200, optional: true },
  submit_cooldown_sec: { label: "Пауза между нажатиями, сек", kind: "int", min: 0, max: 3600 },
  require_reject_reason: { label: "Причина отказа обязательна", kind: "bool" },
  reject_reason_max_length: { label: "Макс. длина причины", kind: "int", min: 1, max: 1000 },
  allow_self_review: { label: "Можно рассматривать свои отчёты", kind: "bool" },
  admin_full_access: { label: "Администраторам все права", kind: "bool" },
  payout_file_header: { label: "Заголовок файла", kind: "str", min: 0, max: 200 },
  payout_line_template: { label: "Шаблон строки", kind: "template", min: 1, max: 200 },
  payout_file_name_pattern: { label: "Имя файла", kind: "filename", min: 1, max: 100 },
  multi_category_comment: { label: "Комментарий при нескольких категориях", kind: "str", min: 1, max: 100 },
  group_by: { label: "Группировка", kind: "choice", choices: ["staticId", "memberId"] },
  delete_messages_on_payout: { label: "Удалять отчёты после выплаты", kind: "bool" },
  include_rejected_in_cleanup: { label: "Закрывать отклонённые при выплате", kind: "bool" },
  currency_symbol: { label: "Символ валюты", kind: "str", min: 0, max: 5 },
  currency_position: { label: "Позиция валюты", kind: "choice", choices: ["prefix", "suffix"] },
  number_locale: { label: "Формат чисел", kind: "choice", choices: Object.keys(NUMBER_LOCALES) },
  color_pending: { label: "Цвет: ожидает", kind: "color" },
  color_approved: { label: "Цвет: одобрен", kind: "color" },
  color_rejected: { label: "Цвет: отклонён", kind: "color" },
  panel_title: { label: "Заголовок панели", kind: "str", min: 1, max: 256 },
  panel_description: { label: "Текст панели", kind: "str", min: 0, max: 2000 },
  top_size: { label: "Размер топа", kind: "int", min: 1, max: 25 },
  timezone: { label: "Часовой пояс", kind: "timezone", min: 1, max: 64 },
};
export const SETTING_NAMES = Object.keys(SPECS) as SettingName[];
export const MULTILINE_FIELDS = new Set<string>(["panel_description"]);
export const BOOL_FIELDS = SETTING_NAMES.filter((name) => SPECS[name].kind === "bool");

/** Ошибка проверки значения (ValueError в Python): текст для пользователя. */
export class FieldError extends Error {}

/** int(str(raw).strip()): цифры любой письменности, знак, «_» между цифрами. null — не целое. */
export function pyInt(raw: unknown): number | null {
  const text = pyStrip(pyStr(raw));
  const match = /^([+-]?)(\p{Nd}(?:_?\p{Nd})*)$/u.exec(text);
  if (!match) return null;
  const digits = parseDigits(match[2]!.replaceAll("_", ""));
  if (digits === null) return null;
  return match[1] === "-" ? -digits : digits;
}

const charLength = (text: string) => Array.from(text).length;

/** Python-шаблон регулярки как RegExp (fullmatch). null — шаблон не компилируется. */
export function compilePattern(pattern: string): RegExp | null {
  const source = pattern.replace(/\(\?P<(\w+)>/g, "(?<$1>").replace(/\(\?P=(\w+)\)/g, "\\k<$1>");
  try {
    return new RegExp(`^(?:${source})$`, "u");
  } catch {
    try {
      return new RegExp(`^(?:${source})$`);
    } catch {
      return null;
    }
  }
}

/** Приводит значение к типу поля или бросает FieldError с понятным текстом. */
export function parseField(name: SettingName, raw: unknown): unknown {
  const spec = SPECS[name];
  const label = spec.label;
  switch (spec.kind) {
    case "bool": {
      if (typeof raw === "boolean") return raw;
      if (typeof raw === "number") return raw !== 0;
      const text = pyStrip(pyStr(raw)).toLowerCase();
      if (["1", "true", "да", "вкл", "on", "yes"].includes(text)) return true;
      if (["0", "false", "нет", "выкл", "off", "no"].includes(text)) return false;
      throw new FieldError(`${label}: ожидается да/нет`);
    }
    case "channel": {
      if (raw === null || raw === undefined || raw === "" || raw === 0 || raw === false) return null;
      if (raw === true) return "1";
      if (typeof raw === "number" && Number.isInteger(raw)) return String(raw);
      const text = pyStrip(pyStr(raw));
      if (/^\d+$/.test(text)) return BigInt(text).toString();
      if (parseDigits(text) !== null) return String(parseDigits(text));
      throw new FieldError(`${label}: нужен ID канала`);
    }
    case "int": {
      const value = pyInt(raw);
      if (value === null) throw new FieldError(`${label}: нужно целое число`);
      if (!(spec.min! <= value && value <= spec.max!))
        throw new FieldError(`${label}: от ${spec.min} до ${spec.max}`);
      return value;
    }
    case "color": {
      if (typeof raw === "boolean") return raw; // bool в Python — тоже int: True остаётся True
      if (typeof raw === "number" && Number.isInteger(raw) && raw >= 0 && raw <= 0xffffff) return raw;
      let text = pyStrip(pyStr(raw)).replace(/^#+/, "");
      if (text.startsWith("0x")) text = text.slice(2);
      if (/^[0-9a-fA-F]{6}$/.test(text)) return Number.parseInt(text, 16);
      throw new FieldError(`${label}: цвет в формате #RRGGBB`);
    }
    case "timezone": {
      const text = pyStrip(pyStr(raw));
      if (!text || charLength(text) > spec.max! || !isValidZone(text)) {
        throw new FieldError(
          `${label}: неизвестный пояс, нужен формат Europe/Moscow, Asia/Yekaterinburg, UTC`,
        );
      }
      return text;
    }
    case "choice": {
      const text = pyStrip(pyStr(raw));
      if (!spec.choices!.includes(text))
        throw new FieldError(`${label}: одно из ${spec.choices!.join(", ")}`);
      return text;
    }
  }
  // Строковые виды
  let text = raw === null || raw === undefined ? "" : pyStr(raw);
  text = MULTILINE_FIELDS.has(name) ? pyStrip(text) : sanitizeSingleLine(text, 4000);
  if (spec.optional && !text) return null;
  const lo = spec.min || 0;
  const hi = spec.max || 4000;
  const length = charLength(text);
  if (!(lo <= length && length <= hi)) throw new FieldError(`${label}: длина от ${lo} до ${hi} символов`);
  if (spec.kind === "regex") {
    if (compilePattern(text) === null)
      throw new FieldError(`${label}: неверное регулярное выражение (${text})`);
  } else if (spec.kind === "template" || spec.kind === "filename") {
    const bad = unknownPlaceholders(text, spec.kind === "template" ? LINE_PLACEHOLDERS : NAME_PLACEHOLDERS);
    if (bad.length > 0) throw new FieldError(`${label}: неизвестные плейсхолдеры ${bad.join(", ")}`);
  }
  return text;
}

export function settingsFromRaw(raw: unknown): ContractSettings {
  const settings = { ...DEFAULTS } as Record<string, unknown>;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return settings as unknown as ContractSettings;
  for (const name of SETTING_NAMES) {
    if (!Object.hasOwn(raw, name)) continue;
    try {
      settings[name] = parseField(name, (raw as Record<string, unknown>)[name]);
    } catch (error) {
      if (!(error instanceof FieldError)) throw error;
    }
  }
  return settings as unknown as ContractSettings;
}

export function describeValue(name: SettingName, value: unknown): string {
  const kind = SPECS[name].kind;
  if (value === null || value === undefined || value === "") return "—";
  if (kind === "bool") return value ? "да" : "нет";
  if (kind === "channel") return `<#${String(value)}>`;
  if (kind === "color") return `#${Number(value).toString(16).toUpperCase().padStart(6, "0")}`;
  return pyStr(value);
}
