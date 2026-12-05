-- Order tags. Run before deploying the new code; old code ignores the column.
-- Idempotent. Set search_path to the target schema first.

ALTER TABLE orders ADD COLUMN IF NOT EXISTS "tags" TEXT[] DEFAULT ARRAY[]::TEXT[];
