import { describe, expect, it } from "vitest";
import {
  BOT_TABS,
  canOpen,
  checkFamilyField,
  contractTemplateExample,
  familyRawValue,
  familySettingKey,
  mergeFamilySetting,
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
    expect(resolveFamilyActor({ roleIds: ["100"], ...settings })).toEqual({
      member: true,
      lead: false,
      botAdmin: false,
    });
    expect(resolveFamilyActor({ roleIds: ["200"], ...settings })).toEqual({
      member: true,
      lead: true,
      botAdmin: true,
    });
    expect(resolveFamilyActor({ roleIds: ["300"], ...settings })).toEqual({
      member: false,
      lead: false,
      botAdmin: false,
    });
  });

  it("без семейной роли в настройках участник — только руководство", () => {
    expect(
      resolveFamilyActor({ roleIds: ["100"], familyRoleId: null, managementRoleIds: new Set() }),
    ).toEqual({
      member: false,
      lead: false,
      botAdmin: false,
    });
  });

  it("панель бота: доверенные роли и список людей; оба пусты — руководство", () => {
    const admins = { ...settings, adminRoleIds: new Set(["500"]), adminUserIds: new Set(["42"]) };
    expect(resolveFamilyActor({ roleIds: ["200"], ...admins }).botAdmin).toBe(false);
    expect(resolveFamilyActor({ roleIds: ["500"], ...admins }).botAdmin).toBe(true);
    expect(resolveFamilyActor({ roleIds: [], discordId: "42", ...admins }).botAdmin).toBe(true);
    expect(resolveFamilyActor({ roleIds: [], discordId: "43", ...admins }).botAdmin).toBe(false);
    const onlyUsers = { ...settings, adminRoleIds: new Set<string>(), adminUserIds: new Set(["42"]) };
    expect(resolveFamilyActor({ roleIds: ["200"], ...onlyUsers }).botAdmin).toBe(false);
  });

  it("панель бота открывает только её администратор (и техадминистратор)", () => {
    const signedIn = { ...GUEST, signedIn: true };
    expect(canOpen({ ...signedIn, familyLead: true }, "bot-admin")).toBe(false);
    expect(canOpen({ ...signedIn, botAdmin: true }, "bot-admin")).toBe(true);
    expect(canOpen({ ...signedIn, admin: true }, "bot-admin")).toBe(true);
  });

  it("настройки бота открывает только руководство семьи", () => {
    const signedIn = { ...GUEST, signedIn: true };
    expect(canOpen({ ...signedIn, family: true }, "family-lead")).toBe(false);
    expect(canOpen({ ...signedIn, familyLead: true }, "family-lead")).toBe(true);
    expect(canOpen({ ...signedIn, familyLead: true }, "family")).toBe(true);
  });
});

describe("checkFamilyField", () => {
  it("люди: Discord ID списком чисел, не ID — ошибка", () => {
    const f = field("site_admin_user_ids");
    expect(checkFamilyField(f, ["123456789012345678", "123456789012345678"], ctx)).toEqual({
      value: [123456789012345678n],
      log: "Доверенные администраторы: <@123456789012345678>",
    });
    expect(checkFamilyField(f, ["abc"], ctx)).toHaveProperty("error");
    expect(checkFamilyField(f, [], ctx)).toEqual({
      value: null,
      log: "Доверенные администраторы: список очищен",
    });
  });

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

  it("действия контрактов и файлы лога: битые отбрасываются", () => {
    const M = "920000000000000002";
    expect(
      parseFamilyBotJob({
        changes: [],
        effects: [],
        logs: [
          {
            category: "contracts",
            action: "contract_payout",
            message: "m",
            files: [
              ["a.txt", "x"],
              ["b", 1],
            ],
          },
        ],
        contracts: [
          { op: "reviewed", reportId: 1 },
          { op: "dm", memberId: M, kind: "approved", reportId: 2 },
          { op: "dm", memberId: "123", kind: "approved", reportId: 2 },
          { op: "close", reportIds: [3, "4", 0], remove: true },
          { op: "close", reportIds: [] },
          { op: "drop", reportId: 1 },
        ],
      }),
    ).toEqual({
      changes: [],
      effects: [],
      logs: [
        {
          category: "contracts",
          action: "contract_payout",
          message: "m",
          user: null,
          files: [["a.txt", "x"]],
        },
      ],
      contracts: [
        { op: "reviewed", reportId: 1 },
        { op: "dm", memberId: M, kind: "approved", reportId: 2 },
        { op: "close", reportIds: [3], remove: true },
      ],
    });
  });
});

