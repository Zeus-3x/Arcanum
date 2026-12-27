ALTER TABLE "cards" ADD COLUMN "released_at" date;--> statement-breakpoint
UPDATE "cards" SET "released_at" = first.released_at
FROM (SELECT snapshot_id, oracle_id, min(released_at) AS released_at FROM "printings" GROUP BY snapshot_id, oracle_id) first
WHERE "cards"."snapshot_id" = first.snapshot_id AND "cards"."oracle_id" = first.oracle_id;
