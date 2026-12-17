import "server-only";

import {
  buildPayoutFile,
  ContractsCtx,
  type ContractsNotifier,
  formatMoney,
  getSettings,
  invalidateCache,
  zone,
} from "@shelby/core";
import {
  createContractsStore,
  listContractReports,
  listFamilyMembersWithRoles,
  listPayoutCandidates,
} from "@shelby/db/site";
import { getDb } from "./db";
import { REPORT_STATUSES, type ReportStatus } from "./contracts-shared";
import { getStorage } from "./media";

/** Только чтение: сервис контрактов без Discord и без аудита. */
const READ_ONLY = new Proxy({}, { get: () => () => Promise.resolve() }) as ContractsNotifier;
function readCtx() {
  invalidateCache();
  return new ContractsCtx(createContractsStore(getDb()), { log: async () => {} }, READ_ONLY, "site");
}

export interface CatalogCategory {
  id: number;
  name: string;
  emoji: string | null;
  position: number;
  active: boolean;
  reportChannelId: string | null;
  options: {
    id: number;
    name: string;
    price: number;
    priceText: string;
    pricing: "FIXED" | "PER_UNIT";
    unit: string | null;
    allowFractional: boolean;
    altUnitLabel: string | null;
    altUnitFactor: number | null;
    minQuantity: number | null;
    maxQuantity: number | null;
    emoji: string | null;
    position: number;
    active: boolean;
  }[];
}

export async function loadCatalog(): Promise<CatalogCategory[]> {
  const ctx = readCtx();
  const s = await getSettings(ctx);
  const categories = await ctx.store.listCategories();
  return Promise.all(
    categories.map(async (c) => ({
      id: c.id,
      name: c.name,
      emoji: c.emoji,
      position: c.position,
      active: !!c.isActive,
      reportChannelId: c.reportChannelId,
      options: (await ctx.store.listOptions(c.id)).map((o) => ({
        id: o.id,
        name: o.name,
        price: o.price,
        priceText: formatMoney(o.price, s) + (o.pricing === "PER_UNIT" ? ` за ${o.unit ?? "шт"}` : ""),
        pricing: o.pricing === "PER_UNIT" ? "PER_UNIT" : "FIXED",
        unit: o.unit,
        allowFractional: !!o.allowFractional,
        altUnitLabel: o.altUnitLabel,
        altUnitFactor: o.altUnitFactor,
        minQuantity: o.minQuantity,
        maxQuantity: o.maxQuantity,
        emoji: o.emoji,
        position: o.position,
        active: !!o.isActive,
      })),
    })),
  );
}

export interface ReportRow {
  id: number;
  status: ReportStatus;
  paid: boolean;
  memberId: string;
  memberName: string | null;
  staticId: string;
  what: string;
  quantity: number;
  unit: string | null;
  amount: string;
  image: string | null;
  reason: string | null;
  reviewerName: string | null;
  createdAt: string;
  reviewedAt: string | null;
}

const PAGE = 30;

