/**
 * Модуль audit: логи событий, не привязанных к конкретной команде (cogs/audit.py): вызовы команд,
 * вход и выход участников, смена ников и ролей, голосовые каналы, микрофон и звук.
 */
import {
  ApplicationCommandOptionType,
  AuditLogEvent,
  Events,
  type ChatInputCommandInteraction,
  type GuildMember,
  type Role,
  type User,
  type CommandInteractionOption,
  type PartialGuildMember,
  type PartialUser,
  type VoiceState,
} from "discord.js";
import { qualifiedName } from "../framework/router";
import { on, type BotContext, type Module } from "../framework/types";
import { findActor, VoiceActorTracker, type Actor } from "../shared/auditLog";

const voiceActors = new VoiceActorTracker({
  move: AuditLogEvent.MemberMove,
  disconnect: AuditLogEvent.MemberDisconnect,
});

/** Роли в порядке disnake Member.roles: по позиции снизу вверх. */
function sortedRoles(roles: Iterable<Role>): Role[] {
  return [...roles].sort((a, b) => a.comparePositionTo(b));
}

function rolesText(roles: Role[]): string {
  return roles.map((role) => role.toString()).join(", ");
}

/** Значение параметра как в логе старого бота: упоминание для участника/роли/канала, иначе str(). */
function optionText(option: CommandInteractionOption): string {
  if (option.user || option.member) return `<@${option.user?.id ?? (option.member as GuildMember).id}>`;
  if (option.role) return `<@&${option.role.id}>`;
  if (option.channel) return `<#${option.channel.id}>`;
  if (option.attachment) return option.attachment.url;
  if (typeof option.value === "boolean") return option.value ? "True" : "False";
  return String(option.value);
}

/** «ключ=значение …» для параметров вызванной (под)команды (filled_options). */
export function formatOptions(interaction: ChatInputCommandInteraction): string {
  let options = interaction.options.data;
  const nested = [ApplicationCommandOptionType.Subcommand, ApplicationCommandOptionType.SubcommandGroup];
  while (options[0] && nested.includes(options[0].type)) options = options[0].options ?? [];
  return options.map((option) => `${option.name}=${optionText(option)}`).join(" ");
}

function stamp(date: Date | null | undefined, style: string): string | null {
  return date ? `<t:${Math.floor(date.getTime() / 1000)}:${style}>` : null;
}

function isSelf(actor: Actor | null, id: string): boolean {
  return actor !== null && (typeof actor === "string" ? actor : actor.id) === id;
}

async function onVoiceStateUpdate(ctx: BotContext, before: VoiceState, after: VoiceState): Promise<void> {
  const member = after.member ?? before.member;
  if (!member || member.guild.id !== ctx.config.serverId || member.user.bot) return;

  if (before.channelId !== after.channelId) {
    let actor: Actor | null = null;
    let action = "voice_channel";
    let text: string;
    if (!before.channelId) {
      text = `Зашёл в <#${after.channelId}>`;
    } else if (!after.channelId) {
      actor = await voiceActors.find(member.guild, AuditLogEvent.MemberDisconnect);
      if (actor !== null && !isSelf(actor, member.id)) {
        action = "voice_disconnected";
        text = `Отключён от <#${before.channelId}>`;
      } else {
        actor = null;
        text = `Вышел из <#${before.channelId}>`;
      }
    } else {
      actor = await voiceActors.find(member.guild, AuditLogEvent.MemberMove, after.channelId);
      if (actor !== null && !isSelf(actor, member.id)) {
        action = "voice_moved";
        text = `Перемещён: <#${before.channelId}> → <#${after.channelId}>`;
      } else {
        actor = null;
        text = `Перешёл сам: <#${before.channelId}> → <#${after.channelId}>`;
      }
    }
    const state = after.channelId ? after : before;
    await ctx.logger.log("voice", action, {
      user: member,
      actor,
      labels: actor ? { user: action === "voice_moved" ? "Кого переместили" : "Кого отключили" } : undefined,
      message: text,
      metadata: {
        микрофон: state.selfMute || state.serverMute ? "выключен" : "включён",
        звук: state.selfDeaf || state.serverDeaf ? "выключен" : "включён",
      },
    });
    return; // при входе и выходе состояние микрофона меняется само, отдельно не логируем
  }

  const channel = after.channelId ? `<#${after.channelId}>` : "—";
  if (before.selfMute !== after.selfMute) {
    await ctx.logger.log("voice", "voice_mic", {
      user: member,
      message: `${after.selfMute ? "Выключил" : "Включил"} микрофон в ${channel}`,
    });
  }
  if (before.selfDeaf !== after.selfDeaf) {
    await ctx.logger.log("voice", "voice_sound", {
      user: member,
      message: `${after.selfDeaf ? "Выключил" : "Включил"} звук в ${channel}`,
    });
  }
  const serverChanges: string[] = [];
  if (before.serverMute !== after.serverMute)
    serverChanges.push(after.serverMute ? "Замучен на сервере" : "Серверный мут снят");
  if (before.serverDeaf !== after.serverDeaf) {
    serverChanges.push(after.serverDeaf ? "Заглушён на сервере" : "Серверное заглушение снято");
  }
  if (serverChanges.length > 0) {
    const actor = await findActor(member.guild, AuditLogEvent.MemberUpdate, member.id);
    await ctx.logger.log("voice", "voice_server", {
      user: member,
      actor,
      target: member,
      message: `${serverChanges.join(", ")} в ${channel}`,
    });
  }
}

