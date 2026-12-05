import { describe, expect, it } from "vitest";
import {
  checkKbArticle,
  DEFAULT_EMS_HOME_LAYOUT,
  type EmsActor,
  type EmsRoleMapping,
  emsCan,
  KB_LIMITS,
  kbDepartment,
  kbPlainText,
  normalizeEmsHomeLayout,
  parseKbBody,
  resolveEmsActor,
  youtubeEmbed,
} from "../src/site";

const MAP: EmsRoleMapping[] = [
  { discordRoleId: "ems", siteRole: "employee", department: null },
  { discordRoleId: "pm", siteRole: "department", department: "PM" },
  { discordRoleId: "hs", siteRole: "high_staff", department: null },
  { discordRoleId: "cur", siteRole: "curator", department: null },
  { discordRoleId: "acd", siteRole: "acd", department: null },
];
let seq = 0;
const who = (...roles: string[]): EmsActor =>
  resolveEmsActor({ discordId: `u${++seq}`, roleIds: ["ems", ...roles], mappings: MAP });

const base = {
  title: " Статья ",
  summary: "",
  category: "",
  body: "Текст",
  coverKey: null,
  sections: ["PM", "ems"],
  related: [3, 3, 4],
};

describe("база знаний", () => {
  it("статья: разделы по порядку, связанные без повторов", () => {
    expect(checkKbArticle(base)).toEqual({
      title: "Статья",
      summary: "",
      category: "",
      body: "Текст",
      coverKey: null,
      sections: ["ems", "PM"],
      related: [3, 4],
    });
    expect(checkKbArticle({ ...base, title: "" })).toMatch(/Заголовок/);
    expect(checkKbArticle({ ...base, sections: [] })).toMatch(/раздел/);
    expect(checkKbArticle({ ...base, sections: ["XX"] })).toMatch(/раздела/);
    expect(checkKbArticle({ ...base, coverKey: "https://x/y.png" })).toMatch(/Обложка/);
    expect(checkKbArticle({ ...base, related: [0] })).toMatch(/Связанные/);
    expect(checkKbArticle({ ...base, related: Array.from({ length: 11 }, (_, i) => i + 1) })).toMatch(/10/);
    expect(checkKbArticle({ ...base, body: "x".repeat(KB_LIMITS.body + 1) })).toMatch(/Текст/);
    expect(checkKbArticle({ ...base, body: "![a](site/../x.png)" })).toMatch(/Картинка/);
    expect(checkKbArticle({ ...base, body: "![a](javascript:alert)" })).toMatch(/Видео/);
  });

  it("текст: заголовки, картинки, видео и абзацы", () => {
    const blocks = parseKbBody(
      [
        "Вступление",
        "",
        "## Шаг первый",
        "- раз",
        "![Схема](site/abcdef0123456789abcdef01.png)",
        "![Видео](https://youtu.be/dQw4w9WgXcQ)",
        "![Ещё](https://example.com/v.mp4)",
        "## Шаг первый",
      ].join("\n"),
    );
    expect(blocks.map((b) => b.type)).toEqual([
      "rich",
      "heading",
      "rich",
      "image",
      "video",
      "video",
      "heading",
    ]);
    const [, h1, , img, yt, other, h2] = blocks;
    expect(h1).toMatchObject({ text: "Шаг первый" });
    expect(h1!.type === "heading" && h2!.type === "heading" && h1!.id !== h2!.id).toBe(true);
    expect(img).toEqual({ type: "image", key: "site/abcdef0123456789abcdef01.png", caption: "Схема" });
    expect(yt).toMatchObject({ embed: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ" });
    expect(other).toMatchObject({ embed: null, url: "https://example.com/v.mp4" });
  });

  it("YouTube: watch, shorts, embed; чужие сайты — нет", () => {
    const id = "dQw4w9WgXcQ";
    const e = `https://www.youtube-nocookie.com/embed/${id}`;
    expect(youtubeEmbed(`https://www.youtube.com/watch?v=${id}&t=10`)).toBe(e);
    expect(youtubeEmbed(`https://m.youtube.com/shorts/${id}`)).toBe(e);
    expect(youtubeEmbed(`https://youtube.com/embed/${id}`)).toBe(e);
    expect(youtubeEmbed(`https://evil.com/watch?v=${id}`)).toBeNull();
    expect(youtubeEmbed("https://youtu.be/short")).toBeNull();
    expect(youtubeEmbed("не ссылка")).toBeNull();
  });

  it("текст для поиска без разметки", () => {
    expect(kbPlainText("## Заголовок\n**жирный** [ссылка](https://x)\n![Подпись](site/x.png)")).toBe(
      "Заголовок\nжирный ссылка\nПодпись",
    );
  });

  it("права: общий раздел — руководство, раздел отдела — куратор отдела", () => {
    const can = (a: EmsActor, s: "ems" | "PM") =>
      emsCan(a, { permission: "publish", object: "kb", department: kbDepartment(s) }).allowed;
    expect(can(who("acd"), "ems")).toBe(true);
    expect(can(who("pm", "cur"), "PM")).toBe(true);
    expect(can(who("pm", "cur"), "ems")).toBe(false);
    expect(can(who("pm", "hs"), "PM")).toBe(false);
    expect(can(who("pm"), "PM")).toBe(false);
  });
});

describe("главная EMS", () => {
  it("состояние блоков: неизвестное выкидывается, недостающее — на место по ТЗ", () => {
    expect(normalizeEmsHomeLayout(null)).toEqual(DEFAULT_EMS_HOME_LAYOUT);
    expect(normalizeEmsHomeLayout({ order: ["ems", "x", "ems", "widgets"], collapsed: ["ems", 1] })).toEqual({
      order: [
        "ems",
        "duty",
        "events",
        "honor",
        "leadership",
        "highstaff",
        "highstaff-dept",
        "instructor",
        "department",
        "widgets",
      ],
      collapsed: ["ems"],
    });
  });
});
