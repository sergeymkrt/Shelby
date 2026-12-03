/**
 * Модуль reactionroles: панели, где участник сам берёт и снимает роли (cogs/reactionroles.py).
 * Режим «Кнопки»: custom_id `rr:<панель>:<роль>`, работает после перезапуска. Режим «Реакции»: бот ставит
 * реакции, поставил — получил роль, убрал — роль снята. Панели настраиваются в /роли-за-реакцию (руководство).
 */
import { pyStrip, sanitizeSingleLine, sliceChars } from "@shelby/core";
import {
  addRrItem,
  addRrPanel,
  deleteRrItem,
  deleteRrPanel,
  getRrPanel,
  getRrPanelByMessage,
  listRrItems,
  listRrPanels,
  updateRrPanel,
  type RrItemRow,
  type RrPanelRow,
} from "@shelby/db";
import {
  canModerate,
  discordErrorText,
  editMessage,
  fetchMessage,
  infoEmbed,
  POSTABLE_TYPES,
  requires,
  resolveChannel,
  sendTo,
} from "@shelby/discord";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  DiscordAPIError,
  Events,
  GuildMember,
  MessageFlags,
  RoleSelectMenuBuilder,
  StringSelectMenuBuilder,
  type ChatInputCommandInteraction,
  type EmbedBuilder,
  type Message,
  type MessageComponentInteraction,
  type MessageReaction,
  type ModalSubmitInteraction,
  type PartialMessageReaction,
  type PartialUser,
  type Role,
  type User,
} from "discord.js";
import { showModal } from "../framework/modals";
import { on, type BotContext, type Module } from "../framework/types";
import { attachView } from "../framework/views";
import {
  emojiKey,
  emojiString,
  MAX_ITEMS,
  MODES,
  panelComponents,
  panelEmbed,
  parseEmoji,
  RR_PREFIX,
} from "../shared/reactionroles";

const PANEL_TIMEOUT = 900;
/** Сообщения панелей в режиме реакций: на остальные реакции база не нужна. */
let reactionMessageIds = new Set<string>();

async function reloadCache(ctx: BotContext): Promise<void> {
  const panels = await listRrPanels(ctx.db);
  reactionMessageIds = new Set(
    panels.filter((p) => p.messageId && p.mode === "REACTIONS").map((p) => p.messageId!),
  );
}

function checkRole(role: Role, me: GuildMember): string | null {
  if (role.id === role.guild.id) return "@everyone выбрать нельзя";
  if (role.managed) return `${role.toString()} управляется интеграцией, бот не может её выдавать`;
  if (role.comparePositionTo(me.roles.highest) >= 0)
    return `${role.toString()} выше роли бота, бот не сможет её выдать`;
  return null;
}

/** Режим реакций: ставит нужные реакции и убирает лишние. В режиме кнопок убирает все. */
async function syncReactions(message: Message, panel: RrPanelRow, items: RrItemRow[]): Promise<string[]> {
  const wanted = new Map<string, string>();
  if (panel.mode === "REACTIONS") {
    for (const item of items) if (item.emoji) wanted.set(emojiKey(item.emoji)!, item.emoji);
  }
  const present = new Set<string>();
  for (const reaction of message.reactions.cache.values()) {
    const key = emojiKey({ id: reaction.emoji.id, name: reaction.emoji.name });
    if (key !== null && wanted.has(key)) {
      present.add(key);
    } else {
      try {
        await reaction.remove();
      } catch (error) {
        if (!(error instanceof DiscordAPIError)) throw error;
      }
    }
  }
  const problems: string[] = [];
  for (const [key, raw] of wanted) {
    if (present.has(key)) continue;
    try {
      await message.react(raw);
    } catch (error) {
      if (!(error instanceof DiscordAPIError)) throw error;
      problems.push(raw);
    }
  }
  return problems;
}

type Postable = Parameters<typeof sendTo>[0];

