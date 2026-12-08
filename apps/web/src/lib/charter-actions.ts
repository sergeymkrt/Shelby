"use server";

import {
  CHARTER_LIMITS,
  type CharterDiff,
  checkArticle,
  checkChapter,
  checkCharterText,
  diffCharter,
} from "@shelby/core/site";
import {
  addCheatsheetItem,
  createCharterArticle,
  createCharterChapter,
  createCheatsheet,
  deleteCharterArticle,
  deleteCharterChapter,
  deleteCheatsheet,
  getCharterArticleVersion,
  importCharter,
  listCharter,
  markCheatsheetItemSeen,
  removeCheatsheetItem,
  renameCharterChapter,
  renameCheatsheet,
  reorderCheatsheetItems,
  reorderCheatsheets,
  saveCheatsheetNote,
  updateCharterArticle,
} from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { getDb } from "./db";
import { canEditCharter } from "./public-ems";
import { getViewer } from "./viewer";

export type CharterResult = { ok: true; id?: number; version?: number } | { ok: false; message: string };

const DENIED: CharterResult = { ok: false, message: "Устав правят CD/DCD и техадминистратор." };

const refresh = () => {
  revalidatePath("/ems/charter");
  revalidatePath("/ems/info");
};

async function editor(): Promise<string | null> {
  const viewer = await getViewer();
  return viewer.discordId && (await canEditCharter(viewer)) ? viewer.discordId : null;
}

// ---------------- Правка устава (CD/DCD, техадминистратор) ----------------

/** Новая глава или новое название главы (номер главы после создания не меняется). */
export async function saveChapter(
  id: number | null,
  raw: { number: unknown; title: unknown },
): Promise<CharterResult> {
  const by = await editor();
  if (!by) return DENIED;
  const input = checkChapter(raw);
  if (typeof input === "string") return { ok: false, message: input };
  const db = getDb();
  if (id === null) {
    const created = await createCharterChapter(db, input, by);
    if (!created) return { ok: false, message: `Глава ${input.number} уже есть.` };
    refresh();
    return { ok: true, id: created };
  }
  if (!(await renameCharterChapter(db, id, input.title, by)))
    return { ok: false, message: "Глава не найдена." };
  refresh();
  return { ok: true, id };
}

export async function deleteChapter(id: number): Promise<CharterResult> {
  const by = await editor();
  if (!by) return DENIED;
  if (!(await deleteCharterChapter(getDb(), id, by))) return { ok: false, message: "Глава не найдена." };
  refresh();
  return { ok: true };
}

/** Новая статья (id = null) или правка. version — редакция, которую видел редактор. */
export async function saveArticle(input: {
  id: number | null;
  chapterId: number;
  number: unknown;
  title: unknown;
  body: unknown;
  version: number;
}): Promise<CharterResult> {
  const by = await editor();
  if (!by) return DENIED;
  const db = getDb();
  const { chapters } = await listCharter(db);
  const chapter = chapters.find((c) => c.id === input.chapterId);
  if (!chapter) return { ok: false, message: "Глава не найдена." };
  const article = checkArticle(input, chapter.number);
  if (typeof article === "string") return { ok: false, message: article };
  const r =
    input.id === null
      ? await createCharterArticle(db, chapter.id, article, by)
      : await updateCharterArticle(db, input.id, article, input.version, by);
  if (!r.ok)
    return {
      ok: false,
      message:
        r.reason === "duplicate"
          ? `Статья ${article.number} уже есть.`
          : r.reason === "conflict"
            ? "Статью за это время изменил кто-то другой. Обновите страницу."
            : "Статья не найдена.",
    };
  refresh();
  return { ok: true, id: r.id, version: r.version };
}

export async function deleteArticle(id: number): Promise<CharterResult> {
  const by = await editor();
  if (!by) return DENIED;
  if (!(await deleteCharterArticle(getDb(), id, by))) return { ok: false, message: "Статья не найдена." };
  refresh();
  return { ok: true };
}

export type CharterPreview =
  { ok: true; chapters: number; diff: CharterDiff; skipped: string[] } | { ok: false; message: string };

/** Что изменит загрузка текста — до применения. */
export async function previewCharter(text: unknown): Promise<CharterPreview> {
  if (!(await editor())) return { ok: false, message: "Устав правят CD/DCD и техадминистратор." };
  const parsed = checkCharterText(text);
  if (typeof parsed === "string") return { ok: false, message: parsed };
  const { articles } = await listCharter(getDb());
  return {
    ok: true,
    chapters: parsed.chapters.length,
    diff: diffCharter(articles, parsed),
    skipped: parsed.skipped,
  };
}

/** Заменить устав текстом: статьи сверяются по номеру, прошлые редакции сохраняются. */
export async function loadCharter(text: unknown): Promise<CharterResult> {
  const by = await editor();
  if (!by) return DENIED;
  const parsed = checkCharterText(text);
  if (typeof parsed === "string") return { ok: false, message: parsed };
  await importCharter(getDb(), parsed, by);
  refresh();
  return { ok: true };
}

