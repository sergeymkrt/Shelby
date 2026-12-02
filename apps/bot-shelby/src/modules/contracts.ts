/**
 * Модуль contracts: отчёты о выполненной работе, рассмотрение и выплаты (cogs/contracts).
 *
 * Участник жмёт категорию в панели → выбирает опцию → заполняет форму (статик, количество, скриншот файлом
 * или ссылкой). Отчёт уходит в канал отчётов с тегом ответственных ролей и кнопками ✅ / ❌. Ответственный
 * проводит выплату в `/контракты управление`: одобренные отчёты сворачиваются в файл выплат и закрываются.
 *
 * Логика и проверки прав — в @shelby/core (contracts/service.ts), сообщения в Discord — shared/contracts/notifier.ts,
 * панель управления — shared/contracts/hub.ts. Кнопки панелей и отчётов имеют custom_id с id внутри
 * (`contract-approve:<id>` и т. п.) и обрабатываются слушателями, поэтому работают после перезапуска.
 */
import {
  approve,
  canReviewReport,
  ContractError,
  ContractsCtx,
  formatMoney,
  getNotifyPrefs,
  getSettings,
  getSubmitOption,
  isStaff,
  memberStats,
  NOTIFY_DELIVERY,
  NOTIFY_EVENTS,
  optionPriceText,
  parseDigits,
  periodBounds,
  reject,
  resetNotifyPrefs,
  setNotifyPrefs,
  sliceChars,
  submitReport,
  top,
  zone,
  type Actor,
  type NotifyPrefs,
} from "@shelby/core";
import { createContractsStore } from "@shelby/db";
import { getGuildMember, infoEmbed, isOwner } from "@shelby/discord";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  DiscordAPIError,
  FileUploadBuilder,
  LabelBuilder,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  type Attachment,
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
  type EmbedBuilder,
  type MessageComponentInteraction,
  type ModalSubmitInteraction,
} from "discord.js";
import { opt } from "../framework/commands";
import { reply, type RepliableInteraction } from "../framework/reply";
import type { BotContext, Module } from "../framework/types";
import { attachView } from "../framework/views";
import { openHub } from "../shared/contracts/hub";
import {
  DiscordNotifier,
  labelWithEmoji,
  NOTIFY_BUTTON_ID,
  PREFIX_APPROVE,
  PREFIX_CATEGORY,
  PREFIX_IMAGE,
  PREFIX_OPTION,
  PREFIX_REJECT,
  PREFIX_SUBMIT,
} from "../shared/contracts/notifier";

const PERIOD_CHOICES: Record<string, string> = {
  "За сутки": "day",
  "За неделю": "week",
  "За 30 дней": "month",
  "За всё время": "all",
};
const MEDALS = ["🥇", "🥈", "🥉"];
const PREFS_TIMEOUT = 300;

/** Время последнего нажатия кнопки категории (защита от двойных нажатий). */
const clicks = new Map<string, number>();

// ---------------- общие помощники ----------------

export function contractsCtx(ctx: BotContext): ContractsCtx {
  return new ContractsCtx(createContractsStore(ctx.db), ctx.logger, new DiscordNotifier(ctx), "discord");
}

export async function actorOf(ctx: BotContext, interaction: RepliableInteraction): Promise<Actor> {
  const member = await getGuildMember(interaction, ctx.config.serverId);
  if (member === null) {
    return { id: interaction.user.id, roleIds: new Set(), isOwner: isOwner(interaction.user, ctx.env) };
  }
  const perms = member.permissions;
  return {
    id: member.id,
    roleIds: new Set(member.roles.cache.keys()),
    isOwner: member.guild.ownerId === member.id || isOwner(member, ctx.env),
    canManageGuild: perms.has(PermissionFlagsBits.ManageGuild),
    isAdmin: perms.has(PermissionFlagsBits.Administrator),
  };
}

/** Эфемерный ответ: первый ответ или правка отложенного (send в cogs/contracts). */
const send = (interaction: RepliableInteraction, content: string | null, extra = {}) =>
  reply(interaction, content ?? "", extra);

