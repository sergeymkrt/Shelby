import { describe, expect, it } from "vitest";
import { NOT_IN_SNAPSHOT, SNAPSHOT_TABLES, snapshotDdl } from "./snapshot-schema";

const table = (name: string) => SNAPSHOT_TABLES.find((t) => t.name === name)!;

describe("схема снимка бэкапа из schema.ts", () => {
  it("32 таблицы бота семьи, настройки, права, журнал, формы, устав, цены, ранги, лицензии, документы и база знаний EMS, личные настройки, замечания, родители раньше дочерних", () => {
    const names = SNAPSHOT_TABLES.map((t) => t.name);
    expect(names).toHaveLength(95);
    for (const t of [
      "ems_settings",
      "ems_role_map",
      "ems_grants",
      "ems_audit_log",
      "site_content",
      "site_notifications",
      "ems_forms",
      "ems_submissions",
      "ems_submission_ratings",
      "ems_submission_rating_events",
      "ems_norms",
      "ems_actions",
      "ems_punishments",
      "ems_punishment_events",
      "ems_punishment_requests",
      "ems_absences",
      "ems_absence_approvals",
      "ems_absence_events",
      "ems_briefings",
      "ems_truancy_routes",
      "ems_truancy_checks",
      "ems_truancy_events",
      "ems_discord_posts",
      "ems_work_requests",
      "ems_work_reports",
      "ems_exams",
      "ems_psid_slots",
      "ems_psid_checks",
      "ems_duties",
      "ems_qualifications",
      "ems_staff_events",
      "ems_vacancies",
      "ems_media",
      "ems_charter_articles",
      "ems_cheatsheets",
      "ems_prices",
      "ems_ranks",
      "ems_rank_history",
      "ems_licenses",
      "ems_license_events",
      "ems_docs",
      "ems_doc_versions",
      "ems_doc_templates",
      "ems_kb_articles",
      "ems_kb_sections",
      "ems_kb_related",
      "site_user_prefs",
      "site_calendar_events",
      "site_calendar_rsvps",
      "site_calendar_reminders",
      "ems_premium_weeks",
      "ems_premium_overrides",
      "ems_service_since",
      "ems_honor",
      "site_feedback",
    ])
      expect(names).toContain(t);
    expect(names).not.toContain("ems_channels");
    const before = (a: string, b: string) => expect(names.indexOf(a)).toBeLessThan(names.indexOf(b));
    before("contract_categories", "contract_options");
    before("contract_options", "contract_reports");
    before("contract_payouts", "contract_reports");
    before("games", "game_events");
    before("game_events", "game_participants");
    before("suggestions", "suggestion_votes");
  });

  it("типы: Discord ID и целые — INTEGER, текст и VARCHAR — TEXT", () => {
    const settings = table("settings");
    expect(settings.columns).toEqual([
      { name: "key", type: "TEXT", notNull: true },
      { name: "value", type: "TEXT", notNull: true },
      { name: "updated_at", type: "TEXT", notNull: false },
      { name: "updated_by", type: "INTEGER", notNull: false },
    ]);
    expect(settings).toMatchObject({ primaryKey: ["key"], autoincrement: false });
    expect(table("logs")).toMatchObject({ primaryKey: ["id"], autoincrement: true });
  });

  it("DDL", () => {
    expect(snapshotDdl(table("settings"))).toBe(
      'CREATE TABLE "settings" (\n  "key" TEXT NOT NULL,\n  "value" TEXT NOT NULL,\n  "updated_at" TEXT,\n  "updated_by" INTEGER,\n  PRIMARY KEY ("key")\n)',
    );
    expect(snapshotDdl(table("logs"))).toMatch(
      /^CREATE TABLE "logs" \(\n {2}"id" INTEGER PRIMARY KEY AUTOINCREMENT,/,
    );
  });

  it("без входа на сайт и кэша сервера EMS", () => {
    const names = new Set(SNAPSHOT_TABLES.map((t) => t.name));
    for (const name of NOT_IN_SNAPSHOT) expect(names.has(name), name).toBe(false);
  });

  it("DATETIME помечен: при восстановлении ISO-строка снова становится датой", () => {
    expect(table("ems_settings").columns).toContainEqual({
      name: "updated_at",
      type: "TEXT",
      notNull: true,
      datetime: true,
    });
  });
});
