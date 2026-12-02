/**
 * Discord-сторона контрактов: сообщения отчётов, панели, ЛС (cogs/contracts/notifier.py).
 *
 * Реализует порт ContractsNotifier. Сбои по отдельным сообщениям (удалено, нет прав) не роняют доменную
 * операцию: статус в базе важнее, чем сообщение в канале.
 *
 * Скриншоты: если подключён бакет, файл загружается туда, а в эмбед идёт подписанная ссылка. Она живёт
 * до 7 дней, поэтому обновляется при каждой правке сообщения (рассмотрение, выплата), а кнопка
 * «📸 Скриншот» всегда выдаёт свежую. Без бакета или при сбое загрузки файл прикладывается к сообщению.
 */
import { randomUUID } from "node:crypto";
import {
  ContractError,
  FOOTER_TEXT,
  formatMoney,
  formatQuantity,
  sliceChars,
  type Category,
  type ContractSettings,
  type ContractsNotifier,
  type Report,
} from "@shelby/core";
import { baseEmbed, isForbidden } from "@shelby/discord";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  DiscordAPIError,
  EmbedBuilder,
  type Attachment,
  type Message,
} from "discord.js";
import type { BotContext } from "../../framework/types";

export const PREFIX_CATEGORY = "contract-category:";
export const PREFIX_OPTION = "contract-option:";
export const PREFIX_SUBMIT = "contract-submit:";
export const PREFIX_APPROVE = "contract-approve:";
export const PREFIX_REJECT = "contract-reject:";
export const PREFIX_IMAGE = "contract-image:";
/** Кнопка «🔔 Уведомления» в панели подачи (без id). */
export const NOTIFY_BUTTON_ID = "contract-notify";
const STATUS_FIELD = "Статус";
const IMAGE_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
};

/** Эмодзи от человека — только в текст подписи: невалидная строка в поле emoji роняет всё сообщение. */
export function labelWithEmoji(name: string, emoji: string | null, limit = 80): string {
  return sliceChars(emoji ? `${emoji} ${name}` : name, limit);
}

/** imageUrl — что показать картинкой: attachment://имя или подписанная ссылка из бакета. */
export function reportEmbed(report: Report, s: ContractSettings, imageUrl: string | null): EmbedBuilder {
  const embed = baseEmbed(sliceChars(`📋 Отчёт: ${report.categoryName}`, 256), "", s.color_pending);
  embed.addFields(
    { name: "👤 Исполнитель", value: `<@${report.memberId}>`, inline: true },
    { name: "📦 Опция", value: sliceChars(report.optionName, 1024), inline: true },
    { name: "🆔 Статик", value: sliceChars(report.staticId, 1024), inline: true },
  );
  if (report.unit) {
    embed.addFields({
      name: "📊 Количество",
      value: formatQuantity(report.quantity, report.unit, s),
      inline: true,
    });
  }
  embed.addFields({ name: "💵 Сумма", value: formatMoney(report.totalAmount, s), inline: true });
  if (imageUrl) embed.setImage(imageUrl);
  else if (report.imageUrl)
    embed.addFields({ name: "📸 Скриншот", value: `[Открыть](${report.imageUrl})`, inline: true });
  embed.addFields({ name: STATUS_FIELD, value: "⏳ Ожидает проверки", inline: false }); // всегда последнее поле
  embed.setFooter({ text: `${FOOTER_TEXT} · отчёт #${report.id}` });
  return embed;
}

export function imageButton(reportId: number): ButtonBuilder {
  return new ButtonBuilder()
    .setLabel("Скриншот")
    .setEmoji("📸")
    .setStyle(ButtonStyle.Secondary)
    .setCustomId(`${PREFIX_IMAGE}${reportId}`);
}

