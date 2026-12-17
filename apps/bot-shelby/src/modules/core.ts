/**
 * Модуль core: /пинг, /аптайм, /бот (состояние и «Здоровье»), /сервер, /помощь. Тексты — из cogs/core.py старого бота.
 */
import { existsSync } from "node:fs";
import { type as osType } from "node:os";
import {
  BACKUP_TIME,
  BOT_NAME,
  COLORS,
  formatDuration,
  formatSize,
  LOG_ACTION_LABELS,
  parseIso,
  Setting,
} from "@shelby/core";
import { databaseSize, errorStats, nowIso, schemaRevision, tableRowCounts } from "@shelby/db";
import { baseEmbed, getGuildMember, infoEmbed, isManagement } from "@shelby/discord";
import { npmVersion as drizzleVersion } from "drizzle-orm/version";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  version as discordJsVersion,
  type EmbedBuilder,
  type Guild,
  type MessageComponentInteraction,
} from "discord.js";
import { countCommands } from "../framework/commands";
import { send } from "../framework/reply";
import type { BotContext, Module } from "../framework/types";
import { attachView } from "../framework/views";

/** Подписи планировщиков на странице «Здоровье»: имя кога → что он делает. */
export const SCHEDULER_LABELS: Record<string, string> = {
  Games: "Анонсы игр",
  Birthdays: "Дни рождения",
  Backup: "Бэкап базы",
  BpHelp: "Сброс заявок помощи с БП",
  Site: "Связь с сайтом",
  Reminders: "Напоминания",
  "Blackjack.blackjack_tables": "Блэкджек: столы",
  "Blackjack.scoin_accruals": "SCoin: начисления",
};

/** Подпись планировщика: по «ког.имя», затем по когу. */
export const schedulerLabel = (loop: { cog: string; name: string }) =>
  SCHEDULER_LABELS[`${loop.cog}.${loop.name}`] ?? SCHEDULER_LABELS[loop.cog] ?? `${loop.cog}.${loop.name}`;

const HELP_SECTIONS: Record<string, string[]> = {
  Базовые: ["/пинг", "/аптайм", "/бот", "/сервер", "/помощь"],
  "Правила и заявки": [
    "/правила",
    "/панель-правил",
    "/панель-заявок",
    "/новость [канал] [пинг] — новость от лица бота",
  ],
  "Личные дела": [
    "/дело @участник",
    "/дело-изменить @участник",
    "/заметка-добавить @участник текст",
    "/заметки @участник",
    "/история-дела @участник",
  ],
  Ники: [
    "/ник обновить @участник",
    "/ник установить @участник ник [причина]",
    "/ник исключить @участник [ник] [причина]",
    "/ник снять-исключение @участник",
    "/ник исключения",
  ],
  Баллы: [
    "/баллы смотреть [@участник]",
    "/баллы выдать @участник количество причина",
    "/баллы снять @участник количество причина",
    "/баллы установить @участник количество причина",
    "/баллы история @участник",
  ],
  Модерация: [
    "/выговор @участник причина",
    "/выговоры @участник",
    "/снять-выговор id [причина]",
    "/мут @участник длительность [причина]",
    "/размут @участник [причина]",
    "/кик @участник причина",
    "/бан @участник причина [удалить-дней]",
    "/разбан id [причина]",
  ],
  "Чёрный список": [
    "/чс занести причина [статик] [discord-id] [доказательства]",
    "/чс изменить запись",
    "/чс вынести запись [причина]",
    "/чс проверить [статик] [discord-id]",
  ],
  Контракты: [
    "/контракты управление — каталог, выплаты, панели подачи, очистка, настройки",
    "/контракты статистика [@участник] [период]",
    "/контракты топ [период]",
  ],
  "Игры и роли": [
    "/игра игра время [дополнительно] [канал] — анонс с записью и тегом в начале",
    "/игры — настройки игр: картинка, роль, канал",
    "/роли-за-реакцию — панели, где участники сами берут роли",
  ],
  Задачи: ["/stats — статистика задач за 30 дней: взято, выполнено, в работе"],
  Обслуживание: [
    "/бот → 🩺 Здоровье — размер БД, бэкап, ошибки за сутки, планировщики (руководство)",
    "/бэкап — копии базы в бакете, скачать или сделать сейчас (руководство)",
  ],
  Настройки: [
    "/настройки — панель: каналы, руководство и рекрутёры, автороли, ЧС, предложения, задачи, логи, правила",
    "/правила-загрузить файл — правила из JSON-файла (формат Discohook)",
  ],
};

