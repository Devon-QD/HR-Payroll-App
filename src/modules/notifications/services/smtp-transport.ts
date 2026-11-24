import nodemailer, { type Transporter } from "nodemailer";

import {
  resolveSmtpConfiguration,
  validateSmtpConfiguration,
  type SmtpConfiguration,
} from "./smtp-config";

let cachedTransport: Transporter | null = null;
let cachedSignature = "";

function configurationSignature(configuration: SmtpConfiguration): string {
  return JSON.stringify({
    enabled: configuration.enabled,
    host: configuration.host,
    port: configuration.port,
    secure: configuration.secure,
    username: configuration.username,
    fromEmail: configuration.fromEmail,
    // Include a non-reversible presence/length marker so password changes bust cache.
    passwordLength: configuration.password.length,
    passwordFingerprint: configuration.password.slice(0, 2),
    source: configuration.source,
  });
}

export function createSmtpTransport(
  configuration: SmtpConfiguration,
): Transporter {
  const errors = validateSmtpConfiguration(configuration);

  if (errors.length > 0) {
    throw new Error(errors.join(" "));
  }

  return nodemailer.createTransport({
    host: configuration.host,
    port: configuration.port,
    secure: configuration.secure,
    pool: true,
    maxConnections: configuration.maxConnections,
    connectionTimeout: configuration.connectionTimeoutMs,
    auth: {
      user: configuration.username,
      pass: configuration.password,
    },
  });
}

export async function getSmtpTransport(
  organizationId?: string | null,
): Promise<Transporter> {
  const configuration = await resolveSmtpConfiguration(organizationId);
  const signature = configurationSignature(configuration);

  if (cachedTransport !== null && signature === cachedSignature) {
    return cachedTransport;
  }

  const transport = createSmtpTransport(configuration);
  cachedTransport = transport;
  cachedSignature = signature;

  return transport;
}

export function clearSmtpTransportCache(): void {
  cachedTransport = null;
  cachedSignature = "";
}

export async function verifySmtpConnection(
  organizationId?: string | null,
  configuration?: SmtpConfiguration,
): Promise<void> {
  const resolved =
    configuration ?? (await resolveSmtpConfiguration(organizationId));
  const transport = createSmtpTransport(resolved);
  await transport.verify();
}
