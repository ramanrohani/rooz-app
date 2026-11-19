CREATE TABLE `comments` (
	`id` text PRIMARY KEY NOT NULL,
	`event_id` text NOT NULL,
	`owner_id` text NOT NULL,
	`body` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`owner_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `milestones` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`date` text NOT NULL,
	`calendar` text DEFAULT 'persian' NOT NULL,
	`annual` integer DEFAULT 1 NOT NULL,
	`owner_id` text NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `tasks` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`created_by` text NOT NULL,
	`assignee` text NOT NULL,
	`due` text DEFAULT '' NOT NULL,
	`done` integer DEFAULT 0 NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`created_by`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`assignee`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
ALTER TABLE `events` ADD `repeat_rule` text DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE `events` ADD `repeat_until` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `events` ADD `reminder_minutes` integer DEFAULT 15 NOT NULL;--> statement-breakpoint
ALTER TABLE `events` ADD `invitation_status` text DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE `events` ADD `proposed_date` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `events` ADD `proposed_start` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `events` ADD `proposed_end` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `events` ADD `proposal_by` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `members` ADD `free_until` text DEFAULT '' NOT NULL;