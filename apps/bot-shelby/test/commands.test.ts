/**
 * JSON регистрации команд должен совпадать с тем, что отправляет старый бот (disnake):
 * fixtures/old-commands.json выгружен из medicine-bot (bot.slash_commands[*].body.to_dict()).
 * Каждый перенесённый модуль автоматически попадает в эту проверку.
 */
import { describe, expect, it } from "vitest";
import { commandPayload } from "../src/framework/commands";
import { MODULES } from "../src/modules";
import fixture from "./fixtures/old-commands.json";

const old = new Map(fixture.commands.map((command) => [command.name, command]));
const ours = MODULES.flatMap((module) => module.commands ?? []);

describe(`команды совпадают со старым ботом (${fixture.source})`, () => {
  it.each(ours.map((command) => [command.name, command] as const))("/%s", (name, command) => {
    expect(old.has(name), `команды /${name} нет в старом боте`).toBe(true);
    expect(JSON.parse(JSON.stringify(commandPayload(command)))).toEqual(old.get(name));
  });

  it("имена команд не повторяются", () => {
    expect(new Set(ours.map((c) => c.name)).size).toBe(ours.length);
  });

  it("перенесено команд из старого бота", () => {
    // Растёт по мере переноса модулей (шаг 5). Когда станет равно — все команды на месте.
    expect(ours.length).toBeLessThanOrEqual(old.size);
    console.info(`Команд перенесено: ${ours.length} из ${old.size}`);
  });
});
