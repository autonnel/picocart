-- Stop if two existing definitions would share a key. Resolve collisions before retrying.
BEGIN;
SET LOCAL lock_timeout = '5s';
DO $$
BEGIN
  IF EXISTS (SELECT FROM information_schema.columns WHERE table_schema = current_schema()
             AND table_name = 'metafield_definitions' AND column_name = 'namespace') THEN
    ALTER TABLE metafield_definitions ALTER COLUMN namespace SET DEFAULT 'custom';
    CREATE UNIQUE INDEX IF NOT EXISTS metafield_definitions_by_key
      ON metafield_definitions ("tenantId", "ownerType", key);
  END IF;
END $$;

DO $$
DECLARE
  target text;
BEGIN
  FOREACH target IN ARRAY ARRAY['products','product_variants','orders','order_line_items','customers'] LOOP
    EXECUTE format($query$
      UPDATE %I AS record
      SET metafields = (
        SELECT jsonb_agg(entry - 'namespace' ORDER BY position)
        FROM jsonb_array_elements(record.metafields) WITH ORDINALITY AS fields(entry, position)
      )
      WHERE metafields <> '[]'::jsonb AND EXISTS (
        SELECT FROM jsonb_array_elements(record.metafields) AS field WHERE field ? 'namespace'
      )
    $query$, target);
  END LOOP;
END $$;
COMMIT;
