/**
 * Разделы /настройки: фракции, новости и ЛС, временные каналы, наказания и баллы, фильтр слов,
 * доступ к командам, логи, правила.
 */
import {
  comparePy,
  DEFAULT_TEMP_VOICE_NAME,
  FACTIONS,
  LOG_CATEGORIES,
  LOG_CATEGORY_LABELS,
  LOG_DEFAULT_KEY,
  logChannelKey,
  MessageJsonError,
  parseDigits,
  parseMessages,
  pyStr,
  pyStrip,
  sanitizeSingleLine,
  Setting,
  sliceChars,
} from "@shelby/core";
import { listActiveWarnings, listTempVoice } from "@shelby/db";
import {
  buildMessages,
  discordErrorText,
  getCommandAccess,
  infoEmbed,
  OWNER_ONLY_COMMANDS,
  REQUIRED_PERMS,
} from "@shelby/discord";
import {
  ButtonStyle,
  ChannelSelectMenuBuilder,
  ChannelType,
  DiscordAPIError,
  MessageFlags,
  RoleSelectMenuBuilder,
  StringSelectMenuBuilder,
  type EmbedBuilder,
  type MessageComponentInteraction,
} from "discord.js";
import { showModal } from "../../../framework/modals";
import { selectValues } from "../../../framework/panel";
import { buildWelcomeDm, getWelcomeText } from "../../../shared/applications";
import { getFactionRoles } from "../../../shared/profile";
import { getPunishSettings, PUNISH_LABELS, refreshWarningsList } from "../../../shared/punishments";
import {
  getRulesJson,
  getRulesPayloads,
  resetRules,
  saveRules,
  sendRulesToInteraction,
} from "../../../shared/rules";
import {
  ACTION_LABELS as FILTER_ACTIONS,
  getFilterSettings,
  MAX_TIMEOUT_MINUTES,
  MAX_WORDS,
  parseWords,
} from "../../../shared/wordfilter";
import { channelText, checkRole, roleText, rolesText } from "../format";
import type { SettingsPanel } from "../panel";

const LOG_LABELS: Record<string, string> = { [LOG_DEFAULT_KEY]: "Общий канал", ...LOG_CATEGORY_LABELS };
const ACCESS_PAGE_SIZE = 25; // опций в выпадающем списке Discord
const get = (panel: SettingsPanel, key: string, fallback?: unknown) =>
  panel.ctx.settings.getSetting(key, fallback);
const same = (a: unknown, b: unknown) => a !== null && a !== undefined && String(a) === String(b);

function channelPicker(
  panel: SettingsPanel,
  placeholder: string,
  types: ChannelType[],
  run: (i: MessageComponentInteraction, channelId: string) => Promise<void>,
  row: number,
) {
  panel.items.select(
    new ChannelSelectMenuBuilder().setPlaceholder(placeholder).setChannelTypes(...types),
    (i) => run(i, selectValues(i)[0]!),
    row,
  );
}

const textTypes = [ChannelType.GuildText, ChannelType.GuildAnnouncement];

// ---------- Фракции ----------

export async function buildFactions(panel: SettingsPanel): Promise<EmbedBuilder> {
  const mapping = await getFactionRoles(panel.ctx);
  let faction = panel.state.faction as string | undefined;
  if (!faction || !(FACTIONS as readonly string[]).includes(faction)) faction = FACTIONS[0]!;
  panel.state.faction = faction;
  const embed = infoEmbed(
    "",
    "Фракция выбирается из списка в начале анкеты, и бот сразу выдаёт её роль " +
      "(роли других фракций снимает). Выбери фракцию, затем роль.\n\n" +
      FACTIONS.map((name) => `**${name}**: ${roleText(mapping.get(name))}`).join("\n"),
  );
  panel.items.select(
    new StringSelectMenuBuilder()
      .setPlaceholder("Фракция")
      .addOptions(FACTIONS.map((name) => ({ label: name, value: name, default: name === faction }))),
    async (i) => {
      panel.state.faction = selectValues(i)[0]!;
      await panel.rerender(i);
    },
    1,
  );
  const save = async (next: Map<string, string>, actorId: string) =>
    panel.ctx.settings.setSetting(
      Setting.FACTION_ROLES,
      Object.fromEntries([...next].map(([k, v]) => [k, BigInt(v)])),
      actorId,
    );
  panel.items.select(
    new RoleSelectMenuBuilder().setPlaceholder(`Роль фракции ${faction}`),
    async (i) => {
      const guild = i.guild!;
      const role = guild.roles.cache.get(selectValues(i)[0]!);
      const problem = role ? checkRole(role, guild.members.me!) : "роль не найдена";
      if (problem) {
        await panel.rerender(i, `❌ ${problem}`);
        return;
      }
      const current = await getFactionRoles(panel.ctx);
      current.set(faction, role!.id);
      await save(current, i.user.id);
      await panel.logChange(i.user, `Роль фракции ${faction}: ${role!.toString()}`);
      await panel.rerender(i, `✅ ${faction}: ${role!.toString()}`);
    },
    2,
  );
  panel.items.button(
    `Убрать роль ${faction}`,
    async (i) => {
      const current = await getFactionRoles(panel.ctx);
      current.delete(faction);
      await save(current, i.user.id);
      await panel.logChange(i.user, `Роль фракции ${faction} убрана`);
      await panel.rerender(i, `✅ У фракции ${faction} больше нет роли.`);
    },
    3,
    ButtonStyle.Danger,
    { disabled: !mapping.has(faction) },
  );
  return embed;
}

