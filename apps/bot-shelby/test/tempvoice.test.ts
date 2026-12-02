/** Панель временного канала против старого бота (fixtures/python-parity.json). */
import { readFileSync } from "node:fs";
import { PermissionsBitField } from "discord.js";
import { describe, expect, it } from "vitest";
import type fixtureData from "../../../packages/core/test/fixtures/python-parity.json";
import { OWNER_ALLOW, panelComponents, panelEmbed } from "../src/modules/tempvoice";

const fixtures: typeof fixtureData = JSON.parse(
  readFileSync(new URL("../../../packages/core/test/fixtures/python-parity.json", import.meta.url), "utf8"),
);
const tv = fixtures.tempvoice;

/** Поля компонента без id (disnake ставит 0, Discord назначает сам) и required (в сообщениях не действует). */
function view(component: Record<string, unknown>) {
  const { id: _id, disabled = false, required, ...rest } = component;
  void _id;
  void required;
  return { ...rest, disabled };
}

describe(`временные каналы совпадают с Python (${fixtures.source})`, () => {
  it("эмбед панели", () => {
    const data = panelEmbed("798548965258952765").toJSON();
    expect({
      title: data.title,
      description: data.description,
      color: data.color,
      footer: { text: data.footer?.text },
    }).toEqual(tv.embed);
  });

  it("кнопки и списки панели", () => {
    const rows = panelComponents().map((row) =>
      row.toJSON().components.map((c) => view(c as unknown as Record<string, unknown>)),
    );
    const expected = tv.components.map((row) => (row as Record<string, unknown>[]).map(view));
    expect(rows).toEqual(expected);
  });

  it("права владельца", () => {
    expect(new PermissionsBitField(OWNER_ALLOW).bitfield.toString()).toBe(tv.owner_allow);
    expect(tv.owner_deny).toBe("0");
  });
});