const defer = (interaction: MessageComponentInteraction | ModalSubmitInteraction) =>
  interaction.deferReply({ flags: MessageFlags.Ephemeral });

function textValue(interaction: ModalSubmitInteraction, id: string): string | null {
  try {
    return interaction.fields.getTextInputValue(id);
  } catch {
    return null; // поля нет в форме: text_values.get(id) → None
  }
}

async function autocompleteCategory(ctx: BotContext, interaction: AutocompleteInteraction): Promise<void> {
  const text = String(interaction.options.getFocused()).toLowerCase();
  const rows = await createContractsStore(ctx.db).listCategories();
  const result = new Map<string, number>();
  for (const c of rows) {
    if (c.name.toLowerCase().includes(text))
      result.set(sliceChars(`${c.name}${c.isActive ? "" : " (скрыта)"}`, 100), c.id);
  }
  await interaction.respond([...result.entries()].slice(0, 25).map(([name, value]) => ({ name, value })));
}

const periodOption = () =>
  opt.string("период", "Период", {
    choices: Object.entries(PERIOD_CHOICES).map(([name, value]) => ({ name, value })),
  });
const dateFromOption = () => opt.string("с", "С даты (ДД.ММ.ГГГГ)", { max_length: 10 });
const dateToOption = () => opt.string("по", "По дату включительно (ДД.ММ.ГГГГ)", { max_length: 10 });
const categoryOption = () => opt.integer("категория", "Категория", { autocomplete: true });

// ================= команды =================

async function statsCommand(ctx: BotContext, interaction: ChatInputCommandInteraction): Promise<void> {
  const c = contractsCtx(ctx);
  const user = interaction.options.getUser("участник");
  const member = user ? (interaction.options.getMember("участник") as { displayName: string } | null) : null;
  const target = user ?? interaction.user;
  const displayName =
    (member ?? (user ? null : (interaction.member as { displayName?: string } | null)))?.displayName ??
    target.displayName;
  const s = await getSettings(c);
  const [since, until] = periodBounds(
    interaction.options.getString("период"),
    interaction.options.getString("с"),
    interaction.options.getString("по"),
    zone(s.timezone),
  );
  const [total, count, rows] = await memberStats(c, await actorOf(ctx, interaction), target.id, {
    since,
    until,
    categoryId: interaction.options.getInteger("категория"),
  });
  const embed = infoEmbed(sliceChars(`📊 Контракты: ${displayName}`, 256));
  const lines = rows.map((r) => `${r.categoryName} → ${r.optionName}: ${formatMoney(r.total, s)} (${r.cnt})`);
  embed.addFields(
    { name: "💵 Заработано", value: formatMoney(total, s), inline: true },
    { name: "📋 Отчётов", value: String(count), inline: true },
    { name: "Что сдавал", value: sliceChars(lines.join("\n"), 1024) || "—", inline: false },
  );
  await send(interaction, null, { embeds: [embed] });
}

