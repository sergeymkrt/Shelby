/**
 * Модуль tempvoice: временные голосовые каналы (cogs/tempvoice.py).
 *
 * Заходишь в канал-создатель → бот создаёт личный голосовой канал, переносит туда и отправляет
 * в его чат панель управления. Управлять каналом может только владелец. Пустой канал удаляется.
 * Настройки (канал-создатель, категория, шаблон названия, лимит) в /настройки → «Временные каналы».
 */
import {
  DEFAULT_TEMP_VOICE_NAME,
  parseDigits,
  pyStr,
  pyStrip,
  sanitizeSingleLine,
  Setting,
} from "@shelby/core";
import {
  addTempVoice,
  deleteTempVoice,
  getIdSetting,
  getTempVoice,
  getTempVoiceByOwner,
  listTempVoice,
  setTempVoiceOwner,
} from "@shelby/db";
import { discordErrorText, infoEmbed } from "@shelby/discord";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  CategoryChannel,
  ChannelType,
  DiscordAPIError,
  Events,
  PermissionFlagsBits,
  RESTJSONErrorCodes,
  UserSelectMenuBuilder,
  type EmbedBuilder,
  type GuildMember,
  type MessageComponentInteraction,
  type OverwriteResolvable,
  type PermissionOverwriteOptions,
  type User,
  type UserSelectMenuInteraction,
  type VoiceChannel,
  type VoiceState,
} from "discord.js";
import { showModal } from "../framework/modals";
import { send } from "../framework/reply";
import { on, type BotContext, type Module, type PersistentComponent } from "../framework/types";

// Discord разрешает переименовать канал 2 раза за 10 минут, дальше запрос висит до снятия лимита.
const RENAME_LIMIT = 2;
const RENAME_WINDOW = 600;
const renames = new Map<string, number[]>();
/** Когда участник последний раз получал канал: защита от спама заходами в канал-создатель. */
const creating = new Map<string, number>();

export const OWNER_ALLOW = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.Connect,
  PermissionFlagsBits.Speak,
  PermissionFlagsBits.Stream,
];
/** Права владельца: заменяют всё, что у него было в канале (set_permissions с overwrite). */
const OWNER_OVERWRITE: PermissionOverwriteOptions = {
  ViewChannel: true,
  Connect: true,
  Speak: true,
  Stream: true,
};

const PANEL_ERROR = "Ошибка панели канала. Возможно, у бота не хватает прав.";

const now = () => Date.now() / 1000;

export function panelEmbed(ownerId: string): EmbedBuilder {
  return infoEmbed(
    "Управление каналом",
    `Владелец: <@${ownerId}>\n\n` +
      "**Название** и **Лимит** — изменить канал.\n" +
      "**Закрыть / открыть** — запретить или разрешить вход остальным.\n" +
      "**Скрыть / показать** — убрать канал из списка.\n" +
      "**Выгнать**, **Дать доступ**, **Передать владение** — выбери участника в списке.\n" +
      "**Забрать канал** — если владелец вышел, канал может забрать любой, кто в нём.\n\n" +
      "Пользоваться панелью может только владелец. Пустой канал удаляется сам.",
  );
}

const BUTTONS: [label: string, customId: string][] = [
  ["Название", "tv_rename"],
  ["Лимит", "tv_limit"],
  ["Закрыть / открыть", "tv_lock"],
  ["Скрыть / показать", "tv_hide"],
  ["Забрать канал", "tv_claim"],
];
const SELECTS: [placeholder: string, customId: string][] = [
  ["Выгнать из канала", "tv_kick"],
  ["Дать доступ (когда закрыт или скрыт)", "tv_permit"],
  ["Передать владение", "tv_transfer"],
];

