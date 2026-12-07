PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_app_records` (
	`id` text NOT NULL,
	`app` text NOT NULL,
	`data` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `app_records_pk` PRIMARY KEY(`app`, `id`)
);
--> statement-breakpoint
INSERT INTO `__new_app_records`(`id`, `app`, `data`, `created_at`, `updated_at`) SELECT `id`, `app`, `data`, `created_at`, `updated_at` FROM `app_records`;--> statement-breakpoint
DROP TABLE `app_records`;--> statement-breakpoint
ALTER TABLE `__new_app_records` RENAME TO `app_records`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `app_records_app_idx` ON `app_records` (`app`,`created_at`);