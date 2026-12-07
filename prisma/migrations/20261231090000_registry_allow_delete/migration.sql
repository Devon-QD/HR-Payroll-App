-- Registry references can be deleted from the app by people with
-- registry.manage (Delete on the reference). The guards stay in place for
-- every other path: a delete only passes when the app's audited removal has
-- switched them off for its own transaction with
--   SELECT set_config('app.registry_delete', 'on', true);
-- Rewriting an issued number is still refused. No data is changed.

CREATE OR REPLACE FUNCTION "core"."number_issuances_immutable"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF current_setting('app.registry_delete', true) = 'on' THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'Issued references cannot be deleted (%).', OLD."reference";
  END IF;
  IF NEW."reference" IS DISTINCT FROM OLD."reference"
     OR NEW."sequenceId" IS DISTINCT FROM OLD."sequenceId"
     OR NEW."sequenceValue" IS DISTINCT FROM OLD."sequenceValue"
     OR NEW."periodKey" IS DISTINCT FROM OLD."periodKey"
     OR NEW."scopeKey" IS DISTINCT FROM OLD."scopeKey"
     OR NEW."schemeVersionId" IS DISTINCT FROM OLD."schemeVersionId"
     OR NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
     OR NEW."issuedAt" IS DISTINCT FROM OLD."issuedAt"
     OR (OLD."registryRecordId" IS NOT NULL AND NEW."registryRecordId" IS DISTINCT FROM OLD."registryRecordId") THEN
    RAISE EXCEPTION 'Issued reference % cannot be rewritten.', OLD."reference";
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION "core"."registry_records_no_delete"() RETURNS trigger AS $$
BEGIN
  IF OLD."referenceNumber" IS NOT NULL AND current_setting('app.registry_delete', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'Registry record % holds an official reference and cannot be deleted.', OLD."referenceNumber";
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;
