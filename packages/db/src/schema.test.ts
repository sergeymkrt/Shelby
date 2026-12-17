import { is } from "drizzle-orm";
import { getTableConfig, MySqlTable } from "drizzle-orm/mysql-core";
import { describe, expect, it } from "vitest";
import * as schema from "./schema";

const tables: MySqlTable[] = (Object.values(schema) as unknown[]).filter((value): value is MySqlTable =>
  is(value, MySqlTable),
);

describe("schema", () => {
  const names = tables.map((table) => getTableConfig(table).name).sort();
  const isSite = (name: string) => /^(auth|ems|site|family)_/.test(name);

  it("таблицы сайта: вход (auth_*), EMS (ems_*), семья (family_*) и общие (site_*)", () => {
    expect(names.filter(isSite)).toEqual([
      "auth_account",
      "auth_session",
      "auth_user",
      "auth_verification",
      "ems_absence_approvals",
      "ems_absence_events",
      "ems_absences",
      "ems_actions",
      "ems_audit_log",
      "ems_briefings",
      "ems_channels",
      "ems_charter_article_versions",
      "ems_charter_articles",
      "ems_charter_chapters",
      "ems_cheatsheet_items",
      "ems_cheatsheets",
      "ems_discord_posts",
      "ems_doc_templates",
      "ems_doc_versions",
      "ems_docs",
      "ems_duties",
      "ems_exams",
      "ems_form_drafts",
      "ems_form_versions",
      "ems_forms",
      "ems_grants",
      "ems_honor",
      "ems_kb_articles",
      "ems_kb_related",
      "ems_kb_sections",
      "ems_license_events",
      "ems_licenses",
      "ems_media",
      "ems_member_roles",
      "ems_members",
      "ems_norms",
      "ems_outbox",
      "ems_premium_overrides",
      "ems_premium_weeks",
      "ems_price_categories",
      "ems_prices",
      "ems_psid_checks",
      "ems_psid_slots",
      "ems_punishment_events",
      "ems_punishment_requests",
      "ems_punishments",
      "ems_qualifications",
      "ems_rank_history",
      "ems_ranks",
      "ems_role_map",
      "ems_roles",
      "ems_service_since",
      "ems_settings",
      "ems_staff_events",
      "ems_submission_events",
      "ems_submission_rating_events",
      "ems_submission_ratings",
      "ems_submissions",
      "ems_truancy_checks",
      "ems_truancy_events",
      "ems_truancy_routes",
      "ems_vacancies",
      "ems_work_reports",
      "ems_work_requests",
      "family_bot_jobs",
      "family_channels",
      "family_member_roles",
      "family_members",
      "family_panels",
      "family_roles",
      "site_calendar_events",
      "site_calendar_reminders",
      "site_calendar_rsvps",
      "site_content",
      "site_feedback",
      "site_notification_prefs",
      "site_notifications",
      "site_user_prefs",
    ]);
  });

  it("37 таблиц бота семьи: 31 из старого бота, заявки на повышение, предупреждения автомодерации, напоминания, SCoin и блэкджек", () => {
    expect(names.filter((name) => !isSite(name))).toEqual(
      [
        "applications",
        "automod_strikes",
        "blackjack_tables",
        "blacklist",
        "bp_help_tickets",
        "case_history",
        "case_notes",
        "change_requests",
        "contract_categories",
        "contract_notify_prefs",
        "contract_options",
        "contract_panels",
        "contract_payouts",
        "contract_reports",
        "contract_role_bindings",
        "game_events",
        "game_participants",
        "games",
        "logs",
        "nick_exceptions",
        "nickname_history",
        "points_history",
        "promotion_requests",
        "reaction_role_items",
        "reaction_role_panels",
        "reminders",
        "scoin_accounts",
        "scoin_history",
        "settings",
        "suggestion_votes",
        "suggestions",
        "tasks",
        "temp_voice_channels",
        "vehicle_bookings",
        "vehicles",
        "users",
        "warnings",
      ].sort(),
    );
  });

  it("Discord ID — BIGINT, в коде строка", () => {
    const column = schema.users.discordId;
    expect(column.getSQLType()).toBe("bigint");
    expect(column.mapFromDriverValue("1488650733023789227")).toBe("1488650733023789227");
    expect(column.mapFromDriverValue(42)).toBe("42");
  });
});
