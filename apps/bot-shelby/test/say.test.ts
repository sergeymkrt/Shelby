/** /say: что считается JSON, а что обычным текстом (_payloads в cogs/say.py). */
import { describe, expect, it } from "vitest";
import { payloads } from "../src/modules/say";

describe("/say: разбор текста", () => {
  it("обычный текст отправляется как есть, без пробелов по краям", () => {
    expect(payloads("  Привет  ")).toEqual([{ content: "Привет", embeds: [] }]);
  });

  it("JSON Discohook — сообщения с эмбедами", () => {
    const [message] = payloads('{"content": "x", "embeds": [{"title": "t", "color": "#3498DB"}]}');
    expect(message!.content).toBe("x");
    expect(message!.embeds[0]!.toJSON()).toMatchObject({ title: "t", color: 0x3498db });
  });

  it("эмбед без цвета получает info-цвет", () => {
    const [message] = payloads('{"title": "t"}');
    expect(message!.embeds[0]!.toJSON().color).toBe(0x3498db);
  });

  it("ошибки — тексты старого бота", () => {
    expect(() => payloads("   ")).toThrow("Пустой текст.");
    expect(() => payloads("я".repeat(2001))).toThrow("Обычное сообщение длиннее 2000 символов (2001).");
    expect(() => payloads("{oops}")).toThrow(
      "Неверный JSON: Expecting property name enclosed in double quotes (строка 1, столбец 2)",
    );
    expect(() => payloads("```")).toThrow("Пустой текст.");
  });
});
