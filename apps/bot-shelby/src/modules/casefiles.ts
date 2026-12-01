/**
 * Модуль casefiles: панель личных дел для руководства (cogs/casefiles.py).
 * Публичная кнопка «📁 Открыть панель дел» открывает эфемерную панель: список дел по 25 со страницами,
 * поиск «🔍 Найти» и «🔄 Обновить». Выбранное дело приходит отдельным эфемерным сообщением.
 * Пользоваться может только руководство (canModerate).
 */
import { pyStrip, sliceChars } from "@shelby/core";
import { getUser, listCaseFiles, type CaseFileRow } from "@shelby/db";
import { canModerate, getGuildMember, infoEmbed } from "@shelby/discord";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  StringSelectMenuBuilder,
  type BaseInteraction,
  type Guild,
  type GuildMember,
  type User,
  type InteractionEditReplyOptions,
  type MessageComponentInteraction,
  type ModalSubmitInteraction,
} from "discord.js";
import { reportComponentError } from "../framework/errors";
import { showModal } from "../framework/modals";
import type { BotContext, Module } from "../framework/types";
import { attachView } from "../framework/views";
import {
  displayName,
  OPEN_ID,
  optionDescription,
  PAGE_SIZE,
  pageCount,
  PREFIX,
  QUERY_MAX,
  resultsPayload,
  searchRows,
  SHOW_PREFIX,
  sortRows,
  statusEmoji,
} from "../shared/casefiles";
import { profileEmbed } from "../shared/profile";

const NOT_STAFF = "Личные дела может смотреть только руководство.";
const PANEL_TIMEOUT = 600;
const PANEL_ERROR = "Ошибка в панели дел. Подробности в логе ошибок.";

/** Ник на сервере каждого участника: по нему тоже ищем и показываем дела без ника в игре. */
function serverNames(guild: Guild | null): Map<string, string> {
  return new Map(guild ? [...guild.members.cache.values()].map((m) => [m.id, m.displayName]) : []);
}

async function isStaff(ctx: BotContext, interaction: BaseInteraction): Promise<boolean> {
  return canModerate(await getGuildMember(interaction, ctx.config.serverId), ctx.env);
}

/** Содержимое сообщения с делом: эмбед или текст, что дела нет. */
async function casePayload(
  ctx: BotContext,
  interaction: BaseInteraction,
  discordId: string,
): Promise<InteractionEditReplyOptions> {
  const row = await getUser(ctx.db, discordId);
  if (!row) return { content: "Личное дело не найдено." };
  let user: User | GuildMember | null = interaction.guild?.members.cache.get(discordId) ?? null;
  if (!user) {
    try {
      user = ctx.client.users.cache.get(discordId) ?? (await ctx.client.users.fetch(discordId));
    } catch {
      user = null;
    }
  }
  return { embeds: [await profileEmbed(ctx, row, user)] };
}

/** Дело отдельным эфемерным сообщением (ответом или followup, смотря что уже отправлено). */
async function sendCase(
  ctx: BotContext,
  interaction: MessageComponentInteraction,
  discordId: string,
): Promise<void> {
  const payload = await casePayload(ctx, interaction, discordId);
  const options = {
    content: payload.content ?? undefined,
    embeds: payload.embeds ?? [],
    flags: MessageFlags.Ephemeral,
  } as const;
  if (interaction.replied || interaction.deferred) await interaction.followUp(options);
  else await interaction.reply(options);
}

class CaseFilesPanel {
  page = 0;
  rows: CaseFileRow[];
  /** Последнее взаимодействие: через него панель закрывается по таймауту. */
  last: MessageComponentInteraction | null = null;

  constructor(
    private readonly ctx: BotContext,
    rows: CaseFileRow[],
    private names: Map<string, string>,
  ) {
    this.rows = sortRows(rows, names);
  }

  static async load(ctx: BotContext, guild: Guild | null): Promise<CaseFilesPanel> {
    return new CaseFilesPanel(ctx, await listCaseFiles(ctx.db), serverNames(guild));
  }

