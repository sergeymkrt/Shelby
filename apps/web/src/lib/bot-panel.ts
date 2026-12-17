import "server-only";

import {
  commandRule,
  type ContractReminders,
  DEFAULT_SERVER_TIMEZONE,
  describeSchedule,
  isTimezone,
  LOCKED_COMMANDS,
  parseCommandRegistry,
  parseBlackjack,
  parseContractReminders,
  parseJson,
  parseSchedule,
  type ReminderSchedule,
  rulesJson,
  Setting,
  settingsFromRaw,
} from "@shelby/core";
import {
  type BotStatus,
  type BotTab,
  isBotOnline,
  parseBotStatus,
  SERVICE_KEYS,
  FAMILY_SETTINGS,
  type FamilyFieldValue,
  type FamilySection,
  familyRawValue,
  familySettingKey,
  BOT_PANELS,
  botPanel,
  isPanelState,
  type PanelPreview,
  type PanelState,
  panelPreviewOf,
  parseFamilyBotJob,
  parsePanelJob,
  readFamilyField,
} from "@shelby/core/site";
import {
  createContractsStore,
  getSetting,
  lastFamilyMemberUpdate,
  listFamilyMembersWithRoles,
  listFamilyPanels,
  listGameEventsWithCounts,
  listGames,
  listReminders,
  recentBotErrors,
  recentMaintenanceJobs,
  listScoinAccounts,
  listScoinHistory,
  listTempVoice,
  scoinGameStats,
  recentGameJobs,
  listVehicles,
  recentFamilyBotJobs,
  recentPanelJobs,
} from "@shelby/db/site";
import type { VehicleItem } from "@/components/bot/vehicles";
import type { ContractRoleScope } from "@/components/bot/contract-roles";
import type { FamilyOptions } from "@/components/family/settings-form";
import { getDb } from "./db";
import { loadFamilyCheckContext } from "./family";

/** Роли, каналы и участники сервера семьи для полей панели (кэш бота семьи). */
export async function loadBotOptions(): Promise<{
  options: FamilyOptions;
  familyRoleId: string | null;
  synced: Date | null;
}> {
  const db = getDb();
  const [ctx, members, synced] = await Promise.all([
    loadFamilyCheckContext(),
    listFamilyMembersWithRoles(db),
    lastFamilyMemberUpdate(db),
  ]);
  return {
    options: {
      roles: ctx.roleList.map((r) => ({
        roleId: r.roleId,
        name: r.name,
        color: r.color,
        assignable: r.assignable,
      })),
      channels: ctx.channelList.map((c) => ({
        channelId: c.channelId,
        name: c.name,
        type: c.type,
        parentName: c.parentName,
      })),
      members: members.map((m) => ({ discordId: m.discordId, name: m.name })),
    },
    familyRoleId: ctx.familyRoleId,
    synced,
  };
}

/** Разделы настроек вкладки с текущими значениями. */
export async function loadTabSections(
  tab: BotTab,
): Promise<{ section: FamilySection; initial: Record<string, FamilyFieldValue> }[]> {
  const db = getDb();
  return Promise.all(
    FAMILY_SETTINGS.filter((s) => s.tab === tab).map(async (section) => {
      const initial: Record<string, FamilyFieldValue> = {};
      for (const field of section.fields)
        initial[field.key] = readFamilyField(
          field,
          familyRawValue(field, await getSetting(db, familySettingKey(field))),
        );
      return { section, initial };
    }),
  );
}

export interface BotChange {
  id: number;
  at: Date;
  actorId: string | null;
  actorName: string | null;
  status: string;
  error: string | null;
  changes: string[];
}

/** История правок настроек с сайта: кто, когда, что, выполнил ли бот. */
export async function loadBotChanges(limit = 20): Promise<BotChange[]> {
  const db = getDb();
  const [jobs, members] = await Promise.all([recentFamilyBotJobs(db, limit), listFamilyMembersWithRoles(db)]);
  const names = new Map(members.map((m) => [m.discordId, m.name]));
  return jobs
    .filter((j) => j.kind === "settings")
    .map((j) => {
      let raw: unknown;
      try {
        raw = JSON.parse(j.payload);
      } catch {
        raw = null;
      }
      return {
        id: j.id,
        at: j.createdAt,
        actorId: j.actorId,
        actorName: j.actorId ? (names.get(j.actorId) ?? null) : null,
        status: j.status,
        error: j.lastError,
        changes: parseFamilyBotJob(raw).changes,
      };
    })
    .filter((c) => c.changes.length > 0);
}

