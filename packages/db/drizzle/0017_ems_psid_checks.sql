CREATE TABLE `ems_psid_checks` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`slot_id` bigint NOT NULL,
	`occurs_at` datetime(3) NOT NULL,
	`faction` varchar(16) NOT NULL,
	`responsible_id` bigint NOT NULL,
	`responsible_name` varchar(100) NOT NULL,
	`conducted` boolean NOT NULL,
	`participants` text NOT NULL,
	`evidence` mediumtext,
	`comment` varchar(1000) NOT NULL DEFAULT '',
	`author_id` bigint NOT NULL,
	`author_name` varchar(100) NOT NULL,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `ems_psid_checks_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_ems_psid_checks_slot` UNIQUE(`slot_id`,`occurs_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ems_psid_slots` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`weekday` int NOT NULL,
	`minute` int NOT NULL,
	`faction` varchar(16) NOT NULL,
	`responsible_id` bigint NOT NULL,
	`responsible_name` varchar(100) NOT NULL,
	`note` varchar(300) NOT NULL DEFAULT '',
	`created_by` bigint NOT NULL,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	`deleted_at` datetime(3),
	CONSTRAINT `ems_psid_slots_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE INDEX `ix_ems_psid_checks_time` ON `ems_psid_checks` (`occurs_at`);--> statement-breakpoint
CREATE INDEX `ix_ems_psid_slots_day` ON `ems_psid_slots` (`deleted_at`,`weekday`,`minute`);