// ---------- Новости и ЛС ----------

export async function buildNews(panel: SettingsPanel): Promise<EmbedBuilder> {
  const ctx = panel.ctx;
  const enabled = Boolean(await get(panel, Setting.WELCOME_DM_ENABLED, true));
  const text = await getWelcomeText(ctx);
  const embed = infoEmbed(
    "",
    "**Новости:** `/новость` публикует сообщение от лица бота с упоминанием семейной роли. " +
      "Без указания канала уходит в канал новостей.\n\n" +
      "**Приветствие в ЛС** приходит каждому, кто заходит на сервер, с кнопкой-ссылкой на канал " +
      "верификации. Подстановки в тексте: `{user}`, `{channel}`, `{server}`.",
  );
  embed.addFields(
    { name: "Канал новостей", value: channelText(await get(panel, Setting.NEWS_CHANNEL)), inline: true },
    { name: "Приветствие в ЛС", value: enabled ? "включено" : "выключено", inline: true },
    { name: "Текст приветствия", value: sliceChars(text, 1024), inline: false },
  );
  channelPicker(
    panel,
    "Канал новостей",
    textTypes,
    async (i, id) => {
      await ctx.settings.setSetting(Setting.NEWS_CHANNEL, BigInt(id), i.user.id);
      await panel.logChange(i.user, `Канал новостей: <#${id}>`);
      await panel.rerender(i, `✅ Канал новостей: <#${id}>`);
    },
    1,
  );
  panel.items.button(
    enabled ? "Выключить ЛС" : "Включить ЛС",
    async (i) => {
      const next = !(await get(panel, Setting.WELCOME_DM_ENABLED, true));
      await ctx.settings.setSetting(Setting.WELCOME_DM_ENABLED, next, i.user.id);
      await panel.logChange(i.user, `Приветствие в ЛС: ${next ? "включено" : "выключено"}`);
      await panel.rerender(i);
    },
    2,
    enabled ? ButtonStyle.Danger : ButtonStyle.Success,
  );
  panel.items.button("Текст приветствия", (i) => onWelcomeEdit(panel, i), 2, ButtonStyle.Primary);
  panel.items.button(
    "Прислать мне пример",
    async (i) => {
      const payload = await buildWelcomeDm(ctx, i.guild!, i.user);
      if (payload === null) {
        await i.reply({ content: "Сначала задай канал верификации.", flags: MessageFlags.Ephemeral });
        return;
      }
      await i.reply({ content: "Так выглядит приветствие:", ...payload, flags: MessageFlags.Ephemeral });
    },
    2,
  );
  return embed;
}

/** WelcomeDmModal. */
async function onWelcomeEdit(panel: SettingsPanel, interaction: MessageComponentInteraction) {
  await showModal(panel.ctx, interaction, {
    owner: "WelcomeDmModal",
    title: "Приветствие в ЛС",
    fields: [
      {
        customId: "text",
        label: "Текст ({user}, {channel}, {server})",
        paragraph: true,
        maxLength: 2000,
        value: sliceChars(await getWelcomeText(panel.ctx), 2000),
      },
    ],
    onSubmit: async (submitted) => {
      const text = pyStrip(submitted.fields.getTextInputValue("text"));
      if (!text) {
        await submitted.reply({ content: "Текст не может быть пустым.", flags: MessageFlags.Ephemeral });
        return;
      }
      await panel.ctx.settings.setSetting(Setting.WELCOME_DM_TEXT, text, submitted.user.id);
      await panel.logChange(submitted.user, "Текст приветствия в ЛС изменён");
      await panel.rerender(submitted, "✅ Текст приветствия сохранён.");
    },
  });
}

// ---------- Временные каналы ----------

