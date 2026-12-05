import { describe, expect, it } from "vitest";
import { feedbackPage, feedbackReplyError, FEEDBACK_LIMITS, parseFeedback } from "../src/site";

const key = (n: number, ext = "png") => `forms/${n.toString(16).padStart(24, "0")}.${ext}`;
const ok = { kind: "bug", page: "/ems/home?tab=1", text: "Кнопка не нажимается на телефоне", files: [] };

describe("замечания: проверка", () => {
  it("принимает правильное замечание", () => {
    expect(parseFeedback({ ...ok, text: `  ${ok.text}  `, files: [key(1), key(1), key(2, "jpg")] })).toEqual({
      kind: "bug",
      page: "/ems/home?tab=1",
      text: ok.text,
      files: [key(1), key(2, "jpg")],
    });
  });

  it("вид, длина текста и скриншоты", () => {
    expect(parseFeedback({ ...ok, kind: "spam" })).toMatch(/Выберите вид/);
    expect(parseFeedback({ ...ok, text: "коротко" })).toMatch(/подробнее/);
    expect(parseFeedback({ ...ok, text: "a".repeat(FEEDBACK_LIMITS.text + 1) })).toMatch(/не длиннее/);
    expect(parseFeedback({ ...ok, files: [1, 2, 3, 4].map((n) => key(n)) })).toMatch(/не больше 3/);
    expect(parseFeedback({ ...ok, files: ["docs/x.png"] })).toMatch(/не загрузился/);
    expect(parseFeedback({ ...ok, files: [key(1, "pdf")] })).toMatch(/не загрузился/);
  });

  it("страница — только путь сайта", () => {
    expect(feedbackPage(" /ems/work ")).toBe("/ems/work");
    expect(feedbackPage("https://evil.example/x")).toBe("");
    expect(feedbackPage("//evil.example")).toBe("");
    expect(feedbackPage(42)).toBe("");
    expect(feedbackPage(`/${"a".repeat(400)}`)).toHaveLength(FEEDBACK_LIMITS.page);
  });

  it("ответ обязателен для «Не будет»", () => {
    expect(feedbackReplyError("wontfix", "  ")).toMatch(/почему/);
    expect(feedbackReplyError("wontfix", "Так задумано по уставу")).toBeNull();
    expect(feedbackReplyError("done", "")).toBeNull();
    expect(feedbackReplyError("done", "a".repeat(FEEDBACK_LIMITS.reply + 1))).toMatch(/не длиннее/);
  });
});
