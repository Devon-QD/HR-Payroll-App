"use server";

import { revalidatePath } from "next/cache";

import {
  ConfigurationStatus,
  SettingDataType,
  type Prisma,
} from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import {
  SMTP_PROVIDER_PRESETS,
  type SmtpProviderId,
} from "@/src/modules/notifications/lib/smtp-provider-presets";
import {
  decryptSmtpSecret,
  encryptSmtpSecret,
} from "@/src/modules/notifications/lib/smtp-secret-crypto";
import {
  SMTP_DOMAIN_SETTING_CODE,
  SMTP_DOMAIN_SETTING_MODULE,
  loadStoredSmtpConfiguration,
  parseStoredSmtpConfiguration,
  resolveSmtpConfiguration,
  storedSmtpConfigurationToJson,
  type SmtpConfiguration,
  type StoredSmtpConfiguration,
} from "@/src/modules/notifications/services/smtp-config";
import {
  clearSmtpTransportCache,
  verifySmtpConnection,
} from "@/src/modules/notifications/services/smtp-transport";

export type SmtpConfigurationFormState = {
  status: "idle" | "success" | "error";
  message: string;
};

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function parseProvider(value: string): SmtpProviderId {
  return SMTP_PROVIDER_PRESETS.some((preset) => preset.id === value)
    ? (value as SmtpProviderId)
    : "custom";
}

function parsePositiveInt(value: string, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    return fallback;
  }
  return parsed;
}

