-- Resources R2b: stock requests and reservations.
--
-- Three new tables in the inventory schema: requests (who asked, for whom,
-- and where it stands), request_lines (items and quantities asked for and
-- given out) and reservations (stock held back for a line at one place).
-- One new nullable column on transactions links a reservation, issue or
-- release to its request. Approving, reserving, issuing and releasing all go
-- through the stock engine; these tables never change a balance themselves.
--
-- Additive only: no existing row is changed, and the new column starts empty.

-- CreateTable
CREATE TABLE "inventory"."requests" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "requestedByUserId" TEXT NOT NULL,
    "locationId" TEXT,
    "neededBy" DATE,
    "reason" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "governed" BOOLEAN NOT NULL DEFAULT false,
    "decidedAt" TIMESTAMP(3),
    "decidedByUserId" TEXT,
    "decisionNote" TEXT,
    "closedAt" TIMESTAMP(3),
    "closedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory"."request_lines" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "itemId" TEXT NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "issued" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "request_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory"."reservations" (
    "id" TEXT NOT NULL,
    "requestLineId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "batchId" TEXT,
    "quantity" DECIMAL(14,3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "reservations_pkey" PRIMARY KEY ("id")
);

-- AlterTable (new nullable column; existing rows keep NULL)
ALTER TABLE "inventory"."transactions" ADD COLUMN "requestId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "requests_organizationId_number_key" ON "inventory"."requests"("organizationId", "number");
CREATE INDEX "requests_organizationId_status_idx" ON "inventory"."requests"("organizationId", "status");
CREATE INDEX "requests_employeeId_idx" ON "inventory"."requests"("employeeId");
CREATE UNIQUE INDEX "request_lines_requestId_lineNo_key" ON "inventory"."request_lines"("requestId", "lineNo");
CREATE INDEX "request_lines_itemId_idx" ON "inventory"."request_lines"("itemId");
CREATE UNIQUE INDEX "reservations_requestLineId_locationId_batchId_key" ON "inventory"."reservations"("requestLineId", "locationId", "batchId") NULLS NOT DISTINCT;
CREATE INDEX "reservations_locationId_idx" ON "inventory"."reservations"("locationId");
CREATE INDEX "transactions_requestId_idx" ON "inventory"."transactions"("requestId");

-- AddForeignKey
ALTER TABLE "inventory"."requests" ADD CONSTRAINT "requests_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inventory"."requests" ADD CONSTRAINT "requests_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "core"."locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inventory"."request_lines" ADD CONSTRAINT "request_lines_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "inventory"."requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "inventory"."request_lines" ADD CONSTRAINT "request_lines_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "inventory"."items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inventory"."reservations" ADD CONSTRAINT "reservations_requestLineId_fkey" FOREIGN KEY ("requestLineId") REFERENCES "inventory"."request_lines"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "inventory"."reservations" ADD CONSTRAINT "reservations_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "core"."locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inventory"."reservations" ADD CONSTRAINT "reservations_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "inventory"."batches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inventory"."transactions" ADD CONSTRAINT "transactions_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "inventory"."requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Checks (a second guard behind the app's own rules)
ALTER TABLE "inventory"."requests" ADD CONSTRAINT "requests_status"
  CHECK ("status" IN ('PENDING','APPROVED','ISSUED','REJECTED','RETURNED','CANCELLED','CLOSED'));
ALTER TABLE "inventory"."request_lines" ADD CONSTRAINT "request_lines_quantities"
  CHECK ("quantity" > 0 AND "issued" >= 0 AND "issued" <= "quantity");
ALTER TABLE "inventory"."reservations" ADD CONSTRAINT "reservations_quantity"
  CHECK ("quantity" >= 0);
