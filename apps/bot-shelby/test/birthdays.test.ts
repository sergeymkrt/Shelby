/** Время до следующей проверки дней рождения (раз в день по Москве). */
import { BIRTHDAY_GIFS, birthdayGifUrl } from "@shelby/core";
import type { APIEmbed } from "discord.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BotContext } from "../src/framework/types";
import { msUntilNext, runOnce } from "../src/modules/birthdays";

const people = vi.hoisted(() => ({
  rows: [
    { discordId: "1", birthday: "--12-31" },
    { discordId: "2", birthday: "2000-12-31" },
    { discordId: "3", birthday: "2000-01-01" },
  ],
}));
vi.mock("@shelby/db", async (original) => ({
  ...(await original<object>()),
  listBirthdays: async () => people.rows,
}));

const H = 3_600_000;

describe("msUntilNext", () => {
  it("до 10:00 МСК сегодня", () => {
    expect(msUntilNext("10:00", new Date("2026-12-02T09:00:00+03:00"))).toBe(H);
  });
  it("после 10:00 — завтра", () => {
    expect(msUntilNext("10:00", new Date("2026-12-02T10:00:00+03:00"))).toBe(24 * H);
    expect(msUntilNext("10:00", new Date("2026-12-02T23:00:00+03:00"))).toBe(11 * H);
  });
  it("поздний вечер МСК, когда в UTC ещё прошлый день", () => {
    expect(msUntilNext("02:00", new Date("2026-12-02T01:00:00+03:00"))).toBe(H);
    expect(msUntilNext("00:30", new Date("2026-12-01T23:30:00+03:00"))).toBe(H);
  });
});

describe("runOnce", () => {
  afterEach(() => vi.unstubAllGlobals());

  function setup() {
    const settings: Record<string, unknown> = { birthday_channel_id: "10" };
    const sent: { content: string; embeds: { toJSON(): APIEmbed }[] }[] = [];
    const member = (id: string) => ({
      id,
      displayName: `Имя ${id}`,
      displayAvatarURL: () => "https://cdn.discordapp.com/a.png",
      toString: () => `<@${id}>`,
    });
    const members = new Map(["1", "2", "3"].map((id) => [id, member(id)]));
    const channel = {
      send: async (m: (typeof sent)[number]) => {
        sent.push(m);
        return { url: "https://discord.com/x" };
      },
    };
    const ctx = {
      config: { serverId: "5" },
      settings: {
        getSetting: async (k: string) => settings[k],
        setSetting: async (k: string, v: unknown) => void (settings[k] = v),
      },
      logger: { log: async () => undefined },
      client: {
        guilds: { cache: new Map([["5", { name: "Shelby", members: { cache: members } }]]) },
        channels: { cache: new Map([["10", channel]]) },
      },
    } as unknown as BotContext;
    return { ctx, settings, sent };
  }
  const now = new Date("2026-12-31T12:00:00+03:00");

  it("каждому имениннику — своё пожелание и гифка, один раз в день", async () => {
    vi.stubGlobal("fetch", async () => new Response(null, { status: 200 }));
    const { ctx, settings, sent } = setup();
    await runOnce(ctx, now);
    await runOnce(ctx, now);
    expect(sent.map((m) => m.content)).toEqual(["<@1>", "<@2>"]);
    const [a, b] = sent.map((m) => m.embeds[0]!.toJSON());
    expect(a!.description).toMatch(/<@1>.*ещё один год\.\n\n.+/s);
    expect(b!.description).toContain("26 лет");
    expect(a!.description!.split("\n\n")[1]).not.toBe(b!.description!.split("\n\n")[1]);
    expect(a!.image!.url).not.toBe(b!.image!.url);
    const used = settings.birthday_used as { wishes: number[]; gifs: string[] };
    expect(used.wishes).toHaveLength(2);
    expect(birthdayGifUrl(used.gifs[1]!)).toBe(b!.image!.url);
  });

  it("удалённую гифку пропускает, сбой сети — нет", async () => {
    const dead = BIRTHDAY_GIFS[0]![0];
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes(dead)) return new Response(null, { status: 404 });
      throw new Error("сеть");
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(Math, "random").mockReturnValue(0);
    const { ctx, sent } = setup();
    await runOnce(ctx, now);
    vi.restoreAllMocks();
    expect(sent[0]!.embeds[0]!.toJSON().image!.url).toBe(birthdayGifUrl(BIRTHDAY_GIFS[1]![0]));
    expect(sent[1]!.embeds[0]!.toJSON().image!.url).toBe(birthdayGifUrl(BIRTHDAY_GIFS[2]![0]));
  });
});
