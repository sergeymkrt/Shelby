/** Игры и дни рождения против старого бота (fixtures/python-parity.json). */
import { readFileSync } from "node:fs";
import { mskIsoMinutes, parseIso, parseStart, renderBirthdayText } from "@shelby/core";
import { gameNoticeIds, type GameEventRow } from "@shelby/db";
import type { APIEmbed } from "discord.js";
import { describe, expect, it } from "vitest";
import type fixtureData from "../../../packages/core/test/fixtures/python-parity.json";
import { eventComponents, eventEmbed, splitChunks, validUrl } from "../src/modules/games";

const fixtures: typeof fixtureData = JSON.parse(
  readFileSync(new URL("../../../packages/core/test/fixtures/python-parity.json", import.meta.url), "utf8"),
);
const games = fixtures.games;

/** То, что видно в Discord: заголовок, описание, цвет, поля, подпись (картинку образцы не пишут). */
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
  emoji?: { name?: string | null; id?: string | number | null };
}

const buttons = (rows: ButtonView[][]) =>
  rows.map((row) =>
    row.map((c) => ({
      style: c.style,
      label: c.label ?? null,
      custom_id: c.custom_id,
      emoji: c.emoji?.name ?? null,
    })),
  );

describe(`игры совпадают с Python (${fixtures.source})`, () => {
  it.each(games.parse_start)("время $text при $now", ({ now, text, result }) => {
    const [start, error] = parseStart(text, parseIso(now)!);
    expect([start ? mskIsoMinutes(start) : null, error]).toEqual(result);
  });

  it.each(games.events.map((c, i) => [i, c] as const))(
    "анонс %i",
    (_, { event, participants, embed, components }) => {
      const row = {
        id: event.id,
        status: event.status,
        startsAt: event.starts_at,
        gameName: event.game_name,
        authorId: String(event.author_id),
        roleId: event.role_id === null ? null : String(event.role_id),
        extra: event.extra,
        finishedAt: event.finished_at,
        imageUrl: event.image_url,
      } as GameEventRow;
      const ours = eventEmbed(row, participants);
      expect(embedView(ours)).toEqual(embed);
      expect(ours.toJSON().image?.url).toBe(event.image_url || undefined);
      const rows = eventComponents(row, participants.length).map(
        (r) => r.toJSON().components as unknown as ButtonView[],
      );
      expect(buttons(rows)).toEqual(buttons(components as ButtonView[][]));
    },
  );

  it.each(games.notice_ids)("notice_ids $raw", ({ raw, result }) => {
    expect(gameNoticeIds(raw)).toEqual(result);
  });

  it.each(games.chunks.map((c, i) => [i, c] as const))("части тега %i", (_, { text, result }) => {
    expect(splitChunks(text)).toEqual(result);
  });

  it.each(games.valid_url)("ссылка $raw", ({ raw, result }) => {
    expect(validUrl(raw)).toBe(result);
  });

  it.each(games.birthday_text)("поздравление $template, возраст $age", ({ template, age, result }) => {
    expect(
      renderBirthdayText(
        template,
        { mention: "<@798548965258952765>", displayName: "Имя $& $1" },
        age,
        "Shelby $'",
      ),
    ).toBe(result);
  });
});