async function topCommand(ctx: BotContext, interaction: ChatInputCommandInteraction): Promise<void> {
  const c = contractsCtx(ctx);
  const s = await getSettings(c);
  const [since, until] = periodBounds(
    interaction.options.getString("период"),
    interaction.options.getString("с"),
    interaction.options.getString("по"),
    zone(s.timezone),
  );
  const rows = await top(c, await actorOf(ctx, interaction), {
    since,
    until,
    categoryId: interaction.options.getInteger("категория"),
  });
  const lines = rows.map(
    (r, i) =>
      `${i < 3 ? MEDALS[i] : `\`${i + 1}.\``} <@${r.memberId}> — ${formatMoney(r.total, s)} (${r.cnt})`,
  );
  await send(interaction, null, {
    embeds: [infoEmbed("🏆 Топ по контрактам", sliceChars(lines.join("\n"), 4096) || "Пока пусто.")],
  });
}

async function manageCommand(ctx: BotContext, interaction: ChatInputCommandInteraction): Promise<void> {
  const c = contractsCtx(ctx);
  const actor = await actorOf(ctx, interaction);
  if (!(await isStaff(c, actor))) {
    await send(interaction, "Управлять контрактами могут только ответственные роли и администраторы.");
    return;
  }
  await openHub(ctx, c, actor, interaction);
}

// ================= кнопки, меню и формы =================

/** Как BaseView.on_error для слушателей: ContractError — текстом, прочее — в лог ошибок. */
async function guard(ctx: BotContext, interaction: RepliableInteraction, run: () => Promise<unknown>) {
  try {
    await run();
  } catch (error) {
    if (error instanceof ContractError) {
      await send(interaction, error.message);
      return;
    }
    const customId = "customId" in interaction ? interaction.customId : null;
    await ctx.logger.logException("view_error", error, {
      user: interaction.user,
      message: `Контракты: ${customId ?? "None"}`,
    });
    try {
      await send(interaction, "Ошибка при обработке. Подробности в логе ошибок.");
    } catch (err) {
      if (!(err instanceof DiscordAPIError)) throw err;
    }
  }
}

// ---------- личные уведомления ----------

function prefsEmbed(prefs: NotifyPrefs): EmbedBuilder {
  const events =
    Object.entries(NOTIFY_EVENTS)
      .filter(([key]) => prefs.events.has(key))
      .map(([, label]) => label.toLowerCase())
      .join(", ") || "ни о чём";
  const embed = infoEmbed(
    "🔔 Уведомления по контрактам",
    "Выбери, как бот сообщает тебе о твоих отчётах и о чём именно. Изменения сохраняются сразу.\n\n" +
      "**Тегом в канале отчётов** — бот отвечает на сообщение отчёта и упоминает тебя. " +
      "**В личные сообщения** — если ЛС закрыты, уведомление не дойдёт.",
  );
  embed.addFields(
    { name: "Как присылать", value: NOTIFY_DELIVERY[prefs.delivery]!, inline: true },
    { name: "О чём", value: events, inline: true },
  );
  if (prefs.isDefault) embed.setFooter({ text: "Сейчас действуют настройки сервера" });
  return embed;
}

function prefsComponents(prefs: NotifyPrefs) {
  return [
    new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId("contract-prefs:delivery")
        .setPlaceholder("Как присылать")
        .addOptions(
          Object.entries(NOTIFY_DELIVERY).map(([key, label]) => ({
            label,
            value: key,
            default: key === prefs.delivery,
          })),
        ),
    ),
    new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId("contract-prefs:events")
        .setPlaceholder("О чём присылать (можно ничего)")
        .setMinValues(0)
        .setMaxValues(Object.keys(NOTIFY_EVENTS).length)
        .setDisabled(prefs.delivery === "OFF")
        .addOptions(
          Object.entries(NOTIFY_EVENTS).map(([key, label]) => ({
            label,
            value: key,
            default: prefs.events.has(key),
          })),
        ),
    ),
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId("contract-prefs:reset")
        .setLabel("Как на сервере")
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(prefs.isDefault),
    ),
  ];
}

/** Кнопка «🔔 Уведомления» (NotifyPrefsView): эфемерное сообщение только для нажавшего. */
async function onNotifyClick(ctx: BotContext, interaction: MessageComponentInteraction): Promise<void> {
  const c = contractsCtx(ctx);
  const memberId = interaction.user.id;
  const prefs = await getNotifyPrefs(c, memberId);
  await interaction.reply({
    embeds: [prefsEmbed(prefs)],
    components: prefsComponents(prefs) as never,
    flags: MessageFlags.Ephemeral,
  });
  const message = await interaction.fetchReply();
  const show = async (
    i: MessageComponentInteraction,
    run: () => Promise<NotifyPrefs>,
    okNote = "✅ Сохранено.",
  ) => {
    if (i.user.id !== memberId) return; // interaction_check: чужие нажатия без ответа
    let prefsNow: NotifyPrefs;
    let note = okNote;
    try {
      prefsNow = await run();
    } catch (error) {
      if (!(error instanceof ContractError)) throw error;
      prefsNow = await getNotifyPrefs(c, memberId);
      note = `⚠️ ${error.message}`;
    }
    await i.update({
      content: note,
      embeds: [prefsEmbed(prefsNow)],
      components: prefsComponents(prefsNow) as never,
    });
  };
  const values = (i: MessageComponentInteraction) => (i as unknown as { values: string[] }).values;
  attachView(ctx, message, {
    owner: "NotifyPrefsView",
    timeoutSeconds: PREFS_TIMEOUT,
    errorReply: "Ошибка в настройках уведомлений. Подробности в логе ошибок.",
    handlers: {
      "contract-prefs:delivery": (i) =>
        show(i, () => setNotifyPrefs(c, memberId, { delivery: values(i)[0] })),
      "contract-prefs:events": (i) => show(i, () => setNotifyPrefs(c, memberId, { events: values(i) })),
      "contract-prefs:reset": (i) =>
        show(i, () => resetNotifyPrefs(c, memberId), "✅ Снова действуют настройки сервера."),
    },
  });
}

// ---------- подача ----------

async function onCategoryClick(
  ctx: BotContext,
  interaction: MessageComponentInteraction,
  categoryId: number,
) {
  const c = contractsCtx(ctx);
  const s = await getSettings(c);
  const now = performance.now() / 1000;
  if (now - (clicks.get(interaction.user.id) ?? -Infinity) < s.submit_cooldown_sec) {
    await send(interaction, "Не так быстро, подожди пару секунд.");
    return;
  }
  clicks.set(interaction.user.id, now);

  const category = await c.store.getCategory(categoryId);
  if (category === null || !category.isActive) {
    await send(interaction, "Эта категория больше недоступна.");
    return;
  }
  const options = await c.store.listOptions(categoryId, true);
  if (options.length === 0) {
    await send(interaction, "В этой категории пока нет опций.");
    return;
  }
  const select = new StringSelectMenuBuilder()
    .setCustomId(`${PREFIX_OPTION}${categoryId}`)
    .setPlaceholder("Выберите опцию")
    .addOptions(
      options.slice(0, 25).map((o) => ({
        label: labelWithEmoji(o.name, o.emoji, 100),
        value: String(o.id),
        description: sliceChars(optionPriceText(o, s), 100),
      })),
    );
  await send(interaction, `**${labelWithEmoji(category.name, category.emoji, 200)}** — выберите опцию:`, {
    components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select)],
  });
}

const textRow = (input: TextInputBuilder) => new ActionRowBuilder<TextInputBuilder>().addComponents(input);

async function onOptionPick(ctx: BotContext, interaction: MessageComponentInteraction, optionId: number) {
  const c = contractsCtx(ctx);
  const s = await getSettings(c);
  const [option, category] = await getSubmitOption(c, optionId);
  const modal = new ModalBuilder()
    .setCustomId(`${PREFIX_SUBMIT}${optionId}`)
    .setTitle(sliceChars(`${category.name} → ${option.name}`, 45));
  modal.addComponents(
    textRow(
      new TextInputBuilder()
        .setCustomId("static")
        .setLabel(sliceChars(s.static_id_label, 45))
        .setStyle(TextInputStyle.Short)
        .setMaxLength(64)
        .setRequired(true),
    ),
  );
  if (option.pricing === "PER_UNIT") {
    const alt = option.altUnitLabel;
    modal.addComponents(
      textRow(
        new TextInputBuilder()
          .setCustomId("quantity")
          .setLabel(sliceChars(`Количество (${option.unit})`, 45))
          .setStyle(TextInputStyle.Short)
          .setMaxLength(20)
          .setRequired(!alt),
      ),
    );
    if (alt) {
      modal.addComponents(
        textRow(
          new TextInputBuilder()
            .setCustomId("alt_quantity")
            .setLabel(sliceChars(`Или в «${alt}» (важнее первого поля)`, 45))
            .setStyle(TextInputStyle.Short)
            .setMaxLength(20)
            .setRequired(false),
        ),
      );
    }
  }
  if (s.screenshot_required || s.allow_screenshot_link) {
    modal.addLabelComponents(
      new LabelBuilder()
        .setLabel("Скриншот")
        .setDescription("Картинка-доказательство" + (s.allow_screenshot_link ? " (или ссылка ниже)" : ""))
        .setFileUploadComponent(
          new FileUploadBuilder()
            .setCustomId("screenshot")
            .setRequired(s.screenshot_required && !s.allow_screenshot_link)
            .setMaxValues(1),
        ),
    );
  }
  if (s.allow_screenshot_link) {
    modal.addComponents(
      textRow(
        new TextInputBuilder()
          .setCustomId("link")
          .setLabel("Ссылка на скриншот (необязательно)")
          .setStyle(TextInputStyle.Short)
          .setMaxLength(500)
          .setRequired(false),
      ),
    );
  }
  await interaction.showModal(modal);
}

function uploadedImage(interaction: ModalSubmitInteraction): Attachment | null {
  try {
    return interaction.fields.getUploadedFiles("screenshot")?.first() ?? null;
  } catch {
    return null; // поля скриншота нет в форме
  }
}

async function onSubmit(ctx: BotContext, interaction: ModalSubmitInteraction, optionId: number) {
  const image = uploadedImage(interaction);
  if (image !== null && !(image.contentType ?? "").startsWith("image/")) {
    await send(interaction, "Скриншот должен быть картинкой (png, jpg, webp…).");
    return;
  }
  await defer(interaction);
  const c = contractsCtx(ctx);
  const s = await getSettings(c);
  const report = await submitReport(c, await actorOf(ctx, interaction), optionId, {
    staticRaw: textValue(interaction, "static") ?? "",
    quantityRaw: textValue(interaction, "quantity"),
    altQuantityRaw: textValue(interaction, "alt_quantity"),
    linkRaw: textValue(interaction, "link"),
    image,
  });
  await send(
    interaction,
    `✅ Отчёт #${report.id} отправлен на проверку: ${report.categoryName} → ${report.optionName}, ` +
      `${formatMoney(report.totalAmount, s)}.`,
  );
}

