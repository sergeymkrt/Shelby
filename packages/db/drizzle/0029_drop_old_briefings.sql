-- №119: старые брифинги и всё, что с ними связано, удаляются (решено 2026-12-09).
DELETE FROM `ems_actions` WHERE `object_key` IN (SELECT CONCAT('work:', `id`) FROM `ems_work_reports` WHERE `kind` = 'briefing');--> statement-breakpoint
DELETE FROM `ems_actions` WHERE `kind` = 'briefing';--> statement-breakpoint
DELETE FROM `ems_work_reports` WHERE `kind` = 'briefing';--> statement-breakpoint
DELETE FROM `ems_work_requests` WHERE `briefing_id` IS NOT NULL;--> statement-breakpoint
DROP TABLE `ems_briefings`;
