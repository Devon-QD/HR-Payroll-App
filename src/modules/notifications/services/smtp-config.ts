import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { appConfig } from "@/src/config/app.config";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import {
  inferSmtpProviderId,
  SMTP_PROVIDER_PRESETS,
  type SmtpProviderId,
} from "@/src/modules/notifications/lib/smtp-provider-presets";
import { decryptSmtpSecret } from "@/src/modules/notifications/lib/smtp-secret-crypto";

export const SMTP_DOMAIN_SETTING_CODE = "notifications.smtp";
export const SMTP_DOMAIN_SETTING_MODULE = "notifications";

export type SmtpConfiguration = {
  enabled: boolean;
  host: string;
  port: number;
  secure: boolean;
  username: string;
  password: string;
  fromName: string;
  fromEmail: string;
  replyTo: string | null;
  connectionTimeoutMs: number;
  maxConnections: number;
  /** Present when loaded from org DomainSetting or inferred from host. */
  provider: SmtpProviderId;
  source: "organization" | "env";
};

export type StoredSmtpConfiguration = {
  provider: SmtpProviderId;
  enabled: boolean;
  host: string;
  port: number;
  secure: boolean;
  username: string;
  /** Encrypted (or legacy plaintext) password. */
  passwordEncrypted: string;
  fromName: string;
  fromEmail: string;
  replyTo: string | null;
  connectionTimeoutMs: number;
  maxConnections: number;
};

/** Safe for forms / admin status — never includes plaintext password. */
export type SmtpConfigurationFormValues = {
  provider: SmtpProviderId;
  enabled: boolean;
  host: string;
  port: number;
  secure: boolean;
  username: string;
  fromName: string;
  fromEmail: string;
  replyTo: string;
  connectionTimeoutMs: number;
  maxConnections: number;
  passwordConfigured: boolean;
  source: "organization" | "env" | "none";
};

function booleanValue(
  value: string | undefined,
  defaultValue = false,
): boolean {
  if (value === undefined) {
    return defaultValue;
  }

  return value.trim().toLowerCase() === "true";
}

function positiveInteger(value: string | undefined, fallback: number): number {
  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed <= 0) {
    return fallback;
  }

  return parsed;
}

export function getEnvSmtpConfiguration(): SmtpConfiguration {
  const host = process.env.SMTP_HOST?.trim() ?? "";

  return {
    enabled: booleanValue(process.env.SMTP_ENABLED),
    host,
    port: positiveInteger(process.env.SMTP_PORT, 587),
    secure: booleanValue(process.env.SMTP_SECURE),
    username: process.env.SMTP_USERNAME?.trim() ?? "",
    password: process.env.SMTP_PASSWORD ?? "",
    fromName: process.env.SMTP_FROM_NAME?.trim() || appConfig.displayName,
    fromEmail: process.env.SMTP_FROM_EMAIL?.trim() ?? "",
    replyTo: process.env.SMTP_REPLY_TO?.trim() || null,
    connectionTimeoutMs: positiveInteger(
      process.env.SMTP_CONNECTION_TIMEOUT_MS,
      15000,
    ),
    maxConnections: positiveInteger(process.env.SMTP_MAX_CONNECTIONS, 3),
    provider: inferSmtpProviderId(host),
    source: "env",
  };
}

/**
 * @deprecated Prefer `resolveSmtpConfiguration`. Kept for sync callers that
 * only need the env fallback (e.g. early bootstrap).
 */
export function getSmtpConfiguration(): SmtpConfiguration {
  return getEnvSmtpConfiguration();
}

export function parseStoredSmtpConfiguration(
  value: unknown,
): StoredSmtpConfiguration | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }

  const record = value as Record<string, unknown>;
  const host = typeof record.host === "string" ? record.host.trim() : "";
  if (!host && record.enabled !== true) {
    // Allow disabled empty drafts only when explicitly shaped.
  }

  const portRaw = record.port;
  const port =
    typeof portRaw === "number"
      ? portRaw
      : typeof portRaw === "string"
        ? Number(portRaw)
        : 587;

  const connectionTimeoutRaw = record.connectionTimeoutMs;
  const connectionTimeoutMs =
    typeof connectionTimeoutRaw === "number"
      ? connectionTimeoutRaw
      : typeof connectionTimeoutRaw === "string"
        ? Number(connectionTimeoutRaw)
        : 15000;

  const maxConnectionsRaw = record.maxConnections;
  const maxConnections =
    typeof maxConnectionsRaw === "number"
      ? maxConnectionsRaw
      : typeof maxConnectionsRaw === "string"
        ? Number(maxConnectionsRaw)
        : 3;

  const providerRaw =
    typeof record.provider === "string" ? record.provider : "";
  const provider = SMTP_PROVIDER_PRESETS.some(
    (preset) => preset.id === providerRaw,
  )
    ? (providerRaw as SmtpProviderId)
    : inferSmtpProviderId(host);

  return {
    provider,
    enabled: record.enabled === true,
    host,
    port: Number.isInteger(port) && port > 0 ? port : 587,
    secure: record.secure === true,
    username: typeof record.username === "string" ? record.username.trim() : "",
    passwordEncrypted:
      typeof record.passwordEncrypted === "string"
        ? record.passwordEncrypted
        : typeof record.password === "string"
          ? record.password
          : "",
    fromName:
      typeof record.fromName === "string"
        ? record.fromName.trim()
        : appConfig.displayName,
    fromEmail:
      typeof record.fromEmail === "string" ? record.fromEmail.trim() : "",
    replyTo:
      typeof record.replyTo === "string" && record.replyTo.trim()
        ? record.replyTo.trim()
        : null,
    connectionTimeoutMs:
      Number.isInteger(connectionTimeoutMs) && connectionTimeoutMs > 0
        ? connectionTimeoutMs
        : 15000,
    maxConnections:
      Number.isInteger(maxConnections) && maxConnections > 0
        ? maxConnections
        : 3,
  };
}

