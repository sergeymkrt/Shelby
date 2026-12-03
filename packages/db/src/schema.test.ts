import { is } from "drizzle-orm";
import { getTableConfig, MySqlTable } from "drizzle-orm/mysql-core";
import { describe, expect, it } from "vitest";
import * as schema from "./schema";

const tables: MySqlTable[] = (Object.values(schema) as unknown[]).filter((value): value is MySqlTable =>
  is(value, MySqlTable),
);

describe("schema", () => {
  it("31 таблица, как в старом боте", () => {
    expect(tables.map((table) => getTableConfig(table).name).sort()).toEqual(
      [
        "applications",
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
        "reaction_role_items",
        "reaction_role_panels",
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
