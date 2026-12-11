-- Packages no longer expire: they are just a count of classes. Whether the classes can be used depends on the gym membership.
ALTER TABLE packages ALTER COLUMN valid_until DROP NOT NULL;
ALTER TABLE package_types ALTER COLUMN valid_days DROP NOT NULL;
ALTER TABLE package_types DROP CONSTRAINT IF EXISTS package_types_valid_days_check;