function speed(ms: number): string {
  return ms < 150 ? "🟢" : ms < 400 ? "🟡" : "🔴";
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : "Error";
}

/** Где запущен бот и какой коммит: Railway отдаёт это в переменных окружения. */
function hosting(): string {
  const env = process.env.RAILWAY_ENVIRONMENT_NAME;
  let where: string;
  if (env) where = `Railway · ${env}`;
  else if (existsSync("/.dockerenv")) where = "Docker";
  else
    where = `локально · ${{ Windows_NT: "Windows", Darwin: "Darwin", Linux: "Linux" }[osType()] ?? osType()}`;
  const sha = process.env.RAILWAY_GIT_COMMIT_SHA || process.env.GIT_COMMIT_SHA;
  if (sha) {
    const owner = process.env.RAILWAY_GIT_REPO_OWNER;
    const repo = process.env.RAILWAY_GIT_REPO_NAME;
    const short = `\`${sha.slice(0, 7)}\``;
    where += `\nкоммит ${owner && repo ? `[${short}](https://github.com/${owner}/${repo}/commit/${sha})` : short}`;
  }
  return where;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(Object.assign(new Error("timeout"), { name: "TimeoutError" })), ms),
    ),
  ]);
}

function summary(problems: string[], ok: string): string {
  const text = problems.join("; ");
  return problems.length === 0 ? ok : `⚠️ ${text.slice(0, 1).toUpperCase()}${text.slice(1)}`;
}

export async function statusEmbed(ctx: BotContext, guild: Guild | null): Promise<EmbedBuilder> {
  const problems: string[] = [];

  const ping = ctx.client.ws.ping;
  let gateway: string;
  if (ping >= 0 && Number.isFinite(ping)) {
    const ms = Math.round(ping);
    gateway = `${speed(ms)} ${ms} мс`;
  } else {
    gateway = "⚪ нет соединения";
    problems.push("нет соединения с Discord");
  }

  let database: string;
  try {
    const dbMs = Math.round((await ctx.database.ping()) * 1000);
    const revision = await schemaRevision(ctx.db);
    database = `${speed(dbMs)} ${await ctx.database.serverLabel()} · ${dbMs} мс\nсхема \`${revision ?? "?"}\``;
  } catch (error) {
    database = `🔴 недоступна: ${errorName(error)}`;
    problems.push("база данных недоступна");
  }

  let bucket: string;
  if (!ctx.storage) {
    bucket = "⚪ не подключено\nскриншоты — вложениями Discord";
  } else {
    try {
      const start = performance.now();
      await withTimeout(ctx.storage.check(), 10_000);
      const bucketMs = Math.round(performance.now() - start);
      bucket = `${speed(bucketMs)} \`${ctx.storage.bucket}\` · ${bucketMs} мс`;
    } catch (error) {
      bucket = `🔴 недоступно: ${errorName(error)}`;
      problems.push("хранилище скриншотов недоступно");
    }
  }

  const failed = ctx.failedModules;
  const loaded = ctx.modules.length;
  let modules = `${failed.length === 0 ? "🟢" : "🔴"} ${loaded}/${loaded + failed.length} загружено`;
  if (failed.length > 0) {
    modules += `\nне загрузились: ${failed.map((name) => `\`${name}\``).join(", ")}`;
    problems.push("часть модулей не загрузилась");
  }

  const uptimeSeconds = ctx.uptime();
  let uptime: string;
  if (uptimeSeconds === null) {
    uptime = "запускается…";
  } else {
    uptime = formatDuration(uptimeSeconds);
    if (ctx.startedAt) uptime += `\nс <t:${Math.floor(ctx.startedAt.wall / 1000)}:f>`;
  }

  const [topLevel, total] = countCommands(ctx.commands());
  const color = problems.length === 0 ? COLORS.success : COLORS.error;
  const embed = baseEmbed(
    `🎩 ${BOT_NAME} Bot`,
    `Discord-бот семьи ${BOT_NAME}\n\n**${summary(problems, "✅ Всё работает")}**`,
    color,
  );
  if (ctx.client.user) embed.setThumbnail(ctx.client.user.displayAvatarURL());

  embed.addFields(
    { name: "📡 Discord", value: gateway, inline: true },
    { name: "🗄 База данных", value: database, inline: true },
    { name: "🪣 Хранилище", value: bucket, inline: true },
    { name: "⏱ Аптайм", value: uptime, inline: true },
    { name: "🧩 Модули", value: modules, inline: true },
    { name: "⌨️ Команды", value: `${topLevel} команд\n${total} с подкомандами`, inline: true },
  );
  if (guild)
    embed.addFields({
      name: "🏠 Сервер",
      value: `${guild.name}\n${guild.memberCount} участников`,
      inline: true,
    });
  embed.addFields(
    { name: "👑 Владелец", value: `<@${ctx.config.ownerId}>`, inline: true },
    {
      name: "🔧 Версии",
      value: `Node ${process.versions.node}\ndiscord.js ${discordJsVersion}\nDrizzle ${drizzleVersion}`,
      inline: true,
    },
    { name: "🚀 Хостинг", value: hosting(), inline: true },
  );
  return embed;
}

function ts(iso: string | null | undefined, style = "R"): string {
  const date = parseIso(iso);
  return date ? `<t:${Math.floor(date.getTime() / 1000)}:${style}>` : "?";
}

interface BackupStatus {
  at?: string;
  ok?: boolean;
  key?: string;
  size?: number;
  error?: string;
  last_ok_at?: string;
}

async function backupField(ctx: BotContext, problems: string[]): Promise<string> {
  if (!ctx.storage) return "⚪ выключен: бакет не подключён";
  const raw = await ctx.settings.getSetting(Setting.BACKUP_STATUS);
  const status = (raw && typeof raw === "object" ? raw : {}) as BackupStatus;
  if (Object.keys(status).length === 0) return `🟡 ещё не было\nплановый — после ${BACKUP_TIME} МСК`;
  const lines: string[] = [];
  const lastOk = status.last_ok_at;
  if (status.ok) {
    lines.push(`🟢 ${ts(lastOk)} · ${formatSize(status.size)}`);
  } else {
    problems.push("последний бэкап не удался");
    lines.push(`🔴 ошибка ${ts(status.at)}\n\`${String(status.error).slice(0, 150)}\``);
    if (lastOk) lines.push(`удачный: ${ts(lastOk)}`);
  }
  const lastOkDate = parseIso(lastOk);
  if (lastOkDate && Date.now() - lastOkDate.getTime() > 36 * 3600 * 1000)
    problems.push("бэкапа не было больше суток");
  lines.push(`хранится ${ctx.config.backupKeep} копий · \`/бэкап\``);
  return lines.join("\n");
}

