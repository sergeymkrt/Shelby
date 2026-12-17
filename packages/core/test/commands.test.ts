import { describe, expect, it } from "vitest";
import { checkCommandRule, commandRule, parseCommandRegistry, ruleValue } from "../src";

const ID = "123456789012345678";

describe("правила команд", () => {
  it("по умолчанию — без ограничений; значение настройки — только отличия", () => {
    const r = commandRule(undefined, "пинг");
    expect(r).toEqual({ enabled: true, channels: [], cooldown_sec: 0, reply: null });
    expect(ruleValue(r)).toBeNull();
    expect(ruleValue({ ...r, enabled: false, channels: [ID] })).toEqual({
      enabled: false,
      channels: [BigInt(ID)],
    });
    expect(commandRule({ пинг: { enabled: false, channels: [ID], cooldown_sec: 5 } }, "пинг")).toMatchObject({
      enabled: false,
      channels: [ID],
      cooldown_sec: 5,
    });
  });
  it("проверка с сайта", () => {
    expect(
      checkCommandRule("пинг", { enabled: true, channels: [], cooldown_sec: -1, reply: null }),
    ).toHaveProperty("error");
    expect(
      checkCommandRule("настройки", { enabled: false, channels: [], cooldown_sec: 0, reply: null }),
    ).toHaveProperty("error");
    expect(
      checkCommandRule("пинг", {
        enabled: true,
        channels: [],
        cooldown_sec: 0,
        reply: { title: "Нет", text: "{oops}" },
      }),
    ).toHaveProperty("error");
    expect(
      checkCommandRule("баллы выдать", {
        enabled: false,
        channels: [ID],
        cooldown_sec: "10",
        reply: { title: "Нельзя", text: "{reason}", color: "#ff0000" },
      }),
    ).toEqual({
      value: {
        enabled: false,
        channels: [ID],
        cooldown_sec: 10,
        reply: { title: "Нельзя", text: "{reason}", color: 0xff0000 },
      },
    });
  });
  it("реестр", () => {
    expect(
      parseCommandRegistry([
        { name: "пинг", description: "x", module: "core", options: [{ name: "a", required: true }] },
        5,
      ]),
    ).toEqual([
      {
        name: "пинг",
        description: "x",
        module: "core",
        options: [{ name: "a", description: "", required: true }],
      },
    ]);
  });
});
