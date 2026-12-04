import { describe, expect, it } from "vitest";
import {
  answerText,
  checkAnswers,
  type FormSchema,
  isQuestionVisible,
  nextStatus,
  parseFormSchema,
  submissionEmbed,
} from "../src/site";

const RAW = {
  questions: [
    { id: "dept", type: "select", title: "Отдел", required: true, options: ["PM", "PSID"] },
    {
      id: "hospital",
      type: "text",
      title: "Больница",
      required: true,
      showIf: { questionId: "dept", anyOf: ["PSID"] },
    },
    { id: "count", type: "number", title: "Вызовов", required: false, min: 0, max: 100, integer: true },
    { id: "when", type: "datetime", title: "Когда", required: false, mode: "datetime" },
    { id: "proof", type: "photo", title: "Доказательства", required: true, maxFiles: 3, links: true },
    { id: "note", type: "text", title: "Примечание", required: false, multiline: true, maxLength: 20 },
  ],
};
const schema = (): FormSchema => {
  const { schema, errors } = parseFormSchema(RAW);
  expect(errors).toEqual([]);
  return schema;
};
const photo = "forms/0123456789abcdef01234567.jpg";

describe("схема формы", () => {
  it("разбирает вопросы и подставляет значения по умолчанию", () => {
    const s = schema();
    expect(s.questions).toHaveLength(6);
    expect(s.questions[0]).toMatchObject({ type: "select", hint: "", showIf: null });
  });

  it("ловит ошибки конструктора", () => {
    const { errors } = parseFormSchema({
      questions: [
        { id: "a", type: "select", title: "A", options: ["x", "x"] },
        { id: "a", type: "text", title: "" },
        { id: "Bad", type: "photo", title: "Фото", maxFiles: 500 },
        { id: "c", type: "text", title: "C", showIf: { questionId: "zzz", anyOf: ["x"] } },
        { id: "d", type: "text", title: "D", showIf: { questionId: "a", anyOf: ["нет"] } },
        { id: "e", type: "magic", title: "E" },
      ],
    });
    expect(errors).toEqual([
      "Вопрос 1: варианты повторяются.",
      "Вопрос 2: ключ «a» уже есть.",
      "Вопрос 2: нет текста вопроса.",
      "Вопрос 3: ключ — латиница, цифры и «_», с буквы.",
      "Вопрос 3: файлов от 1 до 200.",
      "Вопрос 4: условие — только по вопросу-выбору выше.",
      "Вопрос 5: в условии нет такого варианта.",
      "Вопрос 6: неизвестный тип.",
    ]);
    expect(parseFormSchema({ questions: [] }).errors).toEqual(["В форме нет вопросов."]);
  });
});

describe("ответы", () => {
  it("отправка: обязательные, ветка по условию, форматы", () => {
    const s = schema();
    const r = checkAnswers(
      s,
      { dept: "PSID", count: "2.5", when: "2026-13-01T10:00", note: "x".repeat(30) },
      true,
    );
    expect(r.errors).toEqual({
      hospital: "Обязательный вопрос.",
      count: "Нужно целое число.",
      when: "Нужны дата и время.",
      proof: "Обязательный вопрос.",
      note: "Не длиннее 20 символов.",
    });
  });

  it("скрытый условием вопрос не проверяется и не сохраняется", () => {
    const s = schema();
    const r = checkAnswers(
      s,
      { dept: "PM", hospital: "Pillbox", proof: { files: [photo], links: [] } },
      true,
    );
    expect(r.errors).toEqual({});
    expect(r.answers).toEqual({ dept: "PM", proof: { files: [photo], links: [] } });
    expect(isQuestionVisible(s, s.questions[1]!, r.answers)).toBe(false);
  });

  it("черновик сохраняет недописанное без ошибок обязательности", () => {
    const s = schema();
    const r = checkAnswers(
      s,
      { dept: "PSID", proof: { files: ["../evil", photo], links: ["javascript:x"] } },
      false,
    );
    expect(r.errors).toEqual({});
    expect(r.answers).toEqual({ dept: "PSID", proof: { files: [photo], links: ["javascript:x"] } });
    expect(checkAnswers(s, r.answers, true).errors.proof).toBe("Ссылка — адрес https://….");
  });

  it("лимит файлов на вопрос", () => {
    const s = schema();
    const files = [0, 1, 2, 3].map((i) => `forms/${String(i).repeat(24)}.png`);
    expect(checkAnswers(s, { dept: "PM", proof: { files, links: [] } }, true).errors.proof).toBe(
      "Не больше 3 файлов.",
    );
  });

  it("текст ответа для embed", () => {
    const s = schema();
    expect(answerText(s.questions[3]!, "2026-12-04T14:30")).toBe("04.12.2026 14:30 МСК");
    expect(answerText(s.questions[4]!, { files: [photo, photo], links: ["https://x.test/a"] })).toBe(
      "фото: 2\nhttps://x.test/a",
    );
  });
});

describe("статусы §8.2", () => {
  it("переходы", () => {
    expect(nextStatus("pending", "take")).toBe("taken");
    expect(nextStatus("taken", "take")).toBeNull();
    expect(nextStatus("pending", "withdraw")).toBe("withdrawn");
    expect(nextStatus("taken", "withdraw")).toBeNull();
    expect(nextStatus("taken", "return")).toBe("revision");
    expect(nextStatus("revision", "resubmit")).toBe("taken");
    expect(nextStatus("approved", "override", "rejected")).toBe("rejected");
    expect(nextStatus("approved", "override", "approved")).toBeNull();
    expect(nextStatus("pending", "approve")).toBeNull();
  });
});

describe("embed в канал формы", () => {
  it("пустые необязательные поля не попадают (приёмка 4)", () => {
    const s = schema();
    const m = submissionEmbed({
      formTitle: "Отчёт",
      number: 7,
      link: "/r/abc",
      anonymous: false,
      author: { name: "Ivan Petrov", staticId: "123", discordId: "1" },
      schema: s,
      answers: { dept: "PM", proof: { files: [photo], links: [] } },
    });
    expect(m.embeds![0]!.fields!.map((f) => f.name)).toEqual(["Автор", "Отдел", "Доказательства"]);
    expect(m.embeds![0]!.title).toBe("Отчёт · №7");
  });

  it("анонимная — без автора и ответов", () => {
    const m = submissionEmbed({
      formTitle: "Жалоба",
      number: 8,
      link: "/r/x",
      anonymous: true,
      author: { name: "Ivan", staticId: null, discordId: "1" },
      schema: schema(),
      answers: { dept: "PM" },
    });
    expect(m.embeds![0]!.fields).toEqual([]);
  });
});
