-- Variant SKU unique per tenant, step 1 of 2. Run before deploying the new code.
-- Old code keeps working afterwards: sku stays nullable until step 2.
-- Idempotent. Set search_path to the target schema first.

BEGIN;

ALTER TABLE product_variants ADD COLUMN IF NOT EXISTS "tenantId" TEXT;

UPDATE product_variants v
SET "tenantId" = p."tenantId"
FROM products p
WHERE v."productId" = p.id AND v."tenantId" IS DISTINCT FROM p."tenantId";

ALTER TABLE product_variants ALTER COLUMN "tenantId" SET DEFAULT 'default';
ALTER TABLE product_variants ALTER COLUMN "tenantId" SET NOT NULL;

UPDATE product_variants SET sku = NULLIF(btrim(sku), '') WHERE sku IS DISTINCT FROM NULLIF(btrim(sku), '');

WITH ranked AS (
  SELECT id, row_number() OVER (PARTITION BY "tenantId", sku ORDER BY "createdAt", id) AS rn
  FROM product_variants
  WHERE sku IS NOT NULL
)
UPDATE product_variants v
SET sku = v.sku || '-' || r.rn
FROM ranked r
WHERE v.id = r.id AND r.rn > 1;

UPDATE product_variants
SET sku = 'SKU-' || upper(substr(md5(random()::text || id), 1, 10))
WHERE sku IS NULL;

ALTER TABLE product_variants
  ALTER COLUMN sku SET DEFAULT ('SKU-'::text || upper(substr(md5((random())::text), 1, 10)));

DROP INDEX IF EXISTS "product_variants_sku_idx";
CREATE UNIQUE INDEX IF NOT EXISTS "product_variants_tenantId_sku_key" ON product_variants ("tenantId", sku);

COMMIT;