/** Кнопки и списки панели (TempVoicePanel): фиксированные custom_id, работают после перезапуска. */
export function panelComponents() {
  const buttons = new ActionRowBuilder<ButtonBuilder>().addComponents(
    BUTTONS.map(([label, customId]) =>
      new ButtonBuilder().setLabel(label).setCustomId(customId).setStyle(ButtonStyle.Secondary),
    ),
  );
  const selects = SELECTS.map(([placeholder, customId]) =>
    new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(
      new UserSelectMenuBuilder()
        .setCustomId(customId)
        .setPlaceholder(placeholder)
        .setMinValues(1)
        .setMaxValues(1),
    ),
  );
  return [buttons, ...selects];
}

async function logChange(ctx: BotContext, actor: User, channel: VoiceChannel, text: string): Promise<void> {
  await ctx.logger.log("voice", "temp_voice_changed", {
    user: actor,
    actor,
    message: `${channel.toString()}: ${text}`,
  });
}

function ephemeral(interaction: MessageComponentInteraction, content: string) {
  return send(interaction, { content, ephemeral: true });
}

/** interaction_check панели: канал ещё временный, и нажал владелец (tv_claim проверяет сам). */
async function check(ctx: BotContext, interaction: MessageComponentInteraction): Promise<boolean> {
  const row = await getTempVoice(ctx.db, interaction.channelId);
  if (row === null) {
    await ephemeral(interaction, "Этот канал больше не временный.");
    return false;
  }
  if (interaction.customId === "tv_claim") return true;
  if (row.ownerId !== interaction.user.id) {
    await ephemeral(interaction, "Управлять каналом может только его владелец.");
    return false;
  }
  return true;
}

const channelOf = (interaction: MessageComponentInteraction) => interaction.channel as VoiceChannel;

function target(interaction: MessageComponentInteraction): GuildMember | null {
  const id = (interaction as UserSelectMenuInteraction).values[0]!;
  return interaction.guild!.members.cache.get(id) ?? null;
}

async function onRename(ctx: BotContext, interaction: MessageComponentInteraction): Promise<void> {
  const channel = channelOf(interaction);
  await showModal(ctx, interaction, {
    owner: "RenameModal",
    title: "Название канала",
    fields: [{ customId: "name", label: "Название", maxLength: 100, value: channel.name }],
    onSubmit: async (submitted) => {
      const name = sanitizeSingleLine(submitted.fields.getTextInputValue("name"), 100);
      if (!name) {
        await send(submitted, { content: "Название не может быть пустым.", ephemeral: true });
        return;
      }
      const t = now();
      const history = (renames.get(channel.id) ?? []).filter((at) => t - at < RENAME_WINDOW);
      if (history.length >= RENAME_LIMIT) {
        const wait = Math.floor(Math.trunc(RENAME_WINDOW - (t - history[0]!)) / 60) + 1;
        await send(submitted, {
          content: `Discord разрешает переименовать канал 2 раза за 10 минут. Попробуй через ${wait} мин.`,
          ephemeral: true,
        });
        return;
      }
      renames.set(channel.id, [...history, t]);
      await channel.edit({ name, reason: "Владелец временного канала" });
      await send(submitted, { content: `Название: **${name}**`, ephemeral: true });
      await logChange(ctx, submitted.user, channel, `название «${name}»`);
    },
  });
}

async function onLimit(ctx: BotContext, interaction: MessageComponentInteraction): Promise<void> {
  const channel = channelOf(interaction);
  await showModal(ctx, interaction, {
    owner: "LimitModal",
    title: "Лимит участников",
    fields: [
      {
        customId: "limit",
        label: "Лимит (0 — без лимита, максимум 99)",
        maxLength: 2,
        value: String(channel.userLimit),
      },
    ],
    onSubmit: async (submitted) => {
      const raw = pyStrip(submitted.fields.getTextInputValue("limit"));
      const limit = parseDigits(raw);
      if (limit === null || limit > 99) {
        await send(submitted, { content: "Лимит: число от 0 до 99.", ephemeral: true });
        return;
      }
      await channel.edit({ userLimit: limit, reason: "Владелец временного канала" });
      await send(submitted, { content: `Лимит: ${raw !== "0" ? raw : "без лимита"}`, ephemeral: true });
      await logChange(ctx, submitted.user, channel, `лимит ${raw}`);
    },
  });
}

