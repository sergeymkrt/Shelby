/**
 * Панель «/контракты управление» (cogs/contracts/hub.py) и настройки контрактов (cogs/contracts/panel.py):
 * всё управление в одном эфемерном сообщении. Страницы: каталог, выплаты, панели подачи, очистка, настройки.
 * Права проверяет домен при каждом действии, ошибка домена показывается текстом над панелью.
 */
import {
  addCategory,
  addOption,
  BINDING_FIELD,
  BOOL_FIELDS,
  check,
  clear,
  CLEAR_LABELS,
  ContractError,
  COUNT_LABELS,
  describeValue,
  editCategory,
  editOption,
  FLAG_ICONS,
  FLAG_LABELS,
  formatG,
  formatMoney,
  GENERAL,
  getCategory,
  getContractAccess,
  getOption,
  getSettings,
  invalid,
  localParts,
  optionPriceText,
  payout,
  payoutSummary,
  previewClear,
  pyFloat,
  pyInt,
  pyStrip,
  refreshPanels,
  removeCategory,
  removeOption,
  setContractRoleFlag,
  setContractRoles,
  setContractSettings,
  sliceChars,
  SPECS,
  spawnPanel,
  zone,
  type AccessView,
  type Actor,
  type BindingFlag,
  type Category,
  type ContractsCtx,
  type ContractSettings,
  type Option,
  type SettingName,
} from "@shelby/core";
import { baseEmbed, successEmbed, warningEmbed } from "@shelby/discord";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  ChannelType,
  CheckboxBuilder,
  CheckboxGroupBuilder,
  LabelBuilder,
  MessageFlags,
  RadioGroupBuilder,
  RoleSelectMenuBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  UserSelectMenuBuilder,
  type ChatInputCommandInteraction,
  type EmbedBuilder,
  type MessageComponentInteraction,
  type ModalSubmitInteraction,
} from "discord.js";
import { showModal } from "../../framework/modals";
import type { BotContext } from "../../framework/types";
import { attachView } from "../../framework/views";
import { labelWithEmoji, payoutFileAttachment } from "./notifier";

const HUB_TIMEOUT = 900;
const SETTINGS_TIMEOUT = 600;
const PAGES: Record<string, string> = {
  catalog: "📚 Каталог",
  payout: "💰 Выплаты",
  panels: "📌 Панели подачи",
  clear: "🗑 Очистка",
};
const CLEAR_CHOICES: Record<string, string> = {
  reports: "Все отчёты",
  user_reports: "Отчёты участника",
  categories: "Каталог вместе с отчётами",
  all: "Все данные контрактов",
};
const PRICING_LABELS: Record<string, string> = { FIXED: "Фиксированная цена", PER_UNIT: "Цена за единицу" };

/** Поля, которые правятся модалками (до 5 в модалке). */
const GROUPS: Record<string, [string, SettingName[]]> = {
  submit: [
    "Подача и рассмотрение",
    ["static_id_label", "static_id_pattern", "submit_cooldown_sec", "reject_reason_max_length"],
  ],
  file: [
    "Файл выплаты",
    [
      "payout_file_header",
      "payout_line_template",
      "payout_file_name_pattern",
      "multi_category_comment",
      "group_by",
    ],
  ],
  display: [
    "Валюта, топ и время",
    ["currency_symbol", "currency_position", "number_locale", "top_size", "timezone"],
  ],
  colors: ["Цвета отчётов", ["color_pending", "color_approved", "color_rejected"]],
  panel: ["Текст панели", ["panel_title", "panel_description"]],
};
const HINTS: Partial<Record<SettingName, string>> = {
  static_id_pattern: "пусто — без проверки, напр. \\d{4,6}",
  payout_line_template: "{staticId} {amount} {comment} {memberId} {count}",
  payout_file_name_pattern: "{dd} {MM} {yy} {yyyy} {HH} {mm} {ss}",
  payout_file_header: "пусто — без заголовка",
  timezone: "Europe/Moscow, Asia/Yekaterinburg, UTC…",
};

const NOT_YOURS = "Это не твоя панель: открой свою `/контракты управление`.";

// ---------------- разбор полей форм ----------------

function intField(
  raw: string | null,
  label: string,
  options: { minimum?: number; fallback?: number } = {},
): number {
  const text = pyStrip(raw ?? "");
  if (!text && options.fallback !== undefined) return options.fallback;
  const value = pyInt(text);
  if (value === null) throw invalid(`«${label}»: нужно целое число.`);
  const minimum = options.minimum ?? 0;
  if (value < minimum) throw invalid(`«${label}»: не меньше ${minimum}.`);
  return value;
}

function floatField(raw: string | null, label: string): number | null {
  const text = pyStrip(raw ?? "").replaceAll(",", ".");
  if (!text) return null;
  const value = pyFloat(text);
  if (value === null) throw invalid(`«${label}»: нужно число.`);
  return value;
}

/** «1-100», «5-», «-100», пусто → [минимум, максимум]. */
function boundsField(raw: string | null): [number | null, number | null] {
  const text = pyStrip(raw ?? "").replaceAll(" ", "");
  if (!text) return [null, null];
  const dash = text.indexOf("-");
  if (dash === -1) throw invalid("Количество: формат «мин-макс», например 1-100, 5- или -100.");
  return [floatField(text.slice(0, dash), "Минимум"), floatField(text.slice(dash + 1), "Максимум")];
}

const num = (value: number | null) => (value === null ? "" : formatG(value));

