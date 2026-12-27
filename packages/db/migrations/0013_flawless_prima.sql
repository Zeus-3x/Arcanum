CREATE TABLE "combos" (
	"id" text PRIMARY KEY NOT NULL,
	"cards" uuid[] NOT NULL,
	"commanders" uuid[] NOT NULL,
	"needs" text[] NOT NULL,
	"identity" text NOT NULL,
	"results" text[] NOT NULL,
	"mana" text NOT NULL,
	"prerequisites" text NOT NULL,
	"steps" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "combos_updates" (
	"source_updated_at" timestamp with time zone PRIMARY KEY NOT NULL,
	"combo_count" integer NOT NULL,
	"imported_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "combos_by_card" ON "combos" USING gin ("cards");--> statement-breakpoint
CREATE INDEX "two_card_combos" ON "combos" USING btree ("id") WHERE cardinality("combos"."cards") = 2 and cardinality("combos"."needs") = 0;