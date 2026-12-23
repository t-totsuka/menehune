CREATE TABLE "geo_countries" (
	"code" text PRIMARY KEY NOT NULL,
	"name_ja" text NOT NULL,
	"name_en" text NOT NULL,
	"geom" geometry(MultiPolygon,4326) NOT NULL,
	"display_geom" geometry(MultiPolygon,4326) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "geo_datasets" (
	"name" text PRIMARY KEY NOT NULL,
	"version" text NOT NULL,
	"base_date" date,
	"imported_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "geo_municipalities" (
	"code" text PRIMARY KEY NOT NULL,
	"prefecture_code" text NOT NULL,
	"name" text NOT NULL,
	"geom" geometry(MultiPolygon,4326) NOT NULL,
	"display_geom" geometry(MultiPolygon,4326) NOT NULL,
	"representative_point" geometry(Point,4326) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "geo_prefectures" (
	"code" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"geom" geometry(MultiPolygon,4326) NOT NULL,
	"display_geom" geometry(MultiPolygon,4326) NOT NULL,
	"representative_point" geometry(Point,4326) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "post_locations" (
	"post_id" uuid PRIMARY KEY NOT NULL,
	"exact" geometry(Point,4326) NOT NULL,
	"chosen_precision" text NOT NULL,
	"effective_precision" text NOT NULL,
	"public_point" geometry(Point,4326),
	"area_code" text,
	"country_code" text NOT NULL,
	"country_name_ja" text NOT NULL,
	"country_name_en" text NOT NULL,
	"prefecture_code" text,
	"prefecture_name" text,
	"municipality_name" text,
	"time_zone" text,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "post_locations_chosen_precision_check" CHECK ("post_locations"."chosen_precision" in ('exact', 'fuzzed-1km', 'municipality', 'prefecture', 'country')),
	CONSTRAINT "post_locations_effective_precision_check" CHECK ("post_locations"."effective_precision" in ('exact', 'fuzzed-1km', 'municipality', 'prefecture', 'country')),
	CONSTRAINT "post_locations_public_point_check" CHECK (("post_locations"."effective_precision" = 'country') = ("post_locations"."public_point" is null))
);
--> statement-breakpoint
CREATE TABLE "post_weather" (
	"post_id" uuid PRIMARY KEY NOT NULL,
	"status" text NOT NULL,
	"observed_at" timestamp with time zone NOT NULL,
	"requested_at" timestamp with time zone NOT NULL,
	"next_attempt_at" timestamp with time zone NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"condition" text,
	"temperature_c" real,
	"humidity_percent" smallint,
	"wind_speed_ms" real,
	CONSTRAINT "post_weather_status_check" CHECK ("post_weather"."status" in ('pending', 'available', 'unavailable')),
	CONSTRAINT "post_weather_condition_check" CHECK (("post_weather"."status" = 'available') = ("post_weather"."condition" is not null))
);
--> statement-breakpoint
CREATE TABLE "weather_observations" (
	"grid_lat_e2" integer NOT NULL,
	"grid_lon_e2" integer NOT NULL,
	"observed_at" timestamp with time zone NOT NULL,
	"condition" text NOT NULL,
	"temperature_c" real NOT NULL,
	"humidity_percent" smallint NOT NULL,
	"wind_speed_ms" real NOT NULL,
	"fetched_at" timestamp with time zone NOT NULL,
	CONSTRAINT "weather_observations_pk" PRIMARY KEY("grid_lat_e2","grid_lon_e2","observed_at")
);
--> statement-breakpoint
ALTER TABLE "post_locations" ADD CONSTRAINT "post_locations_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_weather" ADD CONSTRAINT "post_weather_post_id_post_locations_post_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."post_locations"("post_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "geo_countries_geom_idx" ON "geo_countries" USING gist ("geom");--> statement-breakpoint
CREATE INDEX "geo_municipalities_geom_idx" ON "geo_municipalities" USING gist ("geom");--> statement-breakpoint
CREATE INDEX "geo_prefectures_geom_idx" ON "geo_prefectures" USING gist ("geom");--> statement-breakpoint
CREATE INDEX "post_weather_due" ON "post_weather" USING btree ("next_attempt_at") WHERE "post_weather"."status" = 'pending';