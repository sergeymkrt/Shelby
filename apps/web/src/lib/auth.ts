import "server-only";

import { authAccount, authSession, authUser, authVerification } from "@shelby/db/site";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { getDb } from "./db";
import { readEnv } from "./env";

/**
 * Вход через Discord (Better Auth). Берём только Discord ID, имя и аватар (scope identify, без email).
 * Кто человек на сервере EMS, сайт узнаёт из кэша бота EMS (ems_members), а не из Discord: viewer.ts.
 * Сессии — в базе (auth_session), токены Discord — зашифрованы.
 */
function create() {
  const env = readEnv();
  return betterAuth({
    appName: "Shelby",
    baseURL: env.authUrl,
    secret: env.authSecret,
    telemetry: { enabled: false },
    database: drizzleAdapter(getDb(), {
      provider: "mysql",
      schema: { user: authUser, session: authSession, account: authAccount, verification: authVerification },
    }),
    user: {
      additionalFields: {
        discordId: { type: "string", required: true, input: false },
      },
    },
    account: { encryptOAuthTokens: true },
    socialProviders: {
      discord: {
        clientId: env.discordClientId,
        clientSecret: env.discordClientSecret,
        disableDefaultScope: true,
        scope: ["identify"],
        // Better Auth требует email; настоящий не спрашиваем — подставляем заведомо несуществующий адрес.
        mapProfileToUser: (profile) => ({
          discordId: profile.id,
          email: `${profile.id}@discord.invalid`,
          emailVerified: false,
          name: profile.global_name || profile.username,
        }),
      },
    },
    plugins: [nextCookies()],
  });
}

type Auth = ReturnType<typeof create>;
const holder = globalThis as unknown as { shelbyAuth?: Auth };

/** Создаётся при первом запросе: сборке переменные не нужны. */
export function getAuth(): Auth {
  holder.shelbyAuth ??= create();
  return holder.shelbyAuth;
}
