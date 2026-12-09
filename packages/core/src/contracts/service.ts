/**
 * Доменная логика контрактов (cogs/contracts/domain.py). Не знает ни Discord, ни базу: хранилище (store),
 * журнал (audit) и сообщения в Discord (notifier) подключаются через порты. Все проверки прав — здесь,
 * UI проверяет их только ради удобства. Ошибки — ContractError с кодом и русским текстом для пользователя.
 */
import { pyStr } from "../pyjson";
import { Setting } from "../keys";
import { pyStrip, sanitizeSingleLine } from "../validators";
import { ContractError, forbidden, invalid, notFound, conflict } from "./errors";
import { formatMoney } from "./format";
import { pyFloatRepr } from "./numbers";
import { buildPayoutFile, type PayoutFile } from "./payout";
import { resolveQuantity, totalAmount, validateLink, validateStatic } from "./report";
import {
  describeValue,
  FieldError,
  parseField,
  SETTING_NAMES,
  settingsFromRaw,
  SPECS,
  type ContractSettings,
  type SettingName,
} from "./settings";
import { zone } from "./zone";

export const LOG_CATEGORY = "contracts";
export const GENERAL = 0; // category_id общих привязок ролей
export const BINDING_FLAGS = ["mention", "can_review", "can_payout", "can_catalog", "can_settings"] as const;
export type BindingFlag = (typeof BINDING_FLAGS)[number];
export const CLEAR_KINDS = ["reports", "user_reports", "categories", "all"] as const;
export type Permission = "review" | "payout" | "catalog" | "settings";
export const PERMISSION_FLAG: Record<Permission, BindingFlag> = {
  review: "can_review",
  payout: "can_payout",
  catalog: "can_catalog",
  settings: "can_settings",
};
export const FLAG_LABELS: Record<BindingFlag, string> = {
  mention: "🔔 Тегать",
  can_review: "✅ Одобрять",
  can_payout: "💰 Выплачивать",
  can_catalog: "📚 Каталог",
  can_settings: "⚙️ Настройки",
};
export const FLAG_ICONS: Record<BindingFlag, string> = {
  mention: "🔔",
  can_review: "✅",
  can_payout: "💰",
  can_catalog: "📚",
  can_settings: "⚙️",
};
export const PRICING = ["FIXED", "PER_UNIT"];
export const STATUS_LABELS: Record<string, string> = {
  PENDING: "Ожидает проверки",
  APPROVED: "Одобрен",
  REJECTED: "Отклонён",
};
const CACHE_TTL_MS = 60_000;
/** 25 кнопок в сообщении, одна занята «🔔 Уведомления». */
export const MAX_PANEL_CATEGORIES = 24;

// ======================= Строки базы (структурно, как строки Drizzle) =======================

export interface Category {
  id: number;
  name: string;
  emoji: string | null;
  position: number;
  isActive: number;
  reportChannelId: string | null;
  createdAt: string;
  optionsCount?: number;
}

export interface Option {
  id: number;
  categoryId: number;
  name: string;
  price: number;
  emoji: string | null;
  position: number;
  isActive: number;
  pricing: string;
  unit: string | null;
  allowFractional: number;
  altUnitLabel: string | null;
  altUnitFactor: number | null;
  minQuantity: number | null;
  maxQuantity: number | null;
  createdAt: string;
}

