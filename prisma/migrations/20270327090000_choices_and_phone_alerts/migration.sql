-- Choices that follow the person, and phone alerts (additive: one empty column, two new tables).
-- Theme, text size and animations, once this person has chosen them.
ALTER TABLE "core"."user_home_layouts" ADD COLUMN "displayChoices" JSONB;

-- The key this server signs phone alerts with. Made the first time alerts are used.
CREATE TABLE "notifications"."phone_alert_keys" (
  "id" TEXT NOT NULL,
  "publicKey" TEXT NOT NULL,
  "privateKeyEncrypted" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "phone_alert_keys_pkey" PRIMARY KEY ("id")
);

-- A phone or browser where a person turned alerts on. An alert carries no text.
CREATE TABLE "notifications"."phone_alert_devices" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "endpoint" TEXT NOT NULL,
  "lastSentAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "phone_alert_devices_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "phone_alert_devices_endpoint_key" ON "notifications"."phone_alert_devices"("endpoint");
CREATE INDEX "phone_alert_devices_userId_idx" ON "notifications"."phone_alert_devices"("userId");
ALTER TABLE "notifications"."phone_alert_devices" ADD CONSTRAINT "phone_alert_devices_userId_fkey" FOREIGN KEY ("userId") REFERENCES "core"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
