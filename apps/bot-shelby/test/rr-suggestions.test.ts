/** Роли за реакцию и предложения против старого бота (fixtures/python-parity.json). */
import { readFileSync } from "node:fs";
import type { RrItemRow, RrPanelRow, SuggestionRow } from "@shelby/db";
import type { APIEmbed } from "discord.js";
import { describe, expect, it } from "vitest";
import type fixtureData from "../../../packages/core/test/fixtures/python-parity.json";
import { suggestionComponents, suggestionEmbed } from "../src/modules/suggestions";
import { emojiKey, emojiString, panelComponents, panelEmbed, parseEmoji } from "../src/shared/reactionroles";

const fixtures: typeof fixtureData = JSON.parse(
  readFileSync(new URL("../../../packages/core/test/fixtures/python-parity.json", import.meta.url), "utf8"),
);

/** То, что видно в Discord: заголовок, описание, цвет, поля, подпись (без времени). */
function embedView(embed: { toJSON(): APIEmbed }) {
  const data = embed.toJSON();
  const view: Record<string, unknown> = {};
  for (const key of ["title", "description", "color", "fields", "footer"] as const) {
    if (data[key] !== undefined && data[key] !== null) view[key] = data[key];
  }
  if (view.footer) view.footer = { text: (view.footer as { text: string }).text };
  return view;
}

interface ButtonView {
  style?: number;
  label?: string;
  custom_id?: string;
  emoji?: { name?: string | null; id?: string | null; animated?: boolean };
}

/** Кнопки: стиль, подпись, custom_id, эмодзи (id строкой). */
function buttonsView(rows: { toJSON(): { components: unknown[] } }[]) {
  return rows.map((row) =>
    (row.toJSON().components as ButtonView[]).map((c) => ({
      style: c.style,
      label: c.label ?? null,
      custom_id: c.custom_id,
      emoji: c.emoji ? { name: c.emoji.name ?? null, id: c.emoji.id ?? null } : null,
    })),
  );
}

function pythonButtons(rows: unknown[][]) {
  return rows.map((row) =>
    (row as ButtonView[]).map((c) => ({
      style: c.style,
      label: c.label ?? null,
      custom_id: c.custom_id,
      emoji: c.emoji
        ? {
            name: c.emoji.name ?? null,
            id: c.emoji.id === null || c.emoji.id === undefined ? null : String(c.emoji.id),
          }
        : null,
    })),
  );
}

describe(`роли за реакцию и предложения совпадают с Python (${fixtures.source})`, () => {
  it.each(fixtures.emojis)("эмодзи %j", ({ raw, str, key }) => {
    const parsed = parseEmoji(raw);
    expect(parsed ? emojiString(parsed) : null).toBe(str);
    expect(emojiKey(raw)).toBe(key);
  });

  const rr = fixtures.rr;
  const panel = { ...rr.panel, channelId: null, messageId: null } as unknown as RrPanelRow;
  const items = rr.items.map((i) => ({
    roleId: String(i.role_id),
    emoji: i.emoji,
    label: i.label,
  })) as RrItemRow[];

  it("эмбед панели ролей", () => {
    expect(embedView(panelEmbed(panel, items))).toEqual(rr.embed_buttons);
    expect(embedView(panelEmbed({ ...panel, mode: "REACTIONS", description: null }, items))).toEqual(
      rr.embed_reactions,
    );
    expect(embedView(panelEmbed(panel, []))).toEqual(rr.embed_empty);
  });

  it("кнопки панели ролей", () => {
    expect(buttonsView(panelComponents(panel, items))).toEqual(pythonButtons(rr.components));
  });

  it.each(fixtures.suggestions)("предложение %#", ({ row, embed, components }) => {
    const suggestion = {
      id: row.id,
      title: row.title,
      text: row.text,
      authorId: String(row.author_id),
      status: row.status,
      decidedBy: row.decided_by === null ? null : String(row.decided_by),
      decisionComment: row.decision_comment,
    } as unknown as SuggestionRow;
    expect(embedView(suggestionEmbed(suggestion, 3, 1))).toEqual(embed);
    expect(buttonsView(suggestionComponents(suggestion, 3, 1))).toEqual(pythonButtons(components));
  });
});
