/**
 * Модуль say: /say — сообщение от лица бота в текущий канал, ветку или публикацию форума (cogs/say.py).
 * Текст — JSON в формате Discohook (как правила): одно сообщение, экспорт Discohook или список.
 * Текст, который не начинается с {, [ или ```, отправляется как обычное сообщение.
 */
import { charLength, MessageJsonError, parseMessages, pyStrip } from "@shelby/core";
import {
  buildMessages,
  canModerate,
  discordErrorText,
  isForbidden,
  requires,
  type BuiltMessage,
} from "@shelby/discord";
import {
  DiscordAPIError,
  MessageFlags,
  PermissionFlagsBits,
  type ChatInputCommandInteraction,
  type Message,
  type MessageMentionOptions,
  type ModalSubmitInteraction,
} from "discord.js";
import { opt } from "../framework/commands";
import { showModal } from "../framework/modals";
import type { BotContext, Module } from "../framework/types";
import { decodeUtf8Sig } from "./rules";

const MAX_FILE_SIZE = 64 * 1024;

class PayloadError extends Error {}

/** Готовые к отправке сообщения. Бросает PayloadError с понятным текстом. */
export function payloads(input: string): BuiltMessage[] {
  const text = pyStrip(input ?? "");
  if (!text) throw new PayloadError("Пустой текст.");
  if (text.startsWith("{") || text.startsWith("[") || text.startsWith("```")) {
    try {
      return buildMessages(parseMessages(text));
    } catch (error) {
      if (error instanceof MessageJsonError) throw new PayloadError(error.message);
      throw error;
    }
  }
  if (charLength(text) > 2000)
    throw new PayloadError(`Обычное сообщение длиннее 2000 символов (${charLength(text)}).`);
  return [{ content: text, embeds: [] }];
}

/** Отправка от лица бота. interaction — уже после defer (эфемерный ответ). */
async function sendAsBot(
  ctx: BotContext,
  interaction: ChatInputCommandInteraction | ModalSubmitInteraction,
  text: string,
): Promise<void> {
  const channel = interaction.channel;
  let messages: BuiltMessage[];
  try {
    messages = payloads(text);
  } catch (error) {
    if (!(error instanceof PayloadError)) throw error;
    await interaction.editReply({ content: `❌ ${error.message}` });
    return;
  }
  if (!channel?.isSendable()) {
    await interaction.editReply({ content: "Сюда бот отправить сообщение не может." });
    return;
  }

  // @everyone и роли упоминаются, только если у автора есть право «Упоминать @everyone и все роли».
  const canMentionAll = interaction.memberPermissions?.has(PermissionFlagsBits.MentionEveryone) ?? false;
  const allowedMentions: MessageMentionOptions = {
    parse: canMentionAll ? ["users", "everyone", "roles"] : ["users"],
  };
  const sent: Message[] = [];
  try {
    for (const message of messages) {
      sent.push(
        await channel.send({
          content: message.content ?? undefined,
          embeds: message.embeds,
          allowedMentions,
        }),
      );
    }
  } catch (error) {
    if (isForbidden(error)) {
      await interaction.editReply({ content: "У бота нет прав писать сюда (или встраивать ссылки)." });
      return;
    }
    if (!(error instanceof DiscordAPIError)) throw error;
    await interaction.editReply({ content: `Discord не принял сообщение: ${discordErrorText(error)}` });
    return;
  } finally {
    if (sent.length > 0) {
      await ctx.logger.log("news", "say_sent", {
        actor: interaction.user,
        labels: { actor: "Отправил" },
        fields: [
          ["Канал", channel.toString(), true],
          ["Сообщений", `${sent.length} из ${messages.length}`, true],
        ],
        files: [["say.json", text]],
        jumpLink: sent[0]!.url,
      });
    }
  }
  await interaction.editReply({ content: `✅ Отправлено: ${sent.length}. ${sent[0]!.url}` });
}

export const sayModule: Module = {
  name: "say",
  commands: [
    {
      name: "say",
      description: "Отправить сообщение от лица бота сюда (JSON Discohook)",
      guildOnly: true,
      options: [
        opt.string("json", "JSON сообщения (пусто — откроется форма)", { max_length: 6000 }),
        opt.attachment("файл", "Или .json-файл с сообщением"),
      ],
      checks: [requires(canModerate)],
      run: async (ctx, interaction) => {
        let text = interaction.options.getString("json");
        const file = interaction.options.getAttachment("файл");
        if (text === null && file === null) {
          await showModal(ctx, interaction, {
            owner: "SayModal",
            title: "Сообщение от лица бота",
            errorReply: "Не удалось отправить сообщение.",
            fields: [
              {
                customId: "json",
                label: "JSON (Discohook) или обычный текст",
                paragraph: true,
                maxLength: 4000,
                placeholder:
                  '{"content": "Привет", "embeds": [{"title": "Заголовок", "description": "Текст"}]}',
              },
            ],
            onSubmit: async (submitted) => {
              await submitted.deferReply({ flags: MessageFlags.Ephemeral });
              await sendAsBot(ctx, submitted, submitted.fields.getTextInputValue("json"));
            },
          });
          return;
        }
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        if (file !== null) {
          if (file.size > MAX_FILE_SIZE) {
            await interaction.editReply({ content: "Файл больше 64 КБ." });
            return;
          }
          text = decodeUtf8Sig(await (await fetch(file.url)).arrayBuffer());
          if (text === null) {
            await interaction.editReply({ content: "Файл должен быть текстом в UTF-8." });
            return;
          }
        }
        await sendAsBot(ctx, interaction, text ?? "");
      },
    },
  ],
};
