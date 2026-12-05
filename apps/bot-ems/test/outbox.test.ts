import { DiscordAPIError } from "discord.js";
import { describe, expect, it } from "vitest";
import { classifyError, toDiscordMessage } from "../src/outbox";

const apiError = (code: number, message: string) =>
  new DiscordAPIError({ code, message }, code, 403, "POST", "/users/@me/channels", { body: {}, files: [] });

describe("очередь в Discord", () => {
  it("ссылки в embed — полным адресом сайта, упоминания только людей", () => {
    expect(
      toDiscordMessage({ embeds: [{ title: "Т", url: "/notifications" }] }, "http://localhost:3000"),
    ).toEqual({
      content: undefined,
      embeds: [{ title: "Т", url: "http://localhost:3000/notifications" }],
      allowedMentions: { parse: ["users"] },
    });
  });

  it("роль упоминается, только если разрешена в сообщении", () => {
    expect(toDiscordMessage({ content: "<@&123>", mentionRoles: ["123"] }, null).allowedMentions).toEqual({
      parse: ["users"],
      roles: ["123"],
    });
    expect(toDiscordMessage({ content: "<@&123>" }, null).allowedMentions).toEqual({ parse: ["users"] });
  });

  it("закрытые личные сообщения — окончательно, прочее — повторить", () => {
    expect(classifyError(apiError(50007, "Cannot send messages to this user"))).toMatchObject({
      permanent: true,
    });
    expect(classifyError(apiError(130000, "API overloaded"))).toMatchObject({ permanent: false });
    expect(classifyError(new Error("ECONNRESET"))).toEqual({ text: "ECONNRESET", permanent: false });
  });
});
