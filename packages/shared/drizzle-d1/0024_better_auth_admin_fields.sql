-- Better Auth admin plugin user ban fields & session impersonation field.
ALTER TABLE `users` ADD `banned` integer DEFAULT false NOT NULL;
ALTER TABLE `users` ADD `ban_reason` text;
ALTER TABLE `users` ADD `ban_expires` integer;
ALTER TABLE `sessions` ADD `impersonated_by` text;
