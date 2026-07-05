-- Repair journal when remote schema matches 0000_initial but d1_migrations
-- still lists legacy drizzle-kit names (e.g. 0000_silly_professor_monster.sql).
-- Adds missing 0000 tables, then records 0000_initial.sql only.
-- Next: pnpm deploy:infra --profile bertyn  (applies 0001–0008)

CREATE TABLE IF NOT EXISTS `accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`user_id` text NOT NULL,
	`access_token` text,
	`refresh_token` text,
	`id_token` text,
	`access_token_expires_at` integer,
	`refresh_token_expires_at` integer,
	`scope` text,
	`password` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);

CREATE TABLE IF NOT EXISTS `verifications` (
	`id` text PRIMARY KEY NOT NULL,
	`identifier` text NOT NULL,
	`value` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);

DELETE FROM d1_migrations;

INSERT INTO d1_migrations (id, name, applied_at) VALUES
  ('00001', '0000_initial.sql', datetime('now'));