function validateEmail(value: string): boolean {
  if (!value) {
    return false;
  }
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function buildDraftConfiguration(input: {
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
  provider: SmtpProviderId;
}): SmtpConfiguration {
  return {
    ...input,
    source: "organization",
  };
}

function redactStored(
  stored: StoredSmtpConfiguration | null,
): Prisma.InputJsonObject | null {
  if (!stored) {
    return null;
  }

  return {
    provider: stored.provider,
    enabled: stored.enabled,
    host: stored.host,
    port: stored.port,
    secure: stored.secure,
    username: stored.username,
    passwordEncrypted: stored.passwordEncrypted ? "[REDACTED]" : "",
    fromName: stored.fromName,
    fromEmail: stored.fromEmail,
    replyTo: stored.replyTo,
    connectionTimeoutMs: stored.connectionTimeoutMs,
    maxConnections: stored.maxConnections,
  };
}

export async function saveSmtpConfiguration(
  _previousState: SmtpConfigurationFormState,
  formData: FormData,
): Promise<SmtpConfigurationFormState> {
  const actor = await requireActor(
    "administration.manage",
    "administration.manage_domain_setting",
  );

  if (!actor.ok) {
    return {
      status: "error",
      message: actor.message,
    };
  }

  let organizationId: string;
  try {
    organizationId = await requireSessionOrganizationId();
  } catch (error) {
    return {
      status: "error",
      message:
        error instanceof Error
          ? error.message
          : "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account.",
    };
  }

  const provider = parseProvider(textValue(formData, "provider"));
  const enabled = formData.get("enabled") === "on";
  const host = textValue(formData, "host");
  const port = parsePositiveInt(textValue(formData, "port"), 587);
  const secure = formData.get("secure") === "on";
  const username = textValue(formData, "username");
  const passwordInput = textValue(formData, "password");
  const fromName = textValue(formData, "fromName");
  const fromEmail = textValue(formData, "fromEmail");
  const replyToRaw = textValue(formData, "replyTo");
  const replyTo = replyToRaw || null;
  const connectionTimeoutMs = parsePositiveInt(
    textValue(formData, "connectionTimeoutMs"),
    15000,
  );
  const maxConnections = parsePositiveInt(
    textValue(formData, "maxConnections"),
    3,
  );
  const verifyAfterSave = formData.get("verifyAfterSave") === "on";

  if (enabled) {
    if (!host) {
      return { status: "error", message: "Enter the SMTP host." };
    }
    if (!username) {
      return { status: "error", message: "Enter the SMTP username." };
    }
    if (!fromEmail || !validateEmail(fromEmail)) {
      return {
        status: "error",
        message: "Enter a valid from email address.",
      };
    }
    if (replyTo && !validateEmail(replyTo)) {
      return {
        status: "error",
        message: "Reply-to must be a valid email address.",
      };
    }
  }

  try {
    const existing = await loadStoredSmtpConfiguration(organizationId);
    const passwordEncrypted =
      passwordInput.length > 0
        ? encryptSmtpSecret(passwordInput)
        : existing?.passwordEncrypted || null;

    if (enabled && !passwordEncrypted) {
      return {
        status: "error",
        message: "Enter the SMTP password (or API token).",
      };
    }

    const nextStored: StoredSmtpConfiguration = {
      provider,
      enabled,
      host,
      port,
      secure,
      username,
      passwordEncrypted: passwordEncrypted ?? "",
      fromName: fromName || fromEmail,
      fromEmail,
      replyTo,
      connectionTimeoutMs,
      maxConnections,
    };

    if (verifyAfterSave && enabled) {
      const passwordForVerify =
        passwordInput ||
        decryptSmtpSecret(nextStored.passwordEncrypted) ||
        "";

      await verifySmtpConnection(
        organizationId,
        buildDraftConfiguration({
          enabled,
          host,
          port,
          secure,
          username,
          password: passwordForVerify,
          fromName: nextStored.fromName,
          fromEmail,
          replyTo,
          connectionTimeoutMs,
          maxConnections,
          provider,
        }),
      );
    }

    const { ipAddress, userAgent, clientHostName } =
      await getAuditRequestMetadata(formData);

    const valueJson = storedSmtpConfigurationToJson(nextStored);

    await prisma.$transaction(async (transaction) => {
      const current = await transaction.domainSetting.findUnique({
        where: {
          organizationId_settingCode: {
            organizationId,
            settingCode: SMTP_DOMAIN_SETTING_CODE,
          },
        },
      });

      const updated = current
        ? await transaction.domainSetting.update({
            where: { id: current.id },
            data: {
              name: "SMTP configuration",
              description:
                "Outbound system email delivery settings (host, credentials, sender).",
              dataType: SettingDataType.JSON,
              value: valueJson,
              isSensitive: true,
              status: ConfigurationStatus.ACTIVE,
              moduleKey: SMTP_DOMAIN_SETTING_MODULE,
              version: { increment: 1 },
            },
          })
        : await transaction.domainSetting.create({
            data: {
              organizationId,
              settingCode: SMTP_DOMAIN_SETTING_CODE,
              moduleKey: SMTP_DOMAIN_SETTING_MODULE,
              name: "SMTP configuration",
              description:
                "Outbound system email delivery settings (host, credentials, sender).",
              dataType: SettingDataType.JSON,
              value: valueJson,
              isSensitive: true,
              status: ConfigurationStatus.ACTIVE,
            },
          });

      await recordAuditEvent(transaction, {
        userId: actor.actor.userId,
        organizationId,
        moduleKey: "administration",
        action: current ? "UPDATE" : "CREATE",
        entityType: "DomainSetting",
        entityId: updated.id,
        description: current
          ? "Updated SMTP configuration."
          : "Created SMTP configuration.",
        oldValues: redactStored(
          current ? parseStoredSmtpConfiguration(current.value) : null,
        ),
        newValues: redactStored(nextStored),
        ipAddress,
        userAgent,
        clientHostName,
      });

      void updated;
    });

    clearSmtpTransportCache();
    revalidatePath("/administration/notifications/email");
    revalidatePath("/administration/notifications/email/setup");
    revalidatePath("/administration/settings");

    return {
      status: "success",
      message: enabled
        ? verifyAfterSave
          ? "SMTP configuration saved and connection verified."
          : "SMTP configuration saved."
        : "SMTP configuration saved. Delivery remains disabled until you enable it.",
    };
  } catch (error: unknown) {
    console.error("Save SMTP configuration failed:", error);

    return {
      status: "error",
      message:
        error instanceof Error
          ? error.message
          : "Could not save SMTP configuration.",
    };
  }
}

export async function verifySmtpConfigurationAction(
  _previousState: SmtpConfigurationFormState,
  formData: FormData,
): Promise<SmtpConfigurationFormState> {
  const actor = await requireActor(
    "administration.manage",
    "administration.manage_domain_setting",
  );

  if (!actor.ok) {
    return {
      status: "error",
      message: actor.message,
    };
  }

  let organizationId: string;
  try {
    organizationId = await requireSessionOrganizationId();
  } catch (error) {
    return {
      status: "error",
      message:
        error instanceof Error
          ? error.message
          : "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account.",
    };
  }

  const provider = parseProvider(textValue(formData, "provider"));
  const host = textValue(formData, "host");
  const port = parsePositiveInt(textValue(formData, "port"), 587);
  const secure = formData.get("secure") === "on";
  const username = textValue(formData, "username");
  const passwordInput = textValue(formData, "password");
  const fromName = textValue(formData, "fromName");
  const fromEmail = textValue(formData, "fromEmail");
  const replyToRaw = textValue(formData, "replyTo");
  const connectionTimeoutMs = parsePositiveInt(
    textValue(formData, "connectionTimeoutMs"),
    15000,
  );
  const maxConnections = parsePositiveInt(
    textValue(formData, "maxConnections"),
    3,
  );

  try {
    let password = passwordInput;
    if (!password) {
      const resolved = await resolveSmtpConfiguration(organizationId);
      password = resolved.password;
    }

    if (!host || !username || !password || !fromEmail) {
      return {
        status: "error",
        message:
          "Host, username, password, and from email are required to verify the connection.",
      };
    }

    await verifySmtpConnection(
      organizationId,
      buildDraftConfiguration({
        enabled: true,
        host,
        port,
        secure,
        username,
        password,
        fromName: fromName || fromEmail,
        fromEmail,
        replyTo: replyToRaw || null,
        connectionTimeoutMs,
        maxConnections,
        provider,
      }),
    );

    return {
      status: "success",
      message: "SMTP connection verified successfully.",
    };
  } catch (error: unknown) {
    console.error("Verify SMTP configuration failed:", error);

    return {
      status: "error",
      message:
        error instanceof Error
          ? error.message
          : "SMTP connection verification failed.",
    };
  }
}
