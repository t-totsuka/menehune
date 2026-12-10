-- platform-foundation (requirement 3.5): the schema used by the platform and PostGIS, so that
-- distances and containment can be computed in the DB. platform.schema_migrations is created by
-- the migrator, not here.
CREATE SCHEMA IF NOT EXISTS platform;
--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS postgis;