/** %d.%m.%Y %H:%M в поясе настроек. */
function localTime(iso: string, s: ContractSettings): string {
  const date = new Date(Date.parse(iso));
  const t = localParts(date, zone(s.timezone));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(t.day)}.${pad(t.month)}.${t.year} ${pad(t.hour)}:${pad(t.minute)}`;
}

function textValue(interaction: ModalSubmitInteraction, id: string): string | null {
  try {
    return interaction.fields.getTextInputValue(id);
  } catch {
    return null;
  }
}

/** Канал из выбора в форме или null (поле пустое или его нет). */
function selectedChannel(interaction: ModalSubmitInteraction): string | null {
  try {
    return interaction.fields.getSelectedChannels("channel")?.first()?.id ?? null;
  } catch {
    return null;
  }
}

const textRow = (input: TextInputBuilder) => new ActionRowBuilder<TextInputBuilder>().addComponents(input);
const shortInput = (id: string, label: string, maxLength: number, required = true) =>
  new TextInputBuilder()
    .setCustomId(id)
    .setLabel(label)
    .setStyle(TextInputStyle.Short)
    .setMaxLength(maxLength)
    .setRequired(required);

type Interaction = MessageComponentInteraction | ModalSubmitInteraction;
type Handler = (i: MessageComponentInteraction) => Promise<void>;
type Payload = { content: string; embeds: EmbedBuilder[]; components: ActionRowBuilder<never>[] };

/** Редактирует эфемерное сообщение панели: правка отложенного ответа или update. */
async function edit(interaction: Interaction, payload: Payload) {
  const data = { ...payload, attachments: [] };
  if (interaction.replied || interaction.deferred) await interaction.editReply(data);
  else if (interaction.isModalSubmit())
    await (interaction.isFromMessage() ? interaction.update(data) : interaction.reply(data));
  else await interaction.update(data);
}

/** Строитель компонентов с обработчиками по custom_id (как add_item + callback в disnake). */
class Items {
  rows: ActionRowBuilder<never>[] = [];
  handlers: Record<string, Handler> = {};
  private buttons = new Map<number, ButtonBuilder[]>();
  private selects = new Map<number, unknown>();
  private counter = 0;

  constructor(private readonly prefix: string) {}

  id(name?: string): string {
    return name ?? `${this.prefix}:${this.counter++}`;
  }

  button(
    label: string,
    run: Handler,
    row: number,
    style = ButtonStyle.Secondary,
    options: { disabled?: boolean; customId?: string } = {},
  ) {
    const customId = this.id(options.customId);
    this.handlers[customId] = run;
    const list = this.buttons.get(row) ?? [];
    list.push(
      new ButtonBuilder()
        .setCustomId(customId)
        .setLabel(label)
        .setStyle(style)
        .setDisabled(options.disabled ?? false),
    );
    this.buttons.set(row, list);
  }

  select(component: { setCustomId(id: string): unknown }, run: Handler, row: number, customId?: string) {
    const id = this.id(customId);
    component.setCustomId(id);
    this.handlers[id] = run;
    this.selects.set(row, component);
  }

  build(): ActionRowBuilder<never>[] {
    const rows: ActionRowBuilder<never>[] = [];
    for (let row = 0; row < 5; row++) {
      const select = this.selects.get(row);
      if (select) rows.push(new ActionRowBuilder().addComponents(select as never) as never);
      const buttons = this.buttons.get(row);
      if (buttons) rows.push(new ActionRowBuilder().addComponents(buttons) as never);
    }
    return rows;
  }
}

const values = (i: MessageComponentInteraction) => (i as unknown as { values: string[] }).values;

// ======================= Панель управления =======================

class ContractHub {
  page = "menu";
  categoryId: number | null = null;
  optionId: number | null = null;
  confirm: string | null = null;
  clearKind = "reports";
  clearMember: string | null = null;
  items = new Items("contract-hub");

  constructor(
    readonly bot: BotContext,
    readonly ctx: ContractsCtx,
    readonly actor: Actor,
    readonly origin: ChatInputCommandInteraction,
    readonly view: Controller,
  ) {}

  async rerender(interaction: Interaction, note: string | null = null) {
    let embed: EmbedBuilder;
    try {
      embed = await this.build();
    } catch (error) {
      if (!(error instanceof ContractError)) throw error;
      this.page = "menu";
      note = `⚠️ ${error.message}`;
      embed = await this.build();
    }
    await edit(interaction, { content: note ?? "", embeds: [embed], components: this.items.build() });
  }

  /** Доменное действие → перерисовка. ContractError — текстом над панелью. */
  async run<T>(
    interaction: Interaction,
    action: () => Promise<T>,
    note: string | ((result: T) => string) | null = null,
  ) {
    let text: string | null;
    try {
      const result = await action();
      text = typeof note === "function" ? note(result) : note;
    } catch (error) {
      if (!(error instanceof ContractError)) throw error;
      text = `⚠️ ${error.message}`;
    }
    this.confirm = null;
    await this.rerender(interaction, text);
  }

  /** После правки каталога панели подачи пересобираются сами. */
  async refreshPanelsNote(): Promise<string> {
    try {
      const [updated] = await refreshPanels(this.ctx, this.actor);
      return updated ? ` Панели подачи обновлены: ${updated}.` : "";
    } catch (error) {
      if (!(error instanceof ContractError)) throw error;
      return "";
    }
  }

  async build(): Promise<EmbedBuilder> {
    this.items = new Items("contract-hub");
    if (this.page !== "menu") this.items.button("◀ Меню", (i) => this.onMenu(i), 0);
    const builders: Record<string, () => Promise<EmbedBuilder>> = {
      menu: () => this.buildMenu(),
      catalog: () => this.buildCatalog(),
      payout: () => this.buildPayout(),
      panels: () => this.buildPanels(),
      clear: () => this.buildClear(),
    };
    const embed = await builders[this.page]!();
    this.view.setHandlers(this.items.handlers);
    return embed;
  }

  async buildMenu(): Promise<EmbedBuilder> {
    const store = this.ctx.store;
    const s = await getSettings(this.ctx);
    const categories = await store.listCategories();
    const payouts = await store.listPayouts(1);
    const last = payouts[0]
      ? `#${payouts[0].id}, ${localTime(payouts[0].createdAt, s)}, ${formatMoney(payouts[0].totalAmount, s)}`
      : "ещё не было";
    const embed = baseEmbed(
      "📋 Управление контрактами",
      "**📚 Каталог** — категории и опции (кнопки в панели подачи).\n" +
        "**💰 Выплаты** — провести выплату, история и файлы прошлых выплат.\n" +
        "**📌 Панели подачи** — опубликовать панель в канал, пересобрать опубликованные.\n" +
        "**🗑 Очистка** — удалить отчёты или весь каталог.\n" +
        "**⚙️ Настройки** — ответственные роли и права, каналы, тексты, формат файла.\n\n" +
        "Статистика и топ: `/контракты статистика`, `/контракты топ`.",
    );
    embed.addFields(
      { name: "Категорий", value: String(categories.length), inline: true },
      { name: "Панелей подачи", value: String((await store.listPanels()).length), inline: true },
      { name: "Последняя выплата", value: last, inline: true },
    );
    for (const [key, label] of Object.entries(PAGES)) {
      this.items.button(label, (i) => this.onPage(i, key), 0, ButtonStyle.Primary);
    }
    this.items.button("⚙️ Настройки", (i) => this.onSettings(i), 0, ButtonStyle.Primary);
    return embed;
  }

  // ---------- каталог ----------

  async buildCatalog(): Promise<EmbedBuilder> {
    await check(this.ctx, this.actor, "catalog");
    const store = this.ctx.store;
    const s = await getSettings(this.ctx);
    const categories = await store.listCategories();
    const category = categories.find((c) => c.id === this.categoryId) ?? null;
    if (category === null) this.categoryId = this.optionId = null;
    const options = category ? await store.listOptions(category.id) : [];
    const option = options.find((o) => o.id === this.optionId) ?? null;
    if (option === null) this.optionId = null;

    const lines = categories.map(
      (c) =>
        `${c.id === this.categoryId ? "▸ " : ""}\`#${c.id}\` ${labelWithEmoji(c.name, c.emoji, 80)}` +
        (c.isActive ? "" : " · скрыта") +
        (c.reportChannelId ? ` · канал <#${c.reportChannelId}>` : ""),
    );
    const embed = baseEmbed(
      "📚 Каталог контрактов",
      "Выбери категорию, затем опцию. Панели подачи обновляются сами после каждой правки.\n\n" +
        (lines.join("\n") || "Категорий пока нет: добавь первую."),
    );
    if (category !== null) {
      const optionLines = options.map(
        (o) =>
          `${o.id === this.optionId ? "▸ " : ""}\`#${o.id}\` ` +
          `${labelWithEmoji(o.name, o.emoji, 80)} — ${optionPriceText(o, s)}` +
          (o.isActive ? "" : " · скрыта"),
      );
      embed.addFields({
        name: sliceChars(`Опции «${category.name}»`, 256),
        value: sliceChars(optionLines.join("\n"), 1024) || "Опций нет.",
        inline: false,
      });
    }
    if (option !== null) {
      const details = [PRICING_LABELS[option.pricing]!, option.allowFractional ? "дробное" : "целое"];
      if (option.altUnitLabel) {
        details.push(`1 ${option.altUnitLabel} = ${formatG(option.altUnitFactor!)} ${option.unit}`);
      }
      if (option.minQuantity !== null || option.maxQuantity !== null) {
        details.push(`количество ${num(option.minQuantity)}–${num(option.maxQuantity)}`);
      }
      details.push(`позиция ${option.position}`);
      embed.addFields({
        name: sliceChars(`Опция «${option.name}»`, 256),
        value: details.join(", "),
        inline: false,
      });
    }

    this.items.button("➕ Категория", (i) => this.onCategoryModal(i, null), 0, ButtonStyle.Success);
    if (category !== null) {
      this.items.button(
        "Изменить категорию",
        async (i) => this.onCategoryModal(i, await getCategory(this.ctx, this.categoryId!)),
        0,
        ButtonStyle.Primary,
      );
      const what = option !== null ? "опцию" : "категорию";
      const label = this.confirm === "delete" ? `Точно удалить ${what}?` : `🗑 Удалить ${what}`;
      this.items.button(label, (i) => this.onDelete(i), 0, ButtonStyle.Danger);
    }
    if (categories.length > 0) {
      this.items.select(
        new StringSelectMenuBuilder().setPlaceholder("Категория").addOptions(
          categories.slice(0, 25).map((c) => ({
            label: labelWithEmoji(c.name, c.emoji, 100),
            value: String(c.id),
            ...(c.isActive ? {} : { description: "скрыта" }),
            default: c.id === this.categoryId,
          })),
        ),
        async (i) => {
          this.categoryId = Number(values(i)[0]);
          this.optionId = null;
          this.confirm = null;
          await this.rerender(i);
        },
        1,
      );
    }
    if (options.length > 0) {
      this.items.select(
        new StringSelectMenuBuilder().setPlaceholder("Опция").addOptions(
          options.slice(0, 25).map((o) => ({
            label: labelWithEmoji(o.name, o.emoji, 100),
            value: String(o.id),
            description: sliceChars(optionPriceText(o, s), 100),
            default: o.id === this.optionId,
          })),
        ),
        async (i) => {
          this.optionId = Number(values(i)[0]);
          this.confirm = null;
          await this.rerender(i);
        },
        2,
      );
    }
    if (category !== null)
      this.items.button("➕ Опция", (i) => this.onOptionModal(i, null), 3, ButtonStyle.Success);
    if (option !== null) {
      this.items.button(
        "Изменить опцию",
        async (i) => this.onOptionModal(i, await getOption(this.ctx, this.optionId!)),
        3,
        ButtonStyle.Primary,
      );
      this.items.button(
        "Эмодзи, позиция, единицы",
        async (i) => this.onOptionExtra(i, await getOption(this.ctx, this.optionId!)),
        3,
        ButtonStyle.Primary,
      );
    }
    if (categories.length > 25 || options.length > 25)
      embed.setFooter({ text: "В списках показаны первые 25 элементов" });
    return embed;
  }

  async onDelete(interaction: MessageComponentInteraction) {
    if (this.confirm !== "delete") {
      this.confirm = "delete";
      await this.rerender(
        interaction,
        "Нажми ещё раз, чтобы удалить. Удалить можно только то, по чему нет отчётов.",
      );
      return;
    }
    await interaction.deferUpdate();
    let note: string;
    try {
      if (this.optionId !== null) {
        await removeOption(this.ctx, this.actor, this.optionId);
        this.optionId = null;
        note = "🗑 Опция удалена.";
      } else {
        await removeCategory(this.ctx, this.actor, this.categoryId!);
        this.categoryId = null;
        note = "🗑 Категория удалена.";
      }
      note += await this.refreshPanelsNote();
    } catch (error) {
      if (!(error instanceof ContractError)) throw error;
      note = `⚠️ ${error.message}`;
    }
    this.confirm = null;
    await this.rerender(interaction, note);
  }

  /** CategoryModal: название, эмодзи, позиция, свой канал отчётов, видимость. */
  async onCategoryModal(interaction: MessageComponentInteraction, category: Category | null) {
    const channel = category ? category.reportChannelId : null;
    const channelSelect = new ChannelSelectMenuBuilder()
      .setCustomId("channel")
      .setChannelTypes(ChannelType.GuildText)
      .setMinValues(0)
      .setRequired(false);
    if (channel) channelSelect.setDefaultChannels(channel);
    const name = shortInput("name", "Название", 100);
    if (category) name.setValue(category.name);
    const emojiInput = shortInput("emoji", "Эмодзи (необязательно)", 64, false);
    if (category?.emoji) emojiInput.setValue(category.emoji);
    const positionInput = shortInput("position", "Позиция в панели (меньше — левее)", 4, false).setValue(
      category ? String(category.position) : "0",
    );
    const components: (ActionRowBuilder<TextInputBuilder> | LabelBuilder)[] = [
      textRow(name),
      textRow(emojiInput),
      textRow(positionInput),
      new LabelBuilder()
        .setLabel("Свой канал отчётов")
        .setDescription("Пусто — общий канал отчётов из настроек")
        .setChannelSelectMenuComponent(channelSelect),
    ];
    if (category !== null) {
      components.push(
        new LabelBuilder()
          .setLabel("Показывать в панели подачи")
          .setCheckboxComponent(
            new CheckboxBuilder().setCustomId("active").setDefault(Boolean(category.isActive)),
          ),
      );
    }
    await showModal(this.bot, interaction, {
      owner: "CategoryModal",
      title: category === null ? "Новая категория" : `Категория #${category.id}`,
      fields: [],
      components,
      onSubmit: async (submitted) => {
        let position: number;
        try {
          position = intField(textValue(submitted, "position"), "Позиция", { fallback: 0 });
        } catch (error) {
          if (!(error instanceof ContractError)) throw error;
          await submitted.reply({ content: error.message, flags: MessageFlags.Ephemeral });
          return;
        }
        const channelId = selectedChannel(submitted);
        const emoji = pyStrip(textValue(submitted, "emoji") ?? "") || null;
        await submitted.deferUpdate();
        let note: string;
        try {
          if (category === null) {
            this.categoryId = await addCategory(this.ctx, this.actor, textValue(submitted, "name") ?? "", {
              emoji,
              position,
              reportChannelId: channelId,
            });
            this.optionId = null;
            note = "✅ Категория добавлена. Теперь добавь в неё опции.";
          } else {
            let active = false;
            try {
              active = submitted.fields.getCheckbox("active");
            } catch {
              active = false;
            }
            await editCategory(this.ctx, this.actor, category.id, {
              name: textValue(submitted, "name") ?? "",
              emoji,
              position,
              isActive: active,
              reportChannelId: channelId,
            });
            note = "✅ Категория изменена.";
          }
          note += await this.refreshPanelsNote();
        } catch (error) {
          if (!(error instanceof ContractError)) throw error;
          note = `⚠️ ${error.message}`;
        }
        await this.rerender(submitted, note);
      },
    });
  }

  /** OptionModal: название, цена, тип цены, единица, флаги. Остальное — в OptionExtraModal. */
  async onOptionModal(interaction: MessageComponentInteraction, option: Option | null) {
    const pricing = option ? option.pricing : "FIXED";
    const flags = new CheckboxGroupBuilder().setCustomId("flags").setMinValues(0).setRequired(false);
    flags.addOptions({
      label: "Дробное количество",
      value: "fractional",
      description: "Можно сдать, например, 1.5",
      default: option ? Boolean(option.allowFractional) : false,
    });
    if (option !== null)
      flags.addOptions({ label: "Показывать в панели", value: "active", default: Boolean(option.isActive) });
    const name = shortInput("name", "Название", 100);
    if (option) name.setValue(option.name);
    const price = shortInput("price", "Цена (за опцию или за единицу)", 12);
    if (option) price.setValue(String(option.price));
    const unit = shortInput("unit", "Единица (для цены за единицу)", 20, false).setPlaceholder("шт, кг, ч…");
    if (option?.unit) unit.setValue(option.unit);
    await showModal(this.bot, interaction, {
      owner: "OptionModal",
      title: option === null ? "Новая опция" : `Опция #${option.id}`,
      fields: [],
      components: [
        textRow(name),
        textRow(price),
        new LabelBuilder().setLabel("Тип цены").setRadioGroupComponent(
          new RadioGroupBuilder().setCustomId("pricing").addOptions(
            Object.entries(PRICING_LABELS).map(([key, label]) => ({
              label,
              value: key,
              default: key === pricing,
            })),
          ),
        ),
        textRow(unit),
        new LabelBuilder().setLabel("Параметры").setCheckboxGroupComponent(flags),
      ],
      onSubmit: async (submitted) => {
        let chosen: Set<string>;
        try {
          chosen = new Set(submitted.fields.getCheckboxGroup("flags"));
        } catch {
          chosen = new Set();
        }
        let priceValue: number;
        try {
          priceValue = intField(textValue(submitted, "price"), "Цена");
        } catch (error) {
          if (!(error instanceof ContractError)) throw error;
          await submitted.reply({ content: error.message, flags: MessageFlags.Ephemeral });
          return;
        }
        let pricingValue: string;
        try {
          pricingValue = submitted.fields.getRadioGroup("pricing") || "FIXED";
        } catch {
          pricingValue = "FIXED";
        }
        const unitValue = pyStrip(textValue(submitted, "unit") ?? "") || null;
        await submitted.deferUpdate();
        let note: string;
        try {
          if (option === null) {
            this.optionId = await addOption(this.ctx, this.actor, this.categoryId!, {
              name: textValue(submitted, "name") ?? "",
              price: priceValue,
              pricing: pricingValue,
              unit: unitValue,
              allow_fractional: chosen.has("fractional"),
              alt_unit_label: null,
              alt_unit_factor: null,
              min_quantity: null,
              max_quantity: null,
            });
            note = "✅ Опция добавлена.";
          } else {
            await editOption(this.ctx, this.actor, option.id, {
              name: textValue(submitted, "name") ?? "",
              price: priceValue,
              pricing: pricingValue,
              ...(unitValue !== null ? { unit: unitValue } : {}),
              allow_fractional: chosen.has("fractional"),
              is_active: chosen.has("active"),
            });
            note = "✅ Опция изменена.";
          }
          note += await this.refreshPanelsNote();
        } catch (error) {
          if (!(error instanceof ContractError)) throw error;
          note = `⚠️ ${error.message}`;
        }
        await this.rerender(submitted, note);
      },
    });
  }

  async onOptionExtra(interaction: MessageComponentInteraction, option: Option) {
    let bounds = "";
    if (option.minQuantity !== null || option.maxQuantity !== null) {
      bounds = `${num(option.minQuantity)}-${num(option.maxQuantity)}`;
    }
    const field = (id: string, label: string, maxLength: number, value: string, placeholder?: string) => {
      const input = shortInput(id, label, maxLength, false);
      if (placeholder) input.setPlaceholder(placeholder);
      if (value) input.setValue(value);
      return textRow(input);
    };
    await showModal(this.bot, interaction, {
      owner: "OptionExtraModal",
      title: `Опция #${option.id}: дополнительно`,
      fields: [],
      components: [
        field("emoji", "Эмодзи (пусто — без эмодзи)", 64, option.emoji || ""),
        field("position", "Позиция в списке (меньше — выше)", 4, String(option.position)),
        field(
          "alt_label",
          "Вторая единица (для цены за единицу)",
          20,
          option.altUnitLabel || "",
          "например: г",
        ),
        field(
          "alt_factor",
          "Сколько основных единиц в одной второй",
          20,
          num(option.altUnitFactor),
          "например: 0.001",
        ),
        field("bounds", "Количество: мин-макс", 40, bounds, "1-100, 5- или -100; пусто — без ограничений"),
      ],
      onSubmit: async (submitted) => {
        let position: number;
        let factor: number | null;
        let lo: number | null;
        let hi: number | null;
        try {
          position = intField(textValue(submitted, "position"), "Позиция", { fallback: 0 });
          factor = floatField(textValue(submitted, "alt_factor"), "Множитель");
          [lo, hi] = boundsField(textValue(submitted, "bounds"));
        } catch (error) {
          if (!(error instanceof ContractError)) throw error;
          await submitted.reply({ content: error.message, flags: MessageFlags.Ephemeral });
          return;
        }
        const altLabel = pyStrip(textValue(submitted, "alt_label") ?? "") || null;
        await submitted.deferUpdate();
        let note: string;
        try {
          await editOption(this.ctx, this.actor, option.id, {
            emoji: pyStrip(textValue(submitted, "emoji") ?? "") || null,
            position,
            alt_unit_label: altLabel,
            alt_unit_factor: altLabel ? factor : null,
            min_quantity: lo,
            max_quantity: hi,
          });
          note = "✅ Опция изменена." + (await this.refreshPanelsNote());
        } catch (error) {
          if (!(error instanceof ContractError)) throw error;
          note = `⚠️ ${error.message}`;
        }
        await this.rerender(submitted, note);
      },
    });
  }

  // ---------- выплаты ----------

  async buildPayout(): Promise<EmbedBuilder> {
    const s = await check(this.ctx, this.actor, "payout");
    const payouts = await this.ctx.store.listPayouts(15);
    const lines = payouts.map(
      (p) =>
        `\`#${p.id}\` ${localTime(p.createdAt, s)} — ` +
        `${formatMoney(p.totalAmount, s)}, получателей ${p.recipientCount}, ` +
        `✅ ${p.approvedCount} / ❌ ${p.rejectedCount}, <@${p.actorId}>`,
    );
    const embed = baseEmbed(
      "💰 Выплаты",
      "«Провести выплату»: все одобренные отчёты сворачиваются в файл выплаты, отчёты закрываются. " +
        "Файл придёт сюда же (виден только тебе) и копией в лог контрактов.\n\n" +
        "**История**\n" +
        (lines.join("\n") || "Выплат ещё не было."),
    );
    const label = this.confirm === "payout" ? "Точно провести выплату?" : "💰 Провести выплату";
    this.items.button(label, (i) => this.onPayout(i), 0, ButtonStyle.Success);
    const withFile = payouts.filter((p) => p.fileName);
    if (withFile.length > 0) {
      this.items.select(
        new StringSelectMenuBuilder().setPlaceholder("Скачать файл прошлой выплаты").addOptions(
          withFile.slice(0, 25).map((p) => ({
            label: sliceChars(`#${p.id} — ${formatMoney(p.totalAmount, s)}`, 100),
            value: String(p.id),
            description: localTime(p.createdAt, s),
          })),
        ),
        (i) => this.onPayoutFile(i),
        1,
      );
    }
    return embed;
  }

  async onPayout(interaction: MessageComponentInteraction) {
    if (this.confirm !== "payout") {
      this.confirm = "payout";
      await this.rerender(interaction, "Нажми ещё раз, чтобы провести выплату.");
      return;
    }
    this.confirm = null;
    await interaction.deferUpdate();
    let result;
    try {
      result = await payout(this.ctx, this.actor);
    } catch (error) {
      if (!(error instanceof ContractError)) throw error;
      await this.rerender(interaction, `⚠️ ${error.message}`);
      return;
    }
    if (result === null) {
      await this.rerender(interaction, "📭 Нет контрактов для обработки.");
      return;
    }
    const s = await getSettings(this.ctx);
    const embed = successEmbed(`💰 Выплата #${result.payout.id}`, payoutSummary(result, s));
    await interaction.followUp({
      embeds: [embed],
      flags: MessageFlags.Ephemeral,
      ...(result.file.content
        ? { files: [payoutFileAttachment(result.file.name!, result.file.content)] }
        : {}),
    });
    await this.rerender(interaction, `✅ Выплата #${result.payout.id} проведена, файл — сообщением ниже.`);
  }

  async onPayoutFile(interaction: MessageComponentInteraction) {
    await check(this.ctx, this.actor, "payout");
    const row = await this.ctx.store.getPayout(Number(values(interaction)[0]));
    if (row === null || !row.fileContent) {
      await interaction.reply({ content: "У этой выплаты нет файла.", flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.reply({
      content: `Файл выплаты #${row.id}`,
      files: [payoutFileAttachment(row.fileName!, row.fileContent)],
      flags: MessageFlags.Ephemeral,
    });
  }

  // ---------- панели подачи ----------

  async buildPanels(): Promise<EmbedBuilder> {
    await check(this.ctx, this.actor, "catalog");
    const panels = await this.ctx.store.listPanels();
    const lines = panels.map(
      (p) => `https://discord.com/channels/${this.origin.guildId}/${p.channelId}/${p.messageId}`,
    );
    const embed = baseEmbed(
      "📌 Панели подачи",
      "Панель — сообщение с кнопками категорий, через которое участники сдают отчёты. Выбери канал " +
        "в списке, чтобы опубликовать её там. После правки каталога панели обновляются сами; кнопка ниже " +
        "нужна, если что-то разошлось.\n\n" +
        (sliceChars(lines.join("\n"), 3500) || "Панелей пока нет."),
    );
    this.items.select(
      new ChannelSelectMenuBuilder()
        .setPlaceholder("Опубликовать панель подачи в канал")
        .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.PublicThread),
      async (i) => {
        await i.deferUpdate();
        const channelId = values(i)[0]!;
        await this.run(
          i,
          () => spawnPanel(this.ctx, this.actor, channelId),
          `✅ Панель опубликована в <#${channelId}>.`,
        );
      },
      1,
    );
    this.items.button(
      "🔄 Пересобрать все панели",
      async (i) => {
        await i.deferUpdate();
        await this.run(
          i,
          () => refreshPanels(this.ctx, this.actor),
          ([updated, removed]) =>
            `🔄 Обновлено панелей: ${updated}.` + (removed ? ` Убрано пропавших: ${removed}.` : ""),
        );
      },
      0,
      ButtonStyle.Primary,
    );
    return embed;
  }

  // ---------- очистка ----------

  async buildClear(): Promise<EmbedBuilder> {
    await check(this.ctx, this.actor, "settings");
    const embed = warningEmbed(
      "🗑 Очистка данных контрактов",
      "Выбери, что удалить" +
        (this.clearKind === "user_reports" ? ", и участника" : "") +
        ". " +
        "Первое нажатие «Удалить» покажет, сколько записей пропадёт, второе — удалит. Отменить это нельзя. " +
        "Настройки и общие ответственные роли не затрагиваются.",
    );
    embed.addFields({
      name: "Что удалить",
      value: CLEAR_LABELS[this.clearKind as keyof typeof CLEAR_LABELS],
      inline: false,
    });
    this.items.select(
      new StringSelectMenuBuilder().setPlaceholder("Что удалить").addOptions(
        Object.entries(CLEAR_CHOICES).map(([key, label]) => ({
          label,
          value: key,
          default: key === this.clearKind,
        })),
      ),
      async (i) => {
        this.clearKind = values(i)[0]!;
        this.confirm = null;
        await this.rerender(i);
      },
      1,
    );
    if (this.clearKind === "user_reports") {
      this.items.select(
        new UserSelectMenuBuilder().setPlaceholder("Участник"),
        async (i) => {
          this.clearMember = values(i)[0]!;
          this.confirm = null;
          await this.rerender(i);
        },
        2,
      );
      embed.addFields({
        name: "Участник",
        value: this.clearMember ? `<@${this.clearMember}>` : "не выбран",
        inline: false,
      });
    }
    this.items.button(
      this.confirm === "clear" ? "Точно удалить?" : "Удалить",
      (i) => this.onClear(i),
      0,
      ButtonStyle.Danger,
    );
    return embed;
  }

  async onClear(interaction: MessageComponentInteraction) {
    const member = this.clearKind === "user_reports" ? this.clearMember : null;
    const describe = (counts: Record<string, number>) =>
      Object.entries(counts)
        .map(([k, v]) => `${COUNT_LABELS[k] ?? k}: ${v}`)
        .join(", ");
    if (this.confirm !== "clear") {
      let counts: Record<string, number>;
      try {
        counts = await previewClear(this.ctx, this.actor, this.clearKind, member);
      } catch (error) {
        if (!(error instanceof ContractError)) throw error;
        await this.rerender(interaction, `⚠️ ${error.message}`);
        return;
      }
      this.confirm = "clear";
      await this.rerender(
        interaction,
        `Будет удалено — ${describe(counts)}. Нажми «Точно удалить?», чтобы подтвердить.`,
      );
      return;
    }
    await interaction.deferUpdate();
    await this.run(
      interaction,
      () => clear(this.ctx, this.actor, this.clearKind, member),
      (counts) => `🗑 Удалено — ${describe(counts)}.`,
    );
  }

  // ---------- навигация ----------

  async onPage(interaction: MessageComponentInteraction, page: string) {
    this.page = page;
    this.confirm = null;
    await this.rerender(interaction);
  }

  async onMenu(interaction: MessageComponentInteraction) {
    this.page = "menu";
    this.confirm = null;
    await this.rerender(interaction);
  }

  async onSettings(interaction: MessageComponentInteraction) {
    const panel = new ContractSettingsPanel(this.bot, this.ctx, this.actor, this.origin, this.view);
    let embed: EmbedBuilder;
    try {
      embed = await panel.build();
    } catch (error) {
      if (!(error instanceof ContractError)) throw error;
      this.view.setHandlers(this.items.handlers);
      await this.rerender(interaction, `⚠️ ${error.message}`);
      return;
    }
    this.view.restart(
      SETTINGS_TIMEOUT,
      "ContractSettingsPanel",
      "Ошибка в панели настроек контрактов. Подробности в логе ошибок.",
    );
    this.view.setHandlers(panel.items.handlers);
    await interaction.update({ content: "", embeds: [embed], components: panel.items.build() });
  }
}

// ======================= Настройки =======================

function fieldValue(name: SettingName, value: unknown): string {
  if (value === null || value === undefined) return "";
  if (SPECS[name].kind === "color") return `#${Number(value).toString(16).toUpperCase().padStart(6, "0")}`;
  return String(value);
}

class ContractSettingsPanel {
  page = "roles";
  scope = GENERAL;
  pickedRole: string | null = null;
  items = new Items("contract-cfg-item");

  constructor(
    readonly bot: BotContext,
    readonly ctx: ContractsCtx,
    readonly actor: Actor,
    readonly origin: ChatInputCommandInteraction,
    readonly view: Controller,
  ) {}

  private roleName(roleId: string): string {
    const role = this.origin.guild?.roles.cache.get(roleId);
    return role ? role.name : `Роль ${roleId}`;
  }

  async rerender(interaction: Interaction, note: string | null = null) {
    let embed: EmbedBuilder | null;
    try {
      embed = await this.build();
    } catch (error) {
      if (!(error instanceof ContractError)) throw error;
      this.view.stop();
      embed = null;
      note = error.message;
    }
    await edit(interaction, {
      content: note ?? "",
      embeds: embed ? [embed] : [],
      components: embed ? this.items.build() : [],
    });
  }

  /** Выполнить доменное действие и перерисовать панель (ошибка домена — текстом над панелью). */
  async run(interaction: Interaction, action: () => Promise<unknown>, note: string | null = null) {
    try {
      await action();
    } catch (error) {
      if (!(error instanceof ContractError)) throw error;
      note = `⚠️ ${error.message}`;
    }
    await this.rerender(interaction, note);
  }

  async build(): Promise<EmbedBuilder> {
    this.items = new Items("contract-cfg-item");
    const access = await getContractAccess(this.ctx, this.actor, this.scope);
    const embed = baseEmbed("⚙️ Настройки контрактов", "");
    if (this.page === "roles") await this.buildRoles(embed, access);
    else this.buildGeneral(embed, access.settings);
    this.items.button("◀ Управление", (i) => this.onBack(i), 4, ButtonStyle.Secondary, {
      customId: "contract-cfg:back",
    });
    if (access.warnings.length > 0) {
      embed.addFields({
        name: "Предупреждения",
        value: sliceChars(access.warnings.map((w) => `⚠️ ${w}`).join("\n"), 1024),
        inline: false,
      });
    }
    this.view.setHandlers(this.items.handlers);
    return embed;
  }

  private async buildRoles(embed: EmbedBuilder, initial: AccessView): Promise<void> {
    let access = initial;
    const s = access.settings;
    const categories = await this.ctx.store.listCategories();
    let scopeName = "общие";
    if (this.scope !== GENERAL) {
      const match = categories.find((c) => c.id === this.scope);
      if (!match) {
        this.scope = GENERAL;
        access = await getContractAccess(this.ctx, this.actor);
      } else {
        scopeName = `категория «${match.name}»`;
      }
    }

    const roleIds = access.bindings.map((b) => b.roleId);
    let lines = access.bindings.map(
      (b) =>
        `<@&${b.roleId}>   ` +
        (Object.keys(FLAG_ICONS) as BindingFlag[])
          .filter((f) => b[BINDING_FIELD[f]])
          .map((f) => FLAG_ICONS[f])
          .join(" "),
    );
    if (this.scope !== GENERAL && lines.length === 0)
      lines = ["нет — для этой категории действуют общие роли"];
    embed.setDescription(
      sliceChars(
        `**👥 Ответственные роли (${scopeName})**\n` +
          (lines.join("\n") || "не заданы") +
          "\n\n" +
          `📢 Канал отчётов: ${s.report_channel_id ? `<#${s.report_channel_id}>` : "не задан"}\n\n` +
          "Новая роль получает 🔔 тег, ✅ рассмотрение и 💰 выплату. " +
          "Отдельные права роли — в списке «Тонкая настройка».",
        4096,
      ),
    );

    if (categories.length > 0) {
      this.items.select(
        new StringSelectMenuBuilder().setPlaceholder("Область ролей").addOptions([
          { label: "Общие роли", value: "0", default: this.scope === GENERAL },
          ...categories.slice(0, 24).map((c) => ({
            label: sliceChars(`Категория: ${c.name}`, 100),
            value: String(c.id),
            default: this.scope === c.id,
          })),
        ]),
        async (i) => {
          this.scope = Number(values(i)[0]);
          this.pickedRole = null;
          await this.rerender(i);
        },
        0,
        "contract-cfg:scope",
      );
    }

    const roleSelect = new RoleSelectMenuBuilder()
      .setPlaceholder("Ответственные роли")
      .setMinValues(0)
      .setMaxValues(25);
    if (roleIds.length > 0) roleSelect.setDefaultRoles(roleIds);
    this.items.select(
      roleSelect,
      async (i) => {
        const chosen = values(i);
        const guild = i.guild;
        const bad = chosen.filter((r) => {
          const role = guild?.roles.cache.get(r);
          return role !== undefined && (role.id === guild!.id || role.managed);
        });
        if (bad.length > 0) {
          await this.rerender(i, "⚠️ @everyone и роли интеграций выбрать нельзя.");
          return;
        }
        await this.run(i, () => setContractRoles(this.ctx, this.actor, chosen, this.scope));
      },
      1,
      "contract-cfg:roles",
    );

    if (this.pickedRole !== null && !roleIds.includes(this.pickedRole)) this.pickedRole = null;
    if (roleIds.length > 0) {
      this.items.select(
        new StringSelectMenuBuilder().setPlaceholder("Тонкая настройка роли").addOptions(
          roleIds.map((r) => ({
            label: sliceChars(this.roleName(r), 100),
            value: r,
            default: r === this.pickedRole,
          })),
        ),
        async (i) => {
          this.pickedRole = values(i)[0]!;
          await this.rerender(i);
        },
        2,
        "contract-cfg:pick-role",
      );
    }
    if (this.pickedRole !== null) {
      const binding = access.bindings.find((b) => b.roleId === this.pickedRole)!;
      for (const [flag, label] of Object.entries(FLAG_LABELS) as [BindingFlag, string][]) {
        const on = Boolean(binding[BINDING_FIELD[flag]]);
        const role = this.pickedRole;
        this.items.button(
          label,
          (i) => this.run(i, () => setContractRoleFlag(this.ctx, this.actor, role, flag, !on, this.scope)),
          3,
          on ? ButtonStyle.Success : ButtonStyle.Secondary,
          { customId: `contract-cfg:toggle:${role}:${flag}` },
        );
      }
    }
    this.items.button("Каналы и общее ▶", (i) => this.onPage(i), 4, ButtonStyle.Primary, {
      customId: "contract-cfg:page",
    });
  }

  private buildGeneral(embed: EmbedBuilder, s: ContractSettings): void {
    const lines = BOOL_FIELDS.map((name) => `${s[name] ? "✅" : "❌"} ${SPECS[name].label}`);
    embed.addFields({ name: "Переключатели", value: lines.join("\n"), inline: false });
    for (const [title, names] of Object.values(GROUPS)) {
      const value = names
        .map((n) => sliceChars(`${SPECS[n].label}: \`${describeValue(n, s[n])}\``, 200))
        .join("\n");
      embed.addFields({ name: title, value: sliceChars(value, 1024), inline: false });
    }

    const channelSelect = new ChannelSelectMenuBuilder()
      .setPlaceholder("Канал отчётов")
      .setChannelTypes(ChannelType.GuildText)
      .setMinValues(0)
      .setMaxValues(1);
    if (s.report_channel_id) channelSelect.setDefaultChannels(s.report_channel_id);
    this.items.select(
      channelSelect,
      async (i) => {
        const value = values(i)[0] ?? null;
        await this.run(i, () => setContractSettings(this.ctx, this.actor, { report_channel_id: value }));
      },
      0,
      "contract-cfg:report_channel_id",
    );
    this.items.select(
      new StringSelectMenuBuilder()
        .setPlaceholder("Переключатели (отмечено — включено)")
        .setMinValues(0)
        .setMaxValues(BOOL_FIELDS.length)
        .addOptions(
          BOOL_FIELDS.map((n) => ({
            label: sliceChars(SPECS[n].label, 100),
            value: n,
            default: Boolean(s[n]),
          })),
        ),
      async (i) => {
        const chosen = new Set(values(i));
        const patch = Object.fromEntries(BOOL_FIELDS.map((name) => [name, chosen.has(name)]));
        await this.run(i, () => setContractSettings(this.ctx, this.actor, patch));
      },
      1,
      "contract-cfg:bools",
    );
    this.items.select(
      new StringSelectMenuBuilder()
        .setPlaceholder("Прочие настройки…")
        .addOptions(Object.entries(GROUPS).map(([key, [title]]) => ({ label: title, value: key }))),
      (i) => this.onGroup(i),
      2,
      "contract-cfg:group",
    );
    this.items.button("◀ Роли", (i) => this.onPage(i), 4, ButtonStyle.Primary, {
      customId: "contract-cfg:page",
    });
  }

  async onBack(interaction: MessageComponentInteraction) {
    this.view.restart(HUB_TIMEOUT, "ContractHub", "Ошибка в панели контрактов. Подробности в логе ошибок.");
    const hub = new ContractHub(this.bot, this.ctx, this.actor, this.origin, this.view);
    await hub.rerender(interaction);
  }

  async onPage(interaction: MessageComponentInteraction) {
    this.page = this.page === "roles" ? "general" : "roles";
    await this.rerender(interaction);
  }

  /** SettingsModal: поля группы текстом. */
  async onGroup(interaction: MessageComponentInteraction) {
    const s = await getSettings(this.ctx);
    const [title, names] = GROUPS[values(interaction)[0]!]!;
    const components = names.map((name) => {
      const spec = SPECS[name];
      const placeholder = HINTS[name] || (spec.choices ? spec.choices.join(" / ") : null);
      const input = new TextInputBuilder()
        .setCustomId(name)
        .setLabel(sliceChars(spec.label, 45))
        .setRequired(false)
        .setMaxLength(name === "panel_description" ? 2000 : 200)
        .setStyle(name === "panel_description" ? TextInputStyle.Paragraph : TextInputStyle.Short);
      const value = fieldValue(name, s[name]);
      if (value) input.setValue(value);
      if (placeholder) input.setPlaceholder(sliceChars(placeholder, 100));
      return textRow(input);
    });
    await showModal(this.bot, interaction, {
      owner: "SettingsModal",
      title: sliceChars(title, 45),
      fields: [],
      components,
      onSubmit: async (submitted) => {
        const patch = Object.fromEntries(names.map((name) => [name, textValue(submitted, name) ?? ""]));
        await this.run(submitted, () => setContractSettings(this.ctx, this.actor, patch));
      },
    });
  }
}

// ======================= Подключение к сообщению =======================

/** Одно эфемерное сообщение: обработчики меняются при каждой перерисовке, таймаут — по текущей панели. */
class Controller {
  private handlers: Record<string, Handler> = {};
  private collector: { stop(): void } | null = null;
  private message: Parameters<typeof attachView>[1] | null = null;

  constructor(
    private readonly bot: BotContext,
    private readonly origin: ChatInputCommandInteraction,
    private readonly actorId: string,
  ) {}

  setHandlers(handlers: Record<string, Handler>) {
    this.handlers = handlers;
  }

  attach(message: Parameters<typeof attachView>[1], timeout: number, owner: string, errorReply: string) {
    this.message = message;
    const dispatch = new Proxy(
      {},
      {
        get: (_target, customId: string) => {
          const handler = this.handlers[customId];
          if (!handler) return undefined;
          return async (i: MessageComponentInteraction) => {
            if (i.user.id !== this.actorId) {
              await i.reply({ content: NOT_YOURS, flags: MessageFlags.Ephemeral });
              return;
            }
            await handler(i);
          };
        },
      },
    ) as Record<string, Handler>;
    this.collector = attachView(this.bot, message, {
      owner,
      timeoutSeconds: timeout,
      errorReply,
      handlers: dispatch,
      onTimeout: async () => {
        try {
          await this.origin.editReply({ content: "Панель закрыта по таймауту.", embeds: [], components: [] });
        } catch {
          // сообщение уже удалено или токен истёк
        }
      },
    });
  }

  restart(timeout: number, owner: string, errorReply: string) {
    this.collector?.stop();
    if (this.message) this.attach(this.message, timeout, owner, errorReply);
  }

  stop() {
    this.collector?.stop();
  }
}

export async function openHub(
  bot: BotContext,
  ctx: ContractsCtx,
  actor: Actor,
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  const view = new Controller(bot, interaction, actor.id);
  const hub = new ContractHub(bot, ctx, actor, interaction, view);
  const embed = await hub.build();
  await interaction.reply({ embeds: [embed], components: hub.items.build(), flags: MessageFlags.Ephemeral });
  view.attach(
    await interaction.fetchReply(),
    HUB_TIMEOUT,
    "ContractHub",
    "Ошибка в панели контрактов. Подробности в логе ошибок.",
  );
}
