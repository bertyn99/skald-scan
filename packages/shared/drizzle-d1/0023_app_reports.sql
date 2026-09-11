CREATE TABLE `app_reports` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text DEFAULT 'other' NOT NULL,
	`note` text NOT NULL,
	`page_path` text NOT NULL,
	`user_agent` text,
	`viewport` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`reported_by_user_id` text NOT NULL,
	`admin_note` text,
	`reviewed_by_user_id` text,
	`reviewed_at` integer,
	`created_at` integer,
	`updated_at` integer,
	FOREIGN KEY (`reported_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`reviewed_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `app_reports_status_created_idx` ON `app_reports` (`status`, `created_at`);
--> statement-breakpoint
CREATE INDEX `app_reports_reported_by_idx` ON `app_reports` (`reported_by_user_id`, `created_at`);
--> statement-breakpoint
CREATE UNIQUE INDEX `app_reports_open_page_kind_uniq` ON `app_reports` (`reported_by_user_id`, `kind`, `page_path`) WHERE status = 'pending';