export interface Report {
  id: number;
  categoryId: number;
  optionId: number;
  memberId: string;
  staticId: string;
  quantity: number;
  unitPrice: number;
  totalAmount: number;
  categoryName: string;
  optionName: string;
  unit: string | null;
  imageUrl: string | null;
  imageKey: string | null;
  channelId: string | null;
  messageId: string | null;
  status: string;
  rejectReason: string | null;
  paid: number;
  payoutId: number | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface Binding {
  id: number;
  categoryId: number;
  roleId: string;
  mention: number;
  canReview: number;
  canPayout: number;
  canCatalog: number;
  canSettings: number;
  updatedBy: string | null;
  createdAt: string;
}

export interface Payout {
  id: number;
  actorId: string;
  approvedCount: number;
  rejectedCount: number;
  recipientCount: number;
  totalAmount: number;
  fileName: string | null;
  fileContent: string | null;
  createdAt: string;
}

export interface Panel {
  messageId: string;
  channelId: string;
  createdAt: string;
}

export interface NotifyPrefRow {
  memberId: string;
  delivery: string;
  events: string | null;
}

export const BINDING_FIELD: Record<BindingFlag, keyof Binding> = {
  mention: "mention",
  can_review: "canReview",
  can_payout: "canPayout",
  can_catalog: "canCatalog",
  can_settings: "canSettings",
};

export type CategoryInput = Partial<
  Pick<Category, "name" | "emoji" | "position" | "isActive" | "reportChannelId">
>;
export type OptionInput = Partial<Omit<Option, "id" | "createdAt">>;
export type ReportInput = Pick<
  Report,
  | "categoryId"
  | "optionId"
  | "memberId"
  | "staticId"
  | "quantity"
  | "unitPrice"
  | "totalAmount"
  | "categoryName"
  | "optionName"
  | "unit"
  | "imageUrl"
  | "channelId"
>;
export type StatRow = { categoryName: string; optionName: string; total: number; cnt: number };
export type TopRow = { memberId: string; total: number; cnt: number };
export type ClearKind = (typeof CLEAR_KINDS)[number];

/** Уникальный ключ уже занят (IntegrityError в Python). */
export class DuplicateKeyError extends Error {}
/** Часть отчётов уже помечена выплаченными другим прогоном. */
export class PayoutConflict extends Error {}

/** Хранилище контрактов (database/contracts.py). Реализация — @shelby/db. */
export interface ContractsStore {
  getSetting(key: string): Promise<unknown>;
  setSetting(key: string, value: unknown, updatedBy?: string | null): Promise<void>;
  listCategories(activeOnly?: boolean): Promise<Category[]>;
  getCategory(id: number): Promise<Category | null>;
  addCategory(values: CategoryInput): Promise<number>;
  updateCategory(id: number, values: CategoryInput): Promise<void>;
  deleteCategory(id: number): Promise<void>;
  listOptions(categoryId: number, activeOnly?: boolean): Promise<Option[]>;
  getOption(id: number): Promise<Option | null>;
  addOption(values: OptionInput): Promise<number>;
  updateOption(id: number, values: OptionInput): Promise<void>;
  deleteOption(id: number): Promise<void>;
  countReports(filter: { categoryId?: number; optionId?: number; memberId?: string }): Promise<number>;
  addReport(values: ReportInput): Promise<number>;
  getReport(id: number): Promise<Report | null>;
  deleteReport(id: number): Promise<void>;
  setReportMessage(
    id: number,
    channelId: string,
    messageId: string,
    imageUrl: string | null,
    imageKey: string | null,
  ): Promise<void>;
  reviewReport(id: number, status: string, reviewerId: string, reason: string | null): Promise<boolean>;
  /** Одна транзакция: см. claim_contract_payout. Бросает PayoutConflict. */
  claimPayout(
    actorId: string,
    includeRejected: boolean,
    build: (
      approved: Report[],
    ) => Pick<Payout, "fileName" | "fileContent" | "recipientCount" | "totalAmount">,
  ): Promise<[Payout | null, Report[], Report[]]>;
  listPayouts(limit?: number): Promise<Payout[]>;
  getPayout(id: number): Promise<Payout | null>;
  memberStats(
    memberId: string,
    filter: { since?: string | null; until?: string | null; categoryId?: number | null },
  ): Promise<[number, number, StatRow[]]>;
  top(
    limit: number,
    filter: { since?: string | null; until?: string | null; categoryId?: number | null },
  ): Promise<TopRow[]>;
  listBindings(): Promise<Binding[]>;
  syncRoles(
    categoryId: number,
    roleIds: Iterable<string>,
    actorId: string | null,
  ): Promise<[string[], string[]]>;
  setBindingFlag(
    categoryId: number,
    roleId: string,
    flag: BindingFlag,
    value: boolean,
    actorId: string | null,
  ): Promise<boolean>;
  addPanel(channelId: string, messageId: string): Promise<void>;
  listPanels(): Promise<Panel[]>;
  deletePanel(messageId: string): Promise<void>;
  getNotifyPref(memberId: string): Promise<NotifyPrefRow | null>;
  setNotifyPref(memberId: string, delivery: string, events: Iterable<string>): Promise<void>;
  deleteNotifyPref(memberId: string): Promise<void>;
  countData(kind: ClearKind, memberId: string | null): Promise<Record<string, number>>;
  clearData(kind: ClearKind, memberId: string | null): Promise<Record<string, number>>;
  getUser(memberId: string): Promise<unknown | null>;
  changePoints(memberId: string, authorId: string, delta: number, reason: string): Promise<[number, number]>;
}

/** Сообщения в Discord (cogs/contracts/notifier.py). */
export interface ContractsNotifier {
  /** [канал, сообщение, imageUrl, imageKey в бакете]. */
  postReport(
    report: Report,
    mentionRoleIds: string[],
    s: ContractSettings,
    image: unknown,
  ): Promise<[string, string, string | null, string | null]>;
  markReviewed(report: Report, s: ContractSettings): Promise<void>;
  closeReports(reports: Report[], remove: boolean): Promise<void>;
  /** Уведомление автору в ЛС. В канале отчётов решение видно только по цвету и статусу эмбеда. */
  dm(memberId: string, kind: string, report: Report, s: ContractSettings): Promise<void>;
  postPanel(channelId: string, s: ContractSettings, categories: Category[]): Promise<string>;
  editPanel(
    channelId: string,
    messageId: string,
    s: ContractSettings,
    categories: Category[],
  ): Promise<boolean>;
}

export interface Audit {
  log(
    category: string,
    action: string,
    options: {
      user?: string | null;
      actor?: string | null;
      target?: string | null;
      message?: string | null;
      metadata?: Record<string, unknown> | null;
      files?: [name: string, content: string | Buffer][];
    },
  ): Promise<void>;
}

export interface Actor {
  id: string;
  roleIds: ReadonlySet<string>;
  /** Владелец сервера или OWNER_ID бота. */
  isOwner?: boolean;
  canManageGuild?: boolean;
  isAdmin?: boolean;
}

export class ContractsCtx {
  constructor(
    readonly store: ContractsStore,
    readonly audit: Audit,
    readonly notifier: ContractsNotifier,
    readonly source = "discord",
  ) {}

  async log(
    action: string,
    actor: Actor | null,
    message: string,
    options: {
      user?: string | null;
      metadata?: Record<string, unknown>;
      files?: [string, string | Buffer][];
    } = {},
  ): Promise<void> {
    await this.audit.log(LOG_CATEGORY, action, {
      user: options.user ?? null,
      actor: actor ? actor.id : null,
      message,
      metadata: { источник: this.source, ...(options.metadata ?? {}) },
      ...(options.files && options.files.length > 0 ? { files: options.files } : {}),
    });
  }
}

// ======================= Кеш настроек и привязок =======================

const cache = new Map<string, [number, unknown]>();

export function invalidateCache(): void {
  cache.clear();
}

async function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && performance.now() - hit[0] < CACHE_TTL_MS) return hit[1] as T;
  const value = await load();
  cache.set(key, [performance.now(), value]);
  return value;
}

export function getSettings(ctx: ContractsCtx): Promise<ContractSettings> {
  return cached("settings", async () => settingsFromRaw(await ctx.store.getSetting(Setting.CONTRACTS)));
}

