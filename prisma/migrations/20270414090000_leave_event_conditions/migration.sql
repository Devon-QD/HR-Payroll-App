-- Conditions a law may set on leave for an event (service, notice, a written
-- statement, pay once in a number of months), and leave pay made up to full
-- pay with the NIS benefit.
-- Additive only: empty columns, and two switches that start off. No existing
-- row changes, and nothing behaves differently until HR sets one.

ALTER TABLE "hr"."leave_event_kinds" ADD COLUMN "minimumServiceMonths" INTEGER,
ADD COLUMN "minimumDaysWorked" INTEGER,
ADD COLUMN "daysWorkedMonths" INTEGER,
ADD COLUMN "noticeDaysBeforeEvent" INTEGER,
ADD COLUMN "statement" TEXT,
ADD COLUMN "paidOnceInMonths" INTEGER,
ADD CONSTRAINT "leave_event_kinds_conditions" CHECK (
    ("minimumServiceMonths" IS NULL OR "minimumServiceMonths" > 0)
    AND ("minimumDaysWorked" IS NULL OR "minimumDaysWorked" > 0)
    AND ("daysWorkedMonths" IS NULL OR "daysWorkedMonths" > 0)
    AND (("minimumDaysWorked" IS NULL) = ("daysWorkedMonths" IS NULL))
    AND ("noticeDaysBeforeEvent" IS NULL OR "noticeDaysBeforeEvent" > 0)
    AND ("paidOnceInMonths" IS NULL OR "paidOnceInMonths" > 0)
    AND ("asksEventDate" OR ("minimumServiceMonths" IS NULL AND "minimumDaysWorked" IS NULL AND "noticeDaysBeforeEvent" IS NULL))
);

ALTER TABLE "hr"."leave_request_events" ADD COLUMN "statement" TEXT;

ALTER TABLE "hr"."leave_types" ADD COLUMN "nisBenefitTopsUp" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "countsFullyForGratuity" BOOLEAN NOT NULL DEFAULT false;