/** Как статья выглядела в редакции version: показать в шпаргалке, что изменилось. Устав открыт всем. */
export async function articleVersion(
  articleId: number,
  version: number,
): Promise<{ number: string; title: string; body: string } | null> {
  if (!Number.isSafeInteger(articleId) || !Number.isSafeInteger(version)) return null;
  const v = await getCharterArticleVersion(getDb(), articleId, version);
  return v ? { number: v.number, title: v.title, body: v.body } : null;
}

// ---------------- Шпаргалки (свои, нужно войти) ----------------

async function owner(): Promise<string | null> {
  const viewer = await getViewer();
  return viewer.access.signedIn ? viewer.discordId : null;
}

const SIGN_IN: CharterResult = { ok: false, message: "Войдите через Discord, чтобы вести шпаргалки." };

const sheetTitle = (v: unknown): string | null => {
  const t = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
  return t && t.length <= CHARTER_LIMITS.sheetTitle ? t : null;
};

export async function createSheet(title: unknown): Promise<CharterResult> {
  const me = await owner();
  if (!me) return SIGN_IN;
  const t = sheetTitle(title);
  if (!t) return { ok: false, message: `Название — от 1 до ${CHARTER_LIMITS.sheetTitle} знаков.` };
  const id = await createCheatsheet(getDb(), me, t);
  if (!id) return { ok: false, message: `Шпаргалок не больше ${CHARTER_LIMITS.sheets}.` };
  revalidatePath("/ems/charter");
  return { ok: true, id };
}

export async function renameSheet(id: number, title: unknown): Promise<CharterResult> {
  const me = await owner();
  if (!me) return SIGN_IN;
  const t = sheetTitle(title);
  if (!t) return { ok: false, message: `Название — от 1 до ${CHARTER_LIMITS.sheetTitle} знаков.` };
  if (!(await renameCheatsheet(getDb(), me, id, t))) return { ok: false, message: "Шпаргалка не найдена." };
  revalidatePath("/ems/charter");
  return { ok: true };
}

export async function deleteSheet(id: number): Promise<CharterResult> {
  const me = await owner();
  if (!me) return SIGN_IN;
  if (!(await deleteCheatsheet(getDb(), me, id))) return { ok: false, message: "Шпаргалка не найдена." };
  revalidatePath("/ems/charter");
  return { ok: true };
}

export async function orderSheets(ids: number[]): Promise<CharterResult> {
  const me = await owner();
  if (!me) return SIGN_IN;
  await reorderCheatsheets(getDb(), me, ids.filter(Number.isSafeInteger).slice(0, CHARTER_LIMITS.sheets));
  revalidatePath("/ems/charter");
  return { ok: true };
}

export async function addToSheet(sheetId: number, articleId: number): Promise<CharterResult> {
  const me = await owner();
  if (!me) return SIGN_IN;
  const r = await addCheatsheetItem(getDb(), me, sheetId, articleId);
  if (r === "full")
    return { ok: false, message: `В шпаргалке не больше ${CHARTER_LIMITS.sheetItems} статей.` };
  if (r === "missing") return { ok: false, message: "Шпаргалка или статья не найдена." };
  revalidatePath("/ems/charter");
  return { ok: true };
}

export async function removeFromSheet(sheetId: number, articleId: number): Promise<CharterResult> {
  const me = await owner();
  if (!me) return SIGN_IN;
  await removeCheatsheetItem(getDb(), me, sheetId, articleId);
  revalidatePath("/ems/charter");
  return { ok: true };
}

export async function saveNote(sheetId: number, articleId: number, note: unknown): Promise<CharterResult> {
  const me = await owner();
  if (!me) return SIGN_IN;
  const text = typeof note === "string" ? note.replace(/\r\n/g, "\n") : "";
  if (text.length > CHARTER_LIMITS.note)
    return { ok: false, message: `Заметка — до ${CHARTER_LIMITS.note} знаков.` };
  if (!(await saveCheatsheetNote(getDb(), me, sheetId, articleId, text)))
    return { ok: false, message: "Пункт не найден." };
  return { ok: true };
}

export async function markSeen(sheetId: number, articleId: number): Promise<CharterResult> {
  const me = await owner();
  if (!me) return SIGN_IN;
  await markCheatsheetItemSeen(getDb(), me, sheetId, articleId);
  revalidatePath("/ems/charter");
  return { ok: true };
}

export async function orderSheetItems(sheetId: number, articleIds: number[]): Promise<CharterResult> {
  const me = await owner();
  if (!me) return SIGN_IN;
  await reorderCheatsheetItems(
    getDb(),
    me,
    sheetId,
    articleIds.filter(Number.isSafeInteger).slice(0, CHARTER_LIMITS.sheetItems),
  );
  revalidatePath("/ems/charter");
  return { ok: true };
}