export function getBindings(ctx: ContractsCtx): Promise<Binding[]> {
  return cached("bindings", () => ctx.store.listBindings());
}

// ======================= Права =======================

/** Привязки категории, если они есть, иначе общие. */
export function scopeBindings(all: Binding[], categoryId: number | null): Binding[] {
  if (categoryId) {
    const own = all.filter((b) => b.categoryId === categoryId);
    if (own.length > 0) return own;
  }
  return all.filter((b) => b.categoryId === GENERAL);
}

export function can(
  actor: Actor,
  perm: Permission,
  bindings: Iterable<Binding>,
  s: ContractSettings,
): boolean {
  if (perm === "settings" && (actor.isOwner || actor.canManageGuild)) return true;
  if (s.admin_full_access && actor.isAdmin) return true;
  const field = BINDING_FIELD[PERMISSION_FLAG[perm]];
  for (const b of bindings) if (b[field] && actor.roleIds.has(b.roleId)) return true;
  return false;
}

export const PERMISSION_DENIED: Record<Permission, string> = {
  review: "У тебя нет права рассматривать отчёты.",
  payout: "У тебя нет права проводить выплату.",
  catalog: "У тебя нет права менять каталог контрактов.",
  settings: "У тебя нет доступа к настройкам контрактов.",
};

export async function check(
  ctx: ContractsCtx,
  actor: Actor,
  perm: Permission,
  categoryId: number | null = null,
): Promise<ContractSettings> {
  const s = await getSettings(ctx);
  if (!can(actor, perm, scopeBindings(await getBindings(ctx), categoryId), s))
    throw forbidden(PERMISSION_DENIED[perm]);
  return s;
}

/** Хотя бы одно право (в любой области): можно смотреть чужую статистику и топ. */
export async function isStaff(ctx: ContractsCtx, actor: Actor): Promise<boolean> {
  const s = await getSettings(ctx);
  const binds = await getBindings(ctx);
  return (Object.keys(PERMISSION_FLAG) as Permission[]).some((perm) => can(actor, perm, binds, s));
}

export async function checkReview(
  ctx: ContractsCtx,
  actor: Actor,
  report: Report,
): Promise<ContractSettings> {
  const s = await check(ctx, actor, "review", report.categoryId);
  if (!s.allow_self_review && report.memberId === actor.id)
    throw forbidden("Нельзя рассматривать свой отчёт.");
  return s;
}

/** Для кнопки «Отклонить»: проверить права до показа модалки причины. */
export async function canReviewReport(ctx: ContractsCtx, actor: Actor, reportId: number): Promise<Report> {
  const report = await ctx.store.getReport(reportId);
  if (report === null) throw notFound("Отчёт не найден.");
  if (report.status !== "PENDING") throw new ContractError("ALREADY_REVIEWED", "Отчёт уже рассмотрен.");
  await checkReview(ctx, actor, report);
  return report;
}

// ======================= Доступ и настройки (панель) =======================

export interface AccessView {
  settings: ContractSettings;
  bindings: Binding[];
  warnings: string[];
}

export async function getContractAccess(
  ctx: ContractsCtx,
  actor: Actor,
  categoryId = GENERAL,
): Promise<AccessView> {
  const s = await check(ctx, actor, "settings");
  const all = await getBindings(ctx);
  const scoped = all.filter((b) => b.categoryId === categoryId);
  const general = all.filter((b) => b.categoryId === GENERAL);
  const warnings: string[] = [];
  if (!s.report_channel_id) warnings.push("Не задан канал отчётов: подача и панели не работают.");
  for (const [flag, text] of [
    ["mention", "Нет ни одной роли с 🔔: отчёты уходят без пинга."],
    ["can_review", "Нет ни одной роли с ✅: рассматривать отчёты могут только администраторы."],
    ["can_payout", "Нет ни одной роли с 💰: проводить выплату могут только администраторы."],
  ] as const) {
    if (!general.some((b) => b[BINDING_FIELD[flag]])) warnings.push(text);
  }
  return { settings: s, bindings: scoped, warnings };
}

/** Синхронизация из RoleSelect: новые роли с 🔔 ✅ 💰, снятые удаляются, флаги оставшихся не меняются. */
export async function setContractRoles(
  ctx: ContractsCtx,
  actor: Actor,
  roleIds: Iterable<string>,
  categoryId = GENERAL,
): Promise<[string[], string[]]> {
  await check(ctx, actor, "settings");
  if (categoryId !== GENERAL && (await ctx.store.getCategory(categoryId)) === null) {
    throw notFound("Категория не найдена.");
  }
  const [added, removed] = await ctx.store.syncRoles(categoryId, roleIds, actor.id);
  invalidateCache();
  if (added.length > 0 || removed.length > 0) {
    const scope = categoryId === GENERAL ? "общие" : `категория #${categoryId}`;
    const parts: string[] = [];
    if (added.length > 0) parts.push("добавлены: " + added.map((r) => `<@&${r}>`).join(", "));
    if (removed.length > 0) parts.push("убраны: " + removed.map((r) => `<@&${r}>`).join(", "));
    await ctx.log("contract_settings_edit", actor, `Ответственные роли (${scope}): ` + parts.join("; "));
  }
  return [added, removed];
}

export async function setContractRoleFlag(
  ctx: ContractsCtx,
  actor: Actor,
  roleId: string,
  flag: string,
  value: boolean,
  categoryId = GENERAL,
): Promise<void> {
  await check(ctx, actor, "settings");
  if (!(BINDING_FLAGS as readonly string[]).includes(flag)) throw invalid("Неизвестный флаг.");
  if (!(await ctx.store.setBindingFlag(categoryId, roleId, flag as BindingFlag, value, actor.id))) {
    throw notFound("Роль не в списке ответственных.");
  }
  invalidateCache();
  await ctx.log(
    "contract_settings_edit",
    actor,
    `<@&${roleId}>: ${FLAG_LABELS[flag as BindingFlag]} ${value ? "нет → да" : "да → нет"}`,
  );
}

