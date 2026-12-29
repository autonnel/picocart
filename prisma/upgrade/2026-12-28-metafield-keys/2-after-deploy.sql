-- Run once all instances use the key-only schema.
BEGIN;
SET LOCAL lock_timeout = '5s';
DO $$
BEGIN
  IF EXISTS (SELECT FROM information_schema.columns WHERE table_schema = current_schema()
             AND table_name = 'metafield_definitions' AND column_name = 'namespace') THEN
    ALTER TABLE metafield_definitions DROP COLUMN namespace;
    ALTER TABLE metafield_definitions ADD CONSTRAINT metafield_definitions_pkey
      PRIMARY KEY USING INDEX metafield_definitions_by_key;
  END IF;
END $$;
COMMIT;
