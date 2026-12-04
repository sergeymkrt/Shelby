import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config";
import { isEveryone, type MemberLike, memberSnapshot, roleSnapshot } from "../src/snapshot";

const GUILD = "1488650733023789227";

const member = (over: Partial<MemberLike> = {}): MemberLike => ({
  id: "798548965258952765",
  nickname: "PM | Томас Шелби | 104233",
  joinedAt: new Date("2026-12-01T00:00:00Z"),
  user: { username: "tommy", globalName: "Tommy", bot: false },
  roles: {
    cache: new Map([
      [GUILD, {}],
      ["111", {}],
      ["222", {}],
    ]),
  },
  guild: { id: GUILD },
  displayAvatarURL: ({ size }) => `https://cdn.discordapp.com/avatars/x.png?size=${size}`,
  ...over,
});

describe("memberSnapshot", () => {
  it("ник, аватар и роли без @everyone", () => {
    expect(memberSnapshot(member())).toEqual({
      discordId: "798548965258952765",
      username: "tommy",
      globalName: "Tommy",
      serverNick: "PM | Томас Шелби | 104233",
      avatarUrl: "https://cdn.discordapp.com/avatars/x.png?size=128",
      joinedAt: new Date("2026-12-01T00:00:00Z"),
      roleIds: ["111", "222"],
    });
  });

  it("без ника на сервере", () => {
    expect(memberSnapshot(member({ nickname: null })).serverNick).toBeNull();
  });
});

describe("roles", () => {
  it("роль и @everyone", () => {
    const role = { id: "111", name: "EMS", color: 1, position: 5, managed: false, guild: { id: GUILD } };
    expect(roleSnapshot(role)).toEqual({ roleId: "111", name: "EMS", color: 1, position: 5, managed: false });
    expect(isEveryone(role)).toBe(false);
    expect(isEveryone({ ...role, id: GUILD })).toBe(true);
  });
});

describe("loadConfig", () => {
  const ok = { BOT_TOKEN: "t", SERVER_ID: GUILD, DATABASE_URL: "mysql://x" };
  it("обязательные переменные", () => {
    expect(() => loadConfig({})).toThrow(/BOT_TOKEN, SERVER_ID, DATABASE_URL/);
    expect(() => loadConfig({ ...ok, SERVER_ID: "ems" })).toThrow(/SERVER_ID/);
  });
  it("сверка по умолчанию раз в 15 минут", () => {
    expect(loadConfig(ok).syncMinutes).toBe(15);
    expect(loadConfig({ ...ok, SYNC_MINUTES: "5" }).syncMinutes).toBe(5);
    expect(loadConfig({ ...ok, SYNC_MINUTES: "0" }).syncMinutes).toBe(15);
  });
});

describe("каналы сервера EMS", () => {
  it("текстовые и объявлений — для форм, с категорией", async () => {
    const { isFormChannel } = await import("../src/snapshot");
    expect(isFormChannel({ type: 0 })).toBe(true);
    expect(isFormChannel({ type: 5 })).toBe(true);
    expect(isFormChannel({ type: 2 })).toBe(false);
  });

  it("голосовые и трибуны — в кэше для экзаменов, остальное — нет", async () => {
    const { isCachedChannel, isVoiceChannel } = await import("../src/snapshot");
    expect(isVoiceChannel({ type: 2 })).toBe(true);
    expect(isVoiceChannel({ type: 13 })).toBe(true);
    expect(isVoiceChannel({ type: 0 })).toBe(false);
    expect(isCachedChannel({ type: 2 })).toBe(true);
    expect(isCachedChannel({ type: 4 })).toBe(false);
  });

  it("снимок канала", async () => {
    const { channelSnapshot } = await import("../src/snapshot");
    expect(
      channelSnapshot({ id: "1", name: "отчёты-pm", type: 0, rawPosition: 4, parent: { name: "PM" } }),
    ).toEqual({ channelId: "1", name: "отчёты-pm", type: 0, position: 4, parentName: "PM" });
  });
});
