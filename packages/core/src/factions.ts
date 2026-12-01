/** Фракции из анкеты (utils/factions.py): каноническое название без учёта регистра. */
import { casefold } from "./casefold";
import { FACTION_CHOICES } from "./config";
import { pyStrip } from "./validators";

/** Каноническое название фракции из списка (или «Не состою») либо null. Регистр не важен. */
export function normalizeFaction(value: string | null | undefined): string | null {
  const text = casefold(pyStrip(String(value ?? "")));
  return FACTION_CHOICES.find((name) => casefold(name) === text) ?? null;
}