function configurationFromStored(
  stored: StoredSmtpConfiguration,
): SmtpConfiguration {
  const password = decryptSmtpSecret(stored.passwordEncrypted) ?? "";

  return {
    enabled: stored.enabled,
    host: stored.host,
    port: stored.port,
    secure: stored.secure,
    username: stored.username,
    password,
    fromName: stored.fromName || appConfig.displayName,
    fromEmail: stored.fromEmail,
    replyTo: stored.replyTo,
    connectionTimeoutMs: stored.connectionTimeoutMs,
    maxConnections: stored.maxConnections,
    provider: stored.provider || inferSmtpProviderId(stored.host),
    source: "organization",
  };
}

export async function loadStoredSmtpConfiguration(
  organizationId: string,
): Promise<StoredSmtpConfiguration | null> {
  const setting = await prisma.domainSetting.findUnique({
    where: {
      organizationId_settingCode: {
        organizationId,
        settingCode: SMTP_DOMAIN_SETTING_CODE,
      },
    },
    select: {
      value: true,
      status: true,
    },
  });

  if (!setting || setting.status !== "ACTIVE") {
    return null;
  }

  return parseStoredSmtpConfiguration(setting.value);
}

async function resolveOrganizationId(
  organizationId?: string | null,
): Promise<string | null> {
  if (organizationId) {
    return organizationId;
  }

  try {
    const sessionOrgId = await getSessionOrganizationId();
    if (sessionOrgId) {
      return sessionOrgId;
    }
  } catch {
    // Outside a request (CLI) — fall through.
  }

  const setting = await prisma.domainSetting.findFirst({
    where: {
      settingCode: SMTP_DOMAIN_SETTING_CODE,
      status: "ACTIVE",
    },
    orderBy: {
      updatedAt: "desc",
    },
    select: {
      organizationId: true,
      value: true,
    },
  });

  if (!setting) {
    return null;
  }

  const parsed = parseStoredSmtpConfiguration(setting.value);
  if (parsed?.host) {
    return setting.organizationId;
  }

  return null;
}

/**
 * Org DomainSetting (when host is present) → else `SMTP_*` env.
 */
export async function resolveSmtpConfiguration(
  organizationId?: string | null,
): Promise<SmtpConfiguration> {
  const orgId = await resolveOrganizationId(organizationId);

  if (orgId) {
    const stored = await loadStoredSmtpConfiguration(orgId);
    if (stored?.host) {
      return configurationFromStored(stored);
    }
  }

  return getEnvSmtpConfiguration();
}

export function toSmtpConfigurationFormValues(
  configuration: SmtpConfiguration,
): SmtpConfigurationFormValues {
  const hasOrganizationConfig =
    configuration.source === "organization" && Boolean(configuration.host);
  const hasEnvConfig =
    configuration.source === "env" &&
    (Boolean(configuration.host) || configuration.enabled);

  return {
    provider: configuration.provider,
    enabled: configuration.enabled,
    host: configuration.host,
    port: configuration.port,
    secure: configuration.secure,
    username: configuration.username,
    fromName: configuration.fromName,
    fromEmail: configuration.fromEmail,
    replyTo: configuration.replyTo ?? "",
    connectionTimeoutMs: configuration.connectionTimeoutMs,
    maxConnections: configuration.maxConnections,
    passwordConfigured: Boolean(configuration.password),
    source: hasOrganizationConfig
      ? "organization"
      : hasEnvConfig
        ? "env"
        : "none",
  };
}

export function emptySmtpConfigurationFormValues(): SmtpConfigurationFormValues {
  return {
    provider: "custom",
    enabled: false,
    host: "",
    port: 587,
    secure: false,
    username: "",
    fromName: appConfig.displayName,
    fromEmail: "",
    replyTo: "",
    connectionTimeoutMs: 15000,
    maxConnections: 3,
    passwordConfigured: false,
    source: "none",
  };
}

export function validateSmtpConfiguration(
  configuration: SmtpConfiguration,
): string[] {
  const errors: string[] = [];

  if (!configuration.enabled) {
    errors.push("SMTP delivery is disabled.");
    return errors;
  }

  if (!configuration.host) {
    errors.push("SMTP host is not configured.");
  }

  if (!configuration.username) {
    errors.push("SMTP username is not configured.");
  }

  if (!configuration.password) {
    errors.push("SMTP password is not configured.");
  }

  if (!configuration.fromEmail) {
    errors.push("SMTP from email is not configured.");
  }

  if (!Number.isInteger(configuration.port) || configuration.port <= 0) {
    errors.push("SMTP port is invalid.");
  }

  return errors;
}

export function storedSmtpConfigurationToJson(
  stored: StoredSmtpConfiguration,
): Prisma.InputJsonValue {
  return {
    provider: stored.provider,
    enabled: stored.enabled,
    host: stored.host,
    port: stored.port,
    secure: stored.secure,
    username: stored.username,
    passwordEncrypted: stored.passwordEncrypted,
    fromName: stored.fromName,
    fromEmail: stored.fromEmail,
    replyTo: stored.replyTo,
    connectionTimeoutMs: stored.connectionTimeoutMs,
    maxConnections: stored.maxConnections,
  };
}

/** Whether the app can send email at all: an email server is set up and switched on. */
export async function isEmailSetUp(organizationId?: string | null): Promise<boolean> {
  const smtp = await resolveSmtpConfiguration(organizationId);
  return smtp.enabled && Boolean(smtp.host);
}
