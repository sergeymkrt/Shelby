import { GUEST, type SiteViewer } from "@shelby/core/site";
import { describe, expect, it } from "vitest";
import { hubOf, navTree } from "../src/components/shell/nav";
import { sectionOf } from "../src/lib/pages";

const pm: SiteViewer = {
  ...GUEST,
  signedIn: true,
  ems: true,
  departments: ["PM"],
  closed: ["/ems/work/exams", "/ems/work/reports", "/ems/psid/checks"],
};
const labels = (v: SiteViewer) => navTree("ems", v).sections.map((s) => s.items.map((i) => i.label));

describe("меню сотрудника EMS", () => {
  it("у обычного сотрудника — восемь пунктов, одним списком", () => {
    expect(labels(pm)).toEqual([
      [
        "Главная EMS",
        "Заявления",
        "Карьера",
        "Моя служба",
        "Календарь",
        "Мой отдел · PM",
        "База знаний",
        "О EMS",
      ],
    ]);
  });

  it("свой отдел — первая вкладка", () => {
    const psid = navTree("ems", { ...pm, departments: ["PSID"], closed: [] });
    const hub = psid.sections[0]!.items.find((i) => i.label.startsWith("Мой отдел"))!;
    expect(hub.href).toBe("/ems/psid");
    expect(hub.tabs!.slice(0, 2).map((t) => t.href)).toEqual(["/ems/psid", "/ems/psid/checks"]);
  });

  it("проверяющему — ещё раздел проверки", () => {
    const tree = navTree("ems", { ...pm, emsStaff: true });
    expect(tree.sections.map((s) => s.label)).toEqual([undefined, "Проверка и управление"]);
  });

  it("CD: без личных разделов, вместо них — управление", () => {
    const tree = navTree("ems", { ...pm, emsStaff: true, departments: [], closed: [], chief: true });
    const [main, work] = tree.sections.map((s) => s.items.map((i) => i.label));
    expect(main).not.toContain("Карьера");
    expect(main).not.toContain("Моя служба");
    expect(work).toEqual(expect.arrayContaining(["Вакансии", "Дежурства", "Терапевт"]));
  });

  it("вкладки: своя страница, вложенная и без раздела", () => {
    const tree = navTree("ems", pm);
    expect(hubOf(tree, "/ems/me/exams")).toMatchObject({
      hub: { label: "Карьера" },
      active: "/ems/me/exams",
    });
    expect(hubOf(tree, "/ems/licenses/5")).toMatchObject({
      hub: { label: "О EMS" },
      active: "/ems/licenses",
    });
    expect(hubOf(tree, "/calendar")).toBeNull();
  });

  it("главная Shelby — не в EMS; другие общие страницы у сотрудника — в кабинете", () => {
    expect(sectionOf("/", pm)).toBe("general");
    expect(sectionOf("/calendar", pm)).toBe("ems");
    expect(sectionOf("/", GUEST)).toBe("general");
    expect(
      navTree("ems", GUEST)
        .sections.flatMap((s) => s.items)
        .every((i) => !i.tabs),
    ).toBe(true);
  });
});
