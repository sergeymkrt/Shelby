/** Ник по данным личного дела (utils/nickname.py старого бота). */
import { PY_SPLIT, pyStrip } from "./validators";

export const MAX_NICK_LENGTH = 32; // лимит ника на сервере в Discord

const pySplit = (text: string) => text.split(PY_SPLIT).filter(Boolean);
const chars = (text: string) => Array.from(text);

/** Python str.rstrip() без аргументов. */
function pyRstrip(text: string): string {
  const stripped = pyStrip(`x${text}`);
  return stripped.slice(1);
}

function build(game: string, name: string): string {
  if (game && name) return `${game} | ${name}`;
  return game || name;
}

/**
 * Ник по формату «Ник в игре (полностью) | Имя», например «Atario Shelby | Трофим».
 * Из настоящего имени берётся первое слово. Если не влезает в 32 символа, сначала укорачивается имя,
 * затем игровой ник.
 */
export function generateNickname(
  gameNick: string | null | undefined,
  realName: string | null | undefined,
): string | null {
  let game = pySplit(String(gameNick ?? "")).join(" ");
  let name = pySplit(String(realName ?? ""))[0] ?? "";
  if (!game && !name) return null;

  let candidate = build(game, name);
  while (chars(candidate).length > MAX_NICK_LENGTH && chars(name).length > 1) {
    name = chars(name).slice(0, -1).join("");
    candidate = build(game, name);
  }
  while (chars(candidate).length > MAX_NICK_LENGTH && game) {
    game = pyRstrip(chars(game).slice(0, -1).join(""));
    candidate = build(game, name);
  }
  return chars(candidate).slice(0, MAX_NICK_LENGTH).join("");
}

/** Ник по данным личного дела или заявки (строки users / applications). */
export function profileNickname(row: { inGameNick: string | null; realName: string | null }): string | null {
  return generateNickname(row.inGameNick, row.realName);
}
