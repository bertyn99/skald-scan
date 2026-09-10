CREATE TABLE `catalog_proposals` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`note` text,
	`match_key` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`proposed_by_user_id` text NOT NULL,
	`supporter_count` integer DEFAULT 1 NOT NULL,
	`linked_manga_id` text,
	`admin_note` text,
	`reviewed_by_user_id` text,
	`reviewed_at` integer,
	`created_at` integer,
	`updated_at` integer,
	FOREIGN KEY (`proposed_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`linked_manga_id`) REFERENCES `manga`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`reviewed_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `catalog_proposals_status_created_idx` ON `catalog_proposals` (`status`, `created_at`);
--> statement-breakpoint
CREATE INDEX `catalog_proposals_proposed_by_idx` ON `catalog_proposals` (`proposed_by_user_id`, `created_at`);
--> statement-breakpoint
CREATE UNIQUE INDEX `catalog_proposals_pending_match_key_uniq` ON `catalog_proposals` (`match_key`) WHERE status = 'pending';
--> statement-breakpoint
CREATE TABLE `catalog_proposal_supporters` (
	`proposal_id` text NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer,
	PRIMARY KEY(`proposal_id`, `user_id`),
	FOREIGN KEY (`proposal_id`) REFERENCES `catalog_proposals`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `catalog_proposal_supporters_user_idx` ON `catalog_proposal_supporters` (`user_id`);
--> statement-breakpoint
CREATE TABLE `catalog_reports` (
	`id` text PRIMARY KEY NOT NULL,
	`manga_id` text NOT NULL,
	`chapter_id` text,
	`kind` text DEFAULT 'other' NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`note` text,
	`reported_by_user_id` text NOT NULL,
	`admin_note` text,
	`reviewed_by_user_id` text,
	`reviewed_at` integer,
	`created_at` integer,
	`updated_at` integer,
	FOREIGN KEY (`manga_id`) REFERENCES `manga`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`chapter_id`) REFERENCES `chapters`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`reported_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`reviewed_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `catalog_reports_status_created_idx` ON `catalog_reports` (`status`, `created_at`);
--> statement-breakpoint
CREATE INDEX `catalog_reports_manga_idx` ON `catalog_reports` (`manga_id`, `status`);
--> statement-breakpoint
CREATE INDEX `catalog_reports_reported_by_idx` ON `catalog_reports` (`reported_by_user_id`, `created_at`);
--> statement-breakpoint
CREATE UNIQUE INDEX `catalog_reports_open_chapter_uniq` ON `catalog_reports` (`reported_by_user_id`, `manga_id`, `kind`, `chapter_id`) WHERE status = 'pending' AND chapter_id IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX `catalog_reports_open_manga_kind_uniq` ON `catalog_reports` (`reported_by_user_id`, `manga_id`, `kind`) WHERE status = 'pending' AND chapter_id IS NULL;
