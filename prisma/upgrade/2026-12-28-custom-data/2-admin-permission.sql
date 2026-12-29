-- Existing system administrators should have access before the first request.
INSERT INTO "role_features" ("id", "tenantId", "roleId", "featureId")
SELECT gen_random_uuid()::text, "tenantId", "id", 'settings.custom-data'
FROM "roles"
WHERE "isSystem" = true AND "name" = 'admin'
ON CONFLICT ("roleId", "featureId") DO NOTHING;
