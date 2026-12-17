import { describe, expect, it } from "vitest";
import {
  automodConfig,
  capsPercent,
  checkAutomodConfig,
  checkLadder,
  countEmoji,
  countMentions,
  DEFAULT_LADDER,
  findInvite,
  findLink,
  findScam,
  type Ladder,
  ladderStep,
  parseLadder,
  zalgoRun,
} from "../src";

describe("проверки фильтров", () => {
  it("ссылки и разрешённые домены", () => {
    expect(findLink("смотри https://www.youtube.com/watch?v=1", ["youtube.com"])).toBeNull();
    expect(findLink("https://m.youtube.com/x", ["youtube.com"])).toBeNull();
    expect(findLink("тут http://evil.ru/a и всё", ["youtube.com"])).toBe("evil.ru");
    expect(findLink("без ссылок", [])).toBeNull();
  });
  it("приглашения", () => {
    expect(findInvite("заходи discord.gg/abc123")).toBe("discord.gg/abc123");
    expect(findInvite("https://discord.com/invite/xyz")).toBe("discord.com/invite/xyz");
    expect(findInvite("https://discord.com/channels/1/2")).toBeNull();
  });
  it("скам: поддельные домены и Nitro", () => {
    expect(findScam("https://dlscord-gift.com/n", [])).toBe("dlscord-gift.com");
    expect(findScam("https://steamcomrnunity.ru/x", ["steamcomrnunity.ru"])).toBe("steamcomrnunity.ru");
    expect(findScam("https://discord.com/channels/1", [])).toBeNull();
    expect(findScam("Free Nitro тут https://x.io", [])).toBe("бесплатный Nitro со ссылкой");
  });
  it("капс, эмодзи, упоминания, zalgo", () => {
    expect(capsPercent("ПРИВЕТ ВСЕМ ДРУЗЬЯ", 10)).toBe(100);
    expect(capsPercent("Короткий", 10)).toBeNull();
    expect(countEmoji("😀😀 <:pepe:123456789012345678> 👍🏻 ❤️")).toBe(5);
    expect(countMentions("<@1> <@!2> <@&3> <@1> @everyone")).toEqual({ people: 3, everyone: true });
    expect(zalgoRun("h̸̡̢̛e̵l")).toBe(4);
  });
});

describe("настройки фильтра", () => {
  it("умолчания и сохранённое", () => {
    const c = automodConfig("caps", {
      caps: { enabled: true, percent: 90, exempt_roles: [123456789012345678n] },
    });
    expect(c).toMatchObject({
      enabled: true,
      percent: 90,
      min_letters: 10,
      delete: true,
      exempt_roles: ["123456789012345678"],
    });
    expect(automodConfig("trap", undefined)).toMatchObject({
      enabled: false,
      timeout_minutes: 1440,
      channels: [],
    });
  });
  it("проверка с сайта", () => {
    const base = { enabled: true, delete: true, timeout_minutes: 0 };
    expect(checkAutomodConfig("caps", { ...base, min_letters: 5, percent: 40 })).toHaveProperty("error");
    expect(
      checkAutomodConfig("links", { ...base, allow: ["https://www.YouTube.com/", "не домен"] }),
    ).toHaveProperty("error");
    expect(checkAutomodConfig("links", { ...base, allow: ["https://www.YouTube.com/"] })).toMatchObject({
      value: { allow: ["youtube.com"] },
    });
    expect(checkAutomodConfig("trap", { ...base })).toHaveProperty("error");
    expect(checkAutomodConfig("invites", { enabled: true, timeout_minutes: 0 })).toHaveProperty("error");
  });
});

describe("ступени наказаний", () => {
  const ladder: Ladder = {
    steps: [{ action: "dm" }, { action: "timeout", minutes: 10 }],
    after: "repeat_last",
    expire_days: 0,
  };
  it("по номеру предупреждения", () => {
    expect(ladderStep(ladder, 1)).toEqual({ step: { action: "dm" }, index: 0, reset: "none" });
    expect(ladderStep(ladder, 2).index).toBe(1);
    expect(ladderStep(ladder, 5)).toMatchObject({ index: 1, reset: "none" });
    expect(ladderStep({ ...ladder, after: "keep" }, 3)).toEqual({ step: null, index: null, reset: "none" });
    expect(ladderStep({ ...ladder, after: "reset_all" }, 2).reset).toBe("all");
    expect(ladderStep({ ...ladder, after: "reset_keep_last" }, 2).reset).toBe("keep_last");
    expect(ladderStep({ ...ladder, steps: [] }, 1).step).toBeNull();
  });
  it("разбор и проверка", () => {
    expect(parseLadder(null)).toEqual(DEFAULT_LADDER);
    expect(checkLadder({ steps: [{ action: "warning", duration: "5 лет" }], after: "keep" })).toHaveProperty(
      "error",
    );
    expect(checkLadder({ steps: [{ action: "timeout", minutes: 0 }], after: "keep" })).toHaveProperty(
      "error",
    );
    expect(
      checkLadder({
        steps: [{ action: "warning", duration: "2 н" }, { action: "kick" }],
        after: "reset_all",
        expire_days: 7,
      }),
    ).toEqual({
      value: {
        steps: [{ action: "warning", duration: "2 н" }, { action: "kick" }],
        after: "reset_all",
        expire_days: 7,
      },
    });
  });
});
