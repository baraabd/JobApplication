CREATE TABLE `assessments` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`full_name` text NOT NULL,
	`email` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`answers_json` text DEFAULT '{}' NOT NULL,
	`stages_json` text DEFAULT '{}' NOT NULL,
	`primary_region` text NOT NULL,
	`alternative_regions_json` text DEFAULT '[]' NOT NULL,
	`grade_json` text,
	`confirmation` text,
	`submitted_at` text,
	`consent_at` text NOT NULL,
	`content_version` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `assessments_owner` ON `assessments` (`owner_id`);--> statement-breakpoint
CREATE INDEX `assessments_status_created` ON `assessments` (`status`,`created_at`);