/** Закрыть/открыть или скрыть/показать: право @everyone выключается или возвращается к «как в категории». */
async function toggle(
  ctx: BotContext,
  interaction: MessageComponentInteraction,
  permission: "Connect" | "ViewChannel",
  onText: string,
  offText: string,
): Promise<void> {
  const channel = channelOf(interaction);
  const everyone = interaction.guild!.roles.everyone;
  const overwrite = channel.permissionOverwrites.cache.get(everyone.id);
  const closing = !overwrite?.deny.has(PermissionFlagsBits[permission]);
  await channel.permissionOverwrites.edit(
    everyone,
    { [permission]: closing ? false : null },
    { reason: "Временный канал" },
  );
  // Владелец всегда сохраняет доступ.
  await channel.permissionOverwrites.create(interaction.user, OWNER_OVERWRITE, { reason: "Временный канал" });
  const text = closing ? onText : offText;
  await ephemeral(interaction, text);
  await logChange(ctx, interaction.user, channel, text);
}

async function onClaim(ctx: BotContext, interaction: MessageComponentInteraction): Promise<void> {
  const channel = channelOf(interaction);
  const row = (await getTempVoice(ctx.db, channel.id))!;
  const author = interaction.user;
  if (row.ownerId === author.id) {
    await ephemeral(interaction, "Канал и так твой.");
    return;
  }
  if (!channel.members.has(author.id)) {
    await ephemeral(interaction, "Забрать канал можно, только находясь в нём.");
    return;
  }
  if (channel.members.has(row.ownerId)) {
    await ephemeral(interaction, "Владелец ещё в канале.");
    return;
  }
  await setTempVoiceOwner(ctx.db, channel.id, author.id);
  await channel.permissionOverwrites.create(author, OWNER_OVERWRITE, { reason: "Новый владелец" });
  await send(interaction, {
    content: `${author.toString()} теперь владелец канала.`,
    embeds: [panelEmbed(author.id)],
  });
  await logChange(ctx, author, channel, "канал забран, владелец вышел");
}

async function onKick(ctx: BotContext, interaction: MessageComponentInteraction): Promise<void> {
  const member = target(interaction);
  const channel = channelOf(interaction);
  if (member === null || member.id === interaction.user.id) {
    await ephemeral(interaction, "Выбери другого участника.");
    return;
  }
  const reason = "Выгнан владельцем временного канала";
  await channel.permissionOverwrites.edit(member, { Connect: false }, { reason });
  if (channel.members.has(member.id)) await member.voice.disconnect(reason);
  await ephemeral(interaction, `${member.toString()} выгнан и больше не сможет зайти.`);
  await logChange(ctx, interaction.user, channel, `выгнан ${member.toString()}`);
}

async function onPermit(ctx: BotContext, interaction: MessageComponentInteraction): Promise<void> {
  const member = target(interaction);
  if (member === null) {
    await ephemeral(interaction, "Участник не найден.");
    return;
  }
  const channel = channelOf(interaction);
  await channel.permissionOverwrites.create(
    member,
    { ViewChannel: true, Connect: true },
    { reason: "Доступ от владельца" },
  );
  await ephemeral(interaction, `${member.toString()} может заходить в канал.`);
  await logChange(ctx, interaction.user, channel, `доступ выдан ${member.toString()}`);
}

