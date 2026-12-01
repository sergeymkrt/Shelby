/**
 * Сообщения в JSON-формате (как в Discohook): разбор, проверка лимитов Discord и экспорт.
 * Повторяет utils/message_json.py старого бота, включая тексты ошибок.
 *
 * Принимаются варианты:
 *   {"content": "...", "embeds": [{...}, ...]}   — одно сообщение
 *   {"messages": [{"data": {...}}, ...]}         — экспорт Discohook, несколько сообщений
 *   [{"content": ..., "embeds": [...]}, ...]     — список сообщений
 *   {"title": ..., "description": ...}           — один эмбед
 * Нормализованный вид, который хранится в базе: список {"content": str, "embeds": [объект]}.
 */
import { dumpsPy, pyRepr } from "./pyjson";
import { PyFloat, PyJsonError, pyLoads } from "./pyloads";
import { charLength, pyStrip } from "./validators";

export const MAX_MESSAGES = 10;
export const MAX_EMBEDS = 10;
const EMBED_KEYS = new Set([
  "title",
  "description",
  "fields",
  "color",
  "url",
  "author",
  "footer",
  "image",
  "thumbnail",
  "timestamp",
]);

export type EmbedData = Record<string, unknown>;
export interface StoredMessage {
  content: string;
  embeds: EmbedData[];
}

/** Ошибка с текстом для пользователя (ValueError в старом боте). */
export class MessageJsonError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MessageJsonError";
  }
}

const fail = (message: string): never => {
  throw new MessageJsonError(message);
};

type Dict = Record<string, unknown>;

function isDict(value: unknown): value is Dict {
  return typeof value === "object" && value !== null && !Array.isArray(value) && !(value instanceof PyFloat);
}

/** Истинность значения по правилам Python. */
export function pyTruthy(value: unknown): boolean {
  if (value === null || value === undefined || value === false) return false;
  if (value instanceof PyFloat) return value.value !== 0;
  if (typeof value === "number") return value !== 0;
  if (typeof value === "bigint") return value !== 0n;
  if (typeof value === "string") return value.length > 0;
  if (Array.isArray(value)) return value.length > 0;
  if (isDict(value)) return Object.keys(value).length > 0;
  return true;
}

function isInt(value: unknown): value is number | bigint {
  return (typeof value === "number" && Number.isInteger(value)) || typeof value === "bigint";
}