/** Проверяет значения по схеме, сохраняет и пишет в аудит diff «было → стало». */
export async function setContractSettings(
  ctx: ContractsCtx,
  actor: Actor,
  patch: Record<string, unknown>,
): Promise<ContractSettings> {
  await check(ctx, actor, "settings");
  const current = settingsFromRaw(await ctx.store.getSetting(Setting.CONTRACTS));
  const values: Partial<Record<SettingName, unknown>> = {};
  const errors: string[] = [];
  for (const [name, raw] of Object.entries(patch)) {
    if (!Object.hasOwn(SPECS, name)) {
      errors.push(`Неизвестная настройка: ${name}`);
      continue;
    }
    try {
      values[name as SettingName] = parseField(name as SettingName, raw);
    } catch (error) {
      if (!(error instanceof FieldError)) throw error;
      errors.push(error.message);
    }
  }
  if (errors.length > 0) throw invalid(errors.join("\n"));
  const next = { ...current, ...values } as ContractSettings;
  const diff = (Object.keys(values) as SettingName[])
    .filter((n) => current[n] !== next[n])
    .map((n) => `${SPECS[n].label}: ${describeValue(n, current[n])} → ${describeValue(n, next[n])}`);
  if (diff.length === 0) return current;
  const dict = Object.fromEntries(SETTING_NAMES.map((n) => [n, next[n]]));
  await ctx.store.setSetting(Setting.CONTRACTS, dict, actor.id);
  invalidateCache();
  await ctx.log("contract_settings_edit", actor, diff.join("\n"));
  return next;
}

// ======================= Каталог =======================

function cleanName(raw: string, what: string): string {
  const name = sanitizeSingleLine(raw, 100);
  if (!name) throw invalid(`Название ${what} не может быть пустым.`);
  return name;
}

/** Эмодзи от человека идёт только в текст подписи, поэтому достаточно короткой строки. */
function cleanEmoji(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  return sanitizeSingleLine(raw, 64) || null;
}

export const listCategories = (ctx: ContractsCtx, activeOnly = false) => ctx.store.listCategories(activeOnly);

export async function getCategory(ctx: ContractsCtx, categoryId: number): Promise<Category> {
  const category = await ctx.store.getCategory(categoryId);
  if (category === null) throw notFound("Категория не найдена.");
  return category;
}

export async function addCategory(
  ctx: ContractsCtx,
  actor: Actor,
  rawName: string,
  options: { emoji?: string | null; position?: number; reportChannelId?: string | null } = {},
): Promise<number> {
  await check(ctx, actor, "catalog");
  const name = cleanName(rawName, "категории");
  let categoryId: number;
  try {
    categoryId = await ctx.store.addCategory({
      name,
      emoji: cleanEmoji(options.emoji),
      position: options.position ?? 0,
      isActive: 1,
      reportChannelId: options.reportChannelId ?? null,
    });
  } catch (error) {
    if (!(error instanceof DuplicateKeyError)) throw error;
    throw conflict(`Категория «${name}» уже есть.`);
  }
  await ctx.log("contract_category_add", actor, `Категория #${categoryId} «${name}»`);
  return categoryId;
}

const CATEGORY_KEYS: Record<string, keyof Category> = {
  name: "name",
  emoji: "emoji",
  position: "position",
  is_active: "isActive",
  report_channel_id: "reportChannelId",
};

/** Значение поля в тексте diff, как str() в Python (дробные колонки — с «.0»). */
function diffValue(key: string, value: unknown): string {
  if (typeof value === "number" && ["alt_unit_factor", "min_quantity", "max_quantity"].includes(key)) {
    return pyFloatRepr(value);
  }
  return pyStr(value);
}

/** emoji / reportChannelId: undefined — не менять, null — снять. */
export async function editCategory(
  ctx: ContractsCtx,
  actor: Actor,
  categoryId: number,
  changes: {
    name?: string | null;
    emoji?: string | null;
    position?: number | null;
    isActive?: boolean | null;
    reportChannelId?: string | null;
  },
): Promise<Category> {
  await check(ctx, actor, "catalog");
  const category = await getCategory(ctx, categoryId);
  const patch: Record<string, unknown> = {};
  if (changes.name !== null && changes.name !== undefined) patch.name = cleanName(changes.name, "категории");
  if (changes.emoji !== undefined) patch.emoji = cleanEmoji(changes.emoji);
  if (changes.position !== null && changes.position !== undefined) patch.position = changes.position;
  if (changes.isActive !== null && changes.isActive !== undefined) patch.is_active = changes.isActive ? 1 : 0;
  if (changes.reportChannelId !== undefined) patch.report_channel_id = changes.reportChannelId;
  for (const key of Object.keys(patch)) if (category[CATEGORY_KEYS[key]!] === patch[key]) delete patch[key];
  if (Object.keys(patch).length === 0) throw invalid("Изменений нет.");
  try {
    await ctx.store.updateCategory(
      categoryId,
      Object.fromEntries(Object.entries(patch).map(([k, v]) => [CATEGORY_KEYS[k]!, v])) as CategoryInput,
    );
  } catch (error) {
    if (!(error instanceof DuplicateKeyError)) throw error;
    throw conflict(`Категория «${pyStr(patch.name ?? null)}» уже есть.`);
  }
  const diff = Object.entries(patch)
    .map(([k, v]) => `${k}: ${diffValue(k, category[CATEGORY_KEYS[k]!])} → ${diffValue(k, v)}`)
    .join(", ");
  await ctx.log("contract_category_edit", actor, `Категория #${categoryId} «${category.name}»: ${diff}`);
  return getCategory(ctx, categoryId);
}

