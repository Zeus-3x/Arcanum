CREATE TYPE "public"."constraint_kind" AS ENUM('require', 'exclude', 'prefer');--> statement-breakpoint
CREATE TYPE "public"."deck_zone" AS ENUM('commander', 'main', 'companion');--> statement-breakpoint
CREATE TABLE "deck_constraints" (
	"deck_id" uuid NOT NULL,
	"oracle_id" uuid NOT NULL,
	"kind" "constraint_kind" NOT NULL,
	"quantity" integer DEFAULT 1 NOT NULL,
	"printing_id" uuid,
	CONSTRAINT "deck_constraints_deck_id_oracle_id_pk" PRIMARY KEY("deck_id","oracle_id"),
	CONSTRAINT "constraint_quantity" CHECK ("deck_constraints"."quantity" > 0)
);
--> statement-breakpoint
CREATE TABLE "deck_entries" (
	"deck_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"zone" "deck_zone" NOT NULL,
	"oracle_id" uuid NOT NULL,
	"quantity" integer NOT NULL,
	CONSTRAINT "deck_entries_deck_id_version_zone_oracle_id_pk" PRIMARY KEY("deck_id","version","zone","oracle_id"),
	CONSTRAINT "deck_entry_quantity" CHECK ("deck_entries"."quantity" > 0)
);
--> statement-breakpoint
CREATE TABLE "deck_versions" (
	"deck_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"parent" integer,
	"summary" text NOT NULL,
	"chosen_colors" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "deck_versions_deck_id_number_pk" PRIMARY KEY("deck_id","number")
);
--> statement-breakpoint
CREATE TABLE "decks" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"owner_id" uuid NOT NULL,
	"name" text NOT NULL,
	"format" text DEFAULT 'commander' NOT NULL,
	"current_version" integer NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "deck_constraints" ADD CONSTRAINT "deck_constraints_deck_id_decks_id_fk" FOREIGN KEY ("deck_id") REFERENCES "public"."decks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deck_entries" ADD CONSTRAINT "deck_entries_deck_id_version_deck_versions_deck_id_number_fk" FOREIGN KEY ("deck_id","version") REFERENCES "public"."deck_versions"("deck_id","number") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deck_versions" ADD CONSTRAINT "deck_versions_deck_id_decks_id_fk" FOREIGN KEY ("deck_id") REFERENCES "public"."decks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decks" ADD CONSTRAINT "decks_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "decks_owner_id_updated_at_index" ON "decks" USING btree ("owner_id","updated_at");