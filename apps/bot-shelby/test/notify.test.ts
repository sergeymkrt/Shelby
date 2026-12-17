/** Оповещения по шаблонам панели и восстановление ника (веб-панель, П6). */
import { COLORS } from "@shelby/core";
import { describe, expect, it, vi } from "vitest";
import { restoreNick } from "../src/modules/departures";
import type { BotContext } from "../src/framework/types";
import { notifyEmbed } from "../src/shared/notify";

function ctxWith(settings: Record<string, unknown>) {
  const logs: [string, string][] = [];
  const ctx = {
    settings: { getSetting: async (k: string, d?: unknown) => (k in settings ? settings[k] : d) },
    logger: { log: async (c: string, a: string) => void logs.push([c, a]) },
    db: { insert: () => ({ values: async () => undefined }) },
  } as unknown as BotContext;
  return { ctx, logs };
}

describe("notifyEmbed", () => {
  it("по умолчанию — как раньше: выговор в ЛС, кик без ЛС", async () => {
    const { ctx } = ctxWith({});
    const warn = await notifyEmbed(ctx, "warn", { reason: "Опоздание" });
    expect(warn?.data).toMatchObject({ title: "Выдан выговор в семье Shelby", description: "Опоздание" });
    expect(warn?.data.color).toBe(COLORS.warning);
    expect(await notifyEmbed(ctx, "kick", { reason: "x" })).toBeNull();
  });
  it("шаблон с панели: свой текст и цвет", async () => {
    const { ctx } = ctxWith({
      notify_templates: {
        kick: { enabled: true, title: "Кик с {server}", text: "{reason} ({moderator})", color: 1 },
      },
    });
    const e = await notifyEmbed(ctx, "kick", { server: "Shelby", reason: "r", moderator: "@m" });
    expect(e?.data).toMatchObject({ title: "Кик с Shelby", description: "r (@m)", color: 1 });
  });
});

describe("restoreNick", () => {
  const row = { inGameNick: "Atario Shelby", realName: "Трофим" } as never;
  it("выключено — ник не трогаем", async () => {
    const { ctx } = ctxWith({});
    const member = { id: "1", nickname: null, setNickname: vi.fn() };
    await restoreNick(ctx, member as never, row);
    expect(member.setNickname).not.toHaveBeenCalled();
  });
  it("включено — ник из дела и запись в лог", async () => {
    const { ctx, logs } = ctxWith({ restore_nick: true });
    const member = { id: "1", nickname: null, setNickname: vi.fn(async () => undefined) };
    await restoreNick(ctx, member as never, row);
    expect(member.setNickname).toHaveBeenCalledWith("Atario Shelby | Трофим", expect.any(String));
    expect(logs).toEqual([["nicknames", "auto_restore"]]);
  });
});
