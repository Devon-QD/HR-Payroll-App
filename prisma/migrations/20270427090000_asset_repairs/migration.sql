-- Out for repair: what is wrong, who has it, when it is due back, and how it
-- came back. The cost is kept once, on the maintenance record made when it
-- comes back. Additive: one new, empty table. Assets already marked In
-- repair stay as they are; nothing is made up about where they went.
CREATE TABLE "assets"."asset_repairs" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "assetId" TEXT NOT NULL,
  "fault" TEXT NOT NULL,
  "supplierId" TEXT,
  "reference" TEXT,
  "sentOn" DATE NOT NULL,
  "dueBackOn" DATE,
  "sentByUserId" TEXT,
  "backOn" DATE,
  "result" TEXT,
  "backByUserId" TEXT,
  "maintenanceId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "asset_repairs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "asset_repairs_result" CHECK ("result" IS NULL OR ("backOn" IS NOT NULL AND "result" IN ('FIXED', 'NOT_FIXED', 'CLOSED'))),
  CONSTRAINT "asset_repairs_due" CHECK ("dueBackOn" IS NULL OR "dueBackOn" >= "sentOn"),
  CONSTRAINT "asset_repairs_back" CHECK ("backOn" IS NULL OR "backOn" >= "sentOn")
);
CREATE INDEX "asset_repairs_organizationId_backOn_dueBackOn_idx" ON "assets"."asset_repairs"("organizationId", "backOn", "dueBackOn");
CREATE INDEX "asset_repairs_assetId_sentOn_idx" ON "assets"."asset_repairs"("assetId", "sentOn");
CREATE INDEX "asset_repairs_supplierId_idx" ON "assets"."asset_repairs"("supplierId");
CREATE UNIQUE INDEX "asset_repairs_maintenanceId_key" ON "assets"."asset_repairs"("maintenanceId");
-- An asset can be out for repair once at a time.
CREATE UNIQUE INDEX "asset_repairs_one_open" ON "assets"."asset_repairs"("assetId") WHERE "backOn" IS NULL;
ALTER TABLE "assets"."asset_repairs" ADD CONSTRAINT "asset_repairs_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "assets"."assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "assets"."asset_repairs" ADD CONSTRAINT "asset_repairs_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "inventory"."suppliers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "assets"."asset_repairs" ADD CONSTRAINT "asset_repairs_maintenanceId_fkey" FOREIGN KEY ("maintenanceId") REFERENCES "assets"."maintenance"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Whatever screen takes an asset out of In repair, its open repair ends the
-- same moment, so none is left waiting for something that is already back.
CREATE OR REPLACE FUNCTION "assets"."asset_close_open_repair"() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE "assets"."asset_repairs"
    SET "backOn" = greatest("sentOn", (now() AT TIME ZONE 'America/Port_of_Spain')::date),
        "result" = 'CLOSED',
        "updatedAt" = clock_timestamp() AT TIME ZONE 'UTC'
    WHERE "assetId" = NEW."id" AND "backOn" IS NULL;
  RETURN NULL;
END
$$;
CREATE TRIGGER "assets_close_open_repair"
AFTER UPDATE OF "status" ON "assets"."assets"
FOR EACH ROW WHEN (OLD."status" = 'IN_REPAIR' AND NEW."status" <> 'IN_REPAIR')
EXECUTE FUNCTION "assets"."asset_close_open_repair"();
