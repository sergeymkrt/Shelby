"use server";

import { checkPriceItem, PRICE_LIMITS } from "@shelby/core/site";
import {
  createPriceCategory,
  deletePrice,
  deletePriceCategory,
  renamePriceCategory,
  reorderPriceCategories,
  reorderPrices,
  savePrice,
} from "@shelby/db/site";
import { revalidatePath } from "next/cache";
import { getDb } from "./db";
import { getStorage } from "./media";
import { canEditPrices } from "./public-ems";
import { getViewer } from "./viewer";

export type PriceResult = { ok: true; id?: number } | { ok: false; message: string };

const DENIED: PriceResult = { ok: false, message: "Прейскурант правят CD/DCD и техадминистратор." };

const refresh = () => {
  revalidatePath("/ems/prices");
  revalidatePath("/ems/info");
};

async function editor(): Promise<string | null> {
  const viewer = await getViewer();
  return viewer.discordId && (await canEditPrices(viewer)) ? viewer.discordId : null;
}

const categoryTitle = (v: unknown): string | null => {
  const t = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
  return t && t.length <= PRICE_LIMITS.categoryTitle ? t : null;
};

export async function saveCategory(id: number | null, title: unknown): Promise<PriceResult> {
  const by = await editor();
  if (!by) return DENIED;
  const t = categoryTitle(title);
  if (!t) return { ok: false, message: `Название категории — от 1 до ${PRICE_LIMITS.categoryTitle} знаков.` };
  const db = getDb();
  if (id === null) {
    const created = await createPriceCategory(db, t, by);
    refresh();
    return { ok: true, id: created };
  }
  if (!(await renamePriceCategory(db, id, t, by))) return { ok: false, message: "Категория не найдена." };
  refresh();
  return { ok: true, id };
}

export async function removeCategory(id: number): Promise<PriceResult> {
  const by = await editor();
  if (!by) return DENIED;
  const r = await deletePriceCategory(getDb(), id, by);
  if (r === "not-empty") return { ok: false, message: "Сначала уберите из категории все позиции." };
  if (r === "missing") return { ok: false, message: "Категория не найдена." };
  refresh();
  return { ok: true };
}

export async function orderCategories(ids: number[]): Promise<PriceResult> {
  const by = await editor();
  if (!by) return DENIED;
  await reorderPriceCategories(getDb(), ids.filter(Number.isSafeInteger));
  refresh();
  return { ok: true };
}

/** Новая позиция (id = null) или правка. Главных цен на Б1 — не больше пяти. */
export async function saveItem(
  id: number | null,
  raw: {
    categoryId: unknown;
    title: unknown;
    description: unknown;
    price: unknown;
    featured: unknown;
    imageKey: unknown;
  },
): Promise<PriceResult> {
  const by = await editor();
  if (!by) return DENIED;
  const input = checkPriceItem(raw);
  if (typeof input === "string") return { ok: false, message: input };
  const r = await savePrice(getDb(), id, input, by);
  if (!r.ok)
    return {
      ok: false,
      message:
        r.reason === "featured-full"
          ? `Главных цен уже ${PRICE_LIMITS.featured}: снимите отметку с другой позиции.`
          : "Позиция или категория не найдена.",
    };
  refresh();
  return { ok: true, id: r.id };
}

export async function removeItem(id: number): Promise<PriceResult> {
  const by = await editor();
  if (!by) return DENIED;
  const r = await deletePrice(getDb(), id, by);
  if (!r) return { ok: false, message: "Позиция не найдена." };
  if (r.imageKey)
    await getStorage()
      ?.delete(r.imageKey)
      .catch(() => {});
  refresh();
  return { ok: true };
}

export async function orderItems(categoryId: number, ids: number[]): Promise<PriceResult> {
  const by = await editor();
  if (!by) return DENIED;
  await reorderPrices(getDb(), categoryId, ids.filter(Number.isSafeInteger));
  refresh();
  return { ok: true };
}
