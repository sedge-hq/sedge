CREATE TABLE `app_records` (
	`id` text PRIMARY KEY,
	`app` text NOT NULL,
	`data` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `app_records_app_idx` ON `app_records` (`app`,`created_at`);