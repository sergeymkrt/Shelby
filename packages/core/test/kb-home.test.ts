import { describe, expect, it } from "vitest";
import {
  checkKbArticle,
  checkKbCategories,
  parseKbCategories,
  DEFAULT_EMS_HOME_LAYOUT,
  type EmsActor,
  type EmsRoleMapping,
  emsCan,
  KB_LIMITS,
  canEditKbArticle,
  KB_SECTIONS,
  type KbSection,
  kbTarget,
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
  it("категории: список, переименования, повторы; ведёт старший состав отдела и ACD", () => {
    expect(
      checkKbCategories(
        [{ title: " Гайды ", was: "Гайд" }, { title: "Новая" }, { title: "Б", was: "чужая" }],
        ["Гайд"],
      ),
    ).toEqual({ list: ["Гайды", "Новая", "Б"], renamed: [{ from: "Гайд", to: "Гайды" }] });
    expect(checkKbCategories([{ title: "А" }, { title: "а" }], [])).toMatch(/повторяется/);
    expect(checkKbCategories([{ title: " " }], [])).toMatch(/пустое/);
    expect(parseKbCategories("не json")).toEqual([]);
    const can = (a: EmsActor, s: KbSection) =>
      emsCan(a, { permission: "configure", ...kbTarget(s) }, []).allowed;
    expect(can(who("pm", "hs"), "PM")).toBe(true);
    expect(can(who("pm", "hs"), "HAD")).toBe(false);
    expect(can(who("pm", "hs"), "ems")).toBe(false);
    expect(can(who("pm"), "PM")).toBe(false);
    expect(can(who("acd"), "ems")).toBe(true);
    expect(can(who("acd"), "hs")).toBe(true);
  });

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

  it("права: пишут общий — CD/DCD, отдел — куратор и ACD, HighStaff — руководство", () => {
    const can = (a: EmsActor, s: KbSection) => emsCan(a, { permission: "publish", ...kbTarget(s) }).allowed;
    expect(KB_SECTIONS.filter((s) => can(who("acd"), s))).toEqual([
      "PM",
      "IN",
      "DI",
      "PSID",
      "HAD",
      "inst",
      "hs",
    ]);
    expect(KB_SECTIONS.filter((s) => can({ ...who(), cd: true }, s))).toEqual([...KB_SECTIONS]);
    expect(KB_SECTIONS.filter((s) => can(who("pm", "cur"), s))).toEqual(["PM"]);
    expect(KB_SECTIONS.filter((s) => can(who("pm", "hs"), s))).toEqual([]);
    expect(KB_SECTIONS.filter((s) => can(who("pm"), s))).toEqual([]);
  });

  it("права: читают общий — все, отдел — свой, «Инструкторы» — и инструкторы, HighStaff — без них", () => {
    const read = (a: EmsActor) =>
      KB_SECTIONS.filter((s) => emsCan(a, { permission: "view", ...kbTarget(s) }).allowed);
    const pm = who("pm");
    expect(read(pm)).toEqual(["ems", "PM"]);
    expect(read(who("pm", "hs"))).toEqual(["ems", "PM", "inst", "hs"]);
    expect(read({ ...pm, positions: new Map([["PM", new Set(["instructor"] as const)]]) })).toEqual([
      "ems",
      "PM",
      "inst",
    ]);
    expect(read(who("pm", "cur"))).toEqual(["ems", "PM", "inst", "hs"]);
    expect(read({ ...pm, departments: new Set(["DI"] as const), highStaff: true })).toEqual([
      "ems",
      "IN",
      "DI",
      "inst",
      "hs",
    ]);
    expect(read(who("acd"))).toEqual([...KB_SECTIONS]);
    expect(read({ ...pm, employee: false, departments: new Set() })).toEqual([]);
  });

  it("статью из общего раздела и HighStaff куратор отдела не правит", () => {
    expect(canEditKbArticle(["PM"], ["PM", "HAD"])).toBe(true);
    expect(canEditKbArticle(["PM"], ["ems", "PM"])).toBe(false);
    expect(canEditKbArticle(["PM"], ["PM", "hs"])).toBe(false);
    expect(canEditKbArticle(["PM"], ["PM", "inst"])).toBe(false);
    expect(canEditKbArticle(["ems", "PM"], ["ems"])).toBe(true);
  });
});

describe("главная EMS", () => {
  it("состояние блоков: неизвестное выкидывается, недостающее — на место по ТЗ", () => {
    expect(normalizeEmsHomeLayout(null)).toEqual(DEFAULT_EMS_HOME_LAYOUT);
    // «ems» и другие блоки-повторы меню убраны 2026-12-08: в сохранённом порядке они просто выпадают.
    expect(
      normalizeEmsHomeLayout({
        order: ["department", "ems", "department", "widgets"],
        collapsed: ["ems", "duty", 1],
      }),
    ).toEqual({
      order: ["department", "duty", "events", "honor", "highstaff-dept", "instructor", "widgets"],
      collapsed: ["duty"],
    });
  });
});
