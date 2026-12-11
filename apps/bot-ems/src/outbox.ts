/**
 * Доставка очереди сайта (ems_outbox) в Discord: личные сообщения, каналы сервера EMS и смена ролей участника.
 * Сайт в Discord сам не пишет — только ставит сообщение в очередь; бот забирает его раз в несколько секунд.
 * Ошибка — повтор с нарастающей паузой; закрытые личные сообщения и нет доступа — сразу «не доставлено».
 */
import type { ConsoleLog } from "@shelby/core";
import {
  absoluteOutboxUrls,
  OUTBOX_PERMANENT_CODES,
  type OutboxMessage,
  withEmsNickPrefix,
} from "@shelby/core/site";
import {
  type ClaimedOutbox,
  claimOutbox,
  type Db,
  getDiscordPost,
  listEmsRoleMap,
  markOutboxFailed,
  markOutboxSent,
  saveDiscordPost,
} from "@shelby/db";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  type Client,
  DiscordAPIError,
  type MessageCreateOptions,
  RESTJSONErrorCodes,
} from "discord.js";

export interface OutboxWorkerOptions {
  serverId: string;
  siteUrl: string | null;
  intervalSeconds: number;
}

/**
 * Сообщение очереди → то, что отправляет discord.js. Упоминания — только людей и явно разрешённых ролей
 * (mentionRoles), без @everyone. Кнопки — ссылки на сайт, по 5 в ряд, не больше 5 рядов.
 */
export function toDiscordMessage(message: OutboxMessage, siteUrl: string | null): MessageCreateOptions {
  const m = absoluteOutboxUrls(message, siteUrl);
  const buttons = (m.buttons ?? []).slice(0, 25).map((b) => {
    const btn = new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(b.label.slice(0, 80)).setURL(b.url);
    return b.emoji ? btn.setEmoji(b.emoji) : btn;
  });
  const rows: ActionRowBuilder<ButtonBuilder>[] = [];
  for (let i = 0; i < buttons.length; i += 5)
    rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(buttons.slice(i, i + 5)));
  return {
    content: m.content?.slice(0, 2000) || undefined,
    embeds: m.embeds?.slice(0, 10),
    components: rows.length ? rows : undefined,
    allowedMentions: m.mentionRoles?.length
      ? { parse: ["users"], roles: m.mentionRoles.slice(0, 5) }
      : { parse: ["users"] },
  };
}

/** Роли человека после смены (без @everyone); null — менять нечего. */
export function nextRoles(
  current: readonly string[],
  change: { add: readonly string[]; remove: readonly string[] },
  everyoneId: string,
): string[] | null {
  const now = new Set(current.filter((id) => id !== everyoneId));
  const next = new Set([...now].filter((id) => !change.remove.includes(id)));
  for (const id of change.add) if (id !== everyoneId) next.add(id);
  return next.size === now.size && [...next].every((id) => now.has(id)) ? null : [...next];
}

/** Смену отклонили до Discord: повторять бесполезно. */
export class OutboxRefused extends Error {}

/**
 * Роли из смены, которых нет в «Роли сайта» (/admin/roles): бот трогает только сопоставленные роли EMS, даже
 * если в очередь попало что-то другое (защита на случай ошибки сайта или правки базы руками).
 */
export function unmappedRoles(
  change: { add: readonly string[]; remove: readonly string[] },
  mapped: ReadonlySet<string>,
): string[] {
  return [...new Set([...change.add, ...change.remove])].filter((id) => !mapped.has(id));
}

/** Код ошибки Discord и окончательная ли она (повторять бесполезно). */
export function classifyError(error: unknown): { text: string; permanent: boolean } {
  if (error instanceof OutboxRefused) return { text: error.message, permanent: true };
  if (error instanceof DiscordAPIError) {
    const code = typeof error.code === "number" ? error.code : Number(error.code);
    return { text: `Discord ${error.code}: ${error.message}`, permanent: OUTBOX_PERMANENT_CODES.has(code) };
  }
  return { text: error instanceof Error ? error.message : String(error), permanent: false };
}

