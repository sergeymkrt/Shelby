import "server-only";

import { authAccount, authSession, authUser, authVerification, getDiscordIdOfUser } from "@shelby/db/site";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { getDb } from "./db";
import { MEMBER_SCOPE, syncEmsMember } from "./ems-member-sync";
import { readEnv } from "./env";

/** Что вход просит у Discord: ID, имя и аватар, ник и роли на сервере EMS. */
const DISCORD_SCOPES = ["identify", MEMBER_SCOPE] as const;

/** Заглушка email из Discord ID — по ней же хук находит ID при создании пользователя. */
const PLACEHOLDER_EMAIL = /^(\d{17,20})@discord\.invalid$/;
const placeholderEmail = (discordId: string) => `${discordId}@discord.invalid`;

/**
 * Вход через Discord (Better Auth). Берём Discord ID, имя и аватар (scope identify, без email) и разрешение
 * видеть карточку человека на сервере EMS (guilds.members.read): ник и роли. Бота на сервере EMS нет —
 * так сайт узнаёт, кто сотрудник (ems-member-sync.ts): сразу при входе и потом раз в 15 минут.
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
        // input: false — пользователь не может сменить себе Discord ID через API Better Auth. Поэтому из
        // mapProfileToUser поле отбрасывается, и required тут нельзя: заполняет хук ниже, колонка NOT NULL.
        discordId: { type: "string", required: false, input: false },
      },
    },
    account: { encryptOAuthTokens: true },
    socialProviders: {
      discord: {
        clientId: env.discordClientId,
        clientSecret: env.discordClientSecret,
        disableDefaultScope: true,
        scope: [...DISCORD_SCOPES],
        // Better Auth требует email; настоящий не спрашиваем — подставляем заведомо несуществующий адрес.
        mapProfileToUser: (profile) => ({
          email: placeholderEmail(profile.id),
          emailVerified: false,
          name: profile.global_name || profile.username,
        }),
      },
    },
    databaseHooks: {
      account: {
        update: {
          // Better Auth при входе обновляет токены, но не scope (меняет его только linkSocial). Вход всегда
          // просит DISCORD_SCOPES, и Discord выдаёт ровно их: свежий токен без scope — значит, с ними.
          before: async (account) =>
            account.accessToken && account.scope === undefined
              ? { data: { ...account, scope: DISCORD_SCOPES.join(",") } }
              : undefined,
        },
      },
      session: {
        create: {
          // Вошёл — сразу сверить роли на сервере EMS: первая же страница откроется с нужными правами.
          after: async (session) => {
            const discordId = await getDiscordIdOfUser(getDb(), session.userId);
            if (discordId)
              await syncEmsMember(session.userId, discordId, { force: true }).catch(() => undefined);
          },
        },
      },
      user: {
        create: {
          // Discord ID — из заглушки email, которую ставит mapProfileToUser: Better Auth отдаёт хуку только
          // поля пользователя, без профиля Discord.
          before: async (user) => {
            const match = PLACEHOLDER_EMAIL.exec(user.email);
            if (!match) throw new Error("Пользователь сайта создаётся только через вход Discord");
            return { data: { ...user, discordId: match[1] } };
          },
        },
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