export async function removeCategory(ctx: ContractsCtx, actor: Actor, categoryId: number): Promise<void> {
  await check(ctx, actor, "catalog");
  const category = await getCategory(ctx, categoryId);
  const count = await ctx.store.countReports({ categoryId });
  if (count) {
    throw conflict(
      `В категории есть отчёты (${count}), удаление стёрло бы историю. ` +
        "Скрой её из панели: сними «Показывать в панели подачи» в «Изменить категорию».",
    );
  }
  await ctx.store.deleteCategory(categoryId);
  await ctx.log("contract_category_remove", actor, `Категория #${categoryId} «${category.name}»`);
}

function quantityBounds(lo: number | null, hi: number | null): void {
  if ((lo !== null && lo < 0) || (hi !== null && hi <= 0)) {
    throw invalid("Минимум не может быть отрицательным, максимум должен быть больше нуля.");
  }
  if (lo !== null && hi !== null && lo > hi) throw invalid("Минимум больше максимума.");
}

export async function getOption(ctx: ContractsCtx, optionId: number): Promise<Option> {
  const option = await ctx.store.getOption(optionId);
  if (option === null) throw notFound("Опция не найдена.");
  return option;
}

/** Поля опции в порядке и с именами старого бота (snake_case). */
export interface OptionFields {
  name: string;
  price: number;
  pricing: string;
  unit: string | null;
  allow_fractional: boolean | number;
  alt_unit_label: string | null;
  alt_unit_factor: number | null;
  min_quantity: number | null;
  max_quantity: number | null;
}

const OPTION_KEYS: Record<string, keyof Option> = {
  name: "name",
  price: "price",
  pricing: "pricing",
  unit: "unit",
  allow_fractional: "allowFractional",
  alt_unit_label: "altUnitLabel",
  alt_unit_factor: "altUnitFactor",
  min_quantity: "minQuantity",
  max_quantity: "maxQuantity",
  emoji: "emoji",
  position: "position",
  is_active: "isActive",
};

/** Проверка полей опции (null-значения означают «нет»). */
export function optionValues(raw: OptionFields): Record<string, unknown> {
  const values: Record<string, unknown> = { ...raw };
  values.name = cleanName(raw.name, "опции");
  if (raw.price < 0) throw invalid("Цена не может быть отрицательной.");
  if (!PRICING.includes(raw.pricing)) throw invalid("Тип цены: FIXED или PER_UNIT.");
  if (raw.pricing === "PER_UNIT") {
    values.unit = sanitizeSingleLine(raw.unit || "", 20) || "шт";
  } else {
    Object.assign(values, {
      unit: null,
      alt_unit_label: null,
      alt_unit_factor: null,
      min_quantity: null,
      max_quantity: null,
    });
  }
  const label = sanitizeSingleLine((values.alt_unit_label as string | null) || "", 20) || null;
  const factor = values.alt_unit_factor as number | null;
  if ((label === null) !== (factor === null))
    throw invalid("Для второй единицы нужны и подпись, и множитель.");
  if (factor !== null && !(Number.isFinite(factor) && factor > 0)) {
    throw invalid("Множитель второй единицы должен быть больше нуля.");
  }
  values.alt_unit_label = label;
  values.allow_fractional = values.allow_fractional ? 1 : 0;
  quantityBounds(values.min_quantity as number | null, values.max_quantity as number | null);
  return values;
}

const toOptionInput = (values: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(values).map(([k, v]) => [OPTION_KEYS[k]!, v])) as OptionInput;

export async function addOption(
  ctx: ContractsCtx,
  actor: Actor,
  categoryId: number,
  fields: OptionFields,
  options: { emoji?: string | null; position?: number } = {},
): Promise<number> {
  await check(ctx, actor, "catalog");
  await getCategory(ctx, categoryId);
  const values = optionValues(fields);
  let optionId: number;
  try {
    optionId = await ctx.store.addOption({
      categoryId,
      emoji: cleanEmoji(options.emoji),
      position: options.position ?? 0,
      isActive: 1,
      ...toOptionInput(values),
    });
  } catch (error) {
    if (!(error instanceof DuplicateKeyError)) throw error;
    throw conflict(`Опция «${pyStr(values.name)}» в этой категории уже есть.`);
  }
  await ctx.log(
    "contract_option_add",
    actor,
    `Опция #${optionId} «${pyStr(values.name)}» в категории #${categoryId}`,
  );
  return optionId;
}

/** changes — поля в именах старого бота; отсутствующий ключ — не менять. */
export async function editOption(
  ctx: ContractsCtx,
  actor: Actor,
  optionId: number,
  changes: Partial<OptionFields> & {
    emoji?: string | null;
    position?: number | null;
    is_active?: boolean | null;
  },
): Promise<Option> {
  await check(ctx, actor, "catalog");
  const option = await getOption(ctx, optionId);
  const keys = [
    "name",
    "price",
    "pricing",
    "unit",
    "allow_fractional",
    "alt_unit_label",
    "alt_unit_factor",
    "min_quantity",
    "max_quantity",
  ] as const;
  const merged = Object.fromEntries(
    keys.map((k) => [k, Object.hasOwn(changes, k) ? changes[k] : option[OPTION_KEYS[k]!]]),
  ) as unknown as OptionFields;
  const values = optionValues(merged);
  if (Object.hasOwn(changes, "emoji")) values.emoji = cleanEmoji(changes.emoji);
  if (changes.position !== null && changes.position !== undefined) values.position = changes.position;
  if (changes.is_active !== null && changes.is_active !== undefined)
    values.is_active = changes.is_active ? 1 : 0;
  const patch = Object.fromEntries(Object.entries(values).filter(([k, v]) => option[OPTION_KEYS[k]!] !== v));
  if (Object.keys(patch).length === 0) throw invalid("Изменений нет.");
  try {
    await ctx.store.updateOption(optionId, toOptionInput(patch));
  } catch (error) {
    if (!(error instanceof DuplicateKeyError)) throw error;
    throw conflict(`Опция «${pyStr(patch.name ?? null)}» в этой категории уже есть.`);
  }
  const diff = Object.entries(patch)
    .map(([k, v]) => `${k}: ${diffValue(k, option[OPTION_KEYS[k]!])} → ${diffValue(k, v)}`)
    .join(", ");
  await ctx.log("contract_option_edit", actor, `Опция #${optionId} «${option.name}»: ${diff}`);
  return getOption(ctx, optionId);
}

