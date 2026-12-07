CREATE TABLE `audit_events` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`candidate_id` text,
	`action` text NOT NULL,
	`details_json` text DEFAULT '{}' NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `audit_owner_created` ON `audit_events` (`owner_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `candidates` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`full_name` text NOT NULL,
	`city` text NOT NULL,
	`phone` text NOT NULL,
	`email` text DEFAULT '' NOT NULL,
	`experience` integer DEFAULT 0 NOT NULL,
	`availability` text NOT NULL,
	`education` text DEFAULT '' NOT NULL,
	`summary` text DEFAULT '' NOT NULL,
	`skills_json` text DEFAULT '[]' NOT NULL,
	`answers_json` text DEFAULT '{}' NOT NULL,
	`scores_json` text DEFAULT '{}' NOT NULL,
	`status` text DEFAULT 'new' NOT NULL,
	`is_demo` integer DEFAULT false NOT NULL,
	`demo_key` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`mutation_key` text NOT NULL,
	`interview_at` text,
	`interview_type` text,
	`interview_notes` text,
	`consent_at` text NOT NULL,
	`consent_version` text DEFAULT 'recruitment-v1' NOT NULL
);
--> statement-breakpoint
CREATE INDEX `candidates_owner_created` ON `candidates` (`owner_id`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `candidates_owner_demo` ON `candidates` (`owner_id`,`demo_key`);--> statement-breakpoint
CREATE TABLE `criteria_settings` (
	`owner_id` text PRIMARY KEY NOT NULL,
	`criteria_json` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `idempotency_keys` (
	`owner_id` text NOT NULL,
	`request_key` text NOT NULL,
	`request_hash` text NOT NULL,
	`candidate_id` text NOT NULL,
	`created_at` text NOT NULL,
	PRIMARY KEY(`owner_id`, `request_key`)
);
--> statement-breakpoint
CREATE TABLE `candidate_notes` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`candidate_id` text NOT NULL,
	`body` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`candidate_id`) REFERENCES `candidates`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `notes_owner_candidate` ON `candidate_notes` (`owner_id`,`candidate_id`);