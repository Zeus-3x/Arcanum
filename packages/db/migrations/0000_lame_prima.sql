CREATE TYPE "public"."snapshot_status" AS ENUM('staging', 'published', 'retired', 'failed');--> statement-breakpoint
CREATE TABLE "catalog_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"source" text NOT NULL,
	"source_updated_at" timestamp with time zone NOT NULL,
	"sha256" text NOT NULL,
	"status" "snapshot_status" DEFAULT 'staging' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"published_at" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX "one_published_snapshot" ON "catalog_snapshots" USING btree ("status") WHERE "catalog_snapshots"."status" = 'published';