export async function removeOption(ctx: ContractsCtx, actor: Actor, optionId: number): Promise<void> {
  await check(ctx, actor, "catalog");
  const option = await getOption(ctx, optionId);
  const count = await ctx.store.countReports({ optionId });
  if (count) {
    throw conflict(
      `По опции есть отчёты (${count}), удаление стёрло бы историю. Скрой её: сними «Показывать в панели» в «Изменить опцию».`,
    );
  }
  await ctx.store.deleteOption(optionId);
  await ctx.log("contract_option_remove", actor, `Опция #${optionId} «${option.name}»`);
}

// ======================= Панели =======================

async function panelCategories(ctx: ContractsCtx): Promise<Category[]> {
  const categories = await ctx.store.listCategories(true);
  if (categories.length === 0) throw invalid("Нет активных категорий: сначала добавь категорию.");
  if (categories.length > MAX_PANEL_CATEGORIES) {
    throw invalid(
      `Активных категорий ${categories.length}, а в панели помещается ${MAX_PANEL_CATEGORIES} (ещё одна кнопка — «Уведомления»). Скрой лишние в «Изменить категорию».`,
    );
  }
  return categories;
}

export async function spawnPanel(ctx: ContractsCtx, actor: Actor, channelId: string): Promise<string> {
  const s = await check(ctx, actor, "catalog");
  if (!s.report_channel_id) throw invalid("Сначала задай канал отчётов в настройках контрактов.");
  const messageId = await ctx.notifier.postPanel(channelId, s, await panelCategories(ctx));
  await ctx.store.addPanel(channelId, messageId);
  await ctx.log("contract_panel_spawn", actor, `Панель контрактов в <#${channelId}>`);
  return messageId;
}

/** Пересобирает кнопки во всех панелях. Возвращает [обновлено, удалено пропавших]. */
export async function refreshPanels(ctx: ContractsCtx, actor: Actor): Promise<[number, number]> {
  await check(ctx, actor, "catalog");
  return rebuildPanels(ctx);
}

/** refreshPanels без проверки прав: для /панели-обновить, права проверяет сама команда (руководство). */
export async function rebuildPanels(ctx: ContractsCtx): Promise<[number, number]> {
  const s = await getSettings(ctx);
  const categories = await panelCategories(ctx);
  let updated = 0;
  let removed = 0;
  for (const panel of await ctx.store.listPanels()) {
    if (await ctx.notifier.editPanel(panel.channelId, panel.messageId, s, categories)) {
      updated++;
    } else {
      await ctx.store.deletePanel(panel.messageId);
      removed++;
    }
  }
  return [updated, removed];
}

// ======================= Подача отчёта =======================

/** Опция и её категория, если обе активны. */
export async function getSubmitOption(ctx: ContractsCtx, optionId: number): Promise<[Option, Category]> {
  const option = await ctx.store.getOption(optionId);
  if (option === null || !option.isActive) throw notFound("Эта опция больше недоступна.");
  const category = await ctx.store.getCategory(option.categoryId);
  if (category === null || !category.isActive) throw notFound("Эта категория больше недоступна.");
  return [option, category];
}

/** Единая точка создания отчёта. image — вложение (передаётся notifier как есть) или null. */
export async function submitReport(
  ctx: ContractsCtx,
  actor: Actor,
  optionId: number,
  input: {
    staticRaw: string;
    quantityRaw?: string | null;
    altQuantityRaw?: string | null;
    linkRaw?: string | null;
    image?: unknown;
  },
): Promise<Report> {
  const s = await getSettings(ctx);
  const [option, category] = await getSubmitOption(ctx, optionId);
  const channelId = category.reportChannelId || s.report_channel_id;
  if (!channelId) throw invalid("Канал отчётов не настроен. Сообщи руководству.");
  const staticValue = validateStatic(input.staticRaw, s);
  const quantity = resolveQuantity(option, input.quantityRaw ?? null, input.altQuantityRaw ?? null);
  const link = s.allow_screenshot_link ? validateLink(input.linkRaw) : null;
  const image = input.image ?? null;
  if (s.screenshot_required && image === null && link === null) {
    throw invalid("Нужен скриншот: прикрепи файл" + (s.allow_screenshot_link ? " или вставь ссылку." : "."));
  }

  const reportId = await ctx.store.addReport({
    categoryId: category.id,
    optionId: option.id,
    memberId: actor.id,
    staticId: staticValue,
    quantity,
    unitPrice: option.price,
    totalAmount: totalAmount(option.price, quantity),
    categoryName: category.name,
    optionName: option.name,
    unit: option.pricing === "PER_UNIT" ? option.unit : null,
    imageUrl: link,
    channelId,
  });
  let report = (await ctx.store.getReport(reportId))!;
  const mentions = scopeBindings(await getBindings(ctx), category.id)
    .filter((b) => b.mention)
    .map((b) => b.roleId);
  let posted: [string, string, string | null, string | null];
  try {
    posted = await ctx.notifier.postReport(report, mentions, s, image);
  } catch (error) {
    await ctx.store.deleteReport(reportId);
    throw error;
  }
  await ctx.store.setReportMessage(reportId, ...posted);
  report = (await ctx.store.getReport(reportId))!;

  await notifyAuthor(ctx, actor.id, "submitted", report, s);
  await ctx.log(
    "contract_submit",
    actor,
    `Отчёт #${reportId}: ${category.name} → ${option.name}, ${formatMoney(report.totalAmount, s)}`,
    { user: actor.id },
  );
  return report;
}

