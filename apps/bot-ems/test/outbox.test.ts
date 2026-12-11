import { DiscordAPIError } from "discord.js";
import { describe, expect, it } from "vitest";
import { classifyError, nextRoles, OutboxRefused, toDiscordMessage, unmappedRoles } from "../src/outbox";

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

  it("кнопки — ссылки на сайт по 5 в ряд; без адреса сайта относительные убираются", () => {
    const buttons = Array.from({ length: 7 }, (_, i) => ({ label: `К${i}`, url: `/p${i}`, emoji: "📕" }));
    const rows = toDiscordMessage({ buttons }, "https://shelby.example").components!.map(
      (r) => ("toJSON" in r ? r.toJSON() : r) as unknown as { components: Record<string, unknown>[] },
    );
    expect(rows.map((r) => r.components.length)).toEqual([5, 2]);
    expect(rows[0]!.components[0]).toMatchObject({
      type: 2,
      style: 5,
      label: "К0",
      url: "https://shelby.example/p0",
      emoji: { name: "📕" },
    });
    expect(toDiscordMessage({ buttons }, null).components).toBeUndefined();
  });

  it("роль упоминается, только если разрешена в сообщении", () => {
    expect(toDiscordMessage({ content: "<@&123>", mentionRoles: ["123"] }, null).allowedMentions).toEqual({
      parse: ["users"],
      roles: ["123"],
    });
    expect(toDiscordMessage({ content: "<@&123>" }, null).allowedMentions).toEqual({ parse: ["users"] });
  });

  it("смена ролей: чужие роли на месте, лишнее снято, без перемен — ничего", () => {
    const change = { add: ["di"], remove: ["pm", "in"] };
    expect(nextRoles(["all", "ems", "pm"], change, "all")).toEqual(["ems", "di"]);
    expect(nextRoles(["all", "ems", "di"], change, "all")).toBeNull();
  });

  it("смена ролей: только сопоставленные роли EMS, отказ — окончательно", () => {
    const mapped = new Set(["ems", "pm", "di"]);
    expect(unmappedRoles({ add: ["di"], remove: ["pm"] }, mapped)).toEqual([]);
    expect(unmappedRoles({ add: ["admin", "di"], remove: ["admin"] }, mapped)).toEqual(["admin"]);
    expect(classifyError(new OutboxRefused("нет"))).toEqual({ text: "нет", permanent: true });
  });

  it("закрытые личные сообщения — окончательно, прочее — повторить", () => {
    expect(classifyError(apiError(50007, "Cannot send messages to this user"))).toMatchObject({
      permanent: true,
    });
    expect(classifyError(apiError(130000, "API overloaded"))).toMatchObject({ permanent: false });
    expect(classifyError(new Error("ECONNRESET"))).toEqual({ text: "ECONNRESET", permanent: false });
  });
});