export async function buildTempvoice(panel: SettingsPanel): Promise<EmbedBuilder> {
  const ctx = panel.ctx;
  const embed = infoEmbed(
    "",
    "Заходишь в канал-создатель → бот создаёт личный голосовой канал и переносит туда. " +
      "В чат канала приходит панель: название, лимит, закрыть, скрыть, выгнать, дать доступ, " +
      "передать владение. Управлять может только владелец. Пустой канал удаляется.\n" +
      "Боту нужны права «Управлять каналами», «Управлять ролями» и «Перемещать участников».",
  );
  const creator = await get(panel, Setting.TEMP_VOICE_CREATOR);
  const category = await get(panel, Setting.TEMP_VOICE_CATEGORY);
  const name = (await get(panel, Setting.TEMP_VOICE_NAME)) || DEFAULT_TEMP_VOICE_NAME;
  const limit = (await get(panel, Setting.TEMP_VOICE_LIMIT, 0)) || 0;
  embed.addFields(
    { name: "Канал-создатель", value: channelText(creator), inline: true },
    { name: "Категория", value: category ? channelText(category) : "как у канала-создателя", inline: true },
    {
      name: "Название и лимит",
      value: `\`${pyStr(name)}\`, лимит ${limit ? pyStr(limit) : "нет"}`,
      inline: true,
    },
    { name: "Активных каналов", value: String((await listTempVoice(ctx.db)).length), inline: true },
  );
  const saveChannel =
    (key: string, text: string, note: string) => async (i: MessageComponentInteraction, id: string) => {
      await ctx.settings.setSetting(key, BigInt(id), i.user.id);
      await panel.logChange(i.user, `${text}: <#${id}>`);
      await panel.rerender(i, `✅ ${note}: <#${id}>`);
    };
  channelPicker(
    panel,
    "Канал-создатель (голосовой)",
    [ChannelType.GuildVoice],
    saveChannel(Setting.TEMP_VOICE_CREATOR, "Канал-создатель временных каналов", "Канал-создатель"),
    1,
  );
  channelPicker(
    panel,
    "Категория для новых каналов",
    [ChannelType.GuildCategory],
    saveChannel(Setting.TEMP_VOICE_CATEGORY, "Категория временных каналов", "Категория"),
    2,
  );
  panel.items.button("Название и лимит", (i) => onTempVoiceEdit(panel, i), 3, ButtonStyle.Primary);
  panel.items.button(
    "Категория как у создателя",
    async (i) => {
      await ctx.settings.deleteSetting(Setting.TEMP_VOICE_CATEGORY);
      await panel.logChange(i.user, "Категория временных каналов: как у канала-создателя");
      await panel.rerender(i, "✅ Каналы создаются в категории канала-создателя.");
    },
    3,
    ButtonStyle.Secondary,
    { disabled: !category },
  );
  panel.items.button(
    "Отключить",
    async (i) => {
      await ctx.settings.deleteSetting(Setting.TEMP_VOICE_CREATOR);
      await panel.logChange(i.user, "Временные каналы отключены");
      await panel.rerender(i, "✅ Временные каналы отключены. Уже созданные удалятся, когда опустеют.");
    },
    3,
    ButtonStyle.Danger,
    { disabled: !creator },
  );
  return embed;
}

/** TempVoiceModal. */
async function onTempVoiceEdit(panel: SettingsPanel, interaction: MessageComponentInteraction) {
  const ctx = panel.ctx;
  const name = pyStr((await get(panel, Setting.TEMP_VOICE_NAME)) || DEFAULT_TEMP_VOICE_NAME);
  const limit = Math.trunc(Number((await get(panel, Setting.TEMP_VOICE_LIMIT, 0)) || 0));
  await showModal(ctx, interaction, {
    owner: "TempVoiceModal",
    title: "Временные каналы",
    fields: [
      { customId: "name", label: "Название ({user} — ник владельца)", maxLength: 100, value: name },
      { customId: "limit", label: "Лимит по умолчанию (0 — без лимита)", maxLength: 2, value: String(limit) },
    ],
    onSubmit: async (submitted) => {
      const newName = sanitizeSingleLine(submitted.fields.getTextInputValue("name"), 100);
      const raw = pyStrip(submitted.fields.getTextInputValue("limit"));
      const value = parseDigits(raw);
      if (!newName) {
        await submitted.reply({ content: "Название не может быть пустым.", flags: MessageFlags.Ephemeral });
        return;
      }
      if (value === null || value > 99) {
        await submitted.reply({ content: "Лимит: число от 0 до 99.", flags: MessageFlags.Ephemeral });
        return;
      }
      await ctx.settings.setSetting(Setting.TEMP_VOICE_NAME, newName, submitted.user.id);
      await ctx.settings.setSetting(Setting.TEMP_VOICE_LIMIT, value, submitted.user.id);
      await panel.logChange(submitted.user, `Временные каналы: название «${newName}», лимит ${raw}`);
      await panel.rerender(submitted, "✅ Сохранено.");
    },
  });
}

// ---------- Наказания и баллы ----------

