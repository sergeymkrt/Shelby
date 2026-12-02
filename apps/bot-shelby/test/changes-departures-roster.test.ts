/** Смена ника и фракции, уход участников и состав против старого бота (fixtures/python-parity.json). */
import { readFileSync } from "node:fs";
import { baseEmbed } from "@shelby/discord";
import type { ChangeRequestRow, TaskRow } from "@shelby/db";
import type { APIEmbed } from "discord.js";
import { describe, expect, it } from "vitest";
import type fixtureData from "../../../packages/core/test/fixtures/python-parity.json";
import { decisionDm } from "../src/modules/changerequests";
import { daysBetween, pluralDays, tasksText, who } from "../src/modules/departures";
import { panelPayload, requestComponents, requestEmbed } from "../src/shared/changerequests";
import { getRosterRoles, rosterPages, rosterSections, type RosterMember } from "../src/shared/roster";

const fixtures: typeof fixtureData = JSON.parse(
  readFileSync(new URL("../../../packages/core/test/fixtures/python-parity.json", import.meta.url), "utf8"),
);
const data = fixtures.item13;

function embedView(embed: { toJSON(): APIEmbed }) {
  const json = embed.toJSON();
  const view: Record<string, unknown> = {};
  for (const key of ["title", "description", "color", "fields", "footer"] as const) {
    if (json[key] !== undefined && json[key] !== null) view[key] = json[key];
  }
  if (view.footer) view.footer = { text: (view.footer as { text: string }).text };
  return view;
}

interface ButtonView {
  style?: number;
  label?: string;
  custom_id?: string;
  emoji?: { name?: string | null };
}
const button = (c: ButtonView) => ({
  style: c.style,
  label: c.label ?? null,
  custom_id: c.custom_id,
  emoji: c.emoji?.name ?? null,
});
const rows = (components: { toJSON(): { components: unknown[] } }[]) =>
  components.map((r) => (r.toJSON().components as ButtonView[]).map(button));

const id = (v: number | string | null) => (v === null ? null : String(v));

function request(row: (typeof data.requests)[number]["row"]): ChangeRequestRow {
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    userId: id(row.user_id),
    oldValue: row.old_value,
    newValue: row.new_value,
    reason: row.reason,
    reviewedBy: id(row.reviewed_by),
    reviewComment: row.review_comment,
  } as ChangeRequestRow;
}

describe(`заявки на смену, уход и состав совпадают с Python (${fixtures.source})`, () => {
  it.each(data.requests.map((c, i) => [i, c] as const))(
    "заявка %i",
    (_, { row, real_name, embed, components }) => {
      expect(embedView(requestEmbed(request(row), real_name))).toEqual(embed);
      expect(rows(requestComponents(request(row)))).toEqual(
        components.map((r) => (r as ButtonView[]).map(button)),
      );
    },
  );

  it("панель заявок", () => {
    const panel = panelPayload();
    expect(embedView(panel.embeds[0]!)).toEqual(data.change_panel.embed);
    expect(rows(panel.components)).toEqual([(data.change_panel.components as ButtonView[]).map(button)]);
  });

  it.each(data.decision_dm.map((c, i) => [i, c] as const))(
    "ЛС о решении %i",
    (_, { row, comment, embed }) => {
      const [title, text, color] = decisionDm(request(row as never), comment);
      expect(embedView(baseEmbed(title, text, color))).toEqual(embed);
    },
  );

  it.each(data.days_between)("дней с $start", ({ start, result }) => {
    expect(daysBetween(start, new Date(data.days_now))).toBe(result);
  });

  it.each(data.plural_days)("$n дней", ({ n, result }) => {
    expect(pluralDays(n)).toBe(result);
  });

  it.each(data.tasks_text.map((c, i) => [i, c] as const))(
    "незавершённые задачи %i",
    (_, { rows: tasks, result }) => {
      const view = tasks.map((t) => ({
        id: t.id,
        title: t.title,
        priority: t.priority,
        status: t.status,
        channelId: id(t.channel_id),
      })) as TaskRow[];
      expect(tasksText(view)).toBe(result);
    },
  );

  it.each(data.who)("ник и статик $row", ({ row, result }) => {
    expect(who({ inGameNick: row.in_game_nick, static: row.static })).toBe(result);
  });

  it.each(data.roster_roles)("роли состава $value", async ({ value, result }) => {
    const settings = { getSetting: async (_key: string, def?: unknown) => (value === null ? def : value) };
    expect(Object.fromEntries(await getRosterRoles(settings))).toEqual(result);
  });

  it.each(data.roster.map((c, i) => [i, c] as const))(
    "состав %i",
    (_, { members, mapping, chief, limit, pages }) => {
      const list: RosterMember[] = members.map(([mid, name, roles]) => [
        mid as string,
        name as string,
        new Set(roles as string[]),
      ]);
      const sections = rosterSections(list, new Map(Object.entries(mapping)), chief);
      expect(rosterPages(sections, limit)).toEqual(pages);
    },
  );
});