/** Ответственные роли контрактов: общие и по каждой категории (таблица `contract_role_bindings`). */
export async function loadContractRoleScopes(): Promise<ContractRoleScope[]> {
  const store = createContractsStore(getDb());
  const [categories, bindings] = await Promise.all([store.listCategories(), store.listBindings()]);
  const scope = (categoryId: number, title: string): ContractRoleScope => ({
    categoryId,
    title,
    bindings: bindings
      .filter((b) => b.categoryId === categoryId)
      .map((b) => ({
        roleId: b.roleId,
        flags: {
          mention: !!b.mention,
          can_review: !!b.canReview,
          can_payout: !!b.canPayout,
          can_catalog: !!b.canCatalog,
          can_settings: !!b.canSettings,
        },
      })),
  });
  return [
    scope(0, "Общие"),
    ...categories.map((c) => scope(c.id, `Категория: ${c.emoji ? `${c.emoji} ` : ""}${c.name}`)),
  ];
}

/** Правила в JSON для редактора и есть ли свои (не стандартные). */
export async function loadRules(): Promise<{ json: string; custom: boolean }> {
  const db = getDb();
  const [messages, text] = await Promise.all([
    getSetting(db, Setting.RULES_MESSAGES),
    getSetting(db, Setting.RULES_TEXT),
  ]);
  return {
    json: rulesJson(messages, text),
    custom: (Array.isArray(messages) && messages.length > 0) || !!text,
  };
}

/** Машины семьи для списка в панели (без удалённых). */
export async function loadVehicles(): Promise<VehicleItem[]> {
  const rows = await listVehicles(getDb());
  return rows.map((v) => ({
    id: v.id,
    name: v.name,
    kind: v.kind ?? "",
    plate: v.plate ?? "",
    status: v.status,
    booked: !!v.bookingId,
    roleIds: idsFromRaw(v.roleIds),
  }));
}

/** role_ids машины: JSON-массив ID (как vehicleRoles у бота); не разобралось — пусто. */
function idsFromRaw(raw: string | null): string[] {
  try {
    const value = parseJson(raw || "[]");
    return Array.isArray(value) ? value.map((v) => String(v)).filter((v) => /^\d+$/.test(v)) : [];
  } catch {
    return [];
  }
}

export interface PanelPlace {
  channelId: string | null;
  messageId: string | null;
  url: string | null;
  state: PanelState;
  detail: string | null;
}
export interface PanelEntry {
  key: string;
  places: PanelPlace[];
  preview: PanelPreview | null;
}
export interface PanelJobView {
  id: number;
  at: Date;
  actorName: string | null;
  what: string;
  status: string;
  error: string | null;
  lines: string[];
}

/** Реестр панелей (по проверке бота) и последние задания по ним. */
export async function loadPanels(): Promise<{
  panels: PanelEntry[];
  checkedAt: Date | null;
  jobs: PanelJobView[];
}> {
  const db = getDb();
  const [rows, jobs, members] = await Promise.all([
    listFamilyPanels(db),
    recentPanelJobs(db, 5),
    listFamilyMembersWithRoles(db),
  ]);
  const names = new Map(members.map((m) => [m.discordId, m.name]));
  const panels = BOT_PANELS.map((p): PanelEntry => {
    const own = rows.filter((r) => r.kind === p.key);
    const previewRow = own.find((r) => r.preview);
    let preview: PanelPreview | null = null;
    if (previewRow?.preview) {
      try {
        preview = panelPreviewOf(JSON.parse(previewRow.preview));
      } catch {
        preview = null;
      }
    }
    return {
      key: p.key,
      preview,
      places: own
        .filter((r) => r.channelId || r.state !== "none")
        .map((r) => ({
          channelId: r.channelId,
          messageId: r.messageId,
          url: r.state === "missing" ? null : r.url,
          state: isPanelState(r.state) ? r.state : "error",
          detail: r.detail,
        })),
    };
  });
  const checked = rows.reduce<Date | null>((a, r) => (!a || r.checkedAt > a ? r.checkedAt : a), null);
  return {
    panels,
    checkedAt: checked,
    jobs: jobs.map((j) => {
      let raw: unknown;
      try {
        raw = JSON.parse(j.payload);
      } catch {
        raw = null;
      }
      const job = parsePanelJob(raw);
      const title = (k: string | null) => (k ? (botPanel(k)?.title ?? k) : "все панели");
      const what = !job
        ? "—"
        : job.op === "check"
          ? "Проверка панелей"
          : job.op === "refresh"
            ? `Обновить: ${title(job.kind)}`
            : `Опубликовать: ${title(job.kind)}`;
      return {
        id: j.id,
        at: j.createdAt,
        actorName: j.actorId ? (names.get(j.actorId) ?? null) : null,
        what,
        status: j.status,
        error: j.lastError,
        lines: (j.result ?? "").split("\n").filter(Boolean),
      };
    }),
  };
}

