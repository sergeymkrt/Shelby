import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { decodeOAuthState, encodeOAuthState, exchangeWebhookCode, webhookAuthorizeUrl } =
  await import("@/lib/webhook-oauth");

const SERVER = "1578326036201082963";

beforeEach(() => {
  process.env.DATABASE_URL = "mysql://x";
  process.env.BETTER_AUTH_SECRET = "s";
  process.env.BETTER_AUTH_URL = "https://site.example/";
  process.env.DISCORD_CLIENT_ID = "111";
  process.env.DISCORD_CLIENT_SECRET = "secret";
  process.env.EMS_SERVER_ID = SERVER;
});

function reply(body: unknown, status = 200) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
}

const hook = {
  id: "1580000000000000001",
  token: "tok",
  channel_id: "1580000000000000002",
  guild_id: SERVER,
  name: "Shelby",
};

describe("вебхук через Discord OAuth", () => {
  it("state переживает cookie и не принимает мусор", () => {
    const s = { state: "a".repeat(32), name: "заявки", parentName: null };
    expect(decodeOAuthState(encodeOAuthState(s))).toEqual(s);
    expect(decodeOAuthState("не base64")).toBeNull();
    expect(decodeOAuthState(encodeOAuthState({ ...s, state: "коротко" }))).toBeNull();
    expect(decodeOAuthState(undefined)).toBeNull();
  });

  it("ссылка ведёт на сервер EMS с адресом возврата сайта", () => {
    const url = new URL(webhookAuthorizeUrl("st"));
    expect(url.searchParams.get("scope")).toBe("webhook.incoming");
    expect(url.searchParams.get("guild_id")).toBe(SERVER);
    expect(url.searchParams.get("redirect_uri")).toBe("https://site.example/admin/discord/webhook");
  });

  it("код меняется на вебхук канала сервера EMS", async () => {
    const r = await exchangeWebhookCode("c", reply({ access_token: "x", webhook: hook }));
    expect(r).toEqual({
      ok: true,
      webhook: { id: hook.id, token: "tok", channelId: hook.channel_id, guildId: SERVER, name: "Shelby" },
    });
  });

  it("чужой сервер, ошибка Discord и ответ без вебхука — отказ", async () => {
    expect(
      await exchangeWebhookCode("c", reply({ webhook: { ...hook, guild_id: "1580000000000000009" } })),
    ).toEqual({ ok: false, error: "guild" });
    expect(await exchangeWebhookCode("c", reply({ error: "invalid_grant" }, 400))).toEqual({
      ok: false,
      error: "exchange",
    });
    expect(await exchangeWebhookCode("c", reply({ access_token: "x" }))).toEqual({
      ok: false,
      error: "exchange",
    });
  });
});
