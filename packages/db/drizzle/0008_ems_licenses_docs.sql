CREATE TABLE `ems_doc_versions` (
	`doc_id` int NOT NULL,
	`version` int NOT NULL,
	`file_key` varchar(64) NOT NULL,
	`file_name` varchar(200) NOT NULL,
	`mime` varchar(128) NOT NULL,
	`size` int NOT NULL,
	`note` varchar(500) NOT NULL DEFAULT '',
	`created_at` datetime(3) NOT NULL,
	`created_by` bigint NOT NULL,
	CONSTRAINT `ems_doc_versions_pk` PRIMARY KEY(`doc_id`,`version`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ems_docs` (
	`id` int AUTO_INCREMENT NOT NULL,
	`title` varchar(200) NOT NULL,
	`description` text NOT NULL,
	`category` varchar(64) NOT NULL DEFAULT '',
	`author_id` bigint NOT NULL,
	`status` varchar(12) NOT NULL,
	`version` int NOT NULL DEFAULT 0,
	`published_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	`deleted_at` datetime(3),
	CONSTRAINT `ems_docs_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ems_license_events` (
	`id` int AUTO_INCREMENT NOT NULL,
	`license_id` int NOT NULL,
	`action` varchar(8) NOT NULL,
	`at` datetime(3) NOT NULL,
	`by` bigint NOT NULL,
	`expires_at` datetime(3),
	`comment` varchar(500),
	CONSTRAINT `ems_license_events_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ems_licenses` (
	`id` int AUTO_INCREMENT NOT NULL,
	`holder_name` varchar(64) NOT NULL,
	`static_id` varchar(16) NOT NULL,
	`holder_id` bigint,
	`note` varchar(500) NOT NULL DEFAULT '',
	`issued_at` datetime(3) NOT NULL,
	`issued_by` bigint NOT NULL,
	`expires_at` datetime(3) NOT NULL,
	`revoked_at` datetime(3),
	`revoked_by` bigint,
	`revoke_reason` varchar(500),
	CONSTRAINT `ems_licenses_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
ALTER TABLE `ems_media` MODIFY COLUMN `mime` varchar(128) NOT NULL;--> statement-breakpoint
CREATE INDEX `ix_ems_docs_status` ON `ems_docs` (`status`,`published_at`);--> statement-breakpoint
CREATE INDEX `ix_ems_docs_author` ON `ems_docs` (`author_id`,`updated_at`);--> statement-breakpoint
CREATE INDEX `ix_ems_license_events_license` ON `ems_license_events` (`license_id`,`id`);--> statement-breakpoint
CREATE INDEX `ix_ems_licenses_static` ON `ems_licenses` (`static_id`);--> statement-breakpoint
CREATE INDEX `ix_ems_licenses_holder` ON `ems_licenses` (`holder_id`);