CREATE TABLE "card_tags" (
	"oracle_id" uuid PRIMARY KEY NOT NULL,
	"tags" text[] NOT NULL
);
--> statement-breakpoint
CREATE TABLE "card_tags_updates" (
	"source_updated_at" timestamp with time zone PRIMARY KEY NOT NULL,
	"card_count" integer NOT NULL,
	"imported_at" timestamp with time zone DEFAULT now() NOT NULL
);
