-- Apply in the application schema before deploying. Existing rows start with no values.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS "metafield_definitions" (
  "tenantId" TEXT NOT NULL DEFAULT 'default',
  "ownerType" TEXT NOT NULL,
  "namespace" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  CONSTRAINT "metafield_definitions_pkey" PRIMARY KEY ("tenantId", "ownerType", "namespace", "key")
);

ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "metafields" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "product_variants" ADD COLUMN IF NOT EXISTS "metafields" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "metafields" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "order_line_items" ADD COLUMN IF NOT EXISTS "metafields" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "metafields" JSONB NOT NULL DEFAULT '[]';
COMMIT;