  build() {
    const pages = pageCount(this.rows.length);
    this.page = Math.min(this.page, pages - 1);
    const chunk = this.rows.slice(this.page * PAGE_SIZE, (this.page + 1) * PAGE_SIZE);
    const components: ActionRowBuilder<StringSelectMenuBuilder | ButtonBuilder>[] = [];
    if (chunk.length > 0) {
      const select = new StringSelectMenuBuilder()
        .setCustomId("casefiles:select")
        .setPlaceholder("Выберите участника")
        .addOptions(
          chunk.map((r) => ({
            label: sliceChars(displayName(r, this.names.get(r.discordId)), 100),
            value: r.discordId,
            description: optionDescription(r),
            emoji: statusEmoji(r.status),
          })),
        );
      components.push(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select));
    }
    components.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId("casefiles:prev")
          .setLabel("◀ Назад")
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(this.page === 0),
        new ButtonBuilder()
          .setCustomId("casefiles:page")
          .setLabel(`Стр. ${this.page + 1}/${pages}`)
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(true),
        new ButtonBuilder()
          .setCustomId("casefiles:next")
          .setLabel("Вперёд ▶")
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(this.page >= pages - 1),
      ),
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId("casefiles:find")
          .setLabel("Найти")
          .setEmoji("🔍")
          .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
          .setCustomId("casefiles:refresh")
          .setLabel("Обновить")
          .setEmoji("🔄")
          .setStyle(ButtonStyle.Secondary),
      ),
    );

    const active = this.rows.filter((r) => r.status === "active").length;
    let text =
      `Всего дел: **${this.rows.length}** (активных: ${active}).\n` +
      "Выберите участника в списке или нажмите «🔍 Найти»: ник в игре, имя, статик, Discord ID, username.\n\n" +
      "🟢 в семье · 🚪 ушёл · ⛔ забанен · ❌ отклонён";
    if (this.rows.length === 0) text = "Личных дел пока нет.";
    return { embeds: [infoEmbed("📁 ЛИЧНЫЕ ДЕЛА | Выберите участника", text)], components };
  }

  async show(interaction: MessageComponentInteraction): Promise<void> {
    this.last = interaction;
    await interaction.update(this.build());
  }

  /** Обработчики элементов панели; каждый сначала проверяет права (interaction_check). */
  handlers() {
    const guard =
      (fn: (i: MessageComponentInteraction) => Promise<void>) =>
      async (i: MessageComponentInteraction): Promise<void> => {
        if (!(await isStaff(this.ctx, i))) {
          await i.reply({ content: NOT_STAFF, flags: MessageFlags.Ephemeral });
          return;
        }
        await fn(i);
      };
    return {
      "casefiles:select": guard(async (i) => {
        // Панель пересобирается без выбранного значения, дело приходит отдельным сообщением.
        await this.show(i);
        await sendCase(this.ctx, i, (i as unknown as { values: string[] }).values[0]!);
      }),
      "casefiles:prev": guard(async (i) => {
        this.page -= 1;
        await this.show(i);
      }),
      "casefiles:next": guard(async (i) => {
        this.page += 1;
        await this.show(i);
      }),
      "casefiles:refresh": guard(async (i) => {
        this.names = serverNames(i.guild);
        this.rows = sortRows(await listCaseFiles(this.ctx.db), this.names);
        await this.show(i);
      }),
      "casefiles:find": guard((i) => openSearch(this.ctx, i)),
    };
  }

  async onTimeout(): Promise<void> {
    if (!this.last) return;
    try {
      await this.last.editReply({
        content: "Панель закрыта по таймауту. Откройте заново кнопкой «📁 Открыть панель дел».",
        embeds: [],
        components: [],
      });
    } catch {
      // сообщение уже удалено или токен истёк
    }
  }
}

async function onSearch(ctx: BotContext, interaction: ModalSubmitInteraction): Promise<void> {
  if (!(await isStaff(ctx, interaction))) {
    await interaction.reply({ content: NOT_STAFF, flags: MessageFlags.Ephemeral });
    return;
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const query = pyStrip(interaction.fields.getTextInputValue("query") ?? "");
  const names = serverNames(interaction.guild);
  const found = searchRows(await listCaseFiles(ctx.db), query, names);
  if (found.length === 0) {
    await interaction.editReply({ content: `Ничего не найдено по запросу «${sliceChars(query, 100)}».` });
  } else if (found.length === 1) {
    await interaction.editReply(await casePayload(ctx, interaction, found[0]!.discordId));
  } else {
    await interaction.editReply(resultsPayload(found, query, names));
  }
}

function openSearch(ctx: BotContext, interaction: MessageComponentInteraction): Promise<void> {
  return showModal(ctx, interaction, {
    owner: "CaseSearchModal",
    customId: "casefiles_search",
    title: "Найти личное дело",
    errorReply: "Ошибка при поиске дела.",
    fields: [
      {
        customId: "query",
        label: "Ник / имя / статик / Discord ID / username",
        maxLength: QUERY_MAX,
        required: true,
        placeholder: "Например: Atario, 12345, 123456789012345678",
      },
    ],
    onSubmit: (submitted) => onSearch(ctx, submitted),
  });
}

export const casefilesModule: Module = {
  name: "casefiles",
  components: [
    {
      kind: "button",
      run: async (ctx, interaction) => {
        const i = interaction as MessageComponentInteraction;
        const customId = i.customId ?? "";
        if (!customId.startsWith(PREFIX)) return;
        try {
          if (!(await isStaff(ctx, i))) {
            await i.reply({ content: NOT_STAFF, flags: MessageFlags.Ephemeral });
            return;
          }
          if (customId === OPEN_ID) {
            await i.deferReply({ flags: MessageFlags.Ephemeral });
            const panel = await CaseFilesPanel.load(ctx, i.guild);
            panel.last = i;
            const message = await i.editReply(panel.build());
            attachView(ctx, message, {
              owner: "CaseFilesPanel",
              timeoutSeconds: PANEL_TIMEOUT,
              errorReply: PANEL_ERROR,
              handlers: panel.handlers(),
              onTimeout: () => panel.onTimeout(),
            });
          } else if (customId.startsWith(SHOW_PREFIX) && /^\d+$/.test(customId.slice(SHOW_PREFIX.length))) {
            await sendCase(ctx, i, customId.slice(SHOW_PREFIX.length));
          }
        } catch (error) {
          await reportComponentError(ctx, i, error, `Панель дел: ${customId}`, PANEL_ERROR);
        }
      },
    },
  ],
};
