ALTER TYPE "public"."snapshot_status" ADD VALUE 'withdrawn';--> statement-breakpoint
ALTER TYPE "public"."snapshot_status" ADD VALUE 'removed';--> statement-breakpoint
CREATE TABLE "cards" (
	"snapshot_id" uuid NOT NULL,
	"oracle_id" uuid NOT NULL,
	"name" text NOT NULL,
	"layout" text NOT NULL,
	"mana_value" numeric NOT NULL,
	"type_line" text NOT NULL,
	"colors" text[] NOT NULL,
	"color_identity" text[] NOT NULL,
	"keywords" text[] NOT NULL,
	"faces" jsonb NOT NULL,
	"legalities" jsonb NOT NULL,
	"game_changer" boolean NOT NULL,
	CONSTRAINT "cards_snapshot_id_oracle_id_pk" PRIMARY KEY("snapshot_id","oracle_id")
);
--> statement-breakpoint
CREATE TABLE "printings" (
	"snapshot_id" uuid NOT NULL,
	"scryfall_id" uuid NOT NULL,
	"oracle_id" uuid NOT NULL,
	"set_code" text NOT NULL,
	"set_name" text NOT NULL,
	"collector_number" text NOT NULL,
	"language" text NOT NULL,
	"rarity" text NOT NULL,
	"released_at" date NOT NULL,
	"finishes" text[] NOT NULL,
	"games" text[] NOT NULL,
	"images" jsonb NOT NULL,
	"prices" jsonb NOT NULL,
	CONSTRAINT "printings_snapshot_id_scryfall_id_pk" PRIMARY KEY("snapshot_id","scryfall_id")
);
--> statement-breakpoint
ALTER TABLE "catalog_snapshots" ADD COLUMN "card_count" integer;--> statement-breakpoint
ALTER TABLE "catalog_snapshots" ADD COLUMN "printing_count" integer;--> statement-breakpoint
ALTER TABLE "catalog_snapshots" ADD COLUMN "commander_legal_count" integer;--> statement-breakpoint
ALTER TABLE "catalog_snapshots" ADD COLUMN "error" text;--> statement-breakpoint
ALTER TABLE "cards" ADD CONSTRAINT "cards_snapshot_id_catalog_snapshots_id_fk" FOREIGN KEY ("snapshot_id") REFERENCES "public"."catalog_snapshots"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "printings" ADD CONSTRAINT "printings_snapshot_id_oracle_id_cards_snapshot_id_oracle_id_fk" FOREIGN KEY ("snapshot_id","oracle_id") REFERENCES "public"."cards"("snapshot_id","oracle_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cards_snapshot_id_name_index" ON "cards" USING btree ("snapshot_id","name");--> statement-breakpoint
CREATE INDEX "printings_snapshot_id_oracle_id_index" ON "printings" USING btree ("snapshot_id","oracle_id");--> statement-breakpoint
CREATE UNIQUE INDEX "printings_snapshot_id_set_code_collector_number_language_index" ON "printings" USING btree ("snapshot_id","set_code","collector_number","language");