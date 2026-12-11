import { describe, expect, it } from "vitest";
import { isDiscordId, parseWebhookUrl } from "../src/site";

describe("вебхуки каналов", () => {
  const token = "AbC_def-123456789012345678901234567890";
  it("ссылка вебхука Discord → ID и секрет", () => {
    expect(parseWebhookUrl(`https://discord.com/api/webhooks/123456789012345678/${token}`)).toEqual({
      id: "123456789012345678",
      token,
    });
    expect(
      parseWebhookUrl(` https://ptb.discordapp.com/api/v10/webhooks/123456789012345678/${token}/ `),
    ).toEqual({
      id: "123456789012345678",
      token,
    });
  });

  it("не вебхук Discord — null", () => {
    expect(parseWebhookUrl(`http://discord.com/api/webhooks/123456789012345678/${token}`)).toBeNull();
    expect(parseWebhookUrl(`https://evil.com/api/webhooks/123456789012345678/${token}`)).toBeNull();
    expect(
      parseWebhookUrl(`https://discord.com.evil.com/api/webhooks/123456789012345678/${token}`),
    ).toBeNull();
    expect(parseWebhookUrl("https://discord.com/api/webhooks/123/abc")).toBeNull();
  });

  it("ID Discord — 17–20 цифр", () => {
    expect(isDiscordId("123456789012345678")).toBe(true);
    expect(isDiscordId("12345")).toBe(false);
  });
});
