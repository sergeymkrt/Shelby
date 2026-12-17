/** Автомодерация: определение нарушений (веб-панель, П7). */
import { automodConfig } from "@shelby/core";
import { beforeEach, describe, expect, it } from "vitest";
import { detect, resetAutomodState } from "../src/modules/automod";

const msg = (content: string, now: number, channelId = "1") => ({
  content,
  channelId,
  authorId: "9",
  canEveryone: false,
  now,
});

describe("detect", () => {
  beforeEach(() => resetAutomodState());
  it("повторы: третье одинаковое за минуту", () => {
    const cfg = automodConfig("repeat", {});
    expect(detect("repeat", cfg, msg("Привет", 0))).toBeNull();
    expect(detect("repeat", cfg, msg("привет ", 1000))).toBeNull();
    expect(detect("repeat", cfg, msg("ПРИВЕТ", 2000))).toBe("повтор 3 раз");
    resetAutomodState();
    detect("repeat", cfg, msg("a", 0));
    detect("repeat", cfg, msg("a", 1000));
    expect(detect("repeat", cfg, msg("a", 120_000))).toBeNull();
  });
  it("ловушка и упоминания", () => {
    const trap = automodConfig("trap", { trap: { channels: ["123456789012345678"] } });
    expect(detect("trap", trap, msg("", 0, "123456789012345678"))).toBe("сообщение в канале-ловушке");
    expect(detect("trap", trap, msg("x", 0, "2"))).toBeNull();
    const m = automodConfig("mentions", {});
    expect(detect("mentions", m, msg("@everyone", 0))).toBe("@everyone/@here без права");
  });
});
