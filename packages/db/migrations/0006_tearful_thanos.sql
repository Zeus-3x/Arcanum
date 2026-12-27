CREATE TABLE "rulings" (
	"oracle_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"source" text NOT NULL,
	"published_at" date NOT NULL,
	"comment" text NOT NULL,
	CONSTRAINT "rulings_oracle_id_position_pk" PRIMARY KEY("oracle_id","position")
);
--> statement-breakpoint
CREATE TABLE "rulings_updates" (
	"source_updated_at" timestamp with time zone PRIMARY KEY NOT NULL,
	"ruling_count" integer NOT NULL,
	"imported_at" timestamp with time zone DEFAULT now() NOT NULL
);
