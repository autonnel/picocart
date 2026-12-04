-- Variant SKU unique per tenant, step 2 of 2. Run after the new code is deployed.
-- Catches rows the old code wrote between the two steps. Idempotent.

BEGIN;

UPDATE product_variants v
SET "tenantId" = p."tenantId"
FROM products p
WHERE v."productId" = p.id AND v."tenantId" IS DISTINCT FROM p."tenantId";

UPDATE product_variants
SET sku = 'SKU-' || upper(substr(md5(random()::text || id), 1, 10))
WHERE sku IS NULL OR btrim(sku) = '';

ALTER TABLE product_variants ALTER COLUMN sku SET NOT NULL;

COMMIT;
