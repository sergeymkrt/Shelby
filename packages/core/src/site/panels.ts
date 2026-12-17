/**
 * Вкладка «Панели Discord» веб-панели бота семьи (ТЗ 15.11): какие панели есть у бота, как их публикуют
 * и задания боту (проверить, обновить, опубликовать). Сайт в Discord не пишет: задание в `family_bot_jobs`
 * (kind `panels`), бот выполняет его, переписывает реестр `family_panels` и кладёт отчёт в `result`.
 */
import { CHANNEL_ANNOUNCEMENT, CHANNEL_FORUM, CHANNEL_TEXT } from "./family";

/**
 * Как публикуют панель:
 * - `channel` — выбрать канал на сайте, бот выложит сообщение (в форуме — публикацией);
 * - `forum` — в форум из настройки (помощь с БП);
 * - `setting` — канал задают в разделе настроек, бот сам выкладывает и обновляет список;
 * - `bot` — только командой в Discord.
 */
export type PanelPublish = "channel" | "forum" | "setting" | "bot";

export interface BotPanelKind {
  key: string;
  title: string;
  description: string;
  publish: PanelPublish;
  /** Типы каналов для публикации (`channel`). */
  channelTypes?: readonly number[];
  /** Мест может быть несколько (иначе новая публикация заменяет старую). */
  many?: boolean;
  /** Где настраивают панель: вкладка и раздел веб-панели. */
  settings?: { tab: string; anchor?: string };
  /** Команда в Discord для `bot`. */
  command?: string;
}

const POSTABLE = [CHANNEL_TEXT, CHANNEL_ANNOUNCEMENT, CHANNEL_FORUM] as const;
const TEXT = [CHANNEL_TEXT, CHANNEL_ANNOUNCEMENT] as const;

export const BOT_PANELS: readonly BotPanelKind[] = [
  {
    key: "verification",
    title: "Заявки в семью",
    description: "Кнопка «Подать заявку»: анкета, ветка заявки для рекрутёров.",
    publish: "channel",
    channelTypes: POSTABLE,
    many: true,
    settings: { tab: "members", anchor: "s-family" },
  },
  {
    key: "casefiles",
    title: "Личные дела",
    description: "Кнопка открытия личного дела участника.",
    publish: "channel",
    channelTypes: POSTABLE,
    many: true,
  },
  {
    key: "changerequests",
    title: "Смена ника и фракции",
    description: "Заявки на смену ника и фракции.",
    publish: "channel",
    channelTypes: POSTABLE,
    many: true,
    settings: { tab: "members", anchor: "s-changes" },
  },
  {
    key: "promotions",
    title: "Повышение",
    description: "Заявка на повышение ранга.",
    publish: "channel",
    channelTypes: POSTABLE,
    many: true,
    settings: { tab: "members", anchor: "s-promotions" },
  },
  {
    key: "tasks",
    title: "Задачи",
    description: "Кнопка «Новая задача»: публикация в форуме задач.",
    publish: "channel",
    channelTypes: POSTABLE,
    many: true,
    settings: { tab: "tasks", anchor: "s-tasks" },
  },
  {
    key: "suggestions",
    title: "Предложения",
    description: "Кнопка «Предложить».",
    publish: "channel",
    channelTypes: POSTABLE,
    many: true,
    settings: { tab: "tasks", anchor: "s-suggestions" },
  },
  {
    key: "bphelp",
    title: "Помощь с БП",
    description: "Закреплённая публикация в форуме помощи с БП с кнопкой заявки.",
    publish: "forum",
    settings: { tab: "tasks", anchor: "s-bphelp" },
  },
  {
    key: "rules",
    title: "Правила",
    description: "Сообщения правил из JSON Discohook.",
    publish: "channel",
    channelTypes: TEXT,
    many: true,
    settings: { tab: "members", anchor: "rules" },
  },
  {
    key: "contracts",
    title: "Подача контрактов",
    description: "Кнопки категорий контрактов и «Уведомления».",
    publish: "channel",
    channelTypes: TEXT,
    many: true,
    settings: { tab: "contracts", anchor: "s-contracts-panel" },
  },
  {
    key: "transport",
    title: "Список транспорта",
    description: "Живой список машин с кнопками брони.",
    publish: "channel",
    channelTypes: TEXT,
    settings: { tab: "members", anchor: "vehicles" },
  },
  {
    key: "roster",
    title: "Состав",
    description: "Список семьи по рангам, бот обновляет его сам.",
    publish: "setting",
    settings: { tab: "members", anchor: "s-roster" },
  },
  {
    key: "warnings",
    title: "Список выговоров",
    description: "Активные выговоры, бот обновляет сам.",
    publish: "setting",
    settings: { tab: "moderation", anchor: "s-warnings" },
  },
  {
    key: "blacklist",
    title: "Чёрный список",
    description: "Записи ЧС, бот обновляет сам.",
    publish: "setting",
    settings: { tab: "moderation", anchor: "s-blacklist" },
  },
  {
    key: "blackjack",
    title: "Блэкджек",
    description: "Кнопки «Сыграть» и «Баланс»: игра на SCoin против дилера-бота.",
    publish: "channel",
    channelTypes: TEXT,
    many: true,
    settings: { tab: "fun", anchor: "s-blackjack" },
  },
  {
    key: "reactionroles",
    title: "Роли за реакцию",
    description: "Панели выдачи ролей по реакции.",
    publish: "bot",
    many: true,
    command: "/роли-за-реакцию",
  },
];