function color(value: unknown, where: string): number {
  const message = `${where}: color должен быть числом или строкой вида #3498DB`;
  if (typeof value === "boolean") fail(message);
  if (isInt(value)) {
    if (!(BigInt(value) >= 0n && BigInt(value) <= 0xffffffn))
      fail(`${where}: color вне диапазона 0…16777215`);
    return Number(value);
  }
  if (typeof value === "string" && /^#?[0-9a-fA-F]{6}$/.test(pyStrip(value))) {
    return parseInt(pyStrip(value).replace(/^#/, ""), 16);
  }
  return fail(message);
}

function checkLen(value: unknown, limit: number, where: string): void {
  if (value === null || value === undefined) return;
  if (typeof value !== "string") fail(`${where}: ожидается строка`);
  const len = charLength(value as string);
  if (len > limit) fail(`${where}: больше ${limit} символов (${len})`);
}

/** len(Embed) в disnake: заголовок, описание, поля, футер и автор без пробелов по краям. */
export function embedLength(embed: EmbedData): number {
  const text = (value: unknown) => charLength(pyStrip(String(value ?? "")));
  let total = text(embed.title) + text(embed.description);
  for (const field of Array.isArray(embed.fields) ? embed.fields : []) {
    if (isDict(field)) total += text(field.name) + text(field.value);
  }
  for (const [key, sub] of [
    ["footer", "text"],
    ["author", "name"],
  ] as const) {
    const part = embed[key];
    if (isDict(part) && pyTruthy(part[sub])) total += text(part[sub]);
  }
  return total;
}

// datetime.fromisoformat (Python 3.11+): дата YYYY-MM-DD / YYYYMMDD / неделя, любой разделитель, время, часовой пояс.
const ISO_DATE = String.raw`(\d{4})-?(\d{2})-?(\d{2})|\d{4}-?W\d{2}(?:-?[1-7])?`;
const ISO_TIME = String.raw`\d{2}(?::?\d{2}(?::?\d{2}(?:[.,]\d+)?)?)?`;
const ISO_TZ = String.raw`Z|[+-]\d{2}(?::?\d{2}(?::?\d{2}(?:[.,]\d+)?)?)?`;
const ISO = new RegExp(`^(?:${ISO_DATE})(?:.(?:${ISO_TIME})(?:${ISO_TZ})?)?$`, "su");

/** Проверка timestamp так же, как Embed.from_dict (datetime.fromisoformat): текст ошибки или null. */
function timestampError(value: unknown): string | null {
  if (!pyTruthy(value)) return null;
  if (typeof value !== "string") return "fromisoformat: argument must be str";
  const match = ISO.exec(value);
  if (!match) return `Invalid isoformat string: ${pyRepr(value)}`;
  if (match[1]) {
    const [month, day] = [Number(match[2]), Number(match[3])];
    if (month < 1 || month > 12) return "month must be in 1..12";
    const days = new Date(Date.UTC(Number(match[1]), month, 0)).getUTCDate();
    if (day < 1 || day > days) return "day is out of range for month";
  }
  return null;
}

function normalizeEmbed(data: unknown, where: string): EmbedData {
  if (!isDict(data)) fail(`${where}: эмбед должен быть объектом`);
  const source = data as Dict;
  const embed: EmbedData = {};
  for (const [key, value] of Object.entries(source)) {
    if (EMBED_KEYS.has(key) && value !== null && value !== undefined && value !== "") embed[key] = value;
  }

  checkLen(embed.title, 256, `${where}.title`);
  checkLen(embed.description, 4096, `${where}.description`);
  if ("color" in embed) embed.color = color(embed.color, `${where}.color`);

  for (const [key, sub, limit] of [
    ["author", "name", 256],
    ["footer", "text", 2048],
  ] as const) {
    if (key in embed) {
      if (!isDict(embed[key])) fail(`${where}.${key}: ожидается объект`);
      checkLen((embed[key] as Dict)[sub], limit, `${where}.${key}.${sub}`);
    }
  }
  for (const key of ["image", "thumbnail"]) {
    if (key in embed) {
      const part = embed[key];
      if (!(isDict(part) && typeof part.url === "string"))
        fail(`${where}.${key}: ожидается объект {"url": "https://..."}`);
    }
  }

  const fields = "fields" in embed ? embed.fields : [];
  if (!Array.isArray(fields)) fail(`${where}.fields: ожидается список`);
  if ((fields as unknown[]).length > 25) fail(`${where}.fields: больше 25 полей`);
  (fields as unknown[]).forEach((field, i) => {
    if (!isDict(field) || !pyTruthy(field.name) || !pyTruthy(field.value)) {
      fail(`${where}.fields[${i}]: нужны непустые name и value`);
    }
    const f = field as Dict;
    checkLen(f.name, 256, `${where}.fields[${i}].name`);
    checkLen(f.value, 1024, `${where}.fields[${i}].value`);
  });

  if (!["title", "description", "fields", "image", "author", "footer"].some((k) => pyTruthy(embed[k]))) {
    fail(`${where}: пустой эмбед`);
  }

  const error = timestampError(embed.timestamp);
  if (error) fail(`${where}: Discord не примет эмбед (${error})`);
  const length = embedLength(embed);
  if (length > 6000) fail(`${where}: в эмбеде больше 6000 символов (${length})`);
  return embed;
}

function normalizeMessage(data: unknown, where: string): StoredMessage {
  if (!isDict(data)) fail(`${where}: сообщение должно быть объектом`);
  let message = data as Dict;
  if ("data" in message && isDict(message.data)) message = message.data; // формат Discohook

  if (
    !("content" in message) &&
    !("embeds" in message) &&
    Object.keys(message).some((k) => EMBED_KEYS.has(k))
  ) {
    message = { embeds: [message] };
  }

  const content = pyTruthy(message.content) ? message.content : "";
  checkLen(content, 2000, `${where}.content`);

  const embedsRaw = pyTruthy(message.embeds) ? message.embeds : [];
  if (!Array.isArray(embedsRaw)) fail(`${where}.embeds: ожидается список`);
  if ((embedsRaw as unknown[]).length > MAX_EMBEDS) fail(`${where}.embeds: больше ${MAX_EMBEDS} эмбедов`);
  const embeds = (embedsRaw as unknown[]).map((e, i) => normalizeEmbed(e, `${where}.embeds[${i}]`));

  const total = embeds.reduce((sum, e) => sum + embedLength(e), 0);
  if (total > 6000) fail(`${where}: суммарно в эмбедах больше 6000 символов (${total})`);
  if (!pyTruthy(content) && embeds.length === 0) fail(`${where}: нет ни content, ни embeds`);
  return { content: content as string, embeds };
}

/** Разбирает JSON-текст в список сообщений. Бросает MessageJsonError с понятным текстом. */
export function parseMessages(input: string): StoredMessage[] {
  let text = pyStrip(input ?? "");
  if (text.startsWith("```")) text = text.replace(/^```(?:json)?\s*|\s*```$/g, "");
  if (!text) fail("Пустой текст.");
  let data: unknown;
  try {
    data = pyLoads(text, { markFloats: true, bigInts: "bigint" });
  } catch (error) {
    if (error instanceof PyJsonError) {
      fail(`Неверный JSON: ${error.msg} (строка ${error.lineno}, столбец ${error.colno})`);
    }
    throw error;
  }

  let raw: unknown[];
  if (isDict(data) && Array.isArray(data.messages)) raw = data.messages;
  else if (Array.isArray(data)) raw = data;
  else raw = [data];

  if (raw.length === 0) fail("Список сообщений пуст.");
  if (raw.length > MAX_MESSAGES) fail(`Больше ${MAX_MESSAGES} сообщений.`);
  return raw.map((m, i) => normalizeMessage(m, `messages[${i}]`));
}

/** JSON для повторного импорта: одно сообщение без обёртки, несколько — в {"messages": [...]}. */
export function exportMessages(messages: StoredMessage[] | Dict[]): string {
  const clean = (messages as Dict[]).map((m) =>
    Object.fromEntries(Object.entries(m).filter(([, v]) => pyTruthy(v))),
  );
  const payload = clean.length === 1 ? clean[0] : { messages: clean };
  return dumpsPy(payload, { indent: 2 });
}

/** Значение для Discord API: PyFloat и bigint → number. */
export function toPlain(value: unknown): unknown {
  if (value instanceof PyFloat) return value.value;
  if (typeof value === "bigint") return Number(value);
  if (Array.isArray(value)) return value.map(toPlain);
  if (isDict(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, toPlain(v)]));
  return value;
}
