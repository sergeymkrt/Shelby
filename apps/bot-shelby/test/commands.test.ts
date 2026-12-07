/**
 * JSON регистрации команд старого бота не меняется: fixtures/old-commands.json выгружен из medicine-bot
 * (bot.slash_commands[*].body.to_dict()). Команды, добавленные после перехода, — в NEW_COMMANDS.
 * Изменено намеренно: у /настройки появился параметр «раздел».
 */
import { describe, expect, it } from "vitest";
import { commandPayload } from "../src/framework/commands";
import { MODULES } from "../src/modules";
import fixture from "./fixtures/old-commands.json";

const old = new Map(fixture.commands.map((command) => [command.name, command]));
const all = MODULES.flatMap((module) => module.commands ?? []);
/** Команды, которых не было в старом боте. */
const NEW_COMMANDS = new Set(["панели-обновить"]);
const ours = all.filter((command) => !NEW_COMMANDS.has(command.name));

describe(`команды совпадают со старым ботом (${fixture.source})`, () => {
  it.each(ours.map((command) => [command.name, command] as const))("/%s", (name, command) => {
    expect(old.has(name), `команды /${name} нет в старом боте`).toBe(true);
    expect(JSON.parse(JSON.stringify(commandPayload(command)))).toEqual(old.get(name));
  });

  it("имена команд не повторяются", () => {
    expect(new Set(all.map((c) => c.name)).size).toBe(all.length);
  });

  it("все команды старого бота на месте, новые — в NEW_COMMANDS", () => {
    expect(new Set(ours.map((c) => c.name))).toEqual(new Set(old.keys()));
    expect(
      all
        .filter((c) => NEW_COMMANDS.has(c.name))
        .map((c) => c.name)
        .sort(),
    ).toEqual([...NEW_COMMANDS].sort());
  });
});
