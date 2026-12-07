import { describe, expect, it } from "vitest";
import {
  absoluteOutboxUrls,
  deliveryFor,
  EMS_PANEL_LINKS,
  emsPanelMessage,
  isSafeHref,
  notificationMessage,
  outboxRetryDelayMs,
  parseInline,
  parseRich,
  parseSiteBlock,
  richToPlain,
} from "../src/site";

describe("текст с оформлением", () => {
  it("жирный, курсив, ссылка", () => {
    expect(parseInline("Это **важно**, *очень* и [устав](/ems/charter).")).toEqual([
      { type: "text", text: "Это " },
      { type: "strong", children: [{ type: "text", text: "важно" }] },
      { type: "text", text: ", " },
      { type: "em", children: [{ type: "text", text: "очень" }] },
      { type: "text", text: " и " },
      { type: "link", href: "/ems/charter", children: [{ type: "text", text: "устав" }] },
      { type: "text", text: "." },
    ]);
  });

  it("опасная ссылка остаётся текстом", () => {
    expect(parseInline("[x](javascript:alert(1))")).toEqual([
      { type: "text", text: "[x](javascript:alert(1))" },
    ]);
    expect(parseInline("[x](//evil.com)")[0]).toMatchObject({ type: "text" });
  });

  it("одиночные звёздочки и незакрытое — как есть", () => {
    expect(parseInline("2 * 3 = 6")).toEqual([{ type: "text", text: "2 * 3 = 6" }]);
    expect(parseInline("**нет конца")).toEqual([{ type: "text", text: "**нет конца" }]);
  });

  it("абзацы и списки", () => {
    expect(parseRich("Первый\nвторой\n\n- раз\n- два\nхвост")).toEqual([
      { type: "p", children: [{ type: "text", text: "Первый\nвторой" }] },
      {
        type: "ul",
        items: [[{ type: "text", text: "раз" }], [{ type: "text", text: "два" }]],
      },
      { type: "p", children: [{ type: "text", text: "хвост" }] },
    ]);
    expect(parseRich("  \n\n ")).toEqual([]);
  });

  it("текст без оформления для поиска", () => {
    expect(richToPlain("**Как** [войти](/login)\n\n- шаг")).toBe("Как войти\nшаг");
  });

  it("адреса ссылок", () => {
    expect(isSafeHref("/help")).toBe(true);
    expect(isSafeHref("https://discord.gg/abc")).toBe(true);
    expect(isSafeHref("//evil.com")).toBe(false);
    expect(isSafeHref("javascript:alert(1)")).toBe(false);
    expect(isSafeHref("data:text/html,x")).toBe(false);
  });
});

describe("блоки контента", () => {
  it("вид должен совпадать с блоком по умолчанию", () => {
    expect(parseSiteBlock({ kind: "rich", text: "x" }, "text")).toMatch(/вид/);
    expect(parseSiteBlock(null, "text")).toMatch(/Пустой/);
  });

  it("строка: пробелы схлопываются; длина ограничена", () => {
    expect(parseSiteBlock({ kind: "text", text: "  Добро \n пожаловать " }, "text")).toEqual({
      kind: "text",
      text: "Добро пожаловать",
    });
    expect(parseSiteBlock({ kind: "text", text: "x".repeat(201) }, "text")).toMatch(/длиннее/);
  });

  it("ссылка: пустой адрес можно, опасный — нет", () => {
    expect(parseSiteBlock({ kind: "link", label: "Discord", href: "" }, "link")).toEqual({
      kind: "link",
      label: "Discord",
      href: "",
    });
    expect(parseSiteBlock({ kind: "link", label: "x", href: "javascript:1" }, "link")).toMatch(/Адрес/);
  });

  it("картинка — только из хранилища сайта", () => {
    expect(parseSiteBlock({ kind: "image", src: "site/0a1b2c3d4e.webp", alt: "" }, "image")).toMatchObject({
      src: "site/0a1b2c3d4e.webp",
    });
    expect(parseSiteBlock({ kind: "image", src: "backups/x.db.gz", alt: "" }, "image")).toMatch(/хранилища/);
    expect(parseSiteBlock({ kind: "image", src: null, alt: "" }, "image")).toEqual({
      kind: "image",
      src: null,
      alt: "",
    });
  });

  it("FAQ: пустые пары выбрасываются", () => {
    expect(
      parseSiteBlock(
        {
          kind: "faq",
          items: [
            { q: "Как войти?", a: "Через Discord." },
            { q: " ", a: " " },
          ],
        },
        "faq",
      ),
    ).toEqual({ kind: "faq", items: [{ q: "Как войти?", a: "Через Discord." }] });
  });
});

describe("уведомления и очередь", () => {
  it("обязательное — везде, напоминание — по настройке", () => {
    expect(deliveryFor(null, { site: false, discord: false })).toEqual({ site: true, discord: true });
    expect(deliveryFor("calendar", undefined)).toEqual({ site: true, discord: true });
    expect(deliveryFor("calendar", { site: true, discord: false })).toEqual({ site: true, discord: false });
  });

  it("повторы с нарастающей паузой", () => {
    expect([1, 2, 3, 4].map(outboxRetryDelayMs)).toEqual([30_000, 60_000, 120_000, 240_000]);
  });

  it("ссылка в сообщении — путь сайта, бот подставляет адрес", () => {
    const m = notificationMessage({
      category: "system",
      title: "Два отдела",
      body: "PM и DI",
      link: "/admin/roles#conflicts",
    });
    const embed = {
      author: { name: "🔔 Служебные" },
      title: "Два отдела",
      description: "PM и DI",
      color: 0xe8a33d,
      footer: { text: "Сайт EMS" },
    };
    const url = "https://shelby.example/admin/roles#conflicts";
    expect(absoluteOutboxUrls(m, "https://shelby.example")).toEqual({
      embeds: [{ ...embed, url }],
      buttons: [{ label: "Открыть на сайте", url }],
    });
    expect(absoluteOutboxUrls(m, null)).toEqual({ embeds: [embed], buttons: [] });
    // Цвет — по тону; без ссылки кнопки нет.
    const tones = [null, "good", "bad"] as const;
    const plain = { category: "discipline" as const, title: "Т", body: "", link: null };
    expect(new Set(tones.map((tone) => notificationMessage({ ...plain, tone }).embeds![0]!.color)).size).toBe(
      3,
    );
    expect(notificationMessage(plain).buttons).toBeUndefined();
  });

  it("панель сайта: кнопки — пути сайта, без адреса сайта кнопок нет", () => {
    const m = emsPanelMessage();
    expect(m.buttons).toHaveLength(EMS_PANEL_LINKS.length);
    expect(m.buttons!.every((b) => b.url.startsWith("/"))).toBe(true);
    const full = absoluteOutboxUrls(m, "https://shelby.example");
    expect(full.buttons![0]).toEqual({
      label: "Кабинет EMS",
      url: "https://shelby.example/ems/home",
      emoji: "🏥",
    });
    expect(full.embeds![0]!.url).toBe("https://shelby.example/ems/home");
    expect(absoluteOutboxUrls(m, null).buttons).toEqual([]);
    expect(
      absoluteOutboxUrls({ buttons: [{ label: "x", url: "https://a.example" }] }, null).buttons,
    ).toHaveLength(1);
  });
});