/** Публикует панель в channel или обновляет уже опубликованную. Возвращает итог текстом. */
export async function publish(
  ctx: BotContext,
  panelId: number,
  channel: Postable | null = null,
): Promise<string> {
  const panel = (await getRrPanel(ctx.db, panelId))!;
  const items = await listRrItems(ctx.db, panelId);
  if (items.length === 0) return "❌ Сначала добавь в панель хотя бы одну роль.";
  if (items.length > MAX_ITEMS[panel.mode]!) {
    return `❌ В режиме «${MODES[panel.mode]}» не больше ${MAX_ITEMS[panel.mode]} ролей.`;
  }
  const payload = {
    embeds: [panelEmbed(panel, items)],
    components: panelComponents(panel, items),
    allowedMentions: { parse: [] as never[] },
  };
  const old = await fetchMessage(ctx.client, panel.channelId, panel.messageId);
  let message: Message;
  try {
    if (old && (channel === null || old.channelId === (channel as { id: string }).id)) {
      await editMessage(old, payload);
      message = old;
    } else if (channel !== null) {
      message = await sendTo(channel, panel.title, payload);
      if (old) {
        try {
          await old.delete();
        } catch (error) {
          if (!(error instanceof DiscordAPIError)) throw error;
        }
      }
    } else {
      return "❌ Панель ещё не опубликована: выбери канал.";
    }
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
    return `❌ Discord не дал опубликовать: ${discordErrorText(error)}`;
  }

  await updateRrPanel(ctx.db, panelId, { channelId: message.channelId, messageId: message.id });
  const problems = await syncReactions(message, panel, items);
  await reloadCache(ctx);
  await ctx.logger.log("roles", "rr_panel_published", {
    message: `Панель ролей #${panelId} «${panel.title}»`,
    jumpLink: message.url,
  });
  let text = `✅ Панель опубликована: ${message.url}`;
  if (problems.length > 0) text += `\n⚠️ Не удалось поставить реакции: ${problems.join(", ")}`;
  return text;
}

async function unpublish(ctx: BotContext, panel: RrPanelRow): Promise<void> {
  const message = await fetchMessage(ctx.client, panel.channelId, panel.messageId);
  if (!message) return;
  try {
    await message.delete();
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
  }
}

/** give: true — выдать, false — снять, null — переключить. Возвращает текст для участника. */
async function toggle(
  ctx: BotContext,
  member: GuildMember,
  roleId: string,
  give: boolean | null,
): Promise<string> {
  const role = member.guild.roles.cache.get(roleId);
  if (!role) return "Этой роли больше нет на сервере.";
  const has = member.roles.cache.has(roleId);
  const want = give ?? !has;
  if (want === has) return `Роль ${role.toString()} уже ${has ? "есть" : "снята"}.`;
  try {
    if (want) await member.roles.add(role, "Роль за реакцию");
    else await member.roles.remove(role, "Роль за реакцию");
  } catch (error) {
    if (!(error instanceof DiscordAPIError)) throw error;
    await ctx.logger.log("errors", "rr_role_error", {
      user: member,
      message: `Роль ${role.toString()} не выдана: ${discordErrorText(error)}`,
    });
    return "Бот не смог изменить роль: проверь, что роль бота выше.";
  }
  await ctx.logger.log("roles", want ? "rr_role_given" : "rr_role_taken", {
    user: member,
    message: role.toString(),
  });
  return `✅ Роль ${role.toString()} ${want ? "выдана" : "снята"}.`;
}

async function onReaction(
  ctx: BotContext,
  reaction: MessageReaction | PartialMessageReaction,
  user: User | PartialUser,
  give: boolean,
): Promise<void> {
  const message = reaction.message;
  if (message.guildId !== ctx.config.serverId || !reactionMessageIds.has(message.id)) return;
  if (ctx.client.user && user.id === ctx.client.user.id) return;
  const panel = await getRrPanelByMessage(ctx.db, message.id);
  if (!panel || panel.mode !== "REACTIONS") return;
  const key = emojiKey({ id: reaction.emoji.id, name: reaction.emoji.name });
  const item = (await listRrItems(ctx.db, panel.id)).find((i) => emojiKey(i.emoji) === key);
  if (!item) return;
  const member = message.guild?.members.cache.get(user.id) ?? null;
  if (!member || member.user.bot) return;
  await toggle(ctx, member, item.roleId, give);
}

