CREATE TABLE IF NOT EXISTS `gpu_forecasts` (
	`id` text PRIMARY KEY NOT NULL,
	`day` text NOT NULL,
	`observed_at` integer NOT NULL,
	`chip` text NOT NULL,
	`month` text NOT NULL,
	`url` text NOT NULL,
	`low` real,
	`median` real NOT NULL,
	`high` real,
	`odds` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `gpu_forecasts_url_day_unique` ON `gpu_forecasts` (`url`,`day`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `gpu_forecasts_day_idx` ON `gpu_forecasts` (`day`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `release_forecasts` (
	`id` text PRIMARY KEY NOT NULL,
	`day` text NOT NULL,
	`observed_at` integer NOT NULL,
	`lab` text NOT NULL,
	`name` text NOT NULL,
	`url` text NOT NULL,
	`early` text,
	`median` text,
	`late` text,
	`odds` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `release_forecasts_url_day_unique` ON `release_forecasts` (`url`,`day`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `release_forecasts_day_idx` ON `release_forecasts` (`day`);