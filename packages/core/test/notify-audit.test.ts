import { describe, expect, it } from "vitest";
import {
  isLogDisabled,
  LOG_ACTION_LABELS,
  LOG_CATEGORIES,
  LOG_EVENTS,
  notifyTemplate,
  NOTIFY_SPECS,
  ratingPages,
  renderNotify,
  Setting,
  unknownNotifyVars,
} from "../src";
import {
  checkFamilyField,
  FAMILY_FIELDS,
  type FamilyCheckContext,
  isTimezone,
  mergeFamilySetting,
  readFamilyField,
} from "../src/site";

const ctx: FamilyCheckContext = {
  roles: new Map(),
  channels: new Map(),
  members: new Set(),
  familyRoleId: null,
};
const field = (key: string) => FAMILY_FIELDS.get(key)!;

describe("оповещения", () => {
  it("умолчания повторяют прежнее поведение бота", () => {
    expect(notifyTemplate("warn", undefined)).toEqual({
      enabled: true,
      title: "Выдан выговор в семье Shelby",
      text: "{reason}",
      color: null,
    });
    expect(notifyTemplate("ban", null).enabled).toBe(true);
    expect(notifyTemplate("kick", {}).enabled).toBe(false);
    expect(notifyTemplate("mute", {}).enabled).toBe(false);
  });
  it("сохранённое поверх умолчаний, пустое не затирает", () => {
    const t = notifyTemplate("kick", {
      kick: { enabled: true, title: " ", text: "Пока, {user}", color: 255 },
    });
    expect(t).toEqual({
      enabled: true,
      title: NOTIFY_SPECS.kick.defaults.title,
      text: "Пока, {user}",
      color: 255,
    });
  });
  it("переменные только своего вида", () => {
    expect(
      renderNotify("ban", "{user} {duration} {reason}", { user: "@a", duration: "1ч", reason: "r" }),
    ).toBe("@a {duration} r");
    expect(unknownNotifyVars("ban", "{reason} {duration} {x}")).toEqual(["duration", "x"]);
  });
  it("проверка шаблона с сайта", () => {
    const f = field("notify_templates.mute");
    expect(
      checkFamilyField(f, { enabled: "1", title: "Мут", text: "{duration}", color: "#ff0000" }, ctx),
    ).toEqual({
      value: { title: "Мут", color: 0xff0000, enabled: true, text: "{duration}" },
      log: "Оповещение «Мьют»: шаблон изменён, включено",
    });
    expect(checkFamilyField(f, { title: "Мут", text: "{static}" }, ctx)).toHaveProperty("error");
    expect(checkFamilyField(f, { title: "", text: "x" }, ctx)).toHaveProperty("error");
    const w = field("notify_templates.welcome");
    expect(checkFamilyField(w, { title: "Привет на {server}", color: "" }, ctx)).toEqual({
      value: { title: "Привет на {server}" },
      log: "Оповещение «Приветствие нового участника»: шаблон изменён",
    });
    expect(readFamilyField(f, undefined)).toEqual({
      enabled: "",
      title: NOTIFY_SPECS.mute.defaults.title,
      text: NOTIFY_SPECS.mute.defaults.text,
      color: "",
    });
  });
});

describe("аудит", () => {
  it("каталог событий: все категории, у событий есть подписи", () => {
    expect(Object.keys(LOG_EVENTS).sort()).toEqual([...LOG_CATEGORIES].sort());
    for (const list of Object.values(LOG_EVENTS))
      for (const a of list) expect(LOG_ACTION_LABELS[a] ?? a).toBeTruthy();
  });
  it("выключение категории и события", () => {
    const raw = { warnings: ["*"], points: ["points_added"] };
    expect(isLogDisabled(raw, "warnings", "warning_issued")).toBe(true);
    expect(isLogDisabled(raw, "points", "points_added")).toBe(true);
    expect(isLogDisabled(raw, "points", "points_removed")).toBe(false);
    expect(isLogDisabled(null, "points", "points_added")).toBe(false);
  });
  it("поле категории на сайте", () => {
    const f = field(`${Setting.LOG_DISABLED}.points`);
    expect(checkFamilyField(f, ["points_set", "*"], ctx)).toMatchObject({ value: ["*"] });
    expect(checkFamilyField(f, [], ctx)).toMatchObject({ value: null });
    expect(checkFamilyField(f, ["nope"], ctx)).toHaveProperty("error");
    expect(mergeFamilySetting(Setting.LOG_DISABLED, { points: ["*"] }, { points: null })).toBeNull();
  });
});

describe("общие", () => {
  it("цвет и часовой пояс", () => {
    const c = field(Setting.SYSTEM_COLOR);
    expect(checkFamilyField(c, "#00FF00", ctx)).toMatchObject({ value: 0x00ff00 });
    expect(checkFamilyField(c, "", ctx)).toMatchObject({ value: null });
    expect(checkFamilyField(c, "green", ctx)).toHaveProperty("error");
    expect(readFamilyField(c, 0x123456)).toBe("#123456");
    const tz = field(Setting.SERVER_TIMEZONE);
    expect(isTimezone("Asia/Yerevan")).toBe(true);
    expect(checkFamilyField(tz, "Mars/Base", ctx)).toHaveProperty("error");
    expect(readFamilyField(tz, undefined)).toBe("Europe/Moscow");
  });
  it("рейтинг: места, медали, пустой список", () => {
    const pages = ratingPages([
      { discordId: "1", inGameNick: "A", static: "111", points: 120 },
      { discordId: "2", inGameNick: null, static: null, points: null },
      { discordId: "3", inGameNick: "C", static: null, points: 90 },
      { discordId: "4", inGameNick: "D", static: null, points: 80 },
    ]);
    expect(pages).toEqual([
      "🥇 <@1> — A (111) — **120**\n🥈 <@2> — **0**\n🥉 <@3> — C — **90**\n**4.** <@4> — D — **80**",
    ]);
    expect(ratingPages([])).toEqual(["В семье пока нет участников с личным делом."]);
  });
});