/** Страница «Здоровье»: размер БД, бэкап, ошибки за сутки, планировщики, память. */
export async function healthEmbed(ctx: BotContext): Promise<EmbedBuilder> {
  const problems: string[] = [];
  const fields: [string, string, boolean][] = [];

  let database: string;
  try {
    const size = await databaseSize(ctx.db);
    const counts = await tableRowCounts(ctx.db);
    const biggest = Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3);
    const totalRows = Object.values(counts).reduce((sum, n) => sum + n, 0);
    database = `${size !== null ? formatSize(size) : "размер неизвестен"}\n${totalRows} строк`;
    database += biggest.map(([name, rows]) => `\n\`${name}\`: ${rows}`).join("");
  } catch (error) {
    database = `🔴 ${errorName(error)}`;
    problems.push("база данных недоступна");
  }
  fields.push(["🗄 База данных", database, true]);
  fields.push(["📦 Бэкап", await backupField(ctx, problems), true]);

  let errors: string;
  try {
    const since = new Date(Date.now() - 24 * 3600 * 1000);
    const stats = await errorStats(ctx.db, nowIso(since));
    const total = stats.total;
    errors = `${total === 0 ? "🟢" : total < 10 ? "🟡" : "🔴"} ${total} за 24 ч`;
    errors += stats.byAction.map(([action, n]) => `\n${LOG_ACTION_LABELS[action] ?? action}: ${n}`).join("");
    if (stats.last) {
      errors += `\nпоследняя ${ts(stats.last.createdAt)}: ${LOG_ACTION_LABELS[stats.last.action] ?? stats.last.action}`;
    }
    if (total >= 10) problems.push(`${total} ошибок за сутки`);
  } catch (error) {
    errors = `🔴 ${errorName(error)}`;
  }
  fields.push(["❗ Ошибки", errors, true]);

  const loops = [...ctx.loops]
    .map((loop) => ({ loop, label: schedulerLabel(loop) }))
    .sort((a, b) => (a.label < b.label ? -1 : a.label > b.label ? 1 : 0))
    .map(({ loop, label }) => {
      if (loop.isRunning()) {
        const next = loop.nextIteration();
        return `🟢 ${label}${next ? ` · след. <t:${Math.floor(next.getTime() / 1000)}:R>` : ""}`;
      }
      problems.push(`планировщик «${label}» остановлен`);
      return `🔴 ${label}: остановлен`;
    });
  fields.push(["⏲ Планировщики", loops.join("\n") || "нет", false]);

  // В старом боте — память (RSS) и число задач asyncio; здесь — память и активные ресурсы Node.
  const process_ = [
    `память ${formatSize(process.memoryUsage().rss)}`,
    `активных ресурсов: ${process.getActiveResourcesInfo().length}`,
  ];
  fields.push(["⚙️ Процесс", process_.join("\n"), true]);

  const color = problems.length === 0 ? COLORS.success : COLORS.warning;
  const embed = baseEmbed("🩺 Здоровье бота", `**${summary(problems, "✅ Всё в порядке")}**`, color);
  for (const [name, value, inline] of fields) embed.addFields({ name, value: value.slice(0, 1024), inline });
  return embed;
}