// ======================= Уведомления автору =======================

export const NOTIFY_EVENTS: Record<string, string> = {
  submitted: "Отчёт отправлен",
  approved: "Отчёт одобрен",
  rejected: "Отчёт отклонён",
};
export const NOTIFY_DELIVERY: Record<string, string> = {
  DM: "В личные сообщения",
  OFF: "Не присылать",
};
/** Прежний способ «тегом в канале отчётов» убран: такие настройки теперь значат ЛС. */
const LEGACY_DELIVERY: Record<string, string> = { CHANNEL: "DM" };

export interface NotifyPrefs {
  delivery: string;
  events: ReadonlySet<string>;
  /** true — у участника нет своих настроек, действуют настройки сервера. */
  isDefault: boolean;
}

export function defaultNotifyPrefs(s: ContractSettings): NotifyPrefs {
  const events = new Set<string>(s.dm_on_submit ? ["submitted"] : []);
  if (s.dm_on_review) {
    events.add("approved");
    events.add("rejected");
  }
  return { delivery: "DM", events, isDefault: true };
}

export async function getNotifyPrefs(
  ctx: ContractsCtx,
  memberId: string,
  settings?: ContractSettings,
): Promise<NotifyPrefs> {
  const s = settings ?? (await getSettings(ctx));
  const row = await ctx.store.getNotifyPref(memberId);
  const delivery = row === null ? null : (LEGACY_DELIVERY[row.delivery] ?? row.delivery);
  if (row === null || delivery === null || !Object.hasOwn(NOTIFY_DELIVERY, delivery))
    return defaultNotifyPrefs(s);
  const events = new Set((row.events || "").split(",").filter((e) => Object.hasOwn(NOTIFY_EVENTS, e)));
  return { delivery, events, isDefault: false };
}

/** Свои настройки участника. Что не передано — берётся из текущих (или из настроек сервера). */
export async function setNotifyPrefs(
  ctx: ContractsCtx,
  memberId: string,
  change: { delivery?: string | null; events?: Iterable<string> | null },
): Promise<NotifyPrefs> {
  const current = await getNotifyPrefs(ctx, memberId);
  const delivery = change.delivery || current.delivery;
  if (!Object.hasOwn(NOTIFY_DELIVERY, delivery)) throw invalid("Неизвестный способ уведомления.");
  const chosen =
    change.events === null || change.events === undefined ? current.events : new Set(change.events);
  for (const e of chosen) if (!Object.hasOwn(NOTIFY_EVENTS, e)) throw invalid("Неизвестный тип уведомления.");
  await ctx.store.setNotifyPref(memberId, delivery, chosen);
  return getNotifyPrefs(ctx, memberId);
}

export async function resetNotifyPrefs(ctx: ContractsCtx, memberId: string): Promise<NotifyPrefs> {
  await ctx.store.deleteNotifyPref(memberId);
  return getNotifyPrefs(ctx, memberId);
}

export async function notifyAuthor(
  ctx: ContractsCtx,
  memberId: string,
  kind: string,
  report: Report,
  s: ContractSettings,
): Promise<void> {
  const prefs = await getNotifyPrefs(ctx, memberId, s);
  if (prefs.delivery === "OFF" || !prefs.events.has(kind)) return;
  await ctx.notifier.dm(memberId, kind, report, s);
}

// ======================= Рассмотрение =======================

async function review(
  ctx: ContractsCtx,
  actor: Actor,
  reportId: number,
  status: "APPROVED" | "REJECTED",
  rawReason: string | null,
): Promise<Report> {
  let report = await ctx.store.getReport(reportId);
  if (report === null) throw notFound("Отчёт не найден.");
  const s = await checkReview(ctx, actor, report);
  let reason: string | null = rawReason;
  if (status === "REJECTED") {
    const text = pyStrip(rawReason ?? "");
    if (s.require_reject_reason && !text) throw invalid("Укажи причину отказа.");
    if (Array.from(text).length > s.reject_reason_max_length) {
      throw invalid(`Причина длиннее ${s.reject_reason_max_length} символов.`);
    }
    reason = text || null;
  }
  if (!(await ctx.store.reviewReport(reportId, status, actor.id, reason))) {
    if ((await ctx.store.getReport(reportId)) === null) throw notFound("Отчёт не найден.");
    throw new ContractError("ALREADY_REVIEWED", "Отчёт уже рассмотрен.");
  }
  report = (await ctx.store.getReport(reportId))!;
  await ctx.notifier.markReviewed(report, s);
  await notifyAuthor(ctx, report.memberId, status.toLowerCase(), report, s);
  if (status === "APPROVED") await awardPoints(ctx, actor, report);
  const action = status === "APPROVED" ? "contract_approve" : "contract_reject";
  let text = `Отчёт #${reportId} (${report.categoryName} → ${report.optionName}, ${formatMoney(report.totalAmount, s)})`;
  if (reason) text += `\nПричина: ${reason}`;
  await ctx.log(action, actor, text, { user: report.memberId });
  return report;
}

/**
 * Баллы за одобренный отчёт: /настройки → «Наказания и баллы» → «Баллы за одобренный контракт».
 * Начисляются, только если у автора есть личное дело. Возвращает начисленное (0 — ничего).
 */
export async function awardPoints(ctx: ContractsCtx, actor: Actor, report: Report): Promise<number> {
  const raw = (await ctx.store.getSetting(Setting.PUNISHMENTS)) || {};
  const amount =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>).contract_points
      : null;
  if (typeof amount !== "number" || !Number.isInteger(amount) || amount <= 0) return 0;
  const memberId = report.memberId;
  if ((await ctx.store.getUser(memberId)) === null) return 0;
  const [old, next] = await ctx.store.changePoints(memberId, actor.id, amount, `Контракт #${report.id}`);
  await ctx.audit.log("points", "points_added", {
    user: memberId,
    actor: actor.id,
    target: memberId,
    message: `${old} → ${next} (+${amount}) за контракт #${report.id}`,
    metadata: { было: old, стало: next },
  });
  return amount;
}

