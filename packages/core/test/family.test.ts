import { describe, expect, it } from "vitest";
import {
  canOpen,
  checkFamilyField,
  FAMILY_FIELDS,
  FAMILY_SETTINGS,
  type FamilyCheckContext,
  GUEST,
  parseFamilyBotJob,
  readFamilyField,
  resolveFamilyActor,
} from "../src/site";
import { dumpsPy } from "../src";

const field = (key: string) => FAMILY_FIELDS.get(key)!;

const ctx: FamilyCheckContext = {
  roles: new Map([
    ["100", { name: "Shelby", assignable: true }],
    ["200", { name: "Leader", assignable: false }],
    ["300", { name: "Новичок", assignable: true }],
  ]),
  channels: new Map([
    ["10", { name: "общий", type: 0 }],
    ["11", { name: "новости", type: 5 }],
    ["12", { name: "предложения", type: 15 }],
  ]),
  members: new Set(["1488650733023789227"]),
  familyRoleId: "100",
};

describe("resolveFamilyActor", () => {
  const settings = { familyRoleId: "100", managementRoleIds: new Set(["200"]) };

  it("семейная роль — участник, роль руководства — ещё и руководство", () => {
    expect(resolveFamilyActor({ roleIds: ["100"], ...settings })).toEqual({ member: true, lead: false });
    expect(resolveFamilyActor({ roleIds: ["200"], ...settings })).toEqual({ member: true, lead: true });
    expect(resolveFamilyActor({ roleIds: ["300"], ...settings })).toEqual({ member: false, lead: false });
  });

  it("без семейной роли в настройках участник — только руководство", () => {
    expect(
      resolveFamilyActor({ roleIds: ["100"], familyRoleId: null, managementRoleIds: new Set() }),
    ).toEqual({
      member: false,
      lead: false,
    });
  });

  it("настройки бота открывает только руководство семьи", () => {
    const signedIn = { ...GUEST, signedIn: true };
    expect(canOpen({ ...signedIn, family: true }, "family-lead")).toBe(false);
    expect(canOpen({ ...signedIn, familyLead: true }, "family-lead")).toBe(true);
    expect(canOpen({ ...signedIn, familyLead: true }, "family")).toBe(true);
  });
});