function statusButtons(page: "status" | "health") {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("bot:refresh")
      .setLabel("Обновить")
      .setEmoji("🔄")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId("bot:health")
      .setLabel(page === "health" ? "Состояние" : "Здоровье")
      .setEmoji(page === "health" ? "🎩" : "🩺")
      .setStyle(ButtonStyle.Secondary),
  );
}

export const coreModule: Module = {
  name: "core",
  commands: [
    {
      name: "пинг",
      description: "Проверить задержку бота",
      run: async (ctx, interaction) => {
        await send(interaction, {
          content: `Pong: \`${Math.round(ctx.client.ws.ping)} ms\``,
          ephemeral: true,
        });
      },
    },
    {
      name: "аптайм",
      description: "Сколько времени работает бот",
      run: async (ctx, interaction) => {
        const uptime = ctx.uptime();
        if (uptime === null) {
          await send(interaction, { content: "Бот ещё не полностью запустился.", ephemeral: true });
          return;
        }
        await send(interaction, { content: `Аптайм: \`${formatDuration(uptime)}\``, ephemeral: true });
      },
    },
    {
      name: "бот",
      description: "Состояние бота: связь, база, модули, версии",
      run: async (ctx, interaction) => {
        // Проверка бакета может идти до 10 секунд, а без ответа interaction живёт 3: отвечаем отложенно.
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        let page: "status" | "health" = "status";
        const render = (i: MessageComponentInteraction | null) =>
          page === "health" ? healthEmbed(ctx) : statusEmbed(ctx, (i ?? interaction).guild);
        const message = await interaction.editReply({
          embeds: [await render(null)],
          components: [statusButtons(page)],
        });
        attachView(ctx, message, {
          owner: "BotStatusView",
          timeoutSeconds: 300,
          handlers: {
            "bot:refresh": async (i) => {
              await i.deferUpdate();
              await i.editReply({ embeds: [await render(i)], components: [statusButtons(page)] });
            },
            "bot:health": async (i) => {
              if (
                page === "status" &&
                !(await isManagement(await getGuildMember(i, ctx.config.serverId), ctx.env))
              ) {
                await i.reply({
                  content: "Страница «Здоровье» доступна руководству.",
                  flags: MessageFlags.Ephemeral,
                });
                return;
              }
              await i.deferUpdate();
              page = page === "status" ? "health" : "status";
              await i.editReply({ embeds: [await render(i)], components: [statusButtons(page)] });
            },
          },
        });
      },
    },
    {
      name: "сервер",
      description: "Информация о сервере",
      guildOnly: true,
      run: async (_ctx, interaction) => {
        const guild = interaction.guild;
        if (!guild) return;
        const embed = infoEmbed(`Сервер: ${guild.name}`).addFields(
          { name: "ID", value: `\`${guild.id}\``, inline: false },
          { name: "Участников", value: String(guild.memberCount), inline: true },
          { name: "Ролей", value: String(guild.roles.cache.size), inline: true },
        );
        const icon = guild.iconURL();
        if (icon) embed.setThumbnail(icon);
        await send(interaction, { embeds: [embed], ephemeral: true });
      },
    },
    {
      name: "помощь",
      description: "Список основных команд",
      run: async (_ctx, interaction) => {
        const embed = infoEmbed(`Команды ${BOT_NAME} Bot`);
        for (const [name, lines] of Object.entries(HELP_SECTIONS)) {
          embed.addFields({ name, value: lines.join("\n"), inline: false });
        }
        await send(interaction, { embeds: [embed], ephemeral: true });
      },
    },
  ],
};