export const auditModule: Module = {
  name: "audit",
  commandListeners: [
    async (ctx, interaction) => {
      const text = `/${qualifiedName(interaction)} ${formatOptions(interaction)}`.trim();
      await ctx.logger.log("commands", "command_used", {
        user: interaction.user,
        message: Array.from(text).slice(0, 1000).join(""),
        metadata: { канал: interaction.channel ? interaction.channel.toString() : null },
      });
    },
  ],
  events: [
    on(Events.ClientReady, "on_ready", async (ctx) => {
      const guild = ctx.client.guilds.cache.get(ctx.config.serverId);
      if (guild) await voiceActors.prime(guild);
    }),
    on(Events.GuildMemberAdd, "on_member_join", async (ctx, member: GuildMember) => {
      if (member.guild.id !== ctx.config.serverId) return;
      const ageDays = Math.floor((Date.now() - member.user.createdTimestamp) / 86_400_000);
      await ctx.logger.log("members", "member_joined", {
        user: member,
        message: `${member.toString()} зашёл на сервер`,
        metadata: {
          "аккаунт создан": stamp(member.user.createdAt, "R"),
          "новый аккаунт": ageDays < 7 ? "да, меньше 7 дней" : null,
          участников: member.guild.memberCount,
        },
      });
    }),
    on(
      Events.GuildMemberRemove,
      "on_member_remove",
      async (ctx, member: GuildMember | PartialGuildMember) => {
        if (member.guild.id !== ctx.config.serverId) return;
        const roles = sortedRoles(member.roles.cache.values())
          .filter((role) => role.id !== member.guild.id)
          .map((role) => role.toString());
        await ctx.logger.log("members", "member_left", {
          user: member.user,
          message: `${member.user.tag} покинул сервер`,
          metadata: {
            "был на сервере с": stamp(member.joinedAt, "R"),
            роли: Array.from(roles.join(", ")).slice(0, 900).join("") || null,
          },
        });
      },
    ),
    on(
      Events.GuildMemberUpdate,
      "on_member_update",
      async (ctx, before: GuildMember | PartialGuildMember, after: GuildMember) => {
        // disnake вызывает on_member_update только для участника из кэша: без «до» сравнивать нечего.
        if (after.guild.id !== ctx.config.serverId || after.user.bot || before.partial) return;

        if (before.nickname !== after.nickname) {
          const actor = await findActor(after.guild, AuditLogEvent.MemberUpdate, after.id);
          // Свои смены ника бот логирует сам (автовозврат, принятие, /ник).
          if (actor === null || !isSelf(actor, ctx.client.user!.id)) {
            await ctx.logger.log("nicknames", "nick_changed", {
              user: after,
              actor,
              target: after,
              message: `\`${before.nickname ?? before.user.username}\` → \`${after.nickname ?? after.user.username}\``,
              metadata: {
                "кто изменил": actor ? null : "не удалось определить (нет права на журнал аудита?)",
              },
            });
          }
        }

        const added = sortedRoles(
          after.roles.cache.filter((role) => !before.roles.cache.has(role.id)).values(),
        );
        const removed = sortedRoles(
          before.roles.cache.filter((role) => !after.roles.cache.has(role.id)).values(),
        );
        if (added.length > 0 || removed.length > 0) {
          const actor = await findActor(after.guild, AuditLogEvent.MemberRoleUpdate, after.id);
          const lines: string[] = [];
          if (added.length > 0) lines.push(`Выданы: ${rolesText(added)}`);
          if (removed.length > 0) lines.push(`Сняты: ${rolesText(removed)}`);
          await ctx.logger.log("roles", "member_roles_changed", {
            user: after,
            actor,
            target: after,
            message: lines.join("\n"),
          });
        }
      },
    ),
    on(Events.UserUpdate, "on_user_update", async (ctx, before: User | PartialUser, after: User) => {
      const guild = ctx.client.guilds.cache.get(ctx.config.serverId);
      if (!guild || after.bot || !guild.members.cache.has(after.id) || before.partial) return;
      const changes: string[] = [];
      if (before.username !== after.username)
        changes.push(`Имя пользователя: \`${before.username}\` → \`${after.username}\``);
      if (before.globalName !== after.globalName) {
        changes.push(`Отображаемое имя: \`${before.globalName || "—"}\` → \`${after.globalName || "—"}\``);
      }
      if (changes.length > 0) {
        await ctx.logger.log("nicknames", "username_changed", {
          user: after,
          target: after,
          message: changes.join("\n"),
        });
      }
    }),
    on(Events.VoiceStateUpdate, "on_voice_state_update", (ctx, before: VoiceState, after: VoiceState) =>
      onVoiceStateUpdate(ctx, before, after),
    ),
  ],
};
