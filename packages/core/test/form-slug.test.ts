import { describe, expect, it } from "vitest";
import { FORM_SLUG, formSlug, formSlugVariant } from "../src/site";

describe("адрес формы из отдела и названия (№75)", () => {
  it("транслит, отдел впереди и без повтора, длина", () => {
    expect(formSlug("Отчёт на повышение", "PM")).toBe("pm-otchet-na-povyshenie");
    expect(formSlug("PM: отчёт №5", "PM")).toBe("pm-otchet-5");
    expect(formSlug("Жалоба", "")).toBe("zhaloba");
    expect(formSlug("!!!", "PM")).toBe("");
    const long = formSlug("очень длинное название ".repeat(10), "PSID");
    expect(long).toMatch(FORM_SLUG);
    expect(formSlugVariant(long, 12)).toMatch(FORM_SLUG);
    expect(formSlugVariant("a-b", 1)).toBe("a-b");
    expect(formSlugVariant("a-b", 2)).toBe("a-b-2");
  });
});
