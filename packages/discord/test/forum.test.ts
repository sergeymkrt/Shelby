/** Теги форума как ensure_tags / find_tags старого бота. */
import type { ForumChannel } from "discord.js";
import { describe, expect, it } from "vitest";
import { ensureForumTags, findForumTags, ForumTagLimitError } from "../src/forum";

function fakeForum(names: string[]) {
  const calls: unknown[] = [];
  const forum = {
    availableTags: names.map((name, i) => ({ id: String(i + 1), name, moderated: false, emoji: null })),
    setAvailableTags: async (tags: unknown) => {
      calls.push(tags);
    },
  };
  return { forum: forum as unknown as ForumChannel, calls };
}

describe("теги форума", () => {
  it("создаёт недостающие в порядке списка, старые сохраняет", async () => {
    const { forum, calls } = fakeForum(["P2", "Чужой"]);
    expect(await ensureForumTags(forum, { P1: "🔴", P2: "🟡", P3: "🟢" })).toEqual(["P1", "P3"]);
    expect(calls).toEqual([
      [
        { id: "1", name: "P2", moderated: false, emoji: null },
        { id: "2", name: "Чужой", moderated: false, emoji: null },
        { name: "P1", moderated: false, emoji: { id: null, name: "🔴" } },
        { name: "P3", moderated: false, emoji: { id: null, name: "🟢" } },
      ],
    ]);
  });

  it("ничего не делает, если все теги есть", async () => {
    const { forum, calls } = fakeForum(["P1"]);
    expect(await ensureForumTags(forum, { P1: "🔴" })).toEqual([]);
    expect(calls).toEqual([]);
  });

  it("больше 20 тегов — ошибка", async () => {
    const { forum } = fakeForum(Array.from({ length: 19 }, (_, i) => `t${i}`));
    await expect(ensureForumTags(forum, { a: "1", b: "2" })).rejects.toBeInstanceOf(ForumTagLimitError);
  });

  it("находит теги по имени, пропуская отсутствующие", () => {
    const { forum } = fakeForum(["P1", "В работе", "P1"]);
    expect(findForumTags(forum, "P1", "Нет", "В работе")).toEqual(["1", "2"]);
  });
});