// ---------------- панель настроек ----------------

class RRSettingsPanel {
  panelId: number | null = null;
  confirmDelete = false;

  constructor(
    private readonly ctx: BotContext,
    private readonly origin: ChatInputCommandInteraction,
  ) {}

  private roleName(roleId: string): string {
    const role = this.origin.guild?.roles.cache.get(roleId);
    return role ? `@${role.name}` : `Роль ${roleId}`;
  }

  async build(): Promise<{ embeds: EmbedBuilder[]; components: ActionRowBuilder<never>[] }> {
    const panel = this.panelId ? await getRrPanel(this.ctx.db, this.panelId) : null;
    if (!panel) {
      this.panelId = null;
      return this.buildList();
    }
    return this.buildPanel(panel);
  }

  private async buildList() {
    const panels = await listRrPanels(this.ctx.db);
    const lines = panels.map(
      (p) =>
        `**#${p.id}** ${p.title} · ${MODES[p.mode] ?? p.mode} · ` +
        (p.messageId ? `<#${p.channelId}>` : "не опубликована"),
    );
    const embed = infoEmbed(
      "Роли за реакцию",
      "Панель — это сообщение, под которым участники сами берут и снимают роли кнопками или реакциями. " +
        "Выбери панель для настройки или создай новую.\n\n" +
        (lines.join("\n") || "Панелей пока нет."),
    );
    const components: ActionRowBuilder<never>[] = [];
    if (panels.length > 0) {
      const select = new StringSelectMenuBuilder()
        .setCustomId("rrcfg:pick")
        .setPlaceholder("Выбрать панель")
        .addOptions(
          panels
            .slice(0, 25)
            .map((p) => ({ label: sliceChars(`#${p.id} ${p.title}`, 100), value: String(p.id) })),
        );
      components.push(new ActionRowBuilder().addComponents(select) as never);
    }
    components.push(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId("rrcfg:create")
          .setLabel("Создать панель")
          .setStyle(ButtonStyle.Success),
      ) as never,
    );
    return { embeds: [embed], components };
  }

  private async buildPanel(panel: RrPanelRow) {
    const items = await listRrItems(this.ctx.db, panel.id);
    const embed = panelEmbed(panel, items).setTitle(sliceChars(`Панель #${panel.id}: ${panel.title}`, 256));
    const where = panel.messageId ? `опубликована в <#${panel.channelId}>` : "не опубликована";
    embed.addFields({
      name: "Настройки",
      value:
        `Режим: **${MODES[panel.mode] ?? "None"}** · ${where}\n` +
        "Добавить роль — выбери её в списке (потом эмодзи и подпись). " +
        "Эмодзи обязателен в режиме реакций. Изменения в опубликованной панели — кнопкой «Обновить».",
      inline: false,
    });

    const other = panel.mode === "BUTTONS" ? "REACTIONS" : "BUTTONS";
    const components: ActionRowBuilder<never>[] = [
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("rrcfg:back").setLabel("◀ К списку").setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId("rrcfg:text").setLabel("Текст").setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
          .setCustomId("rrcfg:mode")
          .setLabel(`Режим → ${MODES[other]}`)
          .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
          .setCustomId("rrcfg:delete")
          .setLabel(this.confirmDelete ? "Точно удалить?" : "Удалить")
          .setStyle(ButtonStyle.Danger),
      ) as never,
      new ActionRowBuilder().addComponents(
        new RoleSelectMenuBuilder()
          .setCustomId("rrcfg:role")
          .setPlaceholder("Добавить роль (или изменить эмодзи/подпись)"),
      ) as never,
    ];
    if (items.length > 0) {
      const select = new StringSelectMenuBuilder()
        .setCustomId("rrcfg:remove")
        .setPlaceholder("Убрать роль из панели")
        .addOptions(
          items.slice(0, 25).map((i) => ({
            label: sliceChars(this.roleName(i.roleId) + (i.label ? ` — ${i.label}` : ""), 100),
            value: String(i.id),
            ...(i.emoji && !i.emoji.startsWith("<") ? { emoji: { name: i.emoji } } : {}),
          })),
        );
      components.push(new ActionRowBuilder().addComponents(select) as never);
    }
    components.push(
      new ActionRowBuilder().addComponents(
        new ChannelSelectMenuBuilder()
          .setCustomId("rrcfg:publish")
          .setPlaceholder("Опубликовать в канал, форум или публикацию форума")
          .setChannelTypes(...POSTABLE_TYPES),
      ) as never,
    );
    if (panel.messageId) {
      components.push(
        new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId("rrcfg:refresh")
            .setLabel("Обновить опубликованную")
            .setStyle(ButtonStyle.Success),
          new ButtonBuilder()
            .setCustomId("rrcfg:unpublish")
            .setLabel("Снять с публикации")
            .setStyle(ButtonStyle.Secondary),
        ) as never,
      );
    }
    return { embeds: [embed], components };
  }

  async rerender(
    interaction: MessageComponentInteraction | ModalSubmitInteraction,
    note: string | null = null,
  ) {
    const payload = { content: note ?? "", ...(await this.build()) };
    if (interaction.replied || interaction.deferred) await interaction.editReply(payload);
    else if (interaction.isModalSubmit())
      await (interaction.isFromMessage() ? interaction.update(payload) : interaction.reply(payload));
    else await interaction.update(payload);
  }

  private textModal(interaction: MessageComponentInteraction, panel: RrPanelRow | null) {
    return showModal(this.ctx, interaction, {
      owner: "PanelTextModal",
      title: panel ? `Панель #${panel.id}` : "Новая панель ролей",
      fields: [
        { customId: "title", label: "Заголовок", maxLength: 200, value: panel?.title },
        {
          customId: "description",
          label: "Описание",
          paragraph: true,
          maxLength: 2000,
          required: false,
          value: panel?.description || undefined,
        },
      ],
      onSubmit: async (submitted) => {
        const title = sanitizeSingleLine(submitted.fields.getTextInputValue("title"), 200);
        const description =
          sliceChars(pyStrip(submitted.fields.getTextInputValue("description") ?? ""), 2000) || null;
        if (!title) {
          await submitted.reply({
            content: "Заголовок не может быть пустым.",
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        let note: string;
        if (!panel) {
          this.panelId = await addRrPanel(this.ctx.db, title, description, "BUTTONS", submitted.user.id);
          await this.ctx.logger.log("roles", "rr_panel_created", {
            actor: submitted.user,
            message: `Панель ролей «${title}»`,
          });
          note = "✅ Панель создана. Добавь роли и опубликуй её.";
        } else {
          await updateRrPanel(this.ctx.db, panel.id, { title, description });
          note = "✅ Текст сохранён. Нажми «Обновить опубликованную», если панель уже висит.";
        }
        await this.rerender(submitted, note);
      },
    });
  }

  private itemModal(
    interaction: MessageComponentInteraction,
    role: Role,
    current: RrItemRow | undefined,
    mode: string,
  ) {
    return showModal(this.ctx, interaction, {
      owner: "ItemModal",
      title: sliceChars(`Роль @${role.name}`, 45),
      fields: [
        {
          customId: "emoji",
          label: "Эмодзи" + (mode === "REACTIONS" ? " (обязательно)" : " (необязательно)"),
          maxLength: 100,
          required: mode === "REACTIONS",
          placeholder: "🎮 или <:имя:id>",
          value: current ? current.emoji || undefined : undefined,
        },
        {
          customId: "label",
          label: "Подпись" + (mode === "BUTTONS" ? " на кнопке" : ""),
          maxLength: 80,
          required: false,
          value: current ? current.label || undefined : sliceChars(role.name, 80),
        },
      ],
      onSubmit: async (submitted) => {
        const emojiRaw = pyStrip(submitted.fields.getTextInputValue("emoji") ?? "");
        const label = sanitizeSingleLine(submitted.fields.getTextInputValue("label") ?? "", 80) || null;
        const parsed = emojiRaw ? parseEmoji(emojiRaw) : null;
        const emoji = parsed ? emojiString(parsed) : null;
        if (mode === "REACTIONS" && !emoji) {
          await submitted.reply({ content: "В режиме реакций нужен эмодзи.", flags: MessageFlags.Ephemeral });
          return;
        }
        if (emoji) {
          const items = await listRrItems(this.ctx.db, this.panelId!);
          if (items.some((i) => emojiKey(i.emoji) === emojiKey(emoji) && i.roleId !== role.id)) {
            await submitted.reply({
              content: "Этот эмодзи уже занят другой ролью панели.",
              flags: MessageFlags.Ephemeral,
            });
            return;
          }
        }
        await addRrItem(this.ctx.db, this.panelId!, role.id, emoji, label);
        await this.rerender(
          submitted,
          `✅ Роль <@&${role.id}> в панели. Нажми «Обновить опубликованную», если панель уже висит.`,
        );
      },
    });
  }

  handlers(): Record<string, (i: MessageComponentInteraction) => Promise<void>> {
    const guard =
      (fn: (i: MessageComponentInteraction) => Promise<void>) =>
      async (i: MessageComponentInteraction): Promise<void> => {
        if (i.user.id !== this.origin.user.id) {
          await i.reply({
            content: "Это не твоя панель: открой свою `/роли-за-реакцию`.",
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        await fn(i);
      };
    const values = (i: MessageComponentInteraction) => (i as unknown as { values: string[] }).values;
    return {
      "rrcfg:pick": guard(async (i) => {
        this.panelId = Number(values(i)[0]);
        this.confirmDelete = false;
        await this.rerender(i);
      }),
      "rrcfg:back": guard(async (i) => {
        this.panelId = null;
        this.confirmDelete = false;
        await this.rerender(i);
      }),
      "rrcfg:create": guard((i) => this.textModal(i, null)),
      "rrcfg:text": guard(async (i) => this.textModal(i, await getRrPanel(this.ctx.db, this.panelId!))),
      "rrcfg:mode": guard(async (i) => {
        const panel = (await getRrPanel(this.ctx.db, this.panelId!))!;
        const mode = panel.mode === "BUTTONS" ? "REACTIONS" : "BUTTONS";
        const items = await listRrItems(this.ctx.db, this.panelId!);
        if (mode === "REACTIONS" && items.some((item) => !item.emoji)) {
          await this.rerender(i, "❌ Для режима реакций у каждой роли должен быть эмодзи.");
          return;
        }
        await updateRrPanel(this.ctx.db, this.panelId!, { mode });
        await reloadCache(this.ctx);
        await this.rerender(
          i,
          `✅ Режим: ${MODES[mode]}. Нажми «Обновить опубликованную», если панель уже висит.`,
        );
      }),
      "rrcfg:delete": guard(async (i) => {
        if (!this.confirmDelete) {
          this.confirmDelete = true;
          await this.rerender(i, "Нажми «Точно удалить?» ещё раз: панель удалится вместе с сообщением.");
          return;
        }
        const panel = (await getRrPanel(this.ctx.db, this.panelId!))!;
        await i.deferUpdate();
        await unpublish(this.ctx, panel);
        await deleteRrPanel(this.ctx.db, this.panelId!);
        await reloadCache(this.ctx);
        await this.ctx.logger.log("roles", "rr_panel_deleted", {
          actor: i.user,
          message: `Панель ролей #${panel.id} «${panel.title}»`,
        });
        this.panelId = null;
        this.confirmDelete = false;
        await this.rerender(i, "✅ Панель удалена.");
      }),
      "rrcfg:role": guard(async (i) => {
        const role = i.guild!.roles.cache.get(values(i)[0]!);
        const problem = role ? checkRole(role, i.guild!.members.me!) : "роль не найдена";
        if (problem) {
          await this.rerender(i, `❌ ${problem}`);
          return;
        }
        const items = await listRrItems(this.ctx.db, this.panelId!);
        const current = items.find((item) => item.roleId === role!.id);
        const panel = (await getRrPanel(this.ctx.db, this.panelId!))!;
        if (!current && items.length >= MAX_ITEMS[panel.mode]!) {
          await this.rerender(i, `❌ В этом режиме не больше ${MAX_ITEMS[panel.mode]} ролей.`);
          return;
        }
        await this.itemModal(i, role!, current, panel.mode);
      }),
      "rrcfg:remove": guard(async (i) => {
        await deleteRrItem(this.ctx.db, Number(values(i)[0]));
        await this.rerender(i, "✅ Роль убрана. Нажми «Обновить опубликованную», если панель уже висит.");
      }),
      "rrcfg:publish": guard(async (i) => {
        await i.deferUpdate();
        const channel = await resolveChannel(this.ctx.client, values(i)[0]);
        if (!channel) {
          await this.rerender(i, "❌ Канал не найден (архивную публикацию форума сначала открой).");
          return;
        }
        await this.rerender(i, await publish(this.ctx, this.panelId!, channel as Postable));
      }),
      "rrcfg:refresh": guard(async (i) => {
        await i.deferUpdate();
        await this.rerender(i, await publish(this.ctx, this.panelId!));
      }),
      "rrcfg:unpublish": guard(async (i) => {
        const panel = (await getRrPanel(this.ctx.db, this.panelId!))!;
        await i.deferUpdate();
        await unpublish(this.ctx, panel);
        await updateRrPanel(this.ctx.db, this.panelId!, { channelId: null, messageId: null });
        await reloadCache(this.ctx);
        await this.rerender(i, "✅ Сообщение панели удалено, настройки сохранены.");
      }),
    };
  }
}

export const reactionrolesModule: Module = {
  name: "reactionroles",
  setup: reloadCache,
  commands: [
    {
      name: "роли-за-реакцию",
      description: "Панели, где участники сами берут роли",
      checks: [requires(canModerate, "Настраивать роли за реакцию может только руководство.")],
      run: async (ctx, interaction) => {
        const panel = new RRSettingsPanel(ctx, interaction);
        await interaction.reply({ ...(await panel.build()), flags: MessageFlags.Ephemeral });
        const message = await interaction.fetchReply();
        attachView(ctx, message, {
          owner: "RRSettingsPanel",
          timeoutSeconds: PANEL_TIMEOUT,
          errorReply: "Ошибка в панели ролей за реакцию. Подробности в логе ошибок.",
          handlers: panel.handlers(),
          onTimeout: async () => {
            try {
              await interaction.editReply({ content: "Панель закрыта по таймауту.", components: [] });
            } catch {
              // сообщение уже удалено или токен истёк
            }
          },
        });
      },
    },
  ],
  components: [
    {
      kind: "button",
      run: async (ctx, raw) => {
        const interaction = raw as MessageComponentInteraction;
        const customId = interaction.customId ?? "";
        if (!customId.startsWith(RR_PREFIX)) return;
        const rest = customId.slice(RR_PREFIX.length);
        const rawRole = rest.includes(":") ? rest.slice(rest.indexOf(":") + 1) : "";
        if (!/^\d+$/.test(rawRole) || !(interaction.member instanceof GuildMember)) return;
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const text = await toggle(ctx, interaction.member, rawRole, null);
        await interaction.editReply({ content: text });
      },
    },
  ],
  events: [
    on(Events.MessageReactionAdd, "on_raw_reaction_add", (ctx, reaction, user) =>
      onReaction(ctx, reaction, user, true),
    ),
    on(Events.MessageReactionRemove, "on_raw_reaction_remove", (ctx, reaction, user) =>
      onReaction(ctx, reaction, user, false),
    ),
  ],
};