export const PANEL_KEYS = BOT_PANELS.map((p) => p.key);
export const botPanel = (key: string) => BOT_PANELS.find((p) => p.key === key);

/** Задание боту по панелям. kind null — все панели. */
export type PanelJob =
  | { op: "check" }
  | { op: "refresh"; kind: string | null }
  | { op: "publish"; kind: string; channelId: string };

export function parsePanelJob(raw: unknown): PanelJob | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (r.op === "check") return { op: "check" };
  if (r.op === "refresh") {
    if (r.kind === null || r.kind === undefined) return { op: "refresh", kind: null };
    return typeof r.kind === "string" && botPanel(r.kind) ? { op: "refresh", kind: r.kind } : null;
  }
  if (r.op === "publish") {
    const panel = typeof r.kind === "string" ? botPanel(r.kind) : undefined;
    const channelId = typeof r.channelId === "string" && /^\d{17,20}$/.test(r.channelId) ? r.channelId : null;
    if (!panel || !channelId || (panel.publish !== "channel" && panel.publish !== "forum")) return null;
    return { op: "publish", kind: panel.key, channelId };
  }
  return null;
}

/** Проверка запроса с сайта: можно ли так опубликовать (тип канала — по кэшу каналов). */
export function checkPanelPublish(kind: string, channelType: number | null): string | null {
  const panel = botPanel(kind);
  if (!panel) return "Нет такой панели.";
  if (panel.publish === "forum") {
    if (channelType === null) return "Сначала выберите форум в настройках панели.";
    return channelType === CHANNEL_FORUM ? null : "Нужен канал-форум.";
  }
  if (panel.publish !== "channel") return "Эту панель публикуют иначе.";
  if (channelType === null) return "Канал не найден на сервере.";
  if (!panel.channelTypes?.includes(channelType)) return "Эту панель нельзя выложить в канал такого типа.";
  return null;
}

/** Состояния места панели в реестре. */
export const PANEL_STATES = {
  ok: "На месте",
  missing: "Сообщение удалено",
  none: "Не опубликована",
  noperm: "Не хватает прав",
  error: "Ошибка",
} as const;
export type PanelState = keyof typeof PANEL_STATES;
export const isPanelState = (s: string): s is PanelState => Object.hasOwn(PANEL_STATES, s);

/** Права бота, нужные в канале панели (названия — как в Discord). */
export const PANEL_PERMISSIONS = [
  "Просматривать канал",
  "Отправлять сообщения",
  "Встраивать ссылки",
  "Читать историю сообщений",
] as const;

/** Пример сообщения панели: то, что сайт показывает до публикации. */
export interface PanelPreview {
  content?: string;
  embeds: {
    title?: string;
    description?: string;
    color?: number;
    fields?: { name: string; value: string }[];
    footer?: string;
    image?: string;
  }[];
  /** Кнопки и меню по рядам: подпись и стиль (1 основной, 2 серый, 3 зелёный, 4 красный, 5 ссылка). */
  rows: { label: string; style: number; emoji?: string }[][];
}

const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);

/** JSON сообщения Discord (как его отдаёт discord.js toJSON) → пример для сайта. */
export function panelPreviewOf(message: unknown): PanelPreview {
  const m = (message && typeof message === "object" ? message : {}) as Record<string, unknown>;
  const embeds = (Array.isArray(m.embeds) ? m.embeds : []).map((raw) => {
    const e = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const footer = e.footer as Record<string, unknown> | undefined;
    const image = e.image as Record<string, unknown> | undefined;
    return {
      title: str(e.title),
      description: str(e.description),
      color: typeof e.color === "number" ? e.color : undefined,
      fields: Array.isArray(e.fields)
        ? (e.fields as Record<string, unknown>[]).map((f) => ({
            name: str(f.name) ?? "",
            value: str(f.value) ?? "",
          }))
        : undefined,
      footer: footer ? str(footer.text) : undefined,
      image: image ? str(image.url) : undefined,
    };
  });
  const rows = (Array.isArray(m.components) ? m.components : []).map((raw) => {
    const row = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    return (Array.isArray(row.components) ? row.components : []).map((c) => {
      const comp = (c && typeof c === "object" ? c : {}) as Record<string, unknown>;
      const emoji = comp.emoji as Record<string, unknown> | undefined;
      return {
        label: str(comp.label) ?? str(comp.placeholder) ?? "",
        style: typeof comp.style === "number" ? comp.style : 2,
        emoji: emoji && !emoji.id ? str(emoji.name) : undefined,
      };
    });
  });
  return { content: str(m.content), embeds, rows: rows.filter((r) => r.length > 0) };
}
