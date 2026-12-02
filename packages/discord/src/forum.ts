/** Теги форума (ensure_tags / find_tags в utils/tasks.py и utils/bphelp.py старого бота). */
import type { ForumChannel } from "discord.js";

/** ValueError старого бота: в форуме нет места для тегов бота. */
export class ForumTagLimitError extends Error {
  constructor() {
    super("в форуме уже почти 20 тегов, бот не может добавить свои");
  }
}

/**
 * Создаёт недостающие теги форума (имя → эмодзи). Возвращает имена созданных.
 * Нужны права «Управлять каналами»; без них Discord ответит ошибкой.
 */
export async function ensureForumTags(forum: ForumChannel, tags: Record<string, string>): Promise<string[]> {
  const existing = new Set(forum.availableTags.map((tag) => tag.name));
  const missing = Object.keys(tags).filter((name) => !existing.has(name));
  if (missing.length === 0) return [];
  if (forum.availableTags.length + missing.length > 20) throw new ForumTagLimitError();
  await forum.setAvailableTags([
    ...forum.availableTags,
    ...missing.map((name) => ({ name, moderated: false, emoji: { id: null, name: tags[name]! } })),
  ]);
  return missing;
}

/** ID тегов форума по именам (первый тег с таким именем), отсутствующие пропускаются. */
export function findForumTags(forum: ForumChannel, ...names: string[]): string[] {
  const ids: string[] = [];
  for (const name of names) {
    const tag = forum.availableTags.find((t) => t.name === name);
    if (tag) ids.push(tag.id);
  }
  return ids;
}