// ---------- рассмотрение ----------

async function onApproveClick(ctx: BotContext, interaction: MessageComponentInteraction, reportId: number) {
  await defer(interaction);
  const report = await approve(contractsCtx(ctx), await actorOf(ctx, interaction), reportId);
  await send(interaction, `✅ Отчёт #${report.id} одобрен.`);
}

/** Свежая подписанная ссылка на скриншот из бакета: ссылка в самом сообщении живёт до 7 дней. */
async function onImageClick(ctx: BotContext, interaction: MessageComponentInteraction, reportId: number) {
  const report = await createContractsStore(ctx.db).getReport(reportId);
  if (report === null) {
    await send(interaction, "Отчёт не найден.");
    return;
  }
  const url = await new DiscordNotifier(ctx).imageUrl(report);
  if (url === null) {
    await send(interaction, "Скриншот недоступен: бакет не подключён или файла нет.");
    return;
  }
  const embed = infoEmbed(`📸 Скриншот отчёта #${reportId}`, `[Открыть в полном размере](${url})`);
  embed.setImage(url);
  await send(interaction, null, { embeds: [embed] });
}

async function onRejectClick(ctx: BotContext, interaction: MessageComponentInteraction, reportId: number) {
  const c = contractsCtx(ctx);
  await canReviewReport(c, await actorOf(ctx, interaction), reportId); // права до показа модалки
  const s = await getSettings(c);
  await interaction.showModal(
    new ModalBuilder()
      .setCustomId(`${PREFIX_REJECT}${reportId}`)
      .setTitle(sliceChars(`Отклонить отчёт #${reportId}`, 45))
      .addComponents(
        textRow(
          new TextInputBuilder()
            .setCustomId("reason")
            .setLabel("Причина" + (s.require_reject_reason ? "" : " (необязательно)"))
            .setStyle(TextInputStyle.Paragraph)
            .setRequired(s.require_reject_reason)
            .setMaxLength(s.reject_reason_max_length),
        ),
      ),
  );
}