/** ✅ / ❌ — пока отчёт ждёт проверки; 📸 — всегда, если скриншот в бакете (ссылка в эмбеде устаревает). */
export function reportButtons(reportId: number, pending: boolean, hasStoredImage: boolean): ButtonBuilder[] {
  const buttons: ButtonBuilder[] = [];
  if (pending) {
    buttons.push(
      new ButtonBuilder()
        .setLabel("Одобрить")
        .setEmoji("✅")
        .setStyle(ButtonStyle.Success)
        .setCustomId(`${PREFIX_APPROVE}${reportId}`),
      new ButtonBuilder()
        .setLabel("Отклонить")
        .setEmoji("❌")
        .setStyle(ButtonStyle.Danger)
        .setCustomId(`${PREFIX_REJECT}${reportId}`),
    );
  }
  if (hasStoredImage) buttons.push(imageButton(reportId));
  return buttons;
}

const row = (buttons: ButtonBuilder[]) =>
  buttons.length > 0 ? [new ActionRowBuilder<ButtonBuilder>().addComponents(buttons)] : [];

function pluralOptions(n: number): string {
  let word: string;
  if (n % 10 === 1 && n % 100 !== 11) word = "опция";
  else if (n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14)) word = "опции";
  else word = "опций";
  return `${n} ${word}`;
}

/** Короткая инструкция «как отправить отчёт» — по настройкам скриншота. */
export function panelSteps(s: ContractSettings): string {
  let shot: string | null;
  if (s.screenshot_required && !s.allow_screenshot_link)
    shot = "приложите скриншот-доказательство (обязательно)";
  else if (s.screenshot_required) shot = "приложите скриншот или вставьте ссылку на него (обязательно)";
  else if (s.allow_screenshot_link) shot = "по желанию приложите скриншот или ссылку на него";
  else shot = null;
  const steps = [
    "Нажмите кнопку категории ниже",
    "Выберите опцию в списке: цена указана под названием",
    `Заполните форму: ${s.static_id_label.toLowerCase()} и количество, если оно нужно`,
  ];
  if (shot) steps.push(shot[0]!.toUpperCase() + shot.slice(1));
  steps.push("Отправьте форму: отчёт уйдёт на проверку руководству, о решении бот сообщит");
  return steps.map((step, i) => `\`${i + 1}.\` ${step}`).join("\n");
}

export function panelCategoriesText(categories: Category[]): string {
  const lines = categories
    .slice(0, 24)
    .map((c) =>
      c.optionsCount !== undefined
        ? `${c.emoji || "▫️"} **${c.name}** · ${pluralOptions(Number(c.optionsCount || 0))}`
        : `${c.emoji || "▫️"} **${c.name}**`,
    );
  const text = lines.join("\n");
  return Array.from(text).length <= 1024 ? text : `${sliceChars(text, 1020)}\n…`;
}

/** Панель подачи: описание из настроек, инструкция, список категорий. Кнопки — категории и «🔔 Уведомления». */
export function panelMessage(s: ContractSettings, categories: Category[], iconUrl: string | null = null) {
  const embed = baseEmbed(sliceChars(s.panel_title, 256), s.panel_description.trim(), s.color_pending);
  embed.addFields(
    { name: "📝 Как отправить отчёт", value: panelSteps(s), inline: false },
    {
      name: `📂 Категории · ${Math.min(categories.length, 24)}`,
      value: panelCategoriesText(categories) || "—",
      inline: false,
    },
    {
      name: "🔔 Уведомления",
      value: "Кнопка «Уведомления» — выбрать, о чём и куда бот сообщает: отправка отчёта, одобрение, отказ.",
      inline: false,
    },
  );
  if (iconUrl) embed.setThumbnail(iconUrl);
  const buttons = categories
    .slice(0, 24)
    .map((c) =>
      new ButtonBuilder()
        .setLabel(labelWithEmoji(c.name, c.emoji))
        .setStyle(ButtonStyle.Primary)
        .setCustomId(`${PREFIX_CATEGORY}${c.id}`),
    );
  const rows: ButtonBuilder[][] = [];
  for (let i = 0; i < buttons.length; i += 5) rows.push(buttons.slice(i, i + 5));
  const settingsButton = new ButtonBuilder()
    .setLabel("Уведомления")
    .setEmoji("🔔")
    .setStyle(ButtonStyle.Secondary)
    .setCustomId(NOTIFY_BUTTON_ID);
  if (rows.length > 0 && rows.at(-1)!.length < 5) rows.at(-1)!.push(settingsButton);
  else rows.push([settingsButton]);
  return { embed, components: rows.map((r) => new ActionRowBuilder<ButtonBuilder>().addComponents(r)) };
}

