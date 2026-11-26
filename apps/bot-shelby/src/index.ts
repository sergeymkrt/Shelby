import { Client, Events, GatewayIntentBits, IntentsBitField, Options, Partials } from "discord.js";
import { loadConfig, MAX_CACHED_MESSAGES } from "./config";

const config = loadConfig();
if (!config.botToken) {
  console.error("BOT_TOKEN не задан: укажи его в переменных окружения или в apps/bot-shelby/.env");
  process.exit(1);
}

// Как у старого бота: все непривилегированные интенты (disnake Intents.default())
// плюс участники и текст сообщений. Presence старый бот не включал.
const allIntents = Object.values(GatewayIntentBits).filter(
  (bit): bit is GatewayIntentBits => typeof bit === "number",
);
const intents = new IntentsBitField(allIntents).remove(GatewayIntentBits.GuildPresences);

const client = new Client({
  intents,
  partials: [Partials.Message, Partials.Channel, Partials.Reaction, Partials.GuildMember, Partials.User],
  makeCache: Options.cacheWithLimits({
    ...Options.DefaultMakeCacheSettings,
    MessageManager: MAX_CACHED_MESSAGES,
  }),
});

client.once(Events.ClientReady, (ready) => {
  const guild = ready.guilds.cache.get(config.serverId);
  console.log(
    `ready: ${ready.user.tag}, сервер ${guild ? `«${guild.name}»` : `${config.serverId} не найден среди серверов бота`}`,
  );
});

let stopping = false;
async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  console.log(`${signal}: останавливаюсь`);
  await client.destroy();
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));

await client.login(config.botToken);
