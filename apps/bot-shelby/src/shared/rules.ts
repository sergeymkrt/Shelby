/** Правила семьи: хранение в JSON (формат Discohook) и отправка (utils/rules.py). Используют /правила и /настройки. */
import { BOT_NAME, exportMessages, Setting, type StoredMessage } from "@shelby/core";
import { buildMessages, infoEmbed, type BuiltMessage } from "@shelby/discord";
import type { Message, SendableChannels, User } from "discord.js";
import type { BotContext } from "../framework/types";
import { send, type RepliableInteraction } from "../framework/reply";

export const DEFAULT_RULES = `Правила семьи ${BOT_NAME}

1. Уважайте участников семьи и сервера.
2. Не нарушайте правила Majestic RP.
3. Соблюдайте РП-логичность и адекватность.
4. Не разглашайте личные данные участников.
5. Выполняйте поручения руководящего состава.
6. Не используйте баги и читы.
7. Не занимайтесь деаном, токсичностью и провокациями.
8. Вопросы по семье решаются через руководство или рекрутов.
`;

export const RULES_TITLE = `Правила семьи ${BOT_NAME}`;

/** Первые 4000 символов (Python str[:4000]). */
function first4000(text: string): string {
  return Array.from(text).slice(0, 4000).join("");
}

/** Готовые к отправке сообщения правил: из JSON, иначе из старого rules_text, иначе стандартные. */
export async function getRulesPayloads(ctx: BotContext): Promise<BuiltMessage[]> {
  const messages = await ctx.settings.getSetting(Setting.RULES_MESSAGES);
  if (Array.isArray(messages) && messages.length > 0) {
    try {
      return buildMessages(messages as StoredMessage[]);
    } catch {
      // битые данные в базе: показываем запасной вариант
    }
  }
  const text = (await ctx.settings.getSetting(Setting.RULES_TEXT)) || DEFAULT_RULES;
  return [{ content: null, embeds: [infoEmbed(RULES_TITLE, first4000(String(text)))] }];
}

/** Текущие правила в JSON. Если JSON ещё не задавали, шаблон из старого текста. */
export async function getRulesJson(ctx: BotContext): Promise<string> {
  let messages = await ctx.settings.getSetting(Setting.RULES_MESSAGES);
  if (!(Array.isArray(messages) && messages.length > 0)) {
    const text = (await ctx.settings.getSetting(Setting.RULES_TEXT)) || DEFAULT_RULES;
    messages = [{ content: "", embeds: [{ title: RULES_TITLE, description: first4000(String(text)) }] }];
  }
  return exportMessages(messages as StoredMessage[]);
}

export async function saveRules(ctx: BotContext, messages: StoredMessage[], actor: User): Promise<void> {
  await ctx.settings.setSetting(Setting.RULES_MESSAGES, messages, actor.id);
  const embeds = messages.reduce((sum, m) => sum + m.embeds.length, 0);
  await ctx.logger.log("settings", "rules_updated", {
    actor,
    message: `Правила обновлены: сообщений ${messages.length}, эмбедов ${embeds}`,
  });
}

export async function resetRules(ctx: BotContext, actor: User): Promise<void> {
  await ctx.settings.deleteSetting(Setting.RULES_MESSAGES);
  await ctx.settings.deleteSetting(Setting.RULES_TEXT);
  await ctx.logger.log("settings", "rules_reset", { actor, message: "Правила сброшены к стандартным" });
}

/** Отправка правил в канал (по сообщению) или в ответ на interaction (ответ, затем followup). */
export async function sendRulesToChannel(
  channel: SendableChannels,
  payloads: BuiltMessage[],
): Promise<Message[]> {
  const sent: Message[] = [];
  for (const payload of payloads) {
    sent.push(await channel.send({ content: payload.content ?? undefined, embeds: payload.embeds }));
  }
  return sent;
}

export async function sendRulesToInteraction(
  interaction: RepliableInteraction,
  payloads: BuiltMessage[],
  ephemeral: boolean,
): Promise<void> {
  for (const payload of payloads) {
    await send(interaction, { content: payload.content ?? undefined, embeds: payload.embeds, ephemeral });
  }
}