/**
 * Меняет последнее поле эмбеда (статус), добавляет поля. Остальные поля и картинка сохраняются;
 * freshImageUrl — новая подписанная ссылка на скриншот из бакета.
 */
function patchStatus(
  message: Message,
  status: string,
  color: number | null,
  extra: [string, string][] = [],
  freshImageUrl: string | null = null,
): EmbedBuilder | null {
  const original = message.embeds[0];
  if (!original) return null;
  const embed = EmbedBuilder.from(original);
  const fields = embed.data.fields ?? [];
  if (fields.length > 0 && fields.at(-1)!.name === STATUS_FIELD) {
    embed.spliceFields(fields.length - 1, 1, { name: STATUS_FIELD, value: status, inline: false });
  } else {
    embed.addFields({ name: STATUS_FIELD, value: status, inline: false });
  }
  for (const [name, value] of extra) embed.addFields({ name, value: sliceChars(value, 1024), inline: false });
  if (color !== null) embed.setColor(color);
  const attachment = message.attachments.first();
  if (freshImageUrl) embed.setImage(freshImageUrl);
  else if (attachment && original.image?.url) {
    // Картинка — вложение сообщения: ссылаемся на него, чтобы оно не пропало при правке.
    embed.setImage(`attachment://${attachment.name}`);
  }
  return embed;
}

export function imageExtension(filename: string): string {
  const ext = filename.includes(".") ? filename.slice(filename.lastIndexOf(".") + 1).toLowerCase() : "";
  return /^[a-z0-9]{1,5}$/.test(ext) ? ext : "png";
}

