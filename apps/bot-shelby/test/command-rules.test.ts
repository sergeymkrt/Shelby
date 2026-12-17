/** Правила команд с веб-панели: выключение, каналы, задержка (П8). */
import { beforeEach, describe, expect, it } from "vitest";
import {
  CommandBlocked,
  checkCommandRule,
  commandRegistry,
  resetCommandRules,
} from "../src/shared/commandRules";

const CH = "123456789012345678";
function interaction(user = "1", channelId = "555") {
  return {
    commandName: "пинг",
    options: { data: [] },
    user: { id: user, toString: () => `<@${user}>` },
    channelId,
    channel: { isThread: () => false },
    member: null,
    guild: null,
  } as never;
}
const env = (rules: unknown) =>
  ({
    settings: { getSetting: async (k: string) => (k === "command_rules" ? rules : undefined) },
    ownerId: "999",
    serverId: "1",
  }) as never;

describe("checkCommandRule", () => {
  beforeEach(() => resetCommandRules());
  it("без правила — пропускает", async () => {
    await expect(checkCommandRule(interaction(), env(undefined))).resolves.toBeTypeOf("function");
  });
  it("выключена — отказ с эмбедом, владельца не трогает", async () => {
    const e = env({ пинг: { enabled: false } });
    const err = await checkCommandRule(interaction(), e).catch((x) => x);
    expect(err).toBeInstanceOf(CommandBlocked);
    expect((err as CommandBlocked).embed.data.description).toBe("Команда /пинг выключена.");
    await expect(checkCommandRule(interaction("999"), e)).resolves.toBeTypeOf("function");
  });
  it("каналы и задержка", async () => {
    await expect(
      checkCommandRule(interaction("1", "555"), env({ пинг: { channels: [CH] } })),
    ).rejects.toBeInstanceOf(CommandBlocked);
    await expect(
      checkCommandRule(interaction("1", CH), env({ пинг: { channels: [CH] } })),
    ).resolves.toBeTypeOf("function");
    const e = env({ пинг: { cooldown_sec: 10 } });
    const commit = await checkCommandRule(interaction(), e, 0);
    commit();
    await expect(checkCommandRule(interaction(), e, 5000)).rejects.toBeInstanceOf(CommandBlocked);
    await expect(checkCommandRule(interaction("2"), e, 5000)).resolves.toBeTypeOf("function");
    await expect(checkCommandRule(interaction(), e, 10_000)).resolves.toBeTypeOf("function");
  });
  it("реестр: подкоманды полными именами", () => {
    const reg = commandRegistry([
      {
        name: "points",
        commands: [
          {
            name: "баллы",
            description: "Баллы",
            subcommands: [{ name: "выдать", description: "Выдать", run: async () => {} }],
          },
          {
            name: "пинг",
            description: "Пинг",
            options: [{ type: 3, name: "x", description: "X", required: true }],
          },
        ],
      },
    ] as never);
    expect(reg.map((c) => c.name)).toEqual(["баллы выдать", "пинг"]);
    expect(reg[1]!.options).toEqual([{ name: "x", description: "X", required: true }]);
  });
});
