CREATE TABLE `events` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`title` text NOT NULL,
	`date` text NOT NULL,
	`start` text NOT NULL,
	`end` text NOT NULL,
	`category` text NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`visibility` text DEFAULT 'details' NOT NULL,
	`shared` integer DEFAULT 0 NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `members` (
	`id` text PRIMARY KEY NOT NULL,
	`slot` integer NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`available_start` text DEFAULT '09:00' NOT NULL,
	`available_end` text DEFAULT '22:00' NOT NULL,
	CONSTRAINT "two_members_only" CHECK("members"."slot" IN (1,2))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `members_slot_unique` ON `members` (`slot`);