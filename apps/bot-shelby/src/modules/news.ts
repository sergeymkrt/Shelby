/** Модуль news: /новость — публикация новости от лица бота с упоминанием семейной роли (cogs/news.py). */
import { BOT_NAME, pyStrip, sanitizeSingleLine, Setting } from "@shelby/core";
import { toId } from "@shelby/db";
import { canModerate, discordErrorText, infoEmbed, requires } from "@shelby/discord";
import {
  ChannelType,
  DiscordAPIError,
  MessageFlags,
  PermissionFlagsBits,
  type MessageMentionOptions,
  type NewsChannel,
  type TextChannel,
} from "discord.js";
import { opt } from "../framework/commands";
import { showModal } from "../framework/modals";
import { send } from "../framework/reply";
import type { Module } from "../framework/types";

export const newsModule: Module = {
  name: "news",
  commands: [
    {
      name: "новость",
      description: "Опубликовать новость от лица бота с упоминанием семьи",
      guildOnly: true,
      options: [
        opt.channel("канал", "Куда отправить (по умолчанию канал новостей из настроек)", {
          channel_types: [ChannelType.GuildAnnouncement, ChannelType.GuildText],
        }),
        opt.boolean("пинг", "Упомянуть семейную роль"),
      ],
      checks: [requires(canModerate)],
      run: async (ctx, interaction) => {
        const guild = interaction.guild!;
        let channel = interaction.options.getChannel("канал") as TextChannel | NewsChannel | null;
        const ping = interaction.options.getBoolean("пинг") ?? true;
        if (channel === null) {
          const channelId = toId(await ctx.settings.getSetting(Setting.NEWS_CHANNEL));
          const found = channelId ? guild.channels.cache.get(channelId) : undefined;
          channel = found && found.isTextBased() ? (found as TextChannel | NewsChannel) : null;
        }
        if (channel === null) {
          await send(interaction, {
            content: "Укажи канал или задай канал новостей: /настройки → «Новости и ЛС».",
            ephemeral: true,
          });
          return;
        }
        const target = channel;

        await showModal(ctx, interaction, {
          owner: "NewsModal",
          title: `Новость ${BOT_NAME}`,
          errorReply: "Не удалось опубликовать новость.",
          fields: [
            { customId: "title", label: "Заголовок", maxLength: 256, required: false },
            { customId: "text", label: "Текст новости", paragraph: true, maxLength: 4000 },
            {
              customId: "image",
              label: "Ссылка на картинку (необязательно)",
              maxLength: 500,
              required: false,
              placeholder: "https://...",
            },
          ],
          onSubmit: async (submitted) => {
            await submitted.deferReply({ flags: MessageFlags.Ephemeral });
            const title = sanitizeSingleLine(submitted.fields.getTextInputValue("title") ?? "", 256);
            const text = pyStrip(submitted.fields.getTextInputValue("text")); // абзацы и разметку сохраняем
            const image = pyStrip(submitted.fields.getTextInputValue("image") ?? "");

            if (!text) {
              await submitted.editReply({ content: "Текст новости не может быть пустым." });
              return;
            }
            if (image && !(image.startsWith("https://") || image.startsWith("http://"))) {
              await submitted.editReply({ content: "Ссылка на картинку должна начинаться с https://" });
              return;
            }

            const member = submitted.member && "displayName" in submitted.member ? submitted.member : null;
            const embed = infoEmbed(title || `Новости семьи ${BOT_NAME}`, text).setAuthor({
              name: member?.displayName ?? submitted.user.displayName,
              iconURL: (member ?? submitted.user).displayAvatarURL(),
            });
            if (image) embed.setImage(image);

            let content: string | undefined;
            let allowedMentions: MessageMentionOptions = { parse: [] };
            const roleId = toId(await ctx.settings.getSetting(Setting.FAMILY_ROLE));
            const role = roleId ? (guild.roles.cache.get(roleId) ?? null) : null;
            if (ping && role) {
              content = role.toString();
              allowedMentions = { parse: [], roles: [role.id] };
            }

            let message;
            try {
              message = await target.send({ content, embeds: [embed], allowedMentions });
            } catch (error) {
              if (!(error instanceof DiscordAPIError)) throw error;
              await submitted.editReply({
                content: `Не удалось отправить новость: ${discordErrorText(error)}`,
              });
              return;
            }

            await ctx.logger.log("news", "news_posted", {
              actor: submitted.user,
              message: title || Array.from(text).slice(0, 200).join(""),
              metadata: { канал: target.toString(), "пинг семьи": content ? "да" : "нет" },
              jumpLink: message.url,
            });

            let note = `Новость опубликована: ${message.url}`;
            if (ping && role === null) {
              note += "\n⚠️ Семейная роль не задана в /настройки, упоминания не было.";
            } else if (
              ping &&
              role &&
              !(
                role.mentionable ||
                target.permissionsFor(guild.members.me!)?.has(PermissionFlagsBits.MentionEveryone)
              )
            ) {
              note +=
                "\n⚠️ Роль не упомянется: сделай её упоминаемой или дай боту право «Упоминать @everyone и все роли».";
            }
            await submitted.editReply({ content: note });
          },
        });
      },
    },
  ],
};
