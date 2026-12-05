CREATE TABLE `workflow_runs` (
	`id` text PRIMARY KEY,
	`workflow` text NOT NULL,
	`status` text DEFAULT 'running' NOT NULL,
	`event` text NOT NULL,
	`frontier` text NOT NULL,
	`outputs` text NOT NULL,
	`wait_until` integer,
	`waiting_for` text,
	`untrusted` integer DEFAULT false NOT NULL,
	`error` text,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`finished_at` integer
);
--> statement-breakpoint
CREATE TABLE `workflow_steps` (
	`id` text PRIMARY KEY,
	`run_id` text NOT NULL,
	`node` text NOT NULL,
	`outcome` text NOT NULL,
	`output` text,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `workflow_runs_status_idx` ON `workflow_runs` (`status`,`wait_until`);--> statement-breakpoint
CREATE INDEX `workflow_runs_workflow_idx` ON `workflow_runs` (`workflow`,`created_at`);--> statement-breakpoint
CREATE INDEX `workflow_steps_run_idx` ON `workflow_steps` (`run_id`,`created_at`);