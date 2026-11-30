-- Server-side sessions (multi-device, revocable), invite/reset tokens, and
-- shared sign-in throttling.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE t.typname = 'UserAuthTokenPurpose' AND n.nspname = 'core'
  ) THEN
    CREATE TYPE "core"."UserAuthTokenPurpose" AS ENUM ('INVITE', 'PASSWORD_RESET');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "core"."user_sessions" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "revokedAt" TIMESTAMP(3),
  "revokeReason" TEXT,
  "ipAddress" TEXT,
  "userAgent" TEXT,
  CONSTRAINT "user_sessions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "user_sessions_userId_fkey" FOREIGN KEY ("userId")
    REFERENCES "core"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "user_sessions_userId_revokedAt_expiresAt_idx"
  ON "core"."user_sessions"("userId", "revokedAt", "expiresAt");
CREATE INDEX IF NOT EXISTS "user_sessions_expiresAt_idx"
  ON "core"."user_sessions"("expiresAt");

CREATE TABLE IF NOT EXISTS "core"."user_auth_tokens" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "purpose" "core"."UserAuthTokenPurpose" NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "usedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdByUserId" TEXT,
  CONSTRAINT "user_auth_tokens_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "user_auth_tokens_userId_fkey" FOREIGN KEY ("userId")
    REFERENCES "core"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "user_auth_tokens_createdByUserId_fkey" FOREIGN KEY ("createdByUserId")
    REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "user_auth_tokens_tokenHash_key"
  ON "core"."user_auth_tokens"("tokenHash");
CREATE INDEX IF NOT EXISTS "user_auth_tokens_userId_purpose_usedAt_idx"
  ON "core"."user_auth_tokens"("userId", "purpose", "usedAt");

CREATE TABLE IF NOT EXISTS "core"."auth_rate_limits" (
  "key" TEXT NOT NULL,
  "count" INTEGER NOT NULL DEFAULT 0,
  "windowStart" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "blockedUntil" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "auth_rate_limits_pkey" PRIMARY KEY ("key")
);

CREATE INDEX IF NOT EXISTS "auth_rate_limits_updatedAt_idx"
  ON "core"."auth_rate_limits"("updatedAt");

-- Admin-set LOCKED/SUSPENDED/DISABLED/ARCHIVED must also clear isActive so
-- both flags agree (status is now the source of truth).
UPDATE "core"."users"
SET "isActive" = false
WHERE "status" IN ('SUSPENDED', 'DISABLED', 'ARCHIVED') AND "isActive" = true;
