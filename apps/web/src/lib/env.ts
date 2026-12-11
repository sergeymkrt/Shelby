import "server-only";

/**
 * Переменные окружения сайта (apps/web/.env.example). Читаются при первом обращении, а не при сборке:
 * `next build` проходит без них.
 */
export interface WebEnv {
  databaseUrl: string;
  authSecret: string;
  authUrl: string;
  discordClientId: string;
  discordClientSecret: string;
  /** Технические администраторы: Discord ID, права не зависят от ролей. */
  adminIds: ReadonlySet<string>;
}

const REQUIRED = [
  "DATABASE_URL",
  "BETTER_AUTH_SECRET",
  "BETTER_AUTH_URL",
  "DISCORD_CLIENT_ID",
  "DISCORD_CLIENT_SECRET",
] as const;

/** Каких переменных не хватает для входа; пусто — всё задано. */
export function missingEnv(): string[] {
  return REQUIRED.filter((k) => !process.env[k]?.trim());
}

export function readEnv(): WebEnv {
  const missing = missingEnv();
  if (missing.length)
    throw new Error(`Не заданы переменные сайта: ${missing.join(", ")} (apps/web/.env.example)`);
  return {
    databaseUrl: process.env.DATABASE_URL!.trim(),
    authSecret: process.env.BETTER_AUTH_SECRET!.trim(),
    authUrl: process.env.BETTER_AUTH_URL!.trim(),
    discordClientId: process.env.DISCORD_CLIENT_ID!.trim(),
    discordClientSecret: process.env.DISCORD_CLIENT_SECRET!.trim(),
    adminIds: parseAdminIds(process.env.SITE_ADMIN_IDS),
  };
}

/** `SITE_ADMIN_IDS=123, 456` → {"123", "456"}; не цифры пропускаем. */
export function parseAdminIds(value: string | undefined): ReadonlySet<string> {
  return new Set(
    (value ?? "")
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter((s) => /^\d{17,20}$/.test(s)),
  );
}

/**
 * ID сервера EMS в Discord: по нему сайт спрашивает у Discord ник и роли вошедшего (ems-member-sync.ts) и
 * строит ссылку на голосовой канал экзамена. Без него сайт не знает, кто сотрудник.
 */
export function emsServerId(): string | null {
  const v = process.env.EMS_SERVER_ID?.trim() ?? "";
  return /^\d{17,20}$/.test(v) ? v : null;
}