export function createOutboxWorker(client: Client, db: Db, options: OutboxWorkerOptions, log: ConsoleLog) {
  let timer: NodeJS.Timeout | null = null;
  let running = false;

  async function deliver(item: ClaimedOutbox) {
    if (item.kind === "roles") {
      const change = item.message.roles;
      if (!change) throw new Error("В смене ролей не указаны роли");
      const mapped = new Set((await listEmsRoleMap(db)).map((m) => String(m.discordRoleId)));
      const foreign = unmappedRoles(change, mapped);
      if (foreign.length)
        throw new OutboxRefused(`Роли не сопоставлены в «Роли сайта», не меняю: ${foreign.join(", ")}`);
      const guild = await client.guilds.fetch(options.serverId);
      const member = await guild.members.fetch({ user: item.target, force: true });
      const now = member.roles.cache.map((r) => r.id);
      const next = nextRoles(now, change, guild.id);
      // Одним запросом: половины смены не бывает.
      if (next) await member.roles.set(next, change.reason.slice(0, 400));
      // Владельцу сервера ник не меняет никто, кроме него самого.
      const nick =
        change.nickPrefix && member.id !== guild.ownerId
          ? withEmsNickPrefix(member.nickname, change.nickPrefix)
          : null;
      if (nick && nick !== member.nickname) await member.setNickname(nick, change.reason.slice(0, 400));
      return;
    }
    const payload = toDiscordMessage(item.message, options.siteUrl);
    if (item.kind === "dm") {
      const user = await client.users.fetch(item.target);
      await user.send(payload);
      return;
    }
    const key = item.message.postKey;
    const post = key ? await getDiscordPost(db, key) : null;
    // Запоздалый повтор старой версии постоянного сообщения: новее уже применено.
    if (post && post.outboxId > item.id) return;
    const channelId = post?.channelId ?? item.target;
    const channel = await client.channels.fetch(channelId);
    if (!channel || !channel.isSendable() || !("guildId" in channel) || channel.guildId !== options.serverId)
      throw new Error(`Канал ${channelId} не найден на сервере EMS или в него нельзя писать`);
    if (!key) {
      await channel.send(payload);
      return;
    }
    // Постоянное сообщение: правим прежнее; его удалили — отправляем заново и запоминаем новое.
    if (post) {
      try {
        const message = await channel.messages.fetch(post.messageId);
        await message.edit({
          content: payload.content ?? null,
          embeds: payload.embeds ?? [],
          components: payload.components ?? [],
          allowedMentions: payload.allowedMentions,
        });
        await saveDiscordPost(db, { postKey: key, channelId, messageId: message.id, outboxId: item.id });
        return;
      } catch (error) {
        if (!(error instanceof DiscordAPIError) || error.code !== RESTJSONErrorCodes.UnknownMessage)
          throw error;
      }
    }
    const sent = await channel.send(payload);
    await saveDiscordPost(db, { postKey: key, channelId, messageId: sent.id, outboxId: item.id });
  }

  async function tick() {
    if (running) return;
    running = true;
    try {
      for (;;) {
        const batch = await claimOutbox(db);
        if (!batch.length) break;
        for (const item of batch) {
          try {
            await deliver(item);
            await markOutboxSent(db, item.id);
          } catch (error) {
            const { text, permanent } = classifyError(error);
            const result = await markOutboxFailed(db, item.id, item.attempts, text, permanent);
            log.warn(
              `Очередь #${item.id} (${item.kind} ${item.target}): ${text} — ${result === "failed" ? "не доставлено" : "повторим"}`,
            );
          }
        }
      }
    } catch (error) {
      log.error("Очередь: ошибка базы, повторим", error);
    } finally {
      running = false;
    }
  }

  return {
    start() {
      void tick();
      timer = setInterval(() => void tick(), options.intervalSeconds * 1000);
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
    },
  };
}