/** Отчёты по фильтру с доказательствами (свежая ссылка на скриншот из бакета). */
export async function loadReports(params: {
  status?: string;
  category?: string;
  member?: string;
  page?: string;
}): Promise<{ rows: ReportRow[]; total: number; page: number; pages: number }> {
  const db = getDb();
  const ctx = readCtx();
  const s = await getSettings(ctx);
  const status = params.status && params.status in REPORT_STATUSES ? params.status : null;
  const page = Math.max(1, Number(params.page) || 1);
  const [{ rows, total }, members] = await Promise.all([
    listContractReports(
      db,
      {
        status: status as "PENDING" | "APPROVED" | "REJECTED" | null,
        categoryId: Number(params.category) || null,
        memberId: params.member && /^\d{15,20}$/.test(params.member) ? params.member : null,
      },
      PAGE,
      (page - 1) * PAGE,
    ),
    listFamilyMembersWithRoles(db),
  ]);
  const names = new Map(members.map((m) => [m.discordId, m.name]));
  const storage = getStorage();
  return {
    total,
    page,
    pages: Math.max(1, Math.ceil(total / PAGE)),
    rows: await Promise.all(
      rows.map(async (r): Promise<ReportRow> => {
        let image = r.imageUrl;
        if (r.imageKey && storage) {
          try {
            image = await storage.url(r.imageKey, 3600);
          } catch {
            // ссылка из сообщения
          }
        }
        return {
          id: r.id,
          status: (r.status in REPORT_STATUSES ? r.status : "PENDING") as ReportStatus,
          paid: !!r.paid,
          memberId: r.memberId,
          memberName: names.get(r.memberId) ?? null,
          staticId: r.staticId,
          what: `${r.categoryName} → ${r.optionName}`,
          quantity: r.quantity,
          unit: r.unit,
          amount: formatMoney(r.totalAmount, s),
          image,
          reason: r.rejectReason,
          reviewerName: r.reviewedBy ? (names.get(r.reviewedBy) ?? r.reviewedBy) : null,
          createdAt: r.createdAt,
          reviewedAt: r.reviewedAt,
        };
      }),
    ),
  };
}

export interface PayoutPreview {
  ids: number[];
  approved: number;
  rejected: number;
  total: string;
  fileName: string | null;
  content: string | null;
  lines: { staticId: string; memberName: string | null; amount: string; count: number }[];
  remove: boolean;
}

export interface PayoutHistoryRow {
  id: number;
  actorName: string | null;
  approved: number;
  rejected: number;
  recipients: number;
  total: string;
  fileName: string | null;
  createdAt: string;
}

/** Расчёт следующей выплаты (как сделает бот, без записи) и история выплат. */
export async function loadPayouts(): Promise<{ preview: PayoutPreview; history: PayoutHistoryRow[] }> {
  const db = getDb();
  const ctx = readCtx();
  const s = await getSettings(ctx);
  const [candidates, payouts, members] = await Promise.all([
    listPayoutCandidates(db, s.include_rejected_in_cleanup),
    ctx.store.listPayouts(20),
    listFamilyMembersWithRoles(db),
  ]);
  const names = new Map(members.map((m) => [m.discordId, m.name]));
  const approved = candidates.filter((r) => r.status === "APPROVED");
  const file = buildPayoutFile(approved, {
    when: new Date(),
    tz: zone(s.timezone),
    groupBy: s.group_by,
    header: s.payout_file_header,
    lineTemplate: s.payout_line_template,
    namePattern: s.payout_file_name_pattern,
    multiCategoryComment: s.multi_category_comment,
  });
  return {
    preview: {
      ids: candidates.map((r) => r.id),
      approved: approved.length,
      rejected: candidates.length - approved.length,
      total: formatMoney(file.total, s),
      fileName: file.name,
      content: file.content,
      lines: file.lines.map((l) => ({
        staticId: l.staticId,
        memberName: names.get(l.memberId) ?? null,
        amount: formatMoney(l.amount, s),
        count: l.count,
      })),
      remove: s.delete_messages_on_payout,
    },
    history: payouts.map((p) => ({
      id: p.id,
      actorName: names.get(p.actorId) ?? null,
      approved: p.approvedCount,
      rejected: p.rejectedCount,
      recipients: p.recipientCount,
      total: formatMoney(p.totalAmount, s),
      fileName: p.fileName,
      createdAt: p.createdAt,
    })),
  };
}

/** Файл прошлой выплаты (для скачивания). */
export async function payoutFile(id: number): Promise<{ name: string; content: string } | null> {
  const p = await readCtx().store.getPayout(id);
  return p?.fileContent ? { name: p.fileName ?? `payout-${id}.txt`, content: p.fileContent } : null;
}

/** Суммы в валюте из настроек контрактов (символ, позиция, разделители — как у бота). */
export async function moneyFormatter(): Promise<(amount: number) => string> {
  const s = await getSettings(readCtx());
  return (amount) => formatMoney(amount, s);
}