/** Байты вложения формы. Ошибка загрузки — понятный текст пользователю. */
async function readAttachment(image: Attachment): Promise<Buffer> {
  try {
    const response = await fetch(image.url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return Buffer.from(await response.arrayBuffer());
  } catch {
    throw new ContractError(
      "INVALID_INPUT",
      "Не удалось загрузить скриншот. Попробуй отправить отчёт ещё раз.",
    );
  }
}

export function payoutFileAttachment(name: string, content: string) {
  return { attachment: Buffer.from(content, "utf8"), name };
}

const noMentions = { parse: [] as never[] };

export class DiscordNotifier implements ContractsNotifier {
  constructor(private readonly ctx: BotContext) {}

  /** Свежая подписанная ссылка на скриншот из бакета или null. */
  async imageUrl(report: Pick<Report, "id" | "imageKey">): Promise<string | null> {
    if (!report.imageKey || this.ctx.storage === null) return null;
    try {
      return await this.ctx.storage.url(report.imageKey);
    } catch (error) {
      console.error(`Не удалось подписать ссылку на скриншот отчёта #${report.id}`, error);
      return null;
    }
  }

  /** Загружает скриншот в бакет: [ключ, подписанная ссылка] или null, если бакета нет или он недоступен. */
  private async storeScreenshot(
    image: Attachment,
    data: Buffer,
    reportId: number,
  ): Promise<[string, string] | null> {
    const storage = this.ctx.storage;
    if (storage === null) return null;
    const ext = imageExtension(image.name);
    const key = `contracts/${reportId}/${randomUUID().replaceAll("-", "")}.${ext}`;
    try {
      await storage.upload(key, data, image.contentType || IMAGE_TYPES[ext] || "image/png");
      return [key, await storage.url(key)];
    } catch (error) {
      // Сбой бакета не роняет отчёт: картинка уйдёт вложением в Discord.
      await this.ctx.logger.logException("contract_storage_error", error, {
        message: `Скриншот отчёта #${reportId} не загружен в бакет`,
      });
      return null;
    }
  }

  private async discardScreenshot(key: string): Promise<void> {
    try {
      await this.ctx.storage!.delete(key);
    } catch {
      console.warn(`Не удалось удалить из бакета ${key}`);
    }
  }

  private async channel(channelId: string) {
    const cached = this.ctx.client.channels.cache.get(channelId);
    if (cached) return cached;
    try {
      return await this.ctx.client.channels.fetch(channelId);
    } catch (error) {
      if (!(error instanceof DiscordAPIError)) throw error;
      return null;
    }
  }

  private async message(channelId: string | null, messageId: string | null): Promise<Message | null> {
    if (!channelId || !messageId) return null;
    const channel = await this.channel(channelId);
    if (!channel || !("messages" in channel)) return null;
    try {
      return await channel.messages.fetch(messageId);
    } catch (error) {
      if (!(error instanceof DiscordAPIError)) throw error;
      return null;
    }
  }

  // ---------- отчёты ----------

  async postReport(report: Report, mentionRoleIds: string[], s: ContractSettings, image: unknown) {
    const channel = await this.channel(report.channelId!);
    if (!channel || !("send" in channel)) {
      throw new ContractError(
        "INVALID_INPUT",
        "Канал отчётов не найден или недоступен боту. Сообщи руководству.",
      );
    }
    let imageKey: string | null = null;
    let file: { attachment: Buffer; name: string } | null = null;
    let shown: string | null = null;
    if (image) {
      const attachment = image as Attachment;
      const data = await readAttachment(attachment);
      const stored = await this.storeScreenshot(attachment, data, report.id);
      if (stored) {
        [imageKey, shown] = stored;
      } else {
        file = { attachment: data, name: `screenshot_${report.id}.${imageExtension(attachment.name)}` };
        shown = `attachment://${file.name}`;
      }
    }
    const content = mentionRoleIds.map((r) => `<@&${r}>`).join(" ");
    let message: Message;
    try {
      message = await channel.send({
        ...(content ? { content } : {}),
        embeds: [reportEmbed(report, s, shown)],
        components: row(reportButtons(report.id, true, imageKey !== null)),
        ...(file ? { files: [file] } : {}),
        // Явно разрешаем пинг именно этих ролей: иначе роль без «Разрешить всем упоминать» не пингуется.
        allowedMentions: { parse: [], users: [], roles: mentionRoleIds },
      });
    } catch (error) {
      if (!(error instanceof DiscordAPIError)) throw error;
      if (imageKey) await this.discardScreenshot(imageKey); // отчёт не создан — файл в бакете не нужен
      if (isForbidden(error)) {
        throw new ContractError(
          "INVALID_INPUT",
          "У бота нет прав писать в канал отчётов (нужны отправка, ссылки и файлы).",
        );
      }
      throw error;
    }
    const imageUrl = message.attachments.first()?.url ?? report.imageUrl;
    return [message.channelId, message.id, imageUrl, imageKey] as [
      string,
      string,
      string | null,
      string | null,
    ];
  }

  async markReviewed(report: Report, s: ContractSettings): Promise<void> {
    const message = await this.message(report.channelId, report.messageId);
    if (message === null) return;
    const fresh = await this.imageUrl(report);
    const embed =
      report.status === "APPROVED"
        ? patchStatus(message, `✅ Одобрено: <@${report.reviewedBy}>`, s.color_approved, [], fresh)
        : patchStatus(
            message,
            `❌ Отклонено: <@${report.reviewedBy}>`,
            s.color_rejected,
            report.rejectReason ? [["📝 Причина", report.rejectReason]] : [],
            fresh,
          );
    try {
      await message.edit({
        embeds: embed ? [embed] : [],
        components: row(reportButtons(report.id, false, Boolean(report.imageKey))),
        allowedMentions: noMentions,
      });
    } catch (error) {
      if (!(error instanceof DiscordAPIError)) throw error;
    }
  }

  async closeReports(reports: Report[], remove: boolean): Promise<void> {
    for (const report of reports) {
      const message = await this.message(report.channelId, report.messageId);
      if (message === null) continue;
      try {
        if (remove) {
          await message.delete();
        } else {
          const status = message.embeds[0]?.fields.at(-1)?.value ?? "";
          const embed = patchStatus(
            message,
            `${status}\n💰 Выплачено`.trim(),
            null,
            [],
            await this.imageUrl(report),
          );
          await message.edit({
            embeds: embed ? [embed] : [],
            components: row(reportButtons(report.id, false, Boolean(report.imageKey))),
            allowedMentions: noMentions,
          });
        }
      } catch (error) {
        if (!(error instanceof DiscordAPIError)) throw error;
      }
    }
  }

  async dm(
    memberId: string,
    kind: string,
    report: Report,
    s: ContractSettings,
    delivery = "DM",
  ): Promise<void> {
    const amount = formatMoney(report.totalAmount, s);
    const what = `**${report.categoryName} → ${report.optionName}** (${amount})`;
    let embed: EmbedBuilder;
    if (kind === "submitted") {
      embed = baseEmbed(
        "📋 Отчёт отправлен",
        `Отчёт #${report.id} ${what} отправлен на проверку.`,
        s.color_pending,
      );
    } else if (kind === "approved") {
      embed = baseEmbed("✅ Отчёт одобрен", `Отчёт #${report.id} ${what} одобрен.`, s.color_approved);
    } else {
      let text = `Отчёт #${report.id} ${what} отклонён.`;
      if (report.rejectReason) text += `\n\n📝 Причина: ${report.rejectReason}`;
      embed = baseEmbed("❌ Отчёт отклонён", text, s.color_rejected);
    }
    if (delivery === "CHANNEL") {
      const message = await this.message(report.channelId, report.messageId);
      if (message !== null) {
        try {
          await message.reply({
            content: `<@${memberId}>`,
            embeds: [embed],
            allowedMentions: { users: [memberId], repliedUser: false },
          });
          return;
        } catch (error) {
          if (!(error instanceof DiscordAPIError)) throw error; // не вышло ответить в канале: пробуем ЛС
        }
      }
    }
    try {
      const user = this.ctx.client.users.cache.get(memberId) ?? (await this.ctx.client.users.fetch(memberId));
      await user.send({ embeds: [embed] });
    } catch (error) {
      if (!(error instanceof DiscordAPIError)) throw error; // ЛС закрыты: автор видит эфемерный ответ
    }
  }

  // ---------- панели ----------

  async postPanel(channelId: string, s: ContractSettings, categories: Category[]): Promise<string> {
    const channel = await this.channel(channelId);
    if (!channel || !("send" in channel))
      throw new ContractError("INVALID_INPUT", "Этот канал недоступен боту.");
    const icon = "guild" in channel && channel.guild ? channel.guild.iconURL() : null;
    const { embed, components } = panelMessage(s, categories, icon);
    try {
      const message = await channel.send({ embeds: [embed], components });
      return message.id;
    } catch (error) {
      if (isForbidden(error))
        throw new ContractError("INVALID_INPUT", "У бота нет прав писать в этот канал.");
      throw error;
    }
  }

  async editPanel(channelId: string, messageId: string, s: ContractSettings, categories: Category[]) {
    const message = await this.message(channelId, messageId);
    if (message === null) return false;
    const { embed, components } = panelMessage(s, categories, message.guild?.iconURL() ?? null);
    try {
      await message.edit({ embeds: [embed], components });
    } catch (error) {
      if (!(error instanceof DiscordAPIError)) throw error;
      return false;
    }
    return true;
  }
}
