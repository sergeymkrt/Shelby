import { describe, expect, it } from "vitest";
import { checkDocTemplate, fitBox, templateFields, type TemplateField, wrapText } from "../src/site";

const key = `docs/${"a".repeat(24)}.png`;
const field = (id: string, x: number, y: number) => ({
  id,
  type: "field",
  kind: "text",
  label: id,
  x,
  y,
  w: 40,
  h: 7,
});

describe("шаблоны документов (№92)", () => {
  it("картинки, надписи и поля; лишнее отбрасывается, рамка — на листе", () => {
    const t = checkDocTemplate({
      title: " Приказ ",
      items: [
        { id: "a", type: "image", key, x: 200, y: -5, w: 50, h: 400, onclick: "x" },
        { id: "b", type: "text", text: "EMS", x: 1, y: 1, w: 10, h: 5, size: 999, color: "red" },
        field("c", 10, 10),
      ],
    });
    expect(t).toMatchObject({
      title: "Приказ",
      items: [
        { id: "a", type: "image", key, x: 160, y: 0, w: 50, h: 297 },
        { id: "b", size: 40, color: "#000000", align: "left", bold: false },
        { id: "c", kind: "text", required: false, size: 4.5 },
      ],
    });
    expect(JSON.stringify(t)).not.toContain("onclick");
  });

  it("ошибки", () => {
    const one = (item: object) => checkDocTemplate({ title: "Т", items: [item] });
    expect(checkDocTemplate({ title: "", items: [] })).toMatch(/Название/);
    expect(one({ id: "a", type: "image", key: "https://example.com/x.png" })).toMatch(/Картинка/);
    expect(one({ id: "a", type: "image", key: key.replace("png", "pdf") })).toMatch(/Картинка/);
    expect(one({ ...field("a", 0, 0), label: " " })).toMatch(/название/);
    expect(one({ id: "a", type: "text", text: " " })).toMatch(/пустая/);
    expect(one({ id: "a", type: "script" })).toMatch(/не прочитан/);
    expect(checkDocTemplate({ title: "Т", items: [field("a", 0, 0), field("a", 0, 0)] })).toMatch(
      /не прочитан/,
    );
  });

  it("поля — в порядке чтения", () => {
    const list = [field("c", 10, 50), field("b", 100, 11), field("a", 10, 10)] as TemplateField[];
    expect(templateFields(list).map((f) => f.id)).toEqual(["a", "b", "c"]);
  });

  it("переносы: по словам, длинное слово режется, пустые строки остаются", () => {
    const m = (s: string) => s.length;
    expect(wrapText("один два три", 8, m)).toEqual(["один два", "три"]);
    expect(wrapText("абвгдежз", 3, m)).toEqual(["абв", "где", "жз"]);
    expect(wrapText("а\n\nб", 5, m)).toEqual(["а", "", "б"]);
    expect(fitBox({ x: NaN, y: 5, w: 1, h: 1 })).toEqual({ x: 0, y: 5, w: 3, h: 3 });
  });
});
