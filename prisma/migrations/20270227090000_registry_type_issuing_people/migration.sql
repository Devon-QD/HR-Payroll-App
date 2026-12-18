-- Registry reference types can be limited to named people as well as
-- departments. Additive: existing types keep an empty list, so nothing
-- about who may issue them changes.
ALTER TABLE "core"."registry_reference_types"
    ADD COLUMN IF NOT EXISTS "issuingUserIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