export const approve = (ctx: ContractsCtx, actor: Actor, reportId: number) =>
  review(ctx, actor, reportId, "APPROVED", null);
export const reject = (ctx: ContractsCtx, actor: Actor, reportId: number, reason: string | null) =>
  review(ctx, actor, reportId, "REJECTED", reason);

// ======================= Выплата =======================

export interface PayoutResult {
  payout: Payout;
  approved: Report[];
  rejected: Report[];
  file: PayoutFile;
}

/** null — нечего обрабатывать. Отчёты закрываются в одной транзакции по списку id. */
export async function payout(
  ctx: ContractsCtx,
  actor: Actor,
  now: Date = new Date(),
): Promise<PayoutResult | null> {
  const s = await check(ctx, actor, "payout");
  const tz = zone(s.timezone);
  let built: PayoutFile | null = null;
  const build = (approved: Report[]) => {
    built = buildPayoutFile(approved, {
      when: now,
      tz,
      groupBy: s.group_by,
      header: s.payout_file_header,
      lineTemplate: s.payout_line_template,
      namePattern: s.payout_file_name_pattern,
      multiCategoryComment: s.multi_category_comment,
    });
    return {
      fileName: built.name,
      fileContent: built.content,
      recipientCount: built.lines.length,
      totalAmount: built.total,
    };
  };
  let record: Payout | null;
  let approved: Report[];
  let rejected: Report[];
  try {
    [record, approved, rejected] = await ctx.store.claimPayout(
      actor.id,
      s.include_rejected_in_cleanup,
      build,
    );
  } catch (error) {
    if (!(error instanceof PayoutConflict)) throw error;
    throw conflict("Выплата уже проводится или только что прошла. Попробуй ещё раз.");
  }
  if (record === null) return null;

  const result: PayoutResult = { payout: record, approved, rejected, file: built! };
  await ctx.notifier.closeReports([...approved, ...rejected], s.delete_messages_on_payout);
  // Ответ с итогом и файлом видит только тот, кто провёл выплату (эфемерный). Копия с файлом уходит
  // в журнал действий, чтобы файл не потерялся. Ещё его можно скачать в /контракты управление → «Выплаты».
  const summary = payoutSummary(result, s);
  const action = approved.length > 0 ? "contract_payout" : "contract_reports_cleared";
  const file = result.file;
  const files: [string, string][] | undefined = file.content ? [[file.name!, file.content]] : undefined;
  await ctx.log(action, actor, `Выплата #${record.id}\n${summary}`, files ? { files } : {});
  return result;
}

export function payoutSummary(result: PayoutResult, s: ContractSettings): string {
  return (
    `✅ Одобренных: **${result.approved.length}**\n` +
    `❌ Отклонённых закрыто: **${result.rejected.length}**\n` +
    `👥 Получателей: **${result.file.lines.length}**\n` +
    `💵 Сумма: **${formatMoney(result.file.total, s)}**`
  );
}

// ======================= Статистика =======================

export async function memberStats(
  ctx: ContractsCtx,
  actor: Actor,
  memberId: string,
  filter: { since?: string | null; until?: string | null; categoryId?: number | null } = {},
) {
  if (memberId !== actor.id && !(await isStaff(ctx, actor)))
    throw forbidden("Чужую статистику видят только ответственные.");
  return ctx.store.memberStats(memberId, filter);
}

export async function top(
  ctx: ContractsCtx,
  actor: Actor,
  filter: { since?: string | null; until?: string | null; categoryId?: number | null } = {},
) {
  if (!(await isStaff(ctx, actor))) throw forbidden("Топ видят только ответственные.");
  const s = await getSettings(ctx);
  return ctx.store.top(s.top_size, filter);
}

// ======================= Очистка =======================

export const CLEAR_LABELS: Record<ClearKind, string> = {
  reports: "все отчёты",
  user_reports: "отчёты участника",
  categories: "каталог (категории, опции) вместе с отчётами",
  all: "все данные контрактов (каталог, отчёты, выплаты, панели)",
};
export const COUNT_LABELS: Record<string, string> = {
  reports: "отчётов",
  categories: "категорий",
  options: "опций",
  payouts: "выплат",
  panels: "панелей",
};

function clearArgs(kind: string, memberId: string | null): ClearKind {
  if (!(CLEAR_KINDS as readonly string[]).includes(kind)) throw invalid("Неизвестный тип очистки.");
  if (kind === "user_reports" && !memberId) throw invalid("Для очистки отчётов участника укажи участника.");
  return kind as ClearKind;
}

export async function previewClear(
  ctx: ContractsCtx,
  actor: Actor,
  kind: string,
  memberId: string | null = null,
) {
  await check(ctx, actor, "settings");
  return ctx.store.countData(clearArgs(kind, memberId), memberId);
}

export async function clear(ctx: ContractsCtx, actor: Actor, kind: string, memberId: string | null = null) {
  await check(ctx, actor, "settings");
  const clearKind = clearArgs(kind, memberId);
  const counts = await ctx.store.clearData(clearKind, memberId);
  invalidateCache();
  let text = `Очистка: ${CLEAR_LABELS[clearKind]}` + (memberId ? ` <@${memberId}>` : "");
  text +=
    "\n" +
    Object.entries(counts)
      .map(([k, v]) => `${COUNT_LABELS[k] ?? k}: ${v}`)
      .join(", ");
  await ctx.log("contract_data_clear", actor, text, { user: memberId });
  return counts;
}
