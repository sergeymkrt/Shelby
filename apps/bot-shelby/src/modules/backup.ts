/**
 * Модуль backup: бэкап базы в S3-бакет (cogs/backup.py).
 *
 * Раз в 10 минут планировщик проверяет, наступило ли BACKUP_TIME по Москве и был ли сегодня плановый бэкап.
 * Дата отмечается в настройках до попытки, поэтому ошибка не повторяется каждые 10 минут, а перезапуск
 * не даёт второй копии за день; если бот был выключен в назначенное время, бэкап сделается после запуска.
 * Хранится BACKUP_KEEP последних копий. Без бакета бэкап выключен.
 *
 * /бэкап (руководство): список копий со ссылками на скачивание и кнопка «Сделать сейчас».
 */
import { BACKUP_TIME, formatSize, mskParts, parseIso, Setting } from "@shelby/core";
import { nowIso } from "@shelby/db";
import { baseEmbed, getGuildMember, isManagement, isOwner, requires } from "@shelby/discord";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  type EmbedBuilder,
  type User,
} from "discord.js";
import type { BotContext, Module } from "../framework/types";
import { attachView } from "../framework/views";
import { createBackup, listBackups, PREFIX } from "../shared/backup";

const LIST_LIMIT = 10;

export interface BackupStatus {
  at?: string;
  ok?: boolean;
  key?: string | null;
  size?: number | null;
  error?: string | null;
  last_ok_at?: string;
  [key: string]: unknown;
}

/** Один бэкап за раз (asyncio.Lock). */
let running: Promise<unknown> = Promise.resolve();

function locked<T>(run: () => Promise<T>): Promise<T> {
  const next = running.then(run, run);
  running = next.catch(() => undefined);
  return next;
}

/** type(exc).__name__: exc из Python — имя класса ошибки. */
function errorText(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return `Error: ${String(error)}`;
}

/** Делает бэкап, сохраняет и возвращает статус. Ошибку не бросает: она в статусе и в логе. */
export function runBackup(ctx: BotContext, actor: User | null = null): Promise<BackupStatus> {
  return locked(async () => {
    const raw = await ctx.settings.getSetting(Setting.BACKUP_STATUS);
    const status: BackupStatus = { ...((raw && typeof raw === "object" ? raw : {}) as BackupStatus) };
    status.at = nowIso();
    let result;
    try {
      result = await createBackup(ctx.database.pool, ctx.storage!, ctx.config.backupKeep);
    } catch (error) {
      Object.assign(status, { ok: false, error: Array.from(errorText(error)).slice(0, 500).join("") });
      await ctx.settings.setSetting(Setting.BACKUP_STATUS, status);
      await ctx.logger.logException("backup_error", error, { user: actor, message: "Бэкап базы" });
      return status;
    }
    Object.assign(status, {
      ok: true,
      error: null,
      key: result.key,
      size: result.size,
      last_ok_at: status.at,
    });
    await ctx.settings.setSetting(Setting.BACKUP_STATUS, status);
    let message = `\`${result.key}\` · ${formatSize(result.size)} (без сжатия ${formatSize(result.rawSize)})`;
    if (result.deleted) message += `\nУдалено старых копий: ${result.deleted}`;
    await ctx.logger.log("backups", "backup_created", { actor, message });
    return status;
  });
}

export async function runScheduled(ctx: BotContext, now: Date): Promise<void> {
  const msk = mskParts(now);
  if (ctx.storage === null || msk.time < BACKUP_TIME) return;
  if ((await ctx.settings.getSetting(Setting.BACKUP_LAST_DATE)) === msk.date) return;
  await ctx.settings.setSetting(Setting.BACKUP_LAST_DATE, msk.date);
  await runBackup(ctx);
}

const ts = (iso: unknown) => {
  if (!iso) return "?";
  const date = parseIso(String(iso));
  if (date === null) throw new Error(`Invalid isoformat string: '${String(iso)}'`);
  return `<t:${Math.floor(date.getTime() / 1000)}:R>`;
};

/** Лимит описания эмбеда в Discord. */
export const EMBED_DESCRIPTION_LIMIT = 4096;

const more = (count: number) => `…ещё ${count}: в бакете или \`pnpm bot:restore\``;

/**
 * Строки копий, которые влезают в описание эмбеда после used уже занятых символов. Подписанная ссылка —
 * несколько сотен символов, и десять копий в 4096 не помещаются: лишние заменяются строкой «…ещё N».
 * total — сколько копий всего (их может быть больше, чем items).
 */
