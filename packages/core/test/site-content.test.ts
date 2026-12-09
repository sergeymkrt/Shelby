import { describe, expect, it } from "vitest";
import {
  absoluteOutboxUrls,
  deliveryFor,
  type EmsRoleMapping,
  NOTIFICATION_GROUP_INFO,
  NOTIFICATION_GROUPS,
  notificationGroupsFor,
  resolveEmsActor,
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
        items: [{ children: [{ type: "text", text: "раз" }] }, { children: [{ type: "text", text: "два" }] }],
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

describe("разметка Discord", () => {
  const t = (text: string) => ({ type: "text" as const, text });
  const inline = (s: string) => parseInline(s);

  it("подчёркнутый, зачёркнутый, спойлер, код, вложенность", () => {
    expect(inline("__a__ ~~b~~ ||c|| `**d**` _e_")).toEqual([
      { type: "underline", children: [t("a")] },
      t(" "),
      { type: "strike", children: [t("b")] },
      t(" "),
      { type: "spoiler", children: [t("c")] },
      t(" "),
      { type: "code", text: "**d**" },
      t(" "),
      { type: "em", children: [t("e")] },
    ]);
    expect(inline("***x***")).toEqual([{ type: "strong", children: [{ type: "em", children: [t("x")] }] }]);
    expect(inline("__**x**__")).toEqual([
      { type: "underline", children: [{ type: "strong", children: [t("x")] }] },
    ]);
  });

  it("упоминания, эмодзи, время, ссылки", () => {
    expect(inline("<@123456789012345678><@&123456789012345678><#123456789012345678>")).toEqual([
      { type: "mention", kind: "user", id: "123456789012345678" },
      { type: "mention", kind: "role", id: "123456789012345678" },
      { type: "mention", kind: "channel", id: "123456789012345678" },
    ]);
    expect(inline("<a:hi:123456789012345678>")).toEqual([
      { type: "emoji", name: "hi", id: "123456789012345678", animated: true },
    ]);
    expect(inline("<t:1700000000:R>")).toEqual([{ type: "time", unix: 1700000000, style: "R" }]);
    const url = "https://ya.ru/a_b_c?x=1";
    for (const s of [`(${url}).`, `**${url}**`, `<${url}>`])
      expect(JSON.stringify(inline(s))).toContain(`"href":"${url}"`);
    expect(inline("[имя](<https://ya.ru>)")).toEqual([
      { type: "link", href: "https://ya.ru", children: [t("имя")] },
    ]);
  });

  it("обычный текст не портится", () => {
    for (const s of [
      "Фамилия ____ Имя ________",
      "snake_case_name и Иван_Петров_1",
      "PM | Sergei Shelby | 123",
      "25.000$ в казну; 1/3 → 2/3",
      "**** и ~~~~",
      "a < b > c, 5 * 3",
      "#1 и #канал",
      "C:/x",
    ])
      expect(richToPlain(s)).toBe(s);
    expect(richToPlain("\\*не курсив\\*")).toBe("*не курсив*");
    expect(richToPlain("2026. год\n5.8. Статья")).toBe("2026. год\n5.8. Статья");
  });

  it("заголовки, мелкий текст, цитаты, блок кода", () => {
    expect(parseRich("# A\n-# b\n> c\n> d\nе")).toEqual([
      { type: "heading", level: 1, children: [t("A")] },
      { type: "small", children: [t("b")] },
      { type: "quote", nodes: [{ type: "p", children: [t("c\nd")] }] },
      { type: "p", children: [t("е")] },
    ]);
    expect(parseRich(">>> a\n\nb")).toEqual([
      {
        type: "quote",
        nodes: [
          { type: "p", children: [t("a")] },
          { type: "p", children: [t("b")] },
        ],
      },
    ]);
    expect(parseRich("до\n```js\n# x\n\n  **y**\n```после")).toEqual([
      { type: "p", children: [t("до")] },
      { type: "code", text: "# x\n\n  **y**" },
      { type: "p", children: [t("после")] },
    ]);
    expect(parseRich("```одной строкой```")).toEqual([{ type: "code", text: "одной строкой" }]);
  });

  it("списки: номера как в тексте, вложенность, жирный через абзац", () => {
    expect(parseRich("3. a\n   - b\n   - c\n4. d")).toEqual([
      {
        type: "ol",
        items: [
          {
            n: 3,
            children: [t("a")],
            sub: [{ type: "ul", items: [{ children: [t("b")] }, { children: [t("c")] }] }],
          },
          { n: 4, children: [t("d")] },
        ],
      },
    ]);
    expect(parseRich("**a\n\nb**")).toEqual([
      { type: "p", children: [{ type: "strong", children: [t("a\n\nb")] }] },
    ]);
  });

  it("длинный мусор разбирается быстро", () => {
    const start = Date.now();
    for (const s of ["*", "_", "**a", "||", "[", "`", "> ", "~~x", "* a", "<@", "\\", " _a"])
      parseRich(s.repeat(20000 / s.length));
    expect(Date.now() - start).toBeLessThan(5000);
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
  it("доставка — по настройке группы, без настройки — везде (№114)", () => {
    expect(deliveryFor(undefined)).toEqual({ site: true, discord: true });
    expect(deliveryFor({ site: true, discord: false })).toEqual({ site: true, discord: false });
    expect(deliveryFor({ site: false, discord: false })).toEqual({ site: false, discord: false });
  });

  it("группы в профиле — по доступам и по тому, что уже приходило (№114)", () => {
    const MAP: EmsRoleMapping[] = [
      { discordRoleId: "ems", siteRole: "employee", department: null },
      { discordRoleId: "pm", siteRole: "department", department: "PM" },
      { discordRoleId: "had", siteRole: "department", department: "HAD" },
      { discordRoleId: "psid", siteRole: "department", department: "PSID" },
      { discordRoleId: "hs", siteRole: "high_staff", department: null },
      { discordRoleId: "cd", siteRole: "cd", department: null },
    ];
    const who = (...roles: string[]) =>
      resolveEmsActor({ discordId: roles.join("-"), roleIds: ["ems", ...roles], mappings: MAP });
    const guest = notificationGroupsFor(null, { admin: false });
    expect(guest).toEqual(["mine_forms", "feedback"]);
    const pm = notificationGroupsFor(who("pm"), { admin: false });
    expect(pm).toContain("mine_discipline");
    expect(pm.some((g) => NOTIFICATION_GROUP_INFO[g].section === "review")).toBe(false);
    expect(notificationGroupsFor(who("pm"), { admin: false, received: ["rv_events"] })).toContain(
      "rv_events",
    );
    const hs = notificationGroupsFor(who("pm", "hs"), { admin: false });
    expect(hs).toEqual(expect.arrayContaining(["rv_absences", "rv_discipline", "rv_forms"]));
    expect(hs).not.toContain("rv_work");
    expect(notificationGroupsFor(who("had"), { admin: false })).toContain("rv_work");
    expect(notificationGroupsFor(who("psid"), { admin: false })).toContain("psid");
    expect(notificationGroupsFor(who("cd"), { admin: false })).toEqual([...NOTIFICATION_GROUPS]);
    expect(notificationGroupsFor(null, { admin: true })).toEqual([...NOTIFICATION_GROUPS]);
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