export async function buildPunish(panel: SettingsPanel): Promise<EmbedBuilder> {
  const ctx = panel.ctx;
  const cfg = await getPunishSettings(ctx);
  const alertChannel = await get(panel, Setting.PUNISH_ALERT_CHANNEL);
  const listChannel = await get(panel, Setting.WARNINGS_CHANNEL);
  const embed = infoEmbed(
    "",
    "**Баллы при вступлении** получает каждое новое личное дело. **За одобренный контракт** баллы " +
      "начисляются автору отчёта (0 — не начислять). **За выговор** баллы списываются, но не ниже нуля. " +
      "Когда баланс опускается до **порога «мало баллов»**, бот тегает выбранные роли в канале " +
      "уведомлений (пусто — выключено). **Выговоров до уведомления** — сколько активных выговоров " +
      "нужно, чтобы руководству пришло предупреждение (0 — выключено).\n\n" +
      "Срок выговора задаётся в `/выговор` (`срок`: 1 сек, 2 мин, 3 ч, 4 д, 5 н), истёкшие бот снимает " +
      "сам. Все активные выговоры — `/выговоры` без участника или список в канале ниже.",
  );
  const lines = (Object.entries(PUNISH_LABELS) as [keyof typeof cfg, string][]).map(([key, label]) => {
    let value: unknown = cfg[key];
    if ((key === "low_points" && value === null) || (key === "warn_alert" && !value)) value = "выключено";
    return `${label}: **${pyStr(value)}**`;
  });
  embed.addFields({ name: "Числа", value: lines.join("\n"), inline: false });
  const roles = await panel.roleListSelect(Setting.LOW_POINTS_ROLES, "Кого тегать, когда мало баллов", 3);
  embed.addFields(
    { name: "Тег при малом числе баллов", value: sliceChars(rolesText(roles), 1024), inline: false },
    {
      name: "Канал уведомлений",
      value: alertChannel ? channelText(alertChannel) : "канал руководства",
      inline: true,
    },
    { name: "Список выговоров", value: channelText(listChannel), inline: true },
    { name: "Активных выговоров", value: String((await listActiveWarnings(ctx.db)).length), inline: true },
  );

  panel.items.button("Изменить числа", (i) => onPunishEdit(panel, i), 1, ButtonStyle.Primary);
  panel.items.button(
    "Обновить список выговоров",
    async (i) => {
      await i.deferUpdate();
      const problem = await refreshWarningsList(ctx);
      await panel.rerender(i, problem ? `⚠️ ${problem}` : "✅ Список выговоров обновлён.");
    },
    1,
    ButtonStyle.Secondary,
    { disabled: !listChannel },
  );
  if (alertChannel) {
    panel.items.button(
      "Уведомления в канал руководства",
      async (i) => {
        await ctx.settings.deleteSetting(Setting.PUNISH_ALERT_CHANNEL);
        await panel.logChange(i.user, "Уведомления о малом числе баллов: в канал руководства");
        await panel.rerender(i, "✅ Уведомления о малом числе баллов идут в канал руководства.");
      },
      1,
    );
  }
  channelPicker(
    panel,
    "Канал уведомлений о малом числе баллов",
    textTypes,
    async (i, id) => {
      await ctx.settings.setSetting(Setting.PUNISH_ALERT_CHANNEL, BigInt(id), i.user.id);
      await panel.logChange(i.user, `Канал уведомлений о малом числе баллов: <#${id}>`);
      await panel.rerender(i, `✅ Уведомления о малом числе баллов приходят в <#${id}>.`);
    },
    2,
  );
  channelPicker(
    panel,
    "Канал со списком активных выговоров",
    textTypes,
    async (i, id) => {
      await i.deferUpdate();
      if (!same(await get(panel, Setting.WARNINGS_CHANNEL), id)) {
        await ctx.settings.deleteSetting(Setting.WARNINGS_MESSAGES); // в новом канале список публикуется заново
      }
      await ctx.settings.setSetting(Setting.WARNINGS_CHANNEL, BigInt(id), i.user.id);
      await panel.logChange(i.user, `Канал списка выговоров: <#${id}>`);
      const problem = await refreshWarningsList(ctx);
      await panel.rerender(i, problem ? `⚠️ ${problem}` : `✅ Список выговоров опубликован в <#${id}>.`);
    },
    4,
  );
  return embed;
}

