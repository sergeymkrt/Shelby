import { describe, expect, it } from "vitest";
import {
  applyTestChange,
  parseTestComponent,
  TEST_MANAGED_ROLES,
  TEST_PRESETS,
  testNick,
  testPanelMessage,
} from "../src/test-panel";
import { TEST_DEPARTMENT_ROLE, TEST_ROLE } from "../src/test-roles";

const preset = (key: string) => TEST_PRESETS.find((p) => p.key === key)!;
const state = (roles: string[], rank: number | null = null) => ({ roles: new Set(roles), rank });

describe("тестовая панель", () => {
  it("образ ставит набор целиком и не трогает чужие роли", () => {
    const before = state(["Server Booster", TEST_DEPARTMENT_ROLE.PM, TEST_ROLE.chief], 16);
    const after = applyTestChange(before, { kind: "preset", preset: preset("had10") });
    expect([...after.roles].sort()).toEqual(
      ["Server Booster", TEST_ROLE.staff, TEST_DEPARTMENT_ROLE.HAD, TEST_ROLE.highStaff].sort(),
    );
    expect(after.rank).toBe(10);
  });

  it("сброс снимает все тестовые роли и ранг — гость", () => {
    const after = applyTestChange(state(["EMS", TEST_ROLE.staff, TEST_DEPARTMENT_ROLE.DI], 8), {
      kind: "reset",
    });
    expect([...after.roles]).toEqual(["EMS"]);
    expect(after.rank).toBeNull();
  });

  it("меню меняют одну часть: отдел, должности, ранг", () => {
    const base = state([TEST_ROLE.staff, TEST_DEPARTMENT_ROLE.PM, TEST_ROLE.highStaff], 10);
    const dept = applyTestChange(base, { kind: "department", department: "PSID" });
    expect(dept.roles.has(TEST_DEPARTMENT_ROLE.PM)).toBe(false);
    expect(dept.roles.has(TEST_DEPARTMENT_ROLE.PSID)).toBe(true);
    expect(dept.roles.has(TEST_ROLE.highStaff)).toBe(true);

    const pos = applyTestChange(base, { kind: "positions", roles: [TEST_ROLE.head, "Чужая роль"] });
    expect(pos.roles.has(TEST_ROLE.highStaff)).toBe(false);
    expect(pos.roles.has(TEST_ROLE.head)).toBe(true);
    expect(pos.roles.has("Чужая роль")).toBe(false);
    expect(pos.roles.has(TEST_DEPARTMENT_ROLE.PM)).toBe(true);

    expect(applyTestChange(base, { kind: "rank", rank: 3 })).toMatchObject({ rank: 3 });
  });

  it("разбор кнопок и меню", () => {
    expect(parseTestComponent("emstest:preset:pm5")).toMatchObject({ kind: "preset" });
    expect(parseTestComponent("emstest:preset:нет")).toBeNull();
    expect(parseTestComponent("emstest:dept", ["none"])).toEqual({ kind: "department", department: null });
    expect(parseTestComponent("emstest:rank", ["17"])).toEqual({ kind: "rank", rank: null });
    expect(parseTestComponent("emstest:rank", ["9"])).toEqual({ kind: "rank", rank: 9 });
    expect(parseTestComponent("ems:other")).toBeNull();
  });

  it("ник по формату: префикс по отделу или руководству, имя и Static сохраняются", () => {
    const pm = new Set([TEST_ROLE.staff, TEST_DEPARTMENT_ROLE.PM]);
    expect(testNick(pm, "IN | Томас Шелби | 104233", "tommy", "123456789012345678")).toBe(
      "PM | Томас Шелби | 104233",
    );
    expect(testNick(pm, null, "Sergei", "123456789012345678")).toBe("PM | Sergei Тест | 45678");
    const cd = new Set([TEST_ROLE.staff, TEST_DEPARTMENT_ROLE.HAD, TEST_ROLE.chief]);
    expect(testNick(cd, "HAD | Томас Шелби | 1", "x", "1")).toBe("CD | Томас Шелби | 1");
    expect(testNick(new Set(), "PM | Томас Шелби | 1", "x", "1")).toBeNull();
    expect(testNick(pm, null, "Очень Длинное Имя Пользователя", "1")!.length).toBeLessThanOrEqual(32);
  });

  it("панель укладывается в лимиты Discord: 5 рядов, по 5 кнопок, у образов роли из панели", () => {
    const rows = testPanelMessage().components!.map(
      (r) => ("toJSON" in r ? r.toJSON() : r) as unknown as { components: unknown[] },
    );
    expect(rows).toHaveLength(5);
    expect(rows.every((r) => r.components.length <= 5)).toBe(true);
    for (const p of TEST_PRESETS) expect(p.positions.every((r) => TEST_MANAGED_ROLES.has(r))).toBe(true);
  });
});
