BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE "metafield_definitions" ADD COLUMN IF NOT EXISTS "name" TEXT NOT NULL DEFAULT '';
UPDATE "metafield_definitions" SET "name" = "key" WHERE "name" = '';
COMMIT;