/** PunishModal: все числа наказаний. */
async function onPunishEdit(panel: SettingsPanel, interaction: MessageComponentInteraction) {
  const cfg = await getPunishSettings(panel.ctx);
  const entries = Object.entries(PUNISH_LABELS) as [keyof typeof cfg, string][];
  await showModal(panel.ctx, interaction, {
    owner: "PunishModal",
    title: "Наказания и баллы",
    fields: entries.map(([key, label]) => ({
      customId: key,
      label: label + (key === "low_points" ? " (пусто — выкл.)" : ""),
      maxLength: 6,
      required: key !== "low_points",
      value: cfg[key] === null ? "" : String(cfg[key]),
    })),
    onSubmit: async (submitted) => {
      const values: Record<string, number | null> = {};
      for (const [key, label] of entries) {
        let raw: string;
        try {
          raw = pyStrip(submitted.fields.getTextInputValue(key));
        } catch {
          raw = "";
        }
        if (key === "low_points" && !raw) {
          values[key] = null;
          continue;
        }
        const value = parseDigits(raw);
        if (value === null) {
          await submitted.reply({
            content: `«${label}»: нужно целое число от 0.`,
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        values[key] = value;
      }
      await panel.ctx.settings.setSetting(Setting.PUNISHMENTS, values, submitted.user.id);
      const summary = Object.entries(values)
        .map(([k, v]) => `${PUNISH_LABELS[k as keyof typeof cfg]}: ${v === null ? "выкл." : v}`)
        .join(", ");
      await panel.logChange(submitted.user, `Наказания и баллы: ${summary}`);
      await panel.rerender(submitted, "✅ Сохранено.");
    },
  });
}

// ---------- Фильтр слов ----------

export async function buildWordfilter(panel: SettingsPanel): Promise<EmbedBuilder> {
  const ctx = panel.ctx;
  const cfg = await getFilterSettings(ctx.settings);
  const flags = cfg as unknown as Record<string, unknown>;
  const embed = infoEmbed(
    "",
    "Бот проверяет новые и изменённые сообщения. Слово со звёздочкой на конце (`спам*`) ловит все " +
      "слова, которые с него начинаются, без звёздочки — только слово целиком; можно задавать фразы. " +
      "Регистр и «ё/е» не важны. Руководство (в том числе владельца) и роли-исключения фильтр не трогает. " +
      "Срабатывания пишутся в лог «Модерация».\n\n" +
      "Нужен **Message Content Intent**: Discord Developer Portal → Bot.",
  );
  const minutes = cfg.timeout_minutes;
  let words = cfg.words.map((w) => `\`${w}\``).join(", ");
  if (Array.from(words).length > 1000) words = `${sliceChars(words, 1000)} …`;
  embed.addFields(
    { name: "Фильтр", value: cfg.enabled ? "🟢 включён" : "⚪ выключен", inline: true },
    { name: "Слов", value: String(cfg.words.length), inline: true },
    { name: "Тайм-аут", value: minutes ? `${minutes} мин.` : "нет", inline: true },
    { name: "Слова", value: words || "не заданы", inline: false },
    {
      name: "Действия",
      value: Object.entries(FILTER_ACTIONS)
        .map(([key, label]) => `${flags[key] ? "✅" : "❌"} ${label}`)
        .join("\n"),
      inline: false,
    },
  );
  const exempt = await panel.roleListSelect(Setting.WORD_FILTER_EXEMPT_ROLES, "Роли-исключения", 1);
  embed.addFields({ name: "Роли-исключения", value: sliceChars(rolesText(exempt), 1024), inline: false });

  const toggle = async (i: MessageComponentInteraction, key: string) => {
    const current = (await getFilterSettings(ctx.settings)) as unknown as Record<string, unknown>;
    current[key] = !current[key];
    await ctx.settings.setSetting(Setting.WORD_FILTER, current, i.user.id);
    const label = key === "enabled" ? "Фильтр слов" : `Фильтр слов, «${FILTER_ACTIONS[key]}»`;
    await panel.logChange(i.user, `${label}: ${current[key] ? "да" : "нет"}`);
    let note: string | null = null;
    if (key === "enabled" && current.enabled && (current.words as string[]).length === 0) {
      note = "⚠️ Фильтр включён, но слов нет: добавь их кнопкой «Слова и тайм-аут».";
    }
    await panel.rerender(i, note);
  };
  panel.items.button(
    cfg.enabled ? "Выключить" : "Включить",
    (i) => toggle(i, "enabled"),
    2,
    cfg.enabled ? ButtonStyle.Danger : ButtonStyle.Success,
  );
  panel.items.button("Слова и тайм-аут", (i) => onFilterEdit(panel, i), 2, ButtonStyle.Primary);
  for (const [key, label] of Object.entries(FILTER_ACTIONS)) {
    panel.items.button(`${label}: ${flags[key] ? "да" : "нет"}`, (i) => toggle(i, key), 3);
  }
  return embed;
}

/** WordFilterModal: слова и тайм-аут. */
async function onFilterEdit(panel: SettingsPanel, interaction: MessageComponentInteraction) {
  const ctx = panel.ctx;
  const cfg = await getFilterSettings(ctx.settings);
  const words = sliceChars(cfg.words.join("\n"), 4000);
  await showModal(ctx, interaction, {
    owner: "WordFilterModal",
    title: "Фильтр слов",
    fields: [
      {
        customId: "words",
        label: `Слова: по одному в строке (до ${MAX_WORDS})`,
        paragraph: true,
        maxLength: 4000,
        required: false,
        value: words,
        placeholder: "слово\nначало*\nфраза из слов",
      },
      {
        customId: "timeout",
        label: "Тайм-аут автору, минут (0 — без него)",
        maxLength: 5,
        value: String(cfg.timeout_minutes),
      },
    ],
    onSubmit: async (submitted) => {
      const raw = pyStrip(submitted.fields.getTextInputValue("timeout"));
      const value = parseDigits(raw);
      if (value === null || value > MAX_TIMEOUT_MINUTES) {
        await submitted.reply({
          content: `Тайм-аут: целое число минут от 0 до ${MAX_TIMEOUT_MINUTES} (28 дней).`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const current = await getFilterSettings(ctx.settings);
      let text: string;
      try {
        text = submitted.fields.getTextInputValue("words") ?? "";
      } catch {
        text = "";
      }
      current.words = parseWords(text);
      current.timeout_minutes = value;
      await ctx.settings.setSetting(Setting.WORD_FILTER, current, submitted.user.id);
      await panel.logChange(
        submitted.user,
        `Фильтр слов: слов ${current.words.length}, тайм-аут ${current.timeout_minutes} мин.`,
      );
      await panel.rerender(submitted, `✅ Сохранено: слов ${current.words.length}.`);
    },
  });
}

// ---------- Доступ к командам ----------

/** Все слэш-команды и подкоманды [полное имя, описание], кроме команд владельца. По алфавиту. */
export function commandNames(panel: SettingsPanel): [string, string][] {
  const result: [string, string][] = [];
  for (const command of panel.ctx.commands()) {
    if (OWNER_ONLY_COMMANDS.has(command.name)) continue;
    if (command.subcommands && command.subcommands.length > 0) {
      for (const sub of command.subcommands) result.push([`${command.name} ${sub.name}`, sub.description]);
    } else {
      result.push([command.name, command.description]);
    }
  }
  return result.sort((a, b) => comparePy(a[0], b[0]) || comparePy(a[1], b[1]));
}

export async function buildAccess(panel: SettingsPanel): Promise<EmbedBuilder> {
  const ctx = panel.ctx;
  const access = await getCommandAccess(ctx.settings);
  const names = commandNames(panel);
  const pages = Math.max(1, Math.ceil(names.length / ACCESS_PAGE_SIZE));
  const page = Math.min((panel.state.accessPage as number | undefined) ?? 0, pages - 1);
  panel.state.accessPage = page;
  const command = (panel.state.accessCommand as string | null | undefined) ?? null;
  const embed = infoEmbed(
    "",
    "Выбери команду, затем роли. Если у команды выбраны роли, её могут использовать **только они** " +
      "(плюс владелец и право «Администратор») — вместо обычных прав. Без ролей действуют обычные права " +
      "(руководство, рекрутёры и т. д.). Сними все отметки, чтобы вернуть обычные права.\n" +
      "Команды владельца (`/настройки`, `/бэкап`, `/правила-загрузить`) здесь не настраиваются.",
  );
  const configured = [...access.entries()]
    .sort((a, b) => comparePy(a[0], b[0]))
    .map(([name, ids]) => `\`/${name}\`: ${rolesText(ids)}`);
  embed.addFields({
    name: "Команды с ролями",
    value: sliceChars(configured.join("\n") || "Нигде не заданы — везде обычные права.", 1024),
    inline: false,
  });
  if (command) {
    embed.addFields({
      name: `Выбрана /${command}`,
      value: access.has(command) ? rolesText(access.get(command)!) : "обычные права",
      inline: false,
    });
  }
  const chunk = names.slice(page * ACCESS_PAGE_SIZE, (page + 1) * ACCESS_PAGE_SIZE);
  if (chunk.length > 0) {
    panel.items.select(
      new StringSelectMenuBuilder()
        .setPlaceholder("Команда" + (pages > 1 ? ` (стр. ${page + 1}/${pages})` : ""))
        .addOptions(
          chunk.map(([name, description]) => {
            const text = sliceChars((access.has(name) ? "🔒 " : "") + description, 100);
            return {
              label: sliceChars(`/${name}`, 100),
              value: name,
              ...(text ? { description: text } : {}),
              default: name === command,
            };
          }),
        ),
      async (i) => {
        panel.state.accessCommand = selectValues(i)[0]!;
        await panel.rerender(i);
      },
      1,
    );
  }
  if (command) {
    const current = [...(access.get(command) ?? [])].sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1));
    const select = new RoleSelectMenuBuilder()
      .setPlaceholder(sliceChars(`Роли для /${command}`, 150))
      .setMinValues(0)
      .setMaxValues(25);
    if (current.length > 0) select.setDefaultRoles(current);
    panel.items.select(select, (i) => onAccessRoles(panel, i, command), 2);
  }
  if (pages > 1) {
    const step = async (i: MessageComponentInteraction, delta: number) => {
      panel.state.accessPage = Math.max(0, page + delta);
      await panel.rerender(i);
    };
    panel.items.button("◀ Команды", (i) => step(i, -1), 3, ButtonStyle.Secondary, { disabled: page === 0 });
    panel.items.button("Команды ▶", (i) => step(i, 1), 3, ButtonStyle.Secondary, {
      disabled: page >= pages - 1,
    });
  }
  panel.items.button(
    panel.confirm === "access_reset" ? "Точно сбросить всё?" : "Сбросить все",
    async (i) => {
      if (panel.confirm !== "access_reset") {
        panel.confirm = "access_reset";
        await panel.rerender(i, "Нажми «Точно сбросить всё?» ещё раз: у всех команд будут обычные права.");
        return;
      }
      panel.confirm = null;
      await ctx.settings.deleteSetting(Setting.COMMAND_ACCESS);
      await ctx.logger.log("settings", "command_access_changed", {
        actor: i.user,
        message: "Доступ к командам сброшен",
      });
      await panel.rerender(i, "✅ У всех команд обычные права.");
    },
    3,
    ButtonStyle.Danger,
    { disabled: access.size === 0 },
  );
  return embed;
}

async function onAccessRoles(panel: SettingsPanel, interaction: MessageComponentInteraction, name: string) {
  const ctx = panel.ctx;
  const raw = (await ctx.settings.getSetting(Setting.COMMAND_ACCESS)) || {};
  const access: Record<string, unknown> =
    raw && typeof raw === "object" && !Array.isArray(raw) ? { ...raw } : {};
  const guild = interaction.guild!;
  const roleIds = selectValues(interaction).filter((v) => {
    const role = guild.roles.cache.get(v);
    return role !== undefined && role.id !== guild.id;
  });
  if (roleIds.length > 0) access[name] = roleIds.map((v) => BigInt(v));
  else delete access[name];
  if (Object.keys(access).length > 0)
    await ctx.settings.setSetting(Setting.COMMAND_ACCESS, access, interaction.user.id);
  else await ctx.settings.deleteSetting(Setting.COMMAND_ACCESS);
  const text = roleIds.length > 0 ? `/${name}: ${rolesText(roleIds)}` : `/${name}: обычные права`;
  await ctx.logger.log("settings", "command_access_changed", { actor: interaction.user, message: text });
  await panel.rerender(interaction, `✅ ${text}`);
}

// ---------- Логи ----------

export async function buildLogs(panel: SettingsPanel): Promise<EmbedBuilder> {
  const ctx = panel.ctx;
  const category = (panel.state.logCategory as string | undefined) ?? LOG_DEFAULT_KEY;
  panel.state.logCategory = category;
  const lines = await ctx.logger.diagnose(panel.origin.guild);
  const embed = infoEmbed("", sliceChars(lines.join("\n"), 4000));
  embed.addFields({
    name: "Как настроить",
    value:
      "Выбери категорию, затем канал. «Общий канал» получает все категории без своего канала, " +
      "кроме «Команды».\n🟢 работает · 🔴 есть проблема · ⚪ не настроен",
    inline: false,
  });
  panel.items.select(
    new StringSelectMenuBuilder()
      .setPlaceholder("Категория логов")
      .addOptions(
        Object.entries(LOG_LABELS).map(([key, label]) => ({ label, value: key, default: key === category })),
      ),
    async (i) => {
      panel.state.logCategory = selectValues(i)[0]!;
      await panel.rerender(i);
    },
    1,
  );
  const label = LOG_LABELS[category]!;
  channelPicker(
    panel,
    `Канал для «${label}»`,
    textTypes,
    async (i, id) => {
      const channel = i.guild!.channels.cache.get(id)!;
      await ctx.settings.setSetting(logChannelKey(category), BigInt(channel.id), i.user.id);
      ctx.logger.lastErrors.delete(category);
      await panel.logChange(i.user, `Лог «${label}»: ${channel.toString()}`);
      const perms = channel.permissionsFor(i.guild!.members.me!);
      const missing = REQUIRED_PERMS.filter(([flag]) => !perms?.has(flag)).map(([, text]) => text);
      let note = `✅ Лог «${label}» привязан к ${channel.toString()}.`;
      if (missing.length > 0) note += `\n⚠️ У бота нет прав в этом канале: ${missing.join(", ")}.`;
      await panel.rerender(i, note);
    },
    2,
  );
  const hasChannel = Boolean(await get(panel, logChannelKey(category)));
  panel.items.button(
    `Отвязать «${label}»`,
    async (i) => {
      await ctx.settings.deleteSetting(logChannelKey(category));
      await panel.logChange(i.user, `Лог «${label}»: канал отвязан`);
      await panel.rerender(i, `✅ Канал лога «${label}» отвязан.`);
    },
    3,
    ButtonStyle.Danger,
    { disabled: !hasChannel },
  );
  panel.items.button(
    "Проверить все каналы",
    async (i) => {
      await i.deferUpdate();
      const sentTo = new Set<string>();
      for (const key of [LOG_DEFAULT_KEY, ...LOG_CATEGORIES]) {
        const channel = await ctx.logger.resolveChannel(key);
        if (channel === null || sentTo.has(channel.id)) continue;
        sentTo.add(channel.id);
        try {
          await channel.send({
            embeds: [
              infoEmbed("Проверка лог-канала", `Сюда приходят логи. Проверку запустил ${i.user.toString()}.`),
            ],
            allowedMentions: { parse: [] },
          });
        } catch (error) {
          if (!(error instanceof DiscordAPIError)) throw error;
          ctx.logger.lastErrors.set(key, `тестовое сообщение не отправлено: ${discordErrorText(error)}`);
        }
      }
      await panel.rerender(i, `Тестовые сообщения отправлены в каналов: ${sentTo.size}.`);
    },
    3,
  );
  return embed;
}

// ---------- Правила ----------

export async function buildRules(panel: SettingsPanel): Promise<EmbedBuilder> {
  const ctx = panel.ctx;
  const messages = await get(panel, Setting.RULES_MESSAGES);
  let source: string;
  if (Array.isArray(messages) && messages.length > 0) {
    const embeds = messages.reduce((n: number, m: unknown) => {
      const list = m && typeof m === "object" ? (m as { embeds?: unknown[] }).embeds : undefined;
      return n + (Array.isArray(list) ? list.length : 0);
    }, 0);
    source = `JSON: сообщений ${messages.length}, эмбедов ${embeds}`;
  } else if (await get(panel, Setting.RULES_TEXT)) {
    source = "старый текст из прошлой версии бота";
  } else {
    source = "стандартный текст";
  }
  const embed = infoEmbed(
    "",
    "Правила хранятся в JSON-формате Discohook: одно сообщение " +
      '`{"content": "...", "embeds": [{"title": "...", "description": "...", "color": "#3498DB", "fields": [...]}]}` ' +
      'или несколько: `{"messages": [...]}`.\n\n' +
      "**Редактировать** — вставить JSON до 4000 символов.\n" +
      "**Скачать** — получить текущие правила файлом, чтобы поправить и загрузить обратно.\n" +
      "Длинный JSON загружай файлом: `/правила-загрузить`.\n" +
      "Опубликовать в канал: `/панель-правил`.",
  );
  embed.addFields({ name: "Сейчас", value: source, inline: false });
  panel.items.button("Редактировать JSON", (i) => onRulesEdit(panel, i), 1, ButtonStyle.Primary);
  panel.items.button(
    "Скачать JSON",
    async (i) => {
      const text = await getRulesJson(ctx);
      await i.reply({
        content: "Текущие правила:",
        files: [{ attachment: Buffer.from(text, "utf8"), name: "rules.json" }],
        flags: MessageFlags.Ephemeral,
      });
    },
    1,
  );
  panel.items.button(
    "Предпросмотр",
    async (i) => sendRulesToInteraction(i, await getRulesPayloads(ctx), true),
    1,
  );
  panel.items.button(
    panel.confirm === "rules_reset" ? "Точно сбросить?" : "Сбросить",
    async (i) => {
      if (panel.confirm !== "rules_reset") {
        panel.confirm = "rules_reset";
        await panel.rerender(i, "Нажми «Точно сбросить?» ещё раз: правила вернутся к стандартному тексту.");
        return;
      }
      panel.confirm = null;
      await resetRules(ctx, i.user);
      await panel.rerender(i, "✅ Правила сброшены.");
    },
    1,
    ButtonStyle.Danger,
  );
  return embed;
}

/** RulesModal: JSON правил. */
async function onRulesEdit(panel: SettingsPanel, interaction: MessageComponentInteraction) {
  const ctx = panel.ctx;
  const current = await getRulesJson(ctx);
  await showModal(ctx, interaction, {
    owner: "RulesModal",
    title: "Правила (JSON)",
    fields: [
      {
        customId: "json",
        label: "JSON сообщения",
        paragraph: true,
        maxLength: 4000,
        value: Array.from(current).length <= 4000 ? current : "",
        placeholder: '{"embeds": [{"title": "Правила", "description": "1. ..."}]}',
      },
    ],
    onSubmit: async (submitted) => {
      const text = submitted.fields.getTextInputValue("json");
      let messages;
      try {
        messages = parseMessages(text);
      } catch (error) {
        if (!(error instanceof MessageJsonError)) throw error;
        // Возвращаем введённый текст файлом, чтобы не набирать заново.
        await submitted.reply({
          content: sliceChars(`❌ Правила не сохранены. ${error.message}`, 2000),
          files: [{ attachment: Buffer.from(text, "utf8"), name: "rules_draft.json" }],
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await saveRules(ctx, messages, submitted.user);
      await panel.rerender(submitted, "✅ Правила сохранены. Предпросмотр ниже.");
      await sendRulesToInteraction(submitted, buildMessages(messages), true);
    },
  });
}
