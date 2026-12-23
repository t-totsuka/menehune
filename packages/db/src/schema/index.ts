// Entry point of the Drizzle schema: each spec adds src/schema/{spec}.ts and re-exports it here
// (export * from './{spec}'). Feature tables live in the PostgreSQL schema `public`; `platform` is
// used by platform-foundation only. platform-foundation itself defines no tables here
// (platform.schema_migrations is created by the migrator).
export * from './auth-users';
export * from './posts-comments';
export * from './post-location-weather';
