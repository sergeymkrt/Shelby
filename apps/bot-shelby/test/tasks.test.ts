/** Задачи и помощь с БП против старого бота (fixtures/python-parity.json). */
import { readFileSync } from "node:fs";
import { mskIsoformat, parseIso } from "@shelby/core";
import type { BpTicketRow, TaskRow } from "@shelby/db";
import type { APIEmbed } from "discord.js";
import { describe, expect, it } from "vitest";
import type fixtureData from "../../../packages/core/test/fixtures/python-parity.json";
import * as bphelp from "../src/shared/bphelp";
import { panelPayload, taskComponents, taskEmbed, taskRoleIds } from "../src/shared/tasks";

const fixtures: typeof fixtureData = JSON.parse(
  readFileSync(new URL("../../../packages/core/test/fixtures/python-parity.json", import.meta.url), "utf8"),
);
const data = fixtures.tasks;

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
/** Кнопки без ряда (так их передаёт старый бот): один ряд. */
const flat = (components: ButtonView[]) => (components.length ? [components.map(button)] : []);

const id = (v: number | string | null) => (v === null ? null : String(v));

describe(`задачи и помощь с БП совпадают с Python (${fixtures.source})`, () => {
  it.each(data.tasks.map((c, i) => [i, c] as const))(
    "задача %i",
    (_, { row, embed, components, role_ids }) => {
      const task = {
        id: row.id,
        title: row.title,
        description: row.description,
        priority: row.priority,
        authorId: id(row.author_id),
        status: row.status,
        takenBy: id(row.taken_by),
        assigneeUserId: id(row.assignee_user_id),
        assigneeRoleId: id(row.assignee_role_id),
        assigneeRoleIds: row.assignee_role_ids,
      } as TaskRow;
      expect(embedView(taskEmbed(task))).toEqual(embed);
      expect(rows(taskComponents(task))).toEqual(components.map((r) => (r as ButtonView[]).map(button)));
      expect(taskRoleIds(task)).toEqual(role_ids);
    },
  );

  it("панели задач и помощи с БП", () => {
    for (const [ours, python] of [
      [panelPayload(), data.tasks_panel],
      [bphelp.panelPayload(), data.bp_panel],
    ] as const) {
      expect(embedView(ours.embeds[0]!)).toEqual(python.embed);
      expect(rows(ours.components)).toEqual(flat(python.components as ButtonView[]));
    }
  });

  it.each(data.tickets.map((c, i) => [i, c] as const))(
    "заявка %i",
    (_, { row, image, image_out, embed, components }) => {
      const ticket = {
        id: row.id,
        title: row.title,
        description: row.description,
        authorId: id(row.author_id),
        status: row.status,
        closedBy: id(row.closed_by),
      } as BpTicketRow;
      const ours = bphelp.ticketEmbed(ticket, image);
      expect(embedView(ours)).toEqual(embed);
      expect(ours.toJSON().image?.url ?? null).toBe(image_out);
      expect(rows(bphelp.ticketComponents(ticket))).toEqual(flat(components as ButtonView[]));
    },
  );

  it.each(data.cutoff)("начало суток для $now", ({ now, result }) => {
    expect(mskIsoformat(bphelp.resetCutoff(parseIso(now)!))).toBe(result);
  });

  it.each(data.threads)("заявка-ветка $thread, панель $panel", ({ thread, panel, result }) => {
    const view = { id: String(thread.id), ownerId: String(thread.owner_id), name: thread.name };
    expect(bphelp.isTicketThread(view, "1", panel ? String(panel) : null)).toBe(result);
  });
});
