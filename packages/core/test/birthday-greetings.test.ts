/** Пожелания и гифки ко дню рождения: без повторов, пока не пройдёт весь список. */
import { describe, expect, it } from "vitest";
import {
  BIRTHDAY_GIFS,
  BIRTHDAY_WISHES,
  parseBirthdayUsed,
  pickGreeting,
  type BirthdayUsed,
} from "../src/index";

describe("поздравления с днём рождения", () => {
  it("в списках нет дублей", () => {
    expect(new Set(BIRTHDAY_WISHES).size).toBe(BIRTHDAY_WISHES.length);
    expect(new Set(BIRTHDAY_GIFS.map(([id]) => id)).size).toBe(BIRTHDAY_GIFS.length);
  });

  it("весь круг без повторов, новый — не с того же", () => {
    let used: BirthdayUsed = { wishes: [], gifs: [] };
    const wishes: string[] = [];
    const gifs: string[] = [];
    for (let i = 0; i <= BIRTHDAY_WISHES.length; i++) {
      const pick = pickGreeting(used);
      wishes.push(pick.wish);
      gifs.push(pick.gif);
      used = pick.used;
    }
    expect(new Set(wishes.slice(0, -1)).size).toBe(BIRTHDAY_WISHES.length);
    expect(new Set(gifs.slice(0, BIRTHDAY_GIFS.length)).size).toBe(BIRTHDAY_GIFS.length);
    expect(wishes.at(-1)).not.toBe(wishes.at(-2));
    expect(gifs[BIRTHDAY_GIFS.length]).not.toBe(gifs[BIRTHDAY_GIFS.length - 1]);
    expect(used.wishes).toHaveLength(1);
  });

  it("нет настройки или она испорчена — начинаем с чистого листа", () => {
    expect(parseBirthdayUsed(undefined)).toEqual({ wishes: [], gifs: [] });
    expect(parseBirthdayUsed({ wishes: "x", gifs: ["a"] })).toEqual({ wishes: [], gifs: ["a"] });
  });
});