async function onRejectSubmit(ctx: BotContext, interaction: ModalSubmitInteraction, reportId: number) {
  await defer(interaction);
  const report = await reject(
    contractsCtx(ctx),
    await actorOf(ctx, interaction),
    reportId,
    textValue(interaction, "reason"),
  );
  await send(interaction, `❌ Отчёт #${report.id} отклонён.`);
}

/** id после префикса (isdigit() в Python) или null. */
function idAfter(customId: string, prefix: string): number | null {
  return customId.startsWith(prefix) ? parseDigits(customId.slice(prefix.length)) : null;
}

type Handler<T> = (ctx: BotContext, interaction: T, id: number) => Promise<void>;

const BUTTONS: [string, Handler<MessageComponentInteraction>][] = [
  [PREFIX_CATEGORY, onCategoryClick],
  [PREFIX_APPROVE, onApproveClick],
  [PREFIX_REJECT, onRejectClick],
  [PREFIX_IMAGE, onImageClick],
];
const MODALS: [string, Handler<ModalSubmitInteraction>][] = [
  [PREFIX_SUBMIT, onSubmit],
  [PREFIX_REJECT, onRejectSubmit],
];

export const contractsModule: Module = {
  name: "contracts",
  commands: [
    {
      name: "контракты",
      description: "Контракты: отчёты, выплаты, настройки",
      subcommands: [
        {
          name: "управление",
          description: "Панель: каталог, выплаты, панели подачи, очистка и настройки",
          run: manageCommand,
        },
        {
          name: "статистика",
          description: "Статистика по одобренным отчётам",
          options: [
            opt.user("участник", "По умолчанию — ты"),
            periodOption(),
            dateFromOption(),
            dateToOption(),
            categoryOption(),
          ],
          autocomplete: { категория: autocompleteCategory },
          run: statsCommand,
        },
        {
          name: "топ",
          description: "Топ участников по одобренным отчётам",
          options: [periodOption(), dateFromOption(), dateToOption(), categoryOption()],
          autocomplete: { категория: autocompleteCategory },
          run: topCommand,
        },
      ],
      onError: async (_ctx, interaction, error) => {
        if (!(error instanceof ContractError)) return false;
        try {
          await send(interaction, error.message);
        } catch (err) {
          if (!(err instanceof DiscordAPIError)) throw err;
        }
        return true;
      },
    },
  ],
  components: [
    {
      kind: "button",
      run: async (ctx, raw) => {
        const interaction = raw as MessageComponentInteraction;
        const customId = interaction.customId ?? "";
        if (customId === NOTIFY_BUTTON_ID)
          return guard(ctx, interaction, () => onNotifyClick(ctx, interaction));
        for (const [prefix, handler] of BUTTONS) {
          const id = idAfter(customId, prefix);
          if (id !== null) return guard(ctx, interaction, () => handler(ctx, interaction, id));
        }
      },
    },
    {
      kind: "select",
      run: async (ctx, raw) => {
        const interaction = raw as MessageComponentInteraction;
        const values = (interaction as unknown as { values?: string[] }).values ?? [];
        if ((interaction.customId ?? "").startsWith(PREFIX_OPTION) && values.length > 0) {
          await guard(ctx, interaction, () => onOptionPick(ctx, interaction, Number(values[0])));
        }
      },
    },
    {
      kind: "modal",
      run: async (ctx, raw) => {
        const interaction = raw as ModalSubmitInteraction;
        const customId = interaction.customId ?? "";
        for (const [prefix, handler] of MODALS) {
          const id = idAfter(customId, prefix);
          if (id !== null) return guard(ctx, interaction, () => handler(ctx, interaction, id));
        }
      },
    },
  ],
};
