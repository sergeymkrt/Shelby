/**
 * Аудит (ТЗ веб-панели, раздел 5): какие события пишет бот в каждую категорию логов и что выключено.
 * Выключенная категория или событие не уходит в лог-канал; запись в таблицу logs остаётся (по ней статистика).
 */
import type { LOG_CATEGORIES } from "./config";

/** События (action) по категориям, как их пишет бот. Новое событие в логе — добавить сюда. */
export const LOG_EVENTS: Readonly<Record<(typeof LOG_CATEGORIES)[number], readonly string[]>> = {
  verification: [
    "application_accepted",
    "application_cancelled",
    "application_claimed",
    "application_created",
    "application_rejected",
    "application_takeover",
    "promotion_dm_failed",
    "promotion_request_approved",
    "promotion_request_created",
    "promotion_request_rejected",
  ],
  roles: [
    "autoroles_given",
    "faction_role_given",
    "member_roles_changed",
    "rr_panel_created",
    "rr_panel_deleted",
    "rr_panel_published",
    "rr_role_given",
    "rr_role_taken",
  ],
  nicknames: [
    "auto_restore",
    "exception_added",
    "exception_removed",
    "manual_set",
    "manual_update",
    "nick_changed",
    "username_changed",
  ],
  moderation: [
    "automod_hit",
    "member_banned",
    "member_kicked",
    "member_unbanned",
    "owner_protected",
    "timeout_added",
    "timeout_removed",
    "warnings_hidden_departed",
    "word_filter_hit",
  ],
  warnings: ["three_warnings_alert", "warning_expired", "warning_issued", "warning_removed"],
  points: ["low_points_alert", "points_added", "points_removed", "points_set"],
  cases: [
    "change_request_approved",
    "change_request_created",
    "change_request_dm_failed",
    "change_request_rejected",
    "note_added",
    "profile_created_auto",
    "profile_updated",
  ],
  commands: ["command_used"],
  threads: ["chief_readded", "recruiters_removed"],
  members: [
    "birthday_greeted",
    "family_left",
    "family_returned",
    "member_joined",
    "member_left",
    "welcome_dm_failed",
    "welcome_dm_sent",
  ],
  messages: ["message_deleted", "message_edited", "messages_bulk_deleted"],
  voice: [
    "temp_voice_changed",
    "temp_voice_created",
    "temp_voice_deleted",
    "voice_channel",
    "voice_disconnected",
    "voice_mic",
    "voice_moved",
    "voice_server",
    "voice_sound",
  ],
  news: ["news_posted", "say_sent"],
  contracts: [
    "contract_approve",
    "contract_category_add",
    "contract_category_edit",
    "contract_category_remove",
    "contract_data_clear",
    "contract_option_add",
    "contract_option_edit",
    "contract_option_remove",
    "contract_panel_spawn",
    "contract_payout",
    "contract_reject",
    "contract_reports_cleared",
    "contract_settings_edit",
    "contract_submit",
  ],
  blacklist: ["blacklist_added", "blacklist_edited", "blacklist_hit", "blacklist_removed"],
  suggestions: ["suggestion_created", "suggestion_decided"],
  games: [
    "game_announced",
    "game_rescheduled",
    "game_cancelled",
    "game_finished",
    "game_post_deleted",
    "game_settings",
    "blackjack_played",
    "scoin_accrued",
    "scoin_changed",
  ],
  tasks: ["setting_changed", "task_completed", "task_created", "task_deleted", "task_taken"],
  bphelp: ["bp_ticket_closed", "bp_ticket_created", "bp_ticket_helper", "bp_tickets_reset"],
  transport: [
    "transport_panel",
    "vehicle_added",
    "vehicle_booked",
    "vehicle_deleted",
    "vehicle_expired",
    "vehicle_extended",
    "vehicle_released",
    "vehicle_updated",
  ],
  settings: [
    "command_access_changed",
    "log_test",
    "panels_refreshed",
    "rules_reset",
    "rules_updated",
    "setting_changed",
  ],
  backups: ["backup_created"],
  reminders: ["reminder_changed", "reminder_sent", "contract_reminder_sent"],
  errors: [
    "alert_failed",
    "applicant_access_error",
    "autoroles_error",
    "backup_error",
    "birthday_error",
    "chief_readd_failed",
    "command_sync_error",
    "contract_storage_error",
    "event_error",
    "faction_role_error",
    "nickname_auto_error",
    "nickname_forbidden",
    "promotion_roles_error",
    "reminder_error",
    "roster_refresh",
    "rr_role_error",
    "site_job_error",
    "slash_command_error",
    "temp_voice_error",
    "thread_close_error",
    "transport_panel",
    "view_error",
    "warnings_list_error",
  ],
};

/** Значение `log_disabled`: категория → `["*"]` (выключена целиком) или список выключенных событий. */
export type LogDisabled = Record<string, string[]>;

export function parseLogDisabled(raw: unknown): LogDisabled {
  const out: LogDisabled = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [category, list] of Object.entries(raw as Record<string, unknown>)) {
    if (!Array.isArray(list)) continue;
    const items = list.filter((x): x is string => typeof x === "string");
    if (items.length) out[category] = items;
  }
  return out;
}

/** Не отправлять событие в лог-канал. */
export function isLogDisabled(raw: unknown, category: string, action: string): boolean {
  const list = parseLogDisabled(raw)[category];
  return !!list && (list.includes("*") || list.includes(action));
}