describe("веб-панель бота: свойства JSON-настроек", () => {
  it("каждый раздел — на своей вкладке, ключи полей не повторяются", () => {
    const keys = FAMILY_SETTINGS.flatMap((s) => s.fields.map((f) => f.key));
    expect(new Set(keys).size).toBe(keys.length);
    for (const s of FAMILY_SETTINGS) expect(BOT_TABS.some((t) => t.key === s.tab)).toBe(true);
  });

  it("баллы: значение из punishments, без настройки — как у бота", () => {
    const f = field("punishments.start_points");
    expect(familySettingKey(f)).toBe("punishments");
    expect(readFamilyField(f, familyRawValue(f, undefined))).toBe("100");
    expect(readFamilyField(f, familyRawValue(f, { start_points: 50 }))).toBe("50");
    const low = field("punishments.low_points");
    expect(readFamilyField(low, familyRawValue(low, {}))).toBe("");
    expect(checkFamilyField(low, "", ctx)).toEqual({ value: null, log: "Порог «мало баллов»: выключено" });
    expect(checkFamilyField(f, "-1", ctx)).toHaveProperty("error");
  });

  it("слияние сохраняет чужие свойства, null удаляет свойство", () => {
    expect(mergeFamilySetting("punishments", { warn_alert: 3, x: 1 }, { low_points: 5 })).toEqual({
      warn_alert: 3,
      x: 1,
      low_points: 5,
    });
    expect(mergeFamilySetting("faction_roles", { EMS: 1n }, { EMS: null })).toBeNull();
  });

  it("контракты: проверка по SPECS, запись — все поля, как у бота", () => {
    const title = field("contracts.panel_title");
    expect(checkFamilyField(title, "  Сдать отчёт ", ctx)).toEqual({
      value: "Сдать отчёт",
      log: "Заголовок панели: Сдать отчёт",
    });
    expect(checkFamilyField(field("contracts.top_size"), "99", ctx)).toHaveProperty("error");
    expect(checkFamilyField(field("contracts.color_pending"), "#ff0000", ctx)).toMatchObject({
      value: 0xff0000,
    });
    expect(checkFamilyField(field("contracts.report_channel_id"), "12", ctx)).toHaveProperty("error");
    const merged = mergeFamilySetting("contracts", { top_size: 5, junk: 1 }, { panel_title: "X" }) as Record<
      string,
      unknown
    >;
    expect(merged.top_size).toBe(5);
    expect(merged.panel_title).toBe("X");
    expect(merged).not.toHaveProperty("junk");
    expect(readFamilyField(field("contracts.color_pending"), 0xe67e22)).toBe("#e67e22");
    expect(contractTemplateExample("payout_line_template", "{staticId};{amount}")).toBe("123456;150000");
    expect(contractTemplateExample("payout_line_template", "{nope}")).toBeNull();
  });

  it("фильтр слов: список слов как у бота", () => {
    const words = field("word_filter.words");
    expect(checkFamilyField(words, "Спам*\nспам*\nЁлка", ctx)).toEqual({
      value: ["спам*", "елка"],
      log: "Слова: 2",
    });
    expect(readFamilyField(words, ["a", "b"])).toBe("a\nb");
  });
});
