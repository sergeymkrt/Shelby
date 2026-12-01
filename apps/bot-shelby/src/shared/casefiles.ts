/**
 * Панель личных дел для руководства: публичная кнопка, список дел и поиск (utils/casefiles.py).
 * Кнопки панели обрабатывает модуль casefiles по префиксу custom_id `case:` (работают после перезапуска).
 */
import { casefold, charLength, PY_SPACE, pyStrip, sliceChars } from "@shelby/core";
import type { CaseFileRow } from "@shelby/db";
import { infoEmbed } from "@shelby/discord";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, type EmbedBuilder } from "discord.js";

export const PREFIX = "case:";
export const OPEN_ID = "case:open";
export const SHOW_PREFIX = "case:show:";

export const PAGE_SIZE = 25; // опций в выпадающем списке Discord
export const MAX_RESULTS = 10;
export const QUERY_MAX = 100;

const STATUS_EMOJI: Record<string, string> = { active: "🟢", left: "🚪", banned: "⛔", rejected: "❌" };
const STATUS_ORDER: Record<string, number> = { active: 0, left: 1, banned: 2, rejected: 3 };

export function panelPayload(): { embeds: EmbedBuilder[]; components: ActionRowBuilder<ButtonBuilder>[] } {
  const embed = infoEmbed(
    "📁 ЛИЧНЫЕ ДЕЛА | Панель руководства",
    "Здесь руководство смотрит личные дела участников семьи.\n\n" +
      "Нажми кнопку ниже: откроется список дел (видишь его только ты). Выбери человека в списке " +
      "или найди его по нику в игре, имени, статику, Discord ID или username.",
  );
  const button = new ButtonBuilder()
    .setLabel("Открыть панель дел")
    .setEmoji("📁")
    .setStyle(ButtonStyle.Primary)
    .setCustomId(OPEN_ID);
  return { embeds: [embed], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button)] };
}

export function statusEmoji(status: string | null | undefined): string {
  return STATUS_EMOJI[status ?? ""] ?? "⚪";
}

const statusOrder = (status: string | null) => STATUS_ORDER[status ?? ""] ?? 9;

/** «Ник в игре | Имя» из дела; без ника — ник на сервере, global name или username. */
export function displayName(row: CaseFileRow, serverName?: string | null): string {
  const nick = row.inGameNick || serverName || row.globalName || row.username || row.discordId;
  if (row.realName && row.inGameNick) return `${nick} | ${row.realName}`;
  return nick;
}

export function optionDescription(row: CaseFileRow): string {
  const parts: string[] = [];
  if (row.static) parts.push(`Статик ${row.static}`);
  if (row.username) parts.push(`@${row.username}`);
  parts.push(row.discordId);
  return sliceChars(parts.join(" · "), 100);
}

/** Сравнение строк по кодовым точкам, как в Python. */
function comparePy(a: string, b: string): number {
  const x = Array.from(a);
  const y = Array.from(b);
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const d = x[i]!.codePointAt(0)! - y[i]!.codePointAt(0)!;
    if (d !== 0) return d;
  }
  return x.length - y.length;
}

/** Сначала активные, затем ушедшие, забаненные, отклонённые; внутри — по алфавиту. */
export function sortRows(rows: CaseFileRow[], names: Map<string, string> = new Map()): CaseFileRow[] {
  return [...rows].sort(
    (a, b) =>
      statusOrder(a.status) - statusOrder(b.status) ||
      comparePy(
        casefold(displayName(a, names.get(a.discordId))),
        casefold(displayName(b, names.get(b.discordId))),
      ),
  );
}

export function pageCount(total: number): number {
  return Math.max(1, Math.ceil(total / PAGE_SIZE));
}

function norm(value: unknown): string {
  return pyStrip(casefold(String(value ?? "")).replaceAll("ё", "е"));
}

// Разделители слов [\s|_.\-]+ из Python (дефис — в конце класса).
const WORD_SPLIT = new RegExp(`[${PY_SPACE}|_.-]+`, "u");

/**
 * Дела, подходящие под запрос: ник в игре, имя, статик, Discord ID (или упоминание), username, global name,
 * ник на сервере. Сначала точные совпадения, потом по началу, потом по части.
 */
export function searchRows(
  rows: CaseFileRow[],
  query: string,
  names: Map<string, string> = new Map(),
): CaseFileRow[] {
  let q = norm(query).replace(/^@+/, "");
  if (!q) return [];
  const mention = /^<@!?(\d+)>$/.exec(q);
  if (mention) q = mention[1]!;

  const scored: [number, CaseFileRow][] = [];
  for (const row of rows) {
    const discordId = row.discordId;
    if (q === discordId) {
      scored.push([0, row]);
      continue;
    }
    const fields = [
      row.inGameNick,
      row.realName,
      row.static,
      row.username,
      row.globalName,
      names.get(discordId),
    ]
      .filter((v) => v)
      .map(norm);
    let best: number | null = null;
    for (const value of fields) {
      if (value === q) {
        best = 0;
        break;
      }
      const words = value.split(WORD_SPLIT);
      if (value.startsWith(q) || words.some((w) => w.startsWith(q)))
        best = best === null ? 1 : Math.min(best, 1);
      else if (value.includes(q)) best = best === null ? 2 : best;
    }
    // Часть Discord ID ищем, только если запрос похож на ID, а не на короткий статик.
    if (best === null && charLength(q) >= 6 && /^\p{Nd}+$/u.test(q) && discordId.includes(q)) best = 3;
    if (best !== null) scored.push([best, row]);
  }
  scored.sort((a, b) => a[0] - b[0] || statusOrder(a[1].status) - statusOrder(b[1].status));
  return scored.map(([, row]) => row);
}

/** Ответ на поиск 2+ результатов: список и кнопка «Открыть» на каждого (не больше MAX_RESULTS). */
export function resultsPayload(rows: CaseFileRow[], query: string, names: Map<string, string> = new Map()) {
  const shown = rows.slice(0, MAX_RESULTS);
  const lines = shown.map(
    (r, i) =>
      `\`${i + 1}.\` ${statusEmoji(r.status)} **${displayName(r, names.get(r.discordId))}** · <@${r.discordId}>` +
      (r.static ? ` · статик \`${r.static}\`` : ""),
  );
  let text = lines.join("\n");
  if (rows.length > MAX_RESULTS)
    text += `\n\nНайдено ${rows.length}, показаны первые ${MAX_RESULTS}. Уточните запрос.`;
  const embed = infoEmbed(`🔍 Поиск: ${sliceChars(query, 200)}`, text);
  const buttons = shown.map((r, i) =>
    new ButtonBuilder()
      .setLabel(`${i + 1}. Открыть`)
      .setEmoji("📁")
      .setStyle(ButtonStyle.Secondary)
      .setCustomId(`${SHOW_PREFIX}${r.discordId}`),
  );
  const components: ActionRowBuilder<ButtonBuilder>[] = [];
  for (let i = 0; i < buttons.length; i += 5) {
    components.push(new ActionRowBuilder<ButtonBuilder>().addComponents(buttons.slice(i, i + 5)));
  }
  return { embeds: [embed], components };
}
