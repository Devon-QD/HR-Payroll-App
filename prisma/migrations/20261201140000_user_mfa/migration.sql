-- Two-step verification (authenticator app / TOTP + recovery codes).
-- Additive only: new enums, new tables, new NULLable columns. No existing
-- row is updated or deleted; existing users and sessions start with NULLs.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE t.typname = 'UserMfaFactorType' AND n.nspname = 'core'
  ) THEN
    CREATE TYPE "core"."UserMfaFactorType" AS ENUM ('TOTP');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE t.typname = 'UserMfaFactorStatus' AND n.nspname = 'core'
  ) THEN
    CREATE TYPE "core"."UserMfaFactorStatus" AS ENUM ('PENDING', 'ACTIVE', 'REVOKED');
  END IF;
END $$;

ALTER TABLE "core"."users"
  ADD COLUMN IF NOT EXISTS "mfaGraceStartedAt" TIMESTAMP(3);

ALTER TABLE "core"."user_sessions"
  ADD COLUMN IF NOT EXISTS "mfaVerifiedAt" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "core"."user_mfa_factors" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "type" "core"."UserMfaFactorType" NOT NULL DEFAULT 'TOTP',
  "status" "core"."UserMfaFactorStatus" NOT NULL DEFAULT 'PENDING',
  "secretCiphertext" TEXT NOT NULL,
  "lastUsedStep" BIGINT,
  "lastUsedAt" TIMESTAMP(3),
  "confirmedAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "revokeReason" TEXT,
  "revokedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "user_mfa_factors_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "user_mfa_factors_userId_fkey" FOREIGN KEY ("userId")
    REFERENCES "core"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "user_mfa_factors_revokedByUserId_fkey" FOREIGN KEY ("revokedByUserId")
    REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "user_mfa_factors_userId_status_idx"
  ON "core"."user_mfa_factors"("userId", "status");

-- At most one live (PENDING or ACTIVE) factor per user; REVOKED rows are kept.
CREATE UNIQUE INDEX IF NOT EXISTS "user_mfa_factors_userId_live_key"
  ON "core"."user_mfa_factors"("userId")
  WHERE "status" <> 'REVOKED';

CREATE TABLE IF NOT EXISTS "core"."user_mfa_recovery_codes" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "codeHash" TEXT NOT NULL,
  "usedAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "user_mfa_recovery_codes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "user_mfa_recovery_codes_userId_fkey" FOREIGN KEY ("userId")
    REFERENCES "core"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "user_mfa_recovery_codes_codeHash_key"
  ON "core"."user_mfa_recovery_codes"("codeHash");
CREATE INDEX IF NOT EXISTS "user_mfa_recovery_codes_userId_usedAt_revokedAt_idx"
  ON "core"."user_mfa_recovery_codes"("userId", "usedAt", "revokedAt");
