import { expect, it } from "vitest";
import { answerChanges, parseFormSchema } from "../src/site";

it("что изменил автор (№81): только вопросы с другим ответом", () => {
  const { schema } = parseFormSchema({
    questions: [
      { id: "nick", type: "text", title: "Ник" },
      { id: "num", type: "number", title: "Статик" },
      { id: "pic", type: "photo", title: "Фото", maxFiles: 5, links: true },
    ],
  });
  const before = { nick: "A", num: 1, pic: { files: [], links: [] } };
  expect(answerChanges(schema, before, { nick: "A", num: 1 })).toEqual([]);
  const c = answerChanges(schema, before, { nick: "B", pic: { files: [], links: ["https://a.b"] } });
  expect(c.map((x) => [x.question.id, x.before, x.after])).toEqual([
    ["nick", "A", "B"],
    ["num", 1, undefined],
    ["pic", undefined, { files: [], links: ["https://a.b"] }],
  ]);
});