async function onTransfer(ctx: BotContext, interaction: MessageComponentInteraction): Promise<void> {
  const member = target(interaction);
  const channel = channelOf(interaction);
  if (member === null || member.user.bot || member.id === interaction.user.id) {
    await ephemeral(interaction, "Выбери другого участника (не бота).");
    return;
  }
  await setTempVoiceOwner(ctx.db, channel.id, member.id);
  await channel.permissionOverwrites.create(member, OWNER_OVERWRITE, { reason: "Передача владения" });
  await send(interaction, {
    content: `Владелец канала теперь ${member.toString()}.`,
    embeds: [panelEmbed(member.id)],
  });
  await logChange(ctx, interaction.user, channel, `владение передано ${member.toString()}`);
}

type Handler = (ctx: BotContext, interaction: MessageComponentInteraction) => Promise<void>;

const HANDLERS: [customId: string, kind: "button" | "select", run: Handler][] = [
  ["tv_rename", "button", onRename],
  ["tv_limit", "button", onLimit],
  [
    "tv_lock",
    "button",
    (ctx, i) => toggle(ctx, i, "Connect", "🔒 Канал закрыт для входа.", "🔓 Канал открыт."),
  ],
  ["tv_hide", "button", (ctx, i) => toggle(ctx, i, "ViewChannel", "🙈 Канал скрыт.", "👁 Канал снова виден.")],
  ["tv_claim", "button", onClaim],
  ["tv_kick", "select", onKick],
  ["tv_permit", "select", onPermit],
  ["tv_transfer", "select", onTransfer],
];

const persistent: PersistentComponent[] = HANDLERS.map(([customId, kind, run]) => ({
  customId,
  kind,
  owner: "TempVoicePanel",
  errorReply: PANEL_ERROR,
  run: async (ctx, raw) => {
    const interaction = raw as MessageComponentInteraction;
    if (await check(ctx, interaction)) await run(ctx, interaction);
  },
}));

/** Значение настройки как int(...) в Python: число или строка цифр. */
function pyInt(value: unknown): number {
  if (typeof value === "number") return Math.trunc(value);
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "boolean") return Number(value);
  const parsed = /^[+-]?\d+$/.test(pyStrip(pyStr(value))) ? Number(pyStrip(pyStr(value))) : NaN;
  if (Number.isNaN(parsed)) throw new Error(`invalid literal for int() with base 10: ${pyStr(value)}`);
  return parsed;
}

async function deleteChannel(ctx: BotContext, channel: VoiceChannel, reason: string): Promise<void> {
  await deleteTempVoice(ctx.db, channel.id);
  renames.delete(channel.id);
  try {
    await channel.delete(`Временный канал: ${reason}`);
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
    if (error.code !== RESTJSONErrorCodes.UnknownChannel && error.status !== 404) {
      await ctx.logger.log("errors", "temp_voice_error", {
        message: `Не удалось удалить ${channel.toString()}: ${discordErrorText(error)}`,
      });
      return;
    }
  }
  await ctx.logger.log("voice", "temp_voice_deleted", { message: `«${channel.name}» удалён: ${reason}` });
}

async function moveTo(member: GuildMember, channel: VoiceChannel, reason?: string): Promise<void> {
  await member.voice.setChannel(channel, reason);
}

