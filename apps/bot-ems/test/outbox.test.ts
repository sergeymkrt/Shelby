import { describe, expect, it } from "vitest";
import {
  classifyError,
  createWebhookClient,
  OutboxRefused,
  toWebhookBody,
  WebhookError,
} from "../src/outbox";

describe("очередь в Discord вебхуками", () => {
  it("ссылки в embed — полным адресом сайта, упоминания только людей", () => {
    expect(
      toWebhookBody({ embeds: [{ title: "Т", url: "/notifications" }] }, "http://localhost:3000"),
    ).toEqual({
      content: undefined,
      embeds: [{ title: "Т", url: "http://localhost:3000/notifications" }],
      components: undefined,
      allowed_mentions: { parse: ["users"] },
    });
  });

  it("кнопки — ссылки на сайт по 5 в ряд; без адреса сайта относительные убираются", () => {
    const buttons = Array.from({ length: 7 }, (_, i) => ({ label: `К${i}`, url: `/p${i}`, emoji: "📕" }));
    const rows = toWebhookBody({ buttons }, "https://shelby.example").components!;
    expect(rows.map((r) => r.components.length)).toEqual([5, 2]);
    expect(rows[0]!.components[0]).toEqual({
      type: 2,
      style: 5,
      label: "К0",
      url: "https://shelby.example/p0",
      emoji: { name: "📕" },
    });
    expect(toWebhookBody({ buttons }, null).components).toBeUndefined();
    expect(
      toWebhookBody(
        { buttons: [{ label: "x", url: "https://a.b", emoji: "<:ems:123456789012345678>" }] },
        null,
      ).components![0]!.components[0]!.emoji,
    ).toEqual({ name: "ems", id: "123456789012345678", animated: false });
  });

  it("роль упоминается, только если разрешена в сообщении", () => {
    expect(toWebhookBody({ content: "<@&123>", mentionRoles: ["123"] }, null).allowed_mentions).toEqual({
      parse: ["users"],
      roles: ["123"],
    });
    expect(toWebhookBody({ content: "<@&123>" }, null).allowed_mentions).toEqual({ parse: ["users"] });
  });

  it("нет вебхука или доступа — окончательно, перегрузка и сеть — повторить", () => {
    expect(classifyError(new OutboxRefused("нет"))).toEqual({ text: "нет", permanent: true });
    expect(classifyError(new WebhookError(404, 10015, "Unknown Webhook"))).toMatchObject({ permanent: true });
    expect(classifyError(new WebhookError(401, 50027, "Invalid Webhook Token"))).toMatchObject({
      permanent: true,
    });
    expect(classifyError(new WebhookError(429, null, "rate limited", 1000))).toMatchObject({
      permanent: false,
    });
    expect(classifyError(new WebhookError(503, 130000, "API overloaded"))).toMatchObject({
      permanent: false,
    });
    expect(classifyError(new Error("ECONNRESET"))).toEqual({ text: "ECONNRESET", permanent: false });
  });

  it("вебхук: отправка ждёт ответа и шлёт кнопки, правка — своего сообщения", async () => {
    const calls: { url: string; method: string; body: unknown }[] = [];
    const fake = (async (url: string, init: RequestInit) => {
      calls.push({ url, method: init.method!, body: JSON.parse(String(init.body)) });
      if (url.includes("/messages/9"))
        return new Response(JSON.stringify({ code: 10008, message: "Unknown Message" }), { status: 404 });
      return new Response(JSON.stringify({ id: "77", channel_id: "5" }), { status: 200 });
    }) as typeof fetch;
    const client = createWebhookClient({ apiBase: "https://x", fetch: fake });
    const hook = { id: "1", token: "t" };
    expect(await client.send(hook, { content: "a", allowed_mentions: { parse: ["users"] } })).toEqual({
      id: "77",
      channel_id: "5",
    });
    expect(calls[0]).toMatchObject({
      url: "https://x/webhooks/1/t?wait=true&with_components=true",
      method: "POST",
    });
    await expect(
      client.edit(hook, "9", { content: "b", allowed_mentions: { parse: ["users"] } }),
    ).rejects.toMatchObject({ status: 404, code: 10008 });
    expect(calls[1]).toMatchObject({
      url: "https://x/webhooks/1/t/messages/9?with_components=true",
      method: "PATCH",
    });
  });
});
