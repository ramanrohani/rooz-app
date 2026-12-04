-- Staging only. Existing goals retain unrestricted time ranges.
ALTER TABLE mu_goals ADD COLUMN excluded_ranges TEXT NOT NULL DEFAULT '[]';
