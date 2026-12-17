"use server";

import {
  addCategory,
  addOption,
  approve,
  clear,
  CLEAR_KINDS,
  ContractError,
  COUNT_LABELS,
  editCategory,
  editOption,
  getSettings,
  payout,
  payoutSummary,
  previewClear,
  reject,
  removeCategory,
  removeOption,
  setContractRoleFlag,
  setContractRoles,
} from "@shelby/core";
import { listPayoutCandidates } from "@shelby/db/site";
import { getDb } from "./db";
import { canOpen } from "@shelby/core/site";
import { revalidatePath } from "next/cache";
import { siteContracts } from "./site-contracts";
import { getViewer } from "./viewer";

export type ContractActionResult = { ok: true; message: string } | { ok: false; message: string };

const FLAGS = new Set(["mention", "can_review", "can_payout", "can_catalog", "can_settings"]);

/** Операция с контрактами от имени администратора панели: ошибки сервиса — текстом, лог — боту. */
async function run(
  work: (c: ReturnType<typeof siteContracts>) => Promise<string>,
): Promise<ContractActionResult> {
  const viewer = await getViewer();
  if (!viewer.discordId || !canOpen(viewer.access, "bot-admin"))
    return { ok: false, message: "Это могут только администраторы панели бота." };
  const c = siteContracts(viewer);
  try {
    const message = await work(c);
    await c.flush();
    revalidatePath("/famq/bot/contracts", "layout");
    return { ok: true, message };
  } catch (error) {
    if (error instanceof ContractError) return { ok: false, message: error.message };
    throw error;
  }
}

/** Ответственные роли: общие (categoryId 0) или категории. Новые роли — с флагами по умолчанию бота. */
export async function saveContractRoles(
  categoryId: number,
  roleIds: string[],
): Promise<ContractActionResult> {
  return run(async ({ ctx, actor, effect }) => {
    const ids = roleIds.filter((id) => /^\d{15,20}$/.test(id));
    const [added, removed] = await setContractRoles(ctx, actor, ids, categoryId);
    if (added.length || removed.length) effect("contracts");
    return added.length || removed.length ? "Сохранено." : "Изменений нет.";
  });
}

export async function setContractFlag(
  categoryId: number,
  roleId: string,
  flag: string,
  value: boolean,
): Promise<ContractActionResult> {
  if (!FLAGS.has(flag)) return { ok: false, message: "Неизвестный флаг." };
  return run(async ({ ctx, actor, effect }) => {
    await setContractRoleFlag(ctx, actor, roleId, flag, value, categoryId);
    effect("contracts");
    return "Сохранено.";
  });
}

// ---------- Каталог ----------

const ID = /^\d{15,20}$/;
const int = (v: unknown, fallback = 0) => {
  const n = Number(v);
  return Number.isInteger(n) ? n : fallback;
};

export interface CategoryInput {
  name: string;
  emoji: string;
  position: number;
  active: boolean;
  /** Свой канал отчётов категории, пусто — общий из настроек. */
  reportChannelId: string;
}

/** Добавить категорию (id = null) или изменить. Панели подачи пересоберёт бот. */
export async function saveCategory(id: number | null, input: CategoryInput): Promise<ContractActionResult> {
  return run(async ({ ctx, actor, effect }) => {
    const channel = ID.test(input.reportChannelId) ? input.reportChannelId : null;
    if (id === null) {
      const newId = await addCategory(ctx, actor, input.name, {
        emoji: input.emoji || null,
        position: int(input.position),
        reportChannelId: channel,
      });
      if (!input.active) await editCategory(ctx, actor, newId, { isActive: false });
      effect("contracts");
      return "Категория добавлена.";
    }
    await editCategory(ctx, actor, id, {
      name: input.name,
      emoji: input.emoji || null,
      position: int(input.position),
      isActive: input.active,
      reportChannelId: channel,
    });
    effect("contracts");
    return "Сохранено.";
  });
}

export async function deleteCategory(id: number): Promise<ContractActionResult> {
  return run(async ({ ctx, actor, effect }) => {
    await removeCategory(ctx, actor, id);
    effect("contracts");
    return "Категория удалена.";
  });
}

export interface OptionInput {
  name: string;
  price: number;
  pricing: "FIXED" | "PER_UNIT";
  unit: string;
  allowFractional: boolean;
  altUnitLabel: string;
  altUnitFactor: string;
  minQuantity: string;
  maxQuantity: string;
  emoji: string;
  position: number;
  active: boolean;
}

const num = (v: string) => {
  const t = v.trim().replace(",", ".");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
};