export function fitLines(used: number, items: string[], total: number): string[] {
  const result: string[] = [];
  let length = used;
  for (const [i, item] of items.entries()) {
    const restAfter = total - i - 1;
    const reserve = restAfter > 0 ? 1 + more(restAfter).length : 0;
    if (length + 1 + item.length + reserve > EMBED_DESCRIPTION_LIMIT) {
      result.push(more(total - i));
      return result;
    }
    result.push(item);
    length += 1 + item.length;
  }
  if (total > items.length) result.push(more(total - items.length));
  return result;
}

/**
 * Список копий. Ссылки на скачивание — только владельцу бота: в снимке все данные сайта EMS (взыскания,
 * отсутствия, заявки), а руководство сервера семьи — не руководство EMS. Остальным — имя, размер и время.
 */
async function buildEmbed(ctx: BotContext, withLinks: boolean): Promise<EmbedBuilder> {
  const storage = ctx.storage;
  if (storage === null) {
    return baseEmbed(
      "📦 Бэкапы базы",
      "Бакет не подключён, бэкап выключен. Переменные бакета описаны в docs/deploy.md.",
    );
  }
  const raw = await ctx.settings.getSetting(Setting.BACKUP_STATUS);
  const status = (raw && typeof raw === "object" ? raw : {}) as BackupStatus;
  const lines = [
    `Каждый день после **${BACKUP_TIME}** МСК, хранится **${ctx.config.backupKeep}** последних копий.`,
    `Бакет: \`${storage.bucket}\``,
  ];
  if (status.ok === false) {
    lines.push(`\n🔴 Последняя попытка ${ts(status.at)} не удалась:\n\`${String(status.error)}\``);
  }
  let backups;
  try {
    backups = await listBackups(storage);
  } catch (error) {
    lines.push(`\n🔴 Список копий недоступен: ${error instanceof Error ? error.name : "Error"}`);
    return baseEmbed("📦 Бэкапы базы", lines.join("\n"));
  }
  if (backups.length > 0) {
    lines.push(
      withLinks
        ? `\n**Копии** (${backups.length}, ссылки действуют 7 дней):`
        : `\n**Копии** (${backups.length}; скачать может только владелец бота):`,
    );
    const items: string[] = [];
    for (const item of backups.slice(-LIST_LIMIT).reverse()) {
      const when = Math.floor(item.modified.getTime() / 1000);
      const name = item.key.startsWith(PREFIX) ? item.key.slice(PREFIX.length) : item.key;
      const label = withLinks ? `[${name}](${await storage.url(item.key)})` : `\`${name}\``;
      items.push(`• ${label} · ${formatSize(item.size)} · <t:${when}:R>`);
    }
    lines.push(...fitLines(lines.join("\n").length, items, backups.length));
  } else {
    lines.push("\nКопий пока нет.");
  }
  return baseEmbed("📦 Бэкапы базы", lines.join("\n"));
}

function backupView(ctx: BotContext) {
  return [
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId("backup:now")
        .setLabel("Сделать сейчас")
        .setEmoji("📦")
        .setStyle(ButtonStyle.Primary)
        .setDisabled(ctx.storage === null),
    ),
  ];
}

export const backupModule: Module = {
  name: "backup",
  loops: [
    {
      cog: "Backup",
      name: "scheduler",
      intervalMs: 600_000,
      run: async (ctx) => {
        try {
          await runScheduled(ctx, new Date());
        } catch (error) {
          await ctx.logger.logException("backup_error", error, { message: "Плановый бэкап" });
        }
      },
    },
  ],
  commands: [
    {
      name: "бэкап",
      description: "Бэкапы базы в бакете: список, скачать, сделать сейчас",
      checks: [requires(isManagement, "Бэкапы доступны только руководству.")],
      run: async (ctx, interaction) => {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        await interaction.editReply({
          embeds: [await buildEmbed(ctx, isOwner(interaction.user, ctx.env))],
          components: backupView(ctx),
        });
        const message = await interaction.fetchReply();
        attachView(ctx, message, {
          owner: "BackupView",
          timeoutSeconds: 300,
          handlers: {
            "backup:now": async (i) => {
              if (!(await isManagement(await getGuildMember(i, ctx.env.serverId), ctx.env))) {
                await i.reply({
                  content: "Бэкапы доступны только руководству.",
                  flags: MessageFlags.Ephemeral,
                });
                return;
              }
              await i.deferUpdate();
              const status = await runBackup(ctx, i.user);
              const note = status.ok ? "✅ Бэкап создан." : "❌ Бэкап не создан, ошибка в логе.";
              await i.editReply({
                content: note,
                embeds: [await buildEmbed(ctx, isOwner(i.user, ctx.env))],
                components: backupView(ctx),
              });
            },
          },
        });
      },
    },
  ],
};