describe("checkFamilyField", () => {
  it("канал: ID пишется числом, как у бота; тип канала проверяется", () => {
    const result = checkFamilyField(field("news_channel_id"), "11", ctx);
    expect(result).toEqual({ value: 11n, log: "Канал новостей: <#11>" });
    expect(dumpsPy((result as { value: unknown }).value)).toBe("11");
    expect(checkFamilyField(field("news_channel_id"), "12", ctx)).toEqual({
      error: "Канал новостей: канал такого типа здесь не подходит.",
    });
    expect(checkFamilyField(field("news_channel_id"), "999", ctx)).toHaveProperty("error");
    expect(checkFamilyField(field("news_channel_id"), "", ctx)).toEqual({
      error: "Канал новостей: выбери канал.",
    });
  });

  it("канал, который можно очистить, удаляет настройку", () => {
    expect(checkFamilyField(field("birthday_channel_id"), "", ctx)).toEqual({
      value: null,
      log: "Канал поздравлений: выключить",
    });
  });

  it("роль, которую выдаёт бот, должна быть ниже его роли", () => {
    expect(checkFamilyField(field("family_role_id"), "200", ctx)).toHaveProperty("error");
    expect(checkFamilyField(field("family_role_id"), "100", ctx)).toEqual({
      value: 100n,
      log: "Семейная роль: <@&100>",
    });
    // Роли руководства бот не выдаёт: иерархия не важна.
    expect(checkFamilyField(field("management_role_ids"), ["200"], ctx)).toEqual({
      value: [200n],
      log: "Руководство: <@&200>",
    });
  });

  it("доп. роли: не семейная роль; пустой список удаляет настройку", () => {
    expect(checkFamilyField(field("family_extra_role_ids"), ["100"], ctx)).toEqual({
      error: "Доп. роли при принятии: «Shelby» уже обязательная семейная роль.",
    });
    expect(checkFamilyField(field("family_extra_role_ids"), ["300", "300"], ctx)).toEqual({
      value: [300n],
      log: "Доп. роли при принятии: <@&300>",
    });
    expect(checkFamilyField(field("autorole_ids"), [], ctx)).toEqual({
      value: null,
      log: "Автороли: список очищен",
    });
  });

  it("Chief рекрутёров — участник сервера семьи; 19-значный ID не теряет точность", () => {
    const result = checkFamilyField(field("chief_recruiter_id"), "1488650733023789227", ctx);
    expect(dumpsPy((result as { value: unknown }).value)).toBe("1488650733023789227");
    expect(checkFamilyField(field("chief_recruiter_id"), "42", ctx)).toHaveProperty("error");
    expect(checkFamilyField(field("chief_recruiter_id"), "", ctx)).toEqual({
      value: null,
      log: "Chief рекрутёров: убран",
    });
  });

  it("текст, время и минуты — как формы /настройки", () => {
    expect(checkFamilyField(field("birthday_text"), "  ", ctx)).toHaveProperty("error");
    expect(checkFamilyField(field("birthday_text"), " С днём рождения, {user}! ", ctx)).toEqual({
      value: "С днём рождения, {user}!",
      log: "Текст поздравления: изменён",
    });
    expect(checkFamilyField(field("birthday_time"), "9:05", ctx)).toEqual({
      value: "09:05",
      log: "Время поздравления по Москве: 09:05",
    });
    expect(checkFamilyField(field("birthday_time"), "25:00", ctx)).toHaveProperty("error");
    expect(checkFamilyField(field("verify_cooldown_minutes"), "60", ctx)).toMatchObject({ value: 60 });
    expect(checkFamilyField(field("verify_cooldown_minutes"), "-1", ctx)).toHaveProperty("error");
  });

  it("роли рангов: словарь ранг → ID, пустые ранги не пишутся", () => {
    expect(checkFamilyField(field("roster_roles"), { leader: "200", fresh: "300", mains: "" }, ctx)).toEqual({
      value: { leader: 200n, fresh: 300n },
      log: "Роли рангов: Leader — <@&200>, Fresh Faces — <@&300>",
    });
    expect(checkFamilyField(field("roster_roles"), {}, ctx)).toEqual({
      value: null,
      log: "Роли рангов: все роли убраны",
    });
  });
});

describe("readFamilyField", () => {
  it("значения из базы в форму, без настройки — по умолчанию", () => {
    expect(readFamilyField(field("news_channel_id"), 11)).toBe("11");
    expect(readFamilyField(field("news_channel_id"), undefined)).toBe("");
    expect(readFamilyField(field("autorole_ids"), [1, "2", "x"])).toEqual(["1", "2"]);
    expect(readFamilyField(field("welcome_dm_enabled"), undefined)).toBe(true);
    expect(readFamilyField(field("blacklist_ping"), false)).toBe(false);
    expect(readFamilyField(field("birthday_time"), undefined)).toBe("10:00");
    expect(readFamilyField(field("verify_cooldown_minutes"), undefined)).toBe("0");
    expect(readFamilyField(field("roster_roles"), { leader: 5, unknown: 6 })).toEqual({ leader: "5" });
  });

  it("у каждого поля есть ключ из настроек бота, ключи не повторяются", () => {
    const keys = FAMILY_SETTINGS.flatMap((s) => s.fields.map((f) => f.key));
    expect(new Set(keys).size).toBe(keys.length);
    expect(FAMILY_FIELDS.size).toBe(keys.length);
  });
});

describe("parseFamilyBotJob", () => {
  it("отбрасывает лишнее", () => {
    expect(parseFamilyBotJob({ changes: ["a", 1], effects: ["roster", "roster", "nope"] })).toEqual({
      changes: ["a"],
      effects: ["roster"],
    });
    expect(parseFamilyBotJob(null)).toEqual({ changes: [], effects: [] });
  });
});
