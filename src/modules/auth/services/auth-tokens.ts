import { createHash, randomBytes } from "node:crypto";

import {
  EmailPriority,
  type Prisma,
  UserAuthTokenPurpose,
} from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { dbOrDefault } from "@/src/lib/db-or-default";
import { appConfig } from "@/src/config/app.config";
import { queueEmail } from "@/src/modules/notifications/services/email-queue";
import { wrapSystemEmailHtml } from "@/src/modules/notifications/services/render-email-template";

type DbClient = Prisma.TransactionClient | typeof prisma;

const TOKEN_TTL_MS: Record<UserAuthTokenPurpose, number> = {
  INVITE: 72 * 60 * 60 * 1000,
  PASSWORD_RESET: 60 * 60 * 1000,
};

export function hashAuthToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

function appBaseUrl(): string {
  return (
    process.env.APP_BASE_URL?.replace(/\/$/, "") ?? "http://localhost:3100"
  );
}

export function authTokenUrl(rawToken: string): string {
  return `${appBaseUrl()}/login/set-password?token=${encodeURIComponent(rawToken)}`;
}

/**
 * Issue a single-use link token. Earlier unused tokens of the same purpose are
 * invalidated so only the newest emailed link works.
 */
export async function issueAuthToken(input: {
  userId: string;
  purpose: UserAuthTokenPurpose;
  createdByUserId?: string | null;
  db?: DbClient;
}): Promise<{ rawToken: string; expiresAt: Date }> {
  const db = dbOrDefault(input.db);
  const rawToken = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + TOKEN_TTL_MS[input.purpose]);

  await db.userAuthToken.updateMany({
    where: { userId: input.userId, purpose: input.purpose, usedAt: null },
    data: { usedAt: new Date() },
  });

  await db.userAuthToken.create({
    data: {
      userId: input.userId,
      purpose: input.purpose,
      tokenHash: hashAuthToken(rawToken),
      expiresAt,
      createdByUserId: input.createdByUserId ?? null,
    },
  });

  return { rawToken, expiresAt };
}

/** Look a link up without using it (for rendering the set-password page). */
export async function peekAuthToken(rawToken: string) {
  if (!rawToken) {
    return null;
  }

  const token = await prisma.userAuthToken.findUnique({
    where: { tokenHash: hashAuthToken(rawToken) },
    select: {
      id: true,
      purpose: true,
      usedAt: true,
      expiresAt: true,
      user: {
        select: { id: true, email: true, firstName: true, status: true },
      },
    },
  });

  if (!token || token.usedAt || token.expiresAt.getTime() <= Date.now()) {
    return null;
  }

  return token;
}

/**
 * Atomically mark a link used. Returns the owning user id, or null when the
 * link is unknown, expired or already used (including a parallel double-submit).
 */
export async function consumeAuthToken(
  rawToken: string,
  db: DbClient = prisma,
): Promise<{ userId: string; purpose: UserAuthTokenPurpose } | null> {
  const tokenHash = hashAuthToken(rawToken);
  const token = await db.userAuthToken.findUnique({
    where: { tokenHash },
    select: { id: true, userId: true, purpose: true },
  });

  if (!token) {
    return null;
  }

  const claimed = await db.userAuthToken.updateMany({
    where: { id: token.id, usedAt: null, expiresAt: { gt: new Date() } },
    data: { usedAt: new Date() },
  });

  return claimed.count === 1
    ? { userId: token.userId, purpose: token.purpose }
    : null;
}

export async function sendAccountLinkEmail(input: {
  userId: string;
  email: string;
  firstName: string;
  purpose: UserAuthTokenPurpose;
  rawToken: string;
  brandName?: string | null;
}): Promise<void> {
  const url = authTokenUrl(input.rawToken);
  const brandName = input.brandName?.trim() || appConfig.displayName;
  const isInvite = input.purpose === UserAuthTokenPurpose.INVITE;
  const heading = isInvite ? "Set up your account" : "Reset your password";
  const lead = isInvite
    ? `Hi ${input.firstName}, an account has been created for you. Choose a password to sign in. This link expires in 72 hours.`
    : `Hi ${input.firstName}, we received a request to reset your password. This link expires in 1 hour. If you didn't ask for this, you can ignore this email.`;

  await queueEmail({
    templateKey: isInvite ? "auth.invite" : "auth.password_reset",
    moduleKey: "auth",
    relatedType: "User",
    relatedId: input.userId,
    recipientUserId: input.userId,
    recipientEmail: input.email,
    recipientName: input.firstName,
    subject: `${brandName}: ${heading.toLowerCase()}`,
    textBody: `${lead}\n\n${url}`,
    htmlBody: wrapSystemEmailHtml({
      heading,
      bodyHtml: `<p>${lead
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")}</p>`,
      brandName,
      actionLabel: isInvite ? "Set password" : "Reset password",
      actionUrl: url,
    }),
    priority: EmailPriority.HIGH,
  });
}
