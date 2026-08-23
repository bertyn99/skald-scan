-- Better Auth 1.7 requires accounts.issuer (unique with account_id).
-- Existing email/password rows use the synthetic local:credential issuer.
ALTER TABLE `accounts` ADD `issuer` text NOT NULL DEFAULT 'local:credential';
CREATE UNIQUE INDEX `accounts_issuer_account_id_uidx` ON `accounts` (`issuer`, `account_id`);