async function createFor(ctx: BotContext, member: GuildMember, creator: VoiceChannel): Promise<void> {
  const guild = member.guild;

  // Уже есть свой канал: просто переносим туда.
  const existing = await getTempVoiceByOwner(ctx.db, member.id);
  if (existing) {
    const channel = guild.channels.cache.get(existing.channelId);
    if (channel !== undefined) {
      try {
        await moveTo(member, channel as VoiceChannel);
      } catch (error) {
        if (!(error instanceof DiscordAPIError)) throw error;
      }
      return;
    }
    await deleteTempVoice(ctx.db, existing.channelId);
  }

  const t = now();
  if (t - (creating.get(member.id) ?? 0) < 10) return;
  creating.set(member.id, t);

  const categoryId = await getIdSetting(ctx.settings, Setting.TEMP_VOICE_CATEGORY);
  let category = categoryId ? guild.channels.cache.get(categoryId) : creator.parent;
  if (!(category instanceof CategoryChannel)) category = creator.parent;

  const template = pyStr((await ctx.settings.getSetting(Setting.TEMP_VOICE_NAME)) || DEFAULT_TEMP_VOICE_NAME);
  const name =
    sanitizeSingleLine(
      template.replaceAll("{user}", () => member.displayName),
      100,
    ) || member.displayName;
  const limit = pyInt((await ctx.settings.getSetting(Setting.TEMP_VOICE_LIMIT, 0)) || 0);

  const overwrites: OverwriteResolvable[] = category
    ? [...category.permissionOverwrites.cache.values()]
        .filter((o) => o.id !== member.id)
        .map((o) => ({ id: o.id, type: o.type, allow: o.allow, deny: o.deny }))
    : [];
  overwrites.push({ id: member.id, allow: OWNER_ALLOW });

  let channel: VoiceChannel;
  try {
    channel = await guild.channels.create({
      name,
      type: ChannelType.GuildVoice,
      parent: category ?? null,
      userLimit: limit,
      permissionOverwrites: overwrites,
      reason: `Временный канал ${member.user.tag}`,
    });
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
    await ctx.logger.log("errors", "temp_voice_error", {
      user: member,
      message:
        `Не удалось создать временный канал: ${discordErrorText(error)}. ` +
        "Боту нужны права «Управлять каналами» и «Управлять ролями».",
    });
    return;
  }

  await addTempVoice(ctx.db, channel.id, member.id);
  try {
    await moveTo(member, channel, "Временный канал");
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
    await deleteChannel(ctx, channel, "владелец не перенесён");
    return;
  }

  try {
    await channel.send({
      content: member.toString(),
      embeds: [panelEmbed(member.id)],
      components: panelComponents(),
    });
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
  }
  await ctx.logger.log("voice", "temp_voice_created", {
    user: member,
    message: `${channel.toString()} «${channel.name}»`,
  });
}

async function onVoiceStateUpdate(ctx: BotContext, before: VoiceState, after: VoiceState): Promise<void> {
  const member = after.member ?? before.member;
  if (!member || member.guild.id !== ctx.config.serverId || member.user.bot) return;
  if (before.channelId === after.channelId) return;

  const creatorId = await getIdSetting(ctx.settings, Setting.TEMP_VOICE_CREATOR);
  if (creatorId && after.channel && after.channelId === creatorId) {
    await createFor(ctx, member, after.channel as VoiceChannel);
  }

  const left = before.channel;
  if (left && left.members.size === 0 && (await getTempVoice(ctx.db, left.id))) {
    await deleteChannel(ctx, left as VoiceChannel, "все вышли");
  }
}

export const tempvoiceModule: Module = {
  name: "tempvoice",
  persistent,
  events: [
    // Чистка после перезапуска: удалённые и опустевшие временные каналы.
    on(Events.ClientReady, "on_ready", async (ctx) => {
      const guild = ctx.client.guilds.cache.get(ctx.config.serverId);
      if (!guild) return;
      for (const row of await listTempVoice(ctx.db)) {
        const channel = guild.channels.cache.get(row.channelId);
        if (channel === undefined) {
          await deleteTempVoice(ctx.db, row.channelId);
        } else if ((channel as VoiceChannel).members.size === 0) {
          await deleteChannel(ctx, channel as VoiceChannel, "пустой после перезапуска бота");
        }
      }
    }),
    on(Events.ChannelDelete, "on_guild_channel_delete", async (ctx, channel) => {
      if (await getTempVoice(ctx.db, channel.id)) await deleteTempVoice(ctx.db, channel.id);
    }),
    on(Events.VoiceStateUpdate, "on_voice_state_update", (ctx, before: VoiceState, after: VoiceState) =>
      onVoiceStateUpdate(ctx, before, after),
    ),
  ],
};
