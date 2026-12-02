/** Эмбеды не проверяют длины сами: как disnake, отправку оценивает Discord. */
import { describe, expect, it } from "vitest";
import { baseEmbed } from "../src/embeds";

describe("эмбеды без проверки длин", () => {
  it("длинные заголовок и описание не бросают исключение до отправки", () => {
    const embed = baseEmbed("💡" + "x".repeat(300), "y".repeat(5000));
    expect(embed.toJSON().title).toHaveLength(302);
    expect(embed.toJSON().description).toHaveLength(5000);
  });

  it("футер Shelby, время и цвет по умолчанию", () => {
    const data = baseEmbed("t").toJSON();
    expect(data.footer?.text).toBe("Shelby");
    expect(data.color).toBe(0x3498db);
    expect(data.description).toBeUndefined();
    expect(data.timestamp).toBeTruthy();
  });
});
