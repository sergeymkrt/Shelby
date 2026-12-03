/** Модуль rules: /правила, /панель-правил, /правила-загрузить (cogs/rules.py старого бота). */
import { BOT_NAME, MessageJsonError, parseMessages } from "@shelby/core";
import { buildMessages, canModerate, discordErrorText, ownerOnly, requires } from "@shelby/discord";
import { DiscordAPIError, MessageFlags } from "discord.js";
import { opt } from "../framework/commands";
import { send } from "../framework/reply";
import type { Module } from "../framework/types";
import { rememberPanel } from "../shared/panelLocations";
import { getRulesPayloads, saveRules, sendRulesToChannel, sendRulesToInteraction } from "../shared/rules";

const MAX_RULES_FILE = 100_000;

/** Текст файла как bytes.decode("utf-8-sig"): BOM убирается, неверный UTF-8 — ошибка (null). */
export function decodeUtf8Sig(data: ArrayBuffer): string | null {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(data);
  } catch {
    return null;
  }
}

export const rulesModule: Module = {
  name: "rules",
  commands: [
    {
      name: "правила",
      description: `Показать правила семьи ${BOT_NAME}`,
      run: async (ctx, interaction) => {
        await sendRulesToInteraction(interaction, await getRulesPayloads(ctx), true);
      },
    },
    {
      name: "панель-правил",
      description: "Выложить панель правил в текущий канал",
      checks: [requires(canModerate)],
      run: async (ctx, interaction) => {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const channel = interaction.channel;
        if (!channel?.isSendable()) throw new Error("В этот канал нельзя отправить сообщение");
        try {
          await rememberPanel(ctx, "rules", await sendRulesToChannel(channel, await getRulesPayloads(ctx)));
        } catch (error) {
          // Как except disnake.HTTPException: остальные ошибки — в общий обработчик.
          if (!(error instanceof DiscordAPIError)) throw error;
          await send(interaction, {
            content: `Не удалось отправить правила: ${discordErrorText(error)}`,
            ephemeral: true,
          });
          return;
        }
        await send(interaction, { content: "Панель правил отправлена.", ephemeral: true });
      },
    },
    {
      name: "правила-загрузить",
      description: "Загрузить правила из JSON-файла (формат Discohook)",
      options: [opt.attachment("файл", "Файл .json с сообщением или списком сообщений", { required: true })],
      checks: [ownerOnly("Только владелец бота может менять правила.")],
      run: async (ctx, interaction) => {
        const file = interaction.options.getAttachment("файл", true);
        if (file.size > MAX_RULES_FILE) {
          await send(interaction, { content: "Файл слишком большой (максимум 100 КБ).", ephemeral: true });
          return;
        }
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const text = decodeUtf8Sig(await (await fetch(file.url)).arrayBuffer());
        if (text === null) {
          await send(interaction, { content: "Файл должен быть в кодировке UTF-8.", ephemeral: true });
          return;
        }
        let messages;
        try {
          messages = parseMessages(text);
        } catch (error) {
          if (!(error instanceof MessageJsonError)) throw error;
          await send(interaction, { content: `Правила не сохранены. ${error.message}`, ephemeral: true });
          return;
        }
        await saveRules(ctx, messages, interaction.user);
        await send(interaction, { content: "Правила сохранены. Так они будут выглядеть:", ephemeral: true });
        await sendRulesToInteraction(interaction, buildMessages(messages), true);
      },
    },
  ],
};
