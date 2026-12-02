/** Модуль points: /баллы смотреть, выдать, снять, установить, история (cogs/points.py старого бота). */
import { mentionOrSystem, pyStr, sanitizeSingleLine } from "@shelby/core";
import { changePoints, getPointsHistory } from "@shelby/db";
import { canPoints, getGuildMember, infoEmbed, isOwner, OWNER_PROTECTED, requires } from "@shelby/discord";
import { GuildMember, type ChatInputCommandInteraction, type User } from "discord.js";
import { params } from "../framework/commands";
import { send } from "../framework/reply";
import type { BotContext, Module } from "../framework/types";
import { checkLowPoints } from "../shared/punishments";
import { ensureProfile, NOT_IN_FAMILY } from "../shared/profile";

/** Число со знаком, как f"{n:+}" в Python: +5, -3, +0. */
export function signed(n: number): string {
  return n < 0 ? String(n) : `+${n}`;
}

/** Участник из параметра: как disnake — участник сервера, если есть, иначе пользователь. */
function optionUser(interaction: ChatInputCommandInteraction, required: boolean): User | GuildMember | null {
  const member = interaction.options.getMember("участник");
  if (member && "guild" in member) return member as GuildMember;
  return interaction.options.getUser("участник", required);
}

/** Общая часть выдачи, снятия и установки. null, если дела нет или баллов не хватает. */
async function change(
  ctx: BotContext,
  interaction: ChatInputCommandInteraction,
  action: "points_added" | "points_removed" | "points_set",
  amount: { delta?: number; balance?: number },
): Promise<[number, number] | null> {
  const user = optionUser(interaction, true)!;
  const reasonRaw = interaction.options.getString("причина", true);
  if (isOwner(user, ctx.env) && !isOwner(interaction.user, ctx.env) && action !== "points_added") {
    await send(interaction, { content: OWNER_PROTECTED, ephemeral: true });
    return null;
  }
  const row = await ensureProfile(ctx, interaction.guild!, user);
  if (!row) {
    await send(interaction, { content: NOT_IN_FAMILY, ephemeral: true });
    return null;
  }
  if (amount.delta !== undefined) {
    if (row.points === null)
      throw new TypeError(
        "int() argument must be a string, a bytes-like object or a real number, not 'NoneType'",
      );
    if (row.points + amount.delta < 0) {
      await send(interaction, {
        content: `Недостаточно баллов. Текущий баланс: \`${row.points}\``,
        ephemeral: true,
      });
      return null;
    }
  }

  const reason = sanitizeSingleLine(reasonRaw, 500);
  const [old, next] = await changePoints(ctx.db, user.id, interaction.user.id, { ...amount, reason });
  await ctx.logger.log("points", action, {
    user: user.id,
    actor: interaction.user,
    target: user.id,
    message: `${old} → ${next} (${signed(next - old)})`,
    metadata: { причина: reason, было: old, стало: next },
  });
  await checkLowPoints(ctx, user.id, old, next);
  return [old, next];
}

export const pointsModule: Module = {
  name: "points",
  commands: [
    {
      name: "баллы",
      description: "Внутренние баллы участников",
      subcommands: [
        {
          name: "смотреть",
          description: "Посмотреть баллы",
          options: [params.user("Чьи баллы (по умолчанию твои)", { required: false })],
          run: async (ctx, interaction) => {
            const target: User | GuildMember =
              optionUser(interaction, false) ??
              (interaction.member instanceof GuildMember ? interaction.member : interaction.user);
            if (
              target.id !== interaction.user.id &&
              !(await canPoints(await getGuildMember(interaction, ctx.config.serverId), ctx.env))
            ) {
              await send(interaction, { content: "Недостаточно прав.", ephemeral: true });
              return;
            }
            const row = await ensureProfile(ctx, interaction.guild!, target);
            if (!row) {
              await send(interaction, { content: NOT_IN_FAMILY, ephemeral: true });
              return;
            }
            const name = target instanceof GuildMember ? target.user.username : target.username;
            const embed = infoEmbed(`Баллы: ${name}`).addFields({
              name: "Баланс",
              value: pyStr(row.points),
              inline: true,
            });
            await send(interaction, { embeds: [embed], ephemeral: true });
          },
        },
        {
          name: "выдать",
          description: "Выдать баллы",
          options: [params.user(), params.amount(undefined, { min_value: 1 }), params.reason()],
          checks: [requires(canPoints)],
          run: async (ctx, interaction) => {
            const amount = interaction.options.getInteger("количество", true);
            const result = await change(ctx, interaction, "points_added", { delta: amount });
            if (result)
              await send(interaction, {
                content: `Выдано \`${amount}\` баллов. Баланс: \`${result[1]}\``,
                ephemeral: true,
              });
          },
        },
        {
          name: "снять",
          description: "Снять баллы",
          options: [params.user(), params.amount(undefined, { min_value: 1 }), params.reason()],
          checks: [requires(canPoints)],
          run: async (ctx, interaction) => {
            const amount = interaction.options.getInteger("количество", true);
            const result = await change(ctx, interaction, "points_removed", { delta: -amount });
            if (result)
              await send(interaction, {
                content: `Снято \`${amount}\` баллов. Баланс: \`${result[1]}\``,
                ephemeral: true,
              });
          },
        },
        {
          name: "установить",
          description: "Установить баланс баллов",
          options: [params.user(), params.amount("Новый баланс", { min_value: 0 }), params.reason()],
          checks: [requires(canPoints)],
          run: async (ctx, interaction) => {
            const amount = interaction.options.getInteger("количество", true);
            if (await change(ctx, interaction, "points_set", { balance: amount })) {
              await send(interaction, { content: `Баланс установлен: \`${amount}\``, ephemeral: true });
            }
          },
        },
        {
          name: "история",
          description: "История баллов",
          options: [params.user()],
          checks: [requires(canPoints)],
          run: async (ctx, interaction) => {
            const user = interaction.options.getUser("участник", true);
            const history = await getPointsHistory(ctx.db, user.id, 10);
            if (history.length === 0) {
              await send(interaction, { content: "История пуста.", ephemeral: true });
              return;
            }
            const lines = history.map(
              (item) =>
                `\`#${item.id}\` ${mentionOrSystem(item.authorId)}: ` +
                `\`${signed(item.amount)}\` → баланс \`${item.balanceAfter}\` — ${item.reason || "—"}`,
            );
            const text = Array.from(lines.join("\n")).slice(0, 4000).join("");
            await send(interaction, {
              embeds: [infoEmbed(`История баллов: ${user.username}`, text)],
              ephemeral: true,
            });
          },
        },
      ],
    },
  ],
};
