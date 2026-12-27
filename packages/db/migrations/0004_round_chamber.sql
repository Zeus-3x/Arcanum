CREATE TYPE "public"."finish" AS ENUM('normal', 'foil', 'etched');--> statement-breakpoint
CREATE TABLE "collection_imports" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"owner_id" uuid NOT NULL,
	"file_name" text NOT NULL,
	"sha256" text NOT NULL,
	"replaced" boolean NOT NULL,
	"copies" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "collection_items" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"owner_id" uuid NOT NULL,
	"import_id" uuid NOT NULL,
	"oracle_id" uuid NOT NULL,
	"printing_id" uuid,
	"quantity" integer NOT NULL,
	"finish" "finish" NOT NULL,
	"condition" text,
	"language" text,
	"binder" text,
	"purchase_price" numeric,
	"purchase_currency" text,
	"misprint" boolean NOT NULL,
	"altered" boolean NOT NULL,
	"signed" boolean NOT NULL,
	"proxy" boolean NOT NULL,
	CONSTRAINT "collection_item_quantity" CHECK ("collection_items"."quantity" > 0)
);
--> statement-breakpoint
ALTER TABLE "collection_imports" ADD CONSTRAINT "collection_imports_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collection_items" ADD CONSTRAINT "collection_items_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collection_items" ADD CONSTRAINT "collection_items_import_id_collection_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."collection_imports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "collection_imports_owner_id_created_at_index" ON "collection_imports" USING btree ("owner_id","created_at");--> statement-breakpoint
CREATE INDEX "collection_items_owner_id_oracle_id_index" ON "collection_items" USING btree ("owner_id","oracle_id");--> statement-breakpoint
CREATE INDEX "collection_items_import_id_index" ON "collection_items" USING btree ("import_id");