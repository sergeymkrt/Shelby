/** Повышение после смены фамилии: панель, заявка, какие роли снимаются. */
import { parseGivenRoles, type PromotionRequestRow } from "@shelby/db";
import { describe, expect, it } from "vitest";
import { decisionTitle } from "../src/modules/promotions";
import { BUTTON_PANEL_KINDS } from "../src/shared/panelLocations";
import { BUTTON_PANELS } from "../src/shared/panels";
import {
  APPLY_ID,
  panelPayload,
  requestComponents,
  requestEmbed,
  rolesToRemove,
  screenshotFileName,
} from "../src/shared/promotions";

const row = (patch: Partial<PromotionRequestRow> = {}) =>
  ({
    id: 7,
    userId: "1488650733023789227",
    oldNick: "Tommy Smith",
    newNick: "Tommy Shelby",
    screenshotName: "screenshot.png",
    status: "PENDING",
    reviewedBy: null,
    reviewComment: null,
    ...patch,
  }) as PromotionRequestRow;

const customIds = (components: { toJSON(): { components: unknown[] } }[]) =>
  components.flatMap((r) => (r.toJSON().components as { custom_id?: string }[]).map((c) => c.custom_id));

describe("повышение после смены фамилии", () => {
  it("панель с одной кнопкой promo:apply", () => {
    const payload = panelPayload();
    expect(customIds(payload.components)).toEqual([APPLY_ID]);
    expect(APPLY_ID).toBe("promo:apply");
  });

  it("заявка: ник, ник на сервере, скриншот вложением, кнопки решения", () => {
    const json = requestEmbed(row(), "Томас").toJSON();
    expect(json.title).toBe("⬆️ Повышение · заявка #7");
    expect(json.description).toBe("<@1488650733023789227>");
    const fields = Object.fromEntries((json.fields ?? []).map((f) => [f.name, f.value]));
    expect(fields["Ник в деле"]).toBe("`Tommy Smith`");
    expect(fields["Новый ник"]).toBe("`Tommy Shelby`");
    expect(fields["Ник на сервере"]).toBe("`Tommy Shelby | Томас`");
    expect(fields["Статус"]).toBe("⏳ Ждёт решения");
    expect(json.image?.url).toBe("attachment://screenshot.png");
    expect(customIds(requestComponents(row()))).toEqual(["promo:approve:7", "promo:reject:7"]);
  });

  it("решённая заявка: роли, решение, без кнопок", () => {
    const approved = row({ status: "APPROVED", reviewedBy: "42" });
    const json = requestEmbed(approved, null, ["100", "200"]).toJSON();
    const fields = Object.fromEntries((json.fields ?? []).map((f) => [f.name, f.value]));
    expect(fields["Выданы роли"]).toBe("<@&100>, <@&200>");
    expect(fields["Решение"]).toBe("<@42>");
    expect(fields["Статус"]).toBe("✅ Одобрена");
    expect(requestComponents(approved)).toEqual([]);

    const rejected = requestEmbed(
      row({ status: "REJECTED", reviewedBy: "42", reviewComment: "Не видно фамилии" }),
    ).toJSON();
    expect(rejected.fields?.find((f) => f.name === "Решение")?.value).toBe("<@42>: Не видно фамилии");
  });

  it("снимаются роль 1 ранга и невыбранные доп. роли, чужие роли не трогаются", () => {
    const member = ["family", "rank1", "extraA", "extraB", "other"];
    expect(rolesToRemove(member, ["extraA", "extraB", "extraC"], "rank1", ["extraB"])).toEqual([
      "rank1",
      "extraA",
    ]);
    expect(rolesToRemove(member, ["extraA"], null, ["extraA"])).toEqual([]);
    // Роль 1 ранга, выбранная при повышении, остаётся.
    expect(rolesToRemove(member, ["rank1", "extraA"], "rank1", ["rank1"])).toEqual(["extraA"]);
  });

  it("имя файла скриншота: расширение загруженного файла или png", () => {
    expect(screenshotFileName("УДО.JPG")).toBe("screenshot.jpg");
    expect(screenshotFileName("image")).toBe("screenshot.png");
    expect(screenshotFileName("weird.ex t")).toBe("screenshot.png");
  });

  it("выданные роли читаются из колонки, мусор — пустой список", () => {
    expect(parseGivenRoles('["1","2"]')).toEqual(["1", "2"]);
    expect(parseGivenRoles(null)).toEqual([]);
    expect(parseGivenRoles("oops")).toEqual([]);
  });

  it("ЛС: заголовок по решению", () => {
    expect(decisionTitle(true)[0]).toBe("⬆️ Заявка на повышение одобрена");
    expect(decisionTitle(false)[0]).toBe("⬆️ Заявка на повышение отклонена");
  });

  it("панель повышения обновляется /панели-обновить", () => {
    expect(BUTTON_PANEL_KINDS).toContain("promotions");
    expect(BUTTON_PANELS.promotions.customIds).toEqual([APPLY_ID]);
  });
});
