import { describe, expect, it } from "vitest";
import {
  checkArticle,
  checkChapter,
  checkCharterText,
  checkPriceItem,
  compareArticleNumbers,
  formatPrice,
  parseCharterText,
  splitCharterBody,
} from "../src/site/public-ems";

describe("устав", () => {
  it("пометки статьи — до пустой строки или следующей пометки", () => {
    expect(
      splitCharterBody(
        "Текст\n\nвторой абзац\nПримечание: раз\nдва\n**Исключения:** три\n\nДальше: исключение: нет\n\nпояснение: четыре",
      ),
    ).toEqual([
      { mark: null, text: "Текст\n\nвторой абзац" },
      { mark: "note", text: "раз\nдва" },
      { mark: "except", text: "три" },
      { mark: null, text: "Дальше: исключение: нет" },
      { mark: "explain", text: "четыре" },
    ]);
    expect(splitCharterBody("Просто текст")).toEqual([{ mark: null, text: "Просто текст" }]);
  });

  it("номера статей по порядку чисел", () => {
    expect(["1.10", "1.2", "2.1", "1.2.1", "1.1"].sort(compareArticleNumbers)).toEqual([
      "1.1",
      "1.2",
      "1.2.1",
      "1.10",
      "2.1",
    ]);
  });

  it("проверка главы и статьи", () => {
    expect(checkChapter({ number: "2", title: "  Права  сотрудников " })).toEqual({
      number: 2,
      title: "Права сотрудников",
    });
    expect(checkChapter({ number: "0", title: "x" })).toBeTypeOf("string");
    expect(checkArticle({ number: "2.4.", title: "", body: "Текст" }, 2)).toEqual({
      number: "2.4",
      title: "",
      body: "Текст",
    });
    expect(checkArticle({ number: "3.1", title: "", body: "Текст" }, 2)).toBe(
      "Статья главы 2 начинается с «2.».",
    );
    expect(checkArticle({ number: "2", title: "", body: "Текст" }, 2)).toBeTypeOf("string");
    expect(checkArticle({ number: "2.1", title: "", body: "  " }, 2)).toBeTypeOf("string");
  });

  it("разбор текста: главы, статьи, продолжения строк", () => {
    const parsed = parseCharterText(
      [
        "Вступление без номера",
        "Глава 1. Общие положения",
        "1.1. Первая статья",
        "продолжение первой",
        "1.2 Вторая статья",
        "",
        "ГЛАВА 2 — Права",
        "2.1. Право",
      ].join("\r\n"),
    );
    expect(parsed.skipped).toEqual(["Вступление без номера"]);
    expect(parsed.chapters).toEqual([
      {
        number: 1,
        title: "Общие положения",
        articles: [
          { number: "1.1", title: "", body: "Первая статья\nпродолжение первой" },
          { number: "1.2", title: "", body: "Вторая статья" },
        ],
      },
      { number: 2, title: "Права", articles: [{ number: "2.1", title: "", body: "Право" }] },
    ]);
  });

  it("разбор текста с форума: BBCode, пометки, перечни, подпись", () => {
    const parsed = checkCharterText(
      [
        "[CENTER][SIZE=7][B]УСТАВ[/B][/SIZE][/CENTER]",
        '[IMG size="1x1"]https://example.com/a.png[/IMG]',
        "[SIZE=6][COLOR=#B8312F]ГЛАВА 1. ОБЩЕЕ[/COLOR][/SIZE]",
        "[B][COLOR=#B8312F]1.1.[/COLOR] Первая:[/B]",
        "",
        "перечень",
        "[COLOR=#FFD700]➤ Примечание 2 к п.1.1:[/COLOR] места выдачи:",
        "",
        "кабинет",
        "",
        "дальше",
        "➤ Пояснение к п.1.1 и 1.2: оба",
        "➤ К этому относится",
        "",
        "С уважением, Chief Doctor",
        "Дата",
      ].join("\r\n"),
    );
    expect(parsed).toEqual({
      skipped: ["УСТАВ", "С уважением, Chief Doctor", "Дата"],
      chapters: [
        {
          number: 1,
          title: "ОБЩЕЕ",
          articles: [
            {
              number: "1.1",
              title: "",
              body: "Первая:\n\nперечень\nПримечание: Места выдачи:\nкабинет\n\nдальше\nПояснение: К п.1.1 и 1.2: оба\nК этому относится",
            },
          ],
        },
      ],
    });
    expect(
      checkCharterText(
        [
          "# **Глава 1. Общее**",
          "**1.1.** Первая __важная__",
          "- раз",
          "  - два",
          "➤ **Примечание к п.1.1:** да",
          "**1.2. Вся жирная**",
          "> цитата [i](https://example.com)",
        ].join("\n"),
      ),
    ).toEqual({
      skipped: [],
      chapters: [
        {
          number: 1,
          title: "Общее",
          articles: [
            { number: "1.1", title: "", body: "Первая __важная__\n- раз\n  - два\nПримечание: Да" },
            { number: "1.2", title: "", body: "**Вся жирная**\n> цитата [i](https://example.com)" },
          ],
        },
      ],
    });
    expect(checkCharterText("текст")).toBeTypeOf("string");
    expect(checkCharterText("Глава 1. А\n1.1. раз\n1.1. два")).toBe("Повторяется статья 1.1.");
  });
});

describe("прейскурант", () => {
  const base = {
    categoryId: 1,
    title: "Лечение",
    description: "",
    price: "1 500",
    featured: true,
    imageKey: null,
  };

  it("цена — целое число, картинка только из хранилища сайта", () => {
    expect(checkPriceItem(base)).toEqual({ ...base, price: 1500 });
    expect(checkPriceItem({ ...base, price: "$2000" })).toMatchObject({ price: 2000 });
    expect(checkPriceItem({ ...base, price: "12.5" })).toBeTypeOf("string");
    expect(checkPriceItem({ ...base, price: "-1" })).toBeTypeOf("string");
    expect(checkPriceItem({ ...base, categoryId: 0 })).toBeTypeOf("string");
    expect(checkPriceItem({ ...base, imageKey: "forms/0123456789abcdef01234567.jpg" })).toBeTypeOf("string");
    expect(checkPriceItem({ ...base, imageKey: "site/0123456789abcdef01234567.png" })).toMatchObject({
      imageKey: "site/0123456789abcdef01234567.png",
    });
  });

  it("формат цены", () => {
    expect(formatPrice(1500)).toBe("$1 500");
    expect(formatPrice(0)).toBe("$0");
  });
});
