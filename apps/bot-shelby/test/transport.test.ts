/** Транспорт против старого бота (fixtures/python-parity.json, utils/transport.py). */
import { readFileSync } from "node:fs";
import { parseIso } from "@shelby/core";
import { Collection, type APIEmbed } from "discord.js";
import { describe, expect, it } from "vitest";
import type fixtureData from "../../../packages/core/test/fixtures/python-parity.json";
import {
  canUse,
  DURATIONS,
  durationButtons,
  durationLabel,
  endsAfter,
  extendedEnd,
  kindEmoji,
  limitFromValue,
  panelView,
  reminderComponents,
  ts,
  vehicleLine,
  vehicleRoles,
} from "../src/shared/transport";
import { parseAction } from "../src/modules/transport";

const fixtures: typeof fixtureData = JSON.parse(
  readFileSync(new URL("../../../packages/core/test/fixtures/python-parity.json", import.meta.url), "utf8"),
);
const data = fixtures.transport;

interface PyVehicle {
  id: number;
  name: string;
  kind: string | null;
  plate: string | null;
  role_ids: string | null;
  status: string;
}
const vehicle = (v: PyVehicle) => ({
  id: v.id,
  name: v.name,
  kind: v.kind,
  plate: v.plate,
  roleIds: v.role_ids,
  status: v.status,
});
const booking = (b: { vehicle_id: number; user_id: string; ends_at: string } | null) =>
  b === null ? null : { vehicleId: b.vehicle_id, userId: String(b.user_id), endsAt: b.ends_at };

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
const buttons = (list: { toJSON(): unknown }[]) => list.map((b) => button(b.toJSON() as ButtonView));

describe(`транспорт совпадает с Python (${fixtures.source})`, () => {
  it.each(data.durations)("срок $minutes", ({ minutes, result }) => {
    expect(durationLabel(minutes)).toBe(result);
  });

  it.each(data.kinds)("эмодзи типа $kind", ({ kind, result }) => {
    expect(kindEmoji(kind)).toBe(result);
  });

  it.each(data.roles)("роли машины $role_ids", ({ role_ids, result }) => {
    expect(vehicleRoles({ roleIds: role_ids })).toEqual(result);
  });

  it.each(data.extended)("продление $end на $minutes", ({ end, minutes, now, result }) => {
    expect(extendedEnd(end, minutes, parseIso(now)!)).toBe(result);
  });

  it.each(data.ends_after)("конец брони через $minutes", ({ start, minutes, result }) => {
    expect(endsAfter(parseIso(start)!, minutes)).toBe(result);
  });

  it.each(data.ts)("метка времени $value $style", ({ value, style, result }) => {
    expect(ts(value, style)).toBe(result);
  });

  it.each(data.lines.map((c, i) => [i, c] as const))("строка списка %i", (_, c) => {
    expect(vehicleLine(vehicle(c.vehicle as PyVehicle), booking(c.booking))).toBe(c.result);
  });

  it.each(data.panels.map((c, i) => [i, c] as const))("живой список %i", (_, c) => {
    const ours = panelView(
      (c.vehicles as PyVehicle[]).map(vehicle),
      c.bookings.map((b) => booking(b)!),
      limitFromValue(c.limit),
    );
    expect(embedView(ours.embeds[0]!)).toEqual(c.panel.embed);
    expect(buttons(ours.components[0]!.components)).toEqual((c.panel.components as ButtonView[]).map(button));
  });

  it("кнопки срока и напоминания", () => {
    expect(buttons(durationButtons("vehicle:take:", 7))).toEqual(
      (data.take_buttons as ButtonView[]).map(button),
    );
    expect(buttons(durationButtons("vehicle:ext:", 9, DURATIONS, "+"))).toEqual(
      (data.ext_buttons as ButtonView[]).map(button),
    );
    expect(buttons(reminderComponents(42)[0]!.components)).toEqual(
      (data.reminder as ButtonView[]).map(button),
    );
  });
});

describe("транспорт", () => {
  it("ограничение ролями", () => {
    const member = (ids: string[]) =>
      ({ roles: { cache: new Collection(ids.map((id) => [id, { id }])) } }) as never;
    const limited = { roleIds: "[500]" };
    expect(canUse(limited, member(["500"]))).toBe(true);
    expect(canUse(limited, member(["1"]))).toBe(false);
    expect(canUse({ roleIds: null }, member([]))).toBe(true);
  });

  it("лимит из настройки", () => {
    expect([null, 0, 3, "2", "x", true, 7n].map(limitFromValue)).toEqual([1, 0, 3, 2, 1, 1, 7]);
  });

  it("custom_id кнопок: только числа после действия", () => {
    expect(parseAction("vehicle:take:3:60")).toEqual(["take", [3, 60]]);
    expect(parseAction("vehicle:rel:12")).toEqual(["rel", [12]]);
    expect(parseAction("vehicle:take:x:60")).toBeNull();
    expect(parseAction("vehicle:book")).toBeNull();
  });
});