export interface CommandItem {
  name: string;
  description: string;
  module: string;
  options: { name: string; description: string; required: boolean }[];
  locked: boolean;
  enabled: boolean;
  channels: string[];
  cooldown: number;
  reply: { title: string; text: string; color: string } | null;
  roles: string[];
}

/** Реестр команд (пишет бот) с правилами и ролями доступа. */
export async function loadCommands(): Promise<CommandItem[]> {
  const db = getDb();
  const [registry, rules, access] = await Promise.all([
    getSetting(db, Setting.COMMAND_REGISTRY),
    getSetting(db, Setting.COMMAND_RULES),
    getSetting(db, Setting.COMMAND_ACCESS),
  ]);
  const acc =
    access && typeof access === "object" && !Array.isArray(access) ? (access as Record<string, unknown>) : {};
  return parseCommandRegistry(registry).map((c) => {
    const r = commandRule(rules, c.name);
    const ids = acc[c.name];
    return {
      ...c,
      locked: LOCKED_COMMANDS.has(c.name.split(" ")[0]!),
      enabled: r.enabled,
      channels: r.channels,
      cooldown: r.cooldown_sec,
      reply: r.reply
        ? {
            title: r.reply.title,
            text: r.reply.text,
            color: r.reply.color === null ? "" : `#${r.reply.color.toString(16).padStart(6, "0")}`,
          }
        : null,
      roles: Array.isArray(ids)
        ? ids.map((x) => (typeof x === "bigint" ? x.toString() : String(x))).filter((x) => /^\d+$/.test(x))
        : [],
    };
  });
}

export interface ReminderItem {
  id: number;
  title: string;
  text: string;
  color: string;
  target: "channel" | "dm";
  channelId: string;
  userId: string;
  mentionRoles: string[];
  mentionUsers: string[];
  schedule: ReminderSchedule;
  scheduleText: string;
  enabled: boolean;
  nextAt: string | null;
  lastSentAt: string | null;
  lastError: string | null;
  sentCount: number;
}