/** Добавить опцию в категорию (id = null) или изменить. Проверки — как у бота (`optionValues`). */
export async function saveOption(
  categoryId: number,
  id: number | null,
  input: OptionInput,
): Promise<ContractActionResult> {
  const price = Number(input.price);
  const factor = num(input.altUnitFactor);
  const lo = num(input.minQuantity);
  const hi = num(input.maxQuantity);
  if (!Number.isInteger(price)) return { ok: false, message: "Цена — целое число." };
  if ([factor, lo, hi].some((v) => Number.isNaN(v))) return { ok: false, message: "Числа введены неверно." };
  const fields = {
    name: input.name,
    price,
    pricing: input.pricing,
    unit: input.unit.trim() || null,
    allow_fractional: input.allowFractional,
    alt_unit_label: input.altUnitLabel.trim() || null,
    alt_unit_factor: factor,
    min_quantity: lo,
    max_quantity: hi,
  };
  return run(async ({ ctx, actor, effect }) => {
    if (id === null) {
      const newId = await addOption(ctx, actor, categoryId, fields, {
        emoji: input.emoji || null,
        position: int(input.position),
      });
      if (!input.active) await editOption(ctx, actor, newId, { is_active: false });
      effect("contracts");
      return "Опция добавлена.";
    }
    await editOption(ctx, actor, id, {
      ...fields,
      emoji: input.emoji || null,
      position: int(input.position),
      is_active: input.active,
    });
    effect("contracts");
    return "Сохранено.";
  });
}

export async function deleteOption(id: number): Promise<ContractActionResult> {
  return run(async ({ ctx, actor, effect }) => {
    await removeOption(ctx, actor, id);
    effect("contracts");
    return "Опция удалена.";
  });
}

// ---------- Отчёты ----------

/** Одобрить или отклонить отчёт. Сообщение отчёта и ЛС автору — бот, баллы — сразу. */
export async function reviewReport(
  id: number,
  decision: "approve" | "reject",
  reason: string,
): Promise<ContractActionResult> {
  return run(async ({ ctx, actor }) => {
    const report =
      decision === "approve" ? await approve(ctx, actor, id) : await reject(ctx, actor, id, reason || null);
    return decision === "approve" ? `Отчёт #${report.id} одобрен.` : `Отчёт #${report.id} отклонён.`;
  });
}

// ---------- Выплата ----------

/**
 * Провести выплату. expected — ID отчётов из расчёта, который видел человек: если список с тех пор
 * изменился, выплата не проводится (пусть посмотрит снова). Повтор нажатия выплату не дублирует:
 * отчёты помечаются выплаченными в одной транзакции (`claimPayout`).
 */
export async function runPayout(expected: number[]): Promise<ContractActionResult> {
  const want = [...expected].sort((x, y) => x - y);
  return run(async ({ ctx, actor }) => {
    const s = await getSettings(ctx);
    const now = (await listPayoutCandidates(getDb(), s.include_rejected_in_cleanup)).map((r) => r.id);
    if (now.length !== want.length || now.some((id, i) => id !== want[i]))
      throw new ContractError(
        "CONFLICT",
        "Список отчётов изменился, пока вы смотрели расчёт. Проверьте его снова.",
      );
    const result = await payout(ctx, actor);
    if (!result) return "Выплачивать нечего.";
    return `Выплата #${result.payout.id}: ${payoutSummary(result, s).replaceAll("**", "").replaceAll("\n", ", ")}. Файл — в истории выплат.`;
  });
}

// ---------- Очистка ----------

/** Сколько записей затронет очистка: показать до подтверждения. */
export async function countClear(kind: string, memberId: string | null): Promise<ContractActionResult> {
  return run(async ({ ctx, actor }) => {
    const counts = await previewClear(ctx, actor, kind, memberId);
    const text = Object.entries(counts)
      .map(([k, v]) => `${COUNT_LABELS[k] ?? k}: ${v}`)
      .join(", ");
    return `Будет удалено — ${text || "ничего"}.`;
  });
}

export async function runClear(kind: string, memberId: string | null): Promise<ContractActionResult> {
  if (!(CLEAR_KINDS as readonly string[]).includes(kind))
    return { ok: false, message: "Неизвестный тип очистки." };
  return run(async ({ ctx, actor, effect }) => {
    const counts = await clear(ctx, actor, kind, memberId);
    effect("contracts");
    const text = Object.entries(counts)
      .map(([k, v]) => `${COUNT_LABELS[k] ?? k}: ${v}`)
      .join(", ");
    return `Удалено — ${text || "ничего"}.`;
  });
}