const jsonIds = (raw: string | null): string[] => {
  try {
    const v: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
};

/** Напоминания, напоминания о контрактах и пояс сервера. */
export async function loadReminders(): Promise<{
  items: ReminderItem[];
  contract: ContractReminders;
  timezone: string;
  reportChannelId: string | null;
}> {
  const db = getDb();
  const [rows, contract, tz, contracts] = await Promise.all([
    listReminders(db),
    getSetting(db, Setting.CONTRACT_REMINDERS),
    getSetting(db, Setting.SERVER_TIMEZONE),
    getSetting(db, Setting.CONTRACTS),
  ]);
  const items = rows.flatMap((r): ReminderItem[] => {
    let raw: unknown = null;
    try {
      raw = JSON.parse(r.schedule);
    } catch {
      /* испорченное расписание — пропускаем */
    }
    const schedule = parseSchedule(raw);
    if (!schedule) return [];
    return [
      {
        id: r.id,
        title: r.title,
        text: r.text,
        color: r.color === null ? "" : `#${r.color.toString(16).padStart(6, "0")}`,
        target: r.target === "dm" ? "dm" : "channel",
        channelId: r.channelId ?? "",
        userId: r.userId ?? "",
        mentionRoles: jsonIds(r.mentionRoles),
        mentionUsers: jsonIds(r.mentionUsers),
        schedule,
        scheduleText: describeSchedule(schedule),
        enabled: r.enabled === 1,
        nextAt: r.nextAt,
        lastSentAt: r.lastSentAt,
        lastError: r.lastError,
        sentCount: r.sentCount,
      },
    ];
  });
  return {
    items,
    contract: parseContractReminders(contract),
    timezone: typeof tz === "string" && isTimezone(tz) ? tz : DEFAULT_SERVER_TIMEZONE,
    reportChannelId: settingsFromRaw(contracts).report_channel_id ?? null,
  };
}

export interface GameItem {
  id: number;
  name: string;
  imageUrl: string;
  roleId: string;
  channelId: string;
  enabled: boolean;
}

export interface GameEventItem {
  id: number;
  gameId: number | null;
  gameName: string;
  authorId: string;
  channelId: string;
  messageId: string | null;
  startsAt: string;
  extra: string | null;
  status: string;
  participants: number;
}

/** Каталог игр и последние анонсы. */
export async function loadGames(): Promise<{
  games: GameItem[];
  events: GameEventItem[];
  jobs: { id: number; status: string; result: string | null; error: string | null; at: string }[];
}> {
  const db = getDb();
  const [games, events, jobs] = await Promise.all([
    listGames(db),
    listGameEventsWithCounts(db, 60),
    recentGameJobs(db, 5),
  ]);
  return {
    jobs: jobs.map((j) => ({
      id: j.id,
      status: j.status,
      result: j.result,
      error: j.lastError,
      at: new Date(j.createdAt).toISOString(),
    })),
    games: games.map((g) => ({
      id: g.id,
      name: g.name,
      imageUrl: g.imageUrl ?? "",
      roleId: g.roleId ?? "",
      channelId: g.channelId ?? "",
      enabled: g.enabled === 1,
    })),
    events: events.map((e) => ({
      id: e.id,
      gameId: e.gameId,
      gameName: e.gameName,
      authorId: e.authorId,
      channelId: e.channelId,
      messageId: e.messageId,
      startsAt: e.startsAt,
      extra: e.extra,
      status: e.status,
      participants: e.participants,
    })),
  };
}

export interface ScoinView {
  accounts: { userId: string; balance: number; lastGameAt: string | null }[];
  history: {
    id: number;
    userId: string;
    delta: number;
    balanceAfter: number;
    kind: string;
    note: string | null;
    actorId: string | null;
    createdAt: string;
  }[];
  week: { bets: number; payouts: number; games: number };
  startBalance: number;
}

/** Балансы SCoin, последние движения и сводка игр за 7 дней. */
export async function loadScoin(userId: string | null): Promise<ScoinView> {
  const db = getDb();
  const [accounts, history, week, raw] = await Promise.all([
    listScoinAccounts(db),
    listScoinHistory(db, { userId: userId ?? undefined, limit: 50 }),
    scoinGameStats(db, new Date(Date.now() - 7 * 86_400_000)),
    getSetting(db, Setting.BLACKJACK),
  ]);
  return {
    accounts: accounts.map((a) => ({ userId: a.userId, balance: a.balance, lastGameAt: a.lastGameAt })),
    history: history.map((h) => ({
      id: h.id,
      userId: h.userId,
      delta: h.delta,
      balanceAfter: h.balanceAfter,
      kind: h.kind,
      note: h.note,
      actorId: h.actorId,
      createdAt: h.createdAt,
    })),
    week,
    startBalance: parseBlackjack(raw).start_balance,
  };
}

/** Сколько временных голосовых каналов создано ботом сейчас. */
export async function countTempVoice(): Promise<number> {
  return (await listTempVoice(getDb())).length;
}

export interface MaintenanceView {
  status: BotStatus | null;
  online: boolean;
  backup: Record<string, unknown> | null;
  errors: { day: number; items: { id: number; action: string; message: string | null; createdAt: string }[] };
  service: { key: string; label: string; value: string }[];
  jobs: {
    id: number;
    status: string;
    result: string | null;
    error: string | null;
    at: string;
    ops: string[];
  }[];
}

const shortJson = (v: unknown) => {
  if (v === undefined || v === null) return "—";
  const text =
    typeof v === "string"
      ? v
      : JSON.stringify(v, (_k, x: unknown) => (typeof x === "bigint" ? String(x) : x));
  return text.length > 600 ? `${text.slice(0, 600)}…` : text;
};

/** Вкладка «Обслуживание»: состояние, бэкап, ошибки, служебные ключи, последние действия. */
export async function loadMaintenance(): Promise<MaintenanceView> {
  const db = getDb();
  const [values, errors, jobs] = await Promise.all([
    Promise.all(SERVICE_KEYS.map(([key]) => getSetting(db, key))),
    recentBotErrors(db, 10),
    recentMaintenanceJobs(db, 5),
  ]);
  const byKey = new Map(SERVICE_KEYS.map(([key], i) => [key, values[i]]));
  const status = parseBotStatus(byKey.get(Setting.BOT_STATUS));
  const backup = byKey.get(Setting.BACKUP_STATUS);
  return {
    status,
    online: isBotOnline(status),
    backup:
      backup && typeof backup === "object" && !Array.isArray(backup)
        ? (backup as Record<string, unknown>)
        : null,
    errors,
    service: SERVICE_KEYS.map(([key, label]) => {
      const v = byKey.get(key);
      return {
        key,
        label,
        value:
          key === Setting.COMMAND_REGISTRY && Array.isArray(v)
            ? `${v.length} команд`
            : key === Setting.BOT_STATUS && status
              ? `записан ${status.at}`
              : shortJson(v),
      };
    }),
    jobs: jobs.map((j) => {
      let ops: string[];
      try {
        ops = parseFamilyBotJob(JSON.parse(j.payload)).maintenance ?? [];
      } catch {
        ops = [];
      }
      return {
        id: j.id,
        status: j.status,
        result: j.result,
        error: j.lastError,
        at: new Date(j.createdAt).toISOString(),
        ops,
      };
    }),
  };
}
