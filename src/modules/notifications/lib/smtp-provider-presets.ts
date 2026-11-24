export type SmtpProviderId =
  | "microsoft365"
  | "google"
  | "sendgrid"
  | "amazon_ses"
  | "mailgun"
  | "postmark"
  | "brevo"
  | "custom";

export type SmtpProviderPreset = {
  id: SmtpProviderId;
  label: string;
  host: string;
  port: number;
  /** When true, nodemailer uses implicit TLS (typically port 465). */
  secure: boolean;
  usernameHint: string;
  passwordHint: string;
  help: string;
};

export const SMTP_PROVIDER_PRESETS: SmtpProviderPreset[] = [
  {
    id: "microsoft365",
    label: "Microsoft 365 / Outlook",
    host: "smtp.office365.com",
    port: 587,
    secure: false,
    usernameHint: "Full mailbox email address",
    passwordHint: "Account password or app password",
    help: "Use a licensed mailbox. Many tenants require an app password or SMTP AUTH enabled for the mailbox.",
  },
  {
    id: "google",
    label: "Google Workspace / Gmail",
    host: "smtp.gmail.com",
    port: 587,
    secure: false,
    usernameHint: "Full Google account email",
    passwordHint: "App password (not your normal password)",
    help: "Turn on 2-Step Verification, then create an App password for Mail.",
  },
  {
    id: "sendgrid",
    label: "SendGrid",
    host: "smtp.sendgrid.net",
    port: 587,
    secure: false,
    usernameHint: "Usually the literal value apikey",
    passwordHint: "SendGrid API key",
    help: "Create an API key with Mail Send permission. Username is typically apikey.",
  },
  {
    id: "amazon_ses",
    label: "Amazon SES",
    host: "email-smtp.us-east-1.amazonaws.com",
    port: 587,
    secure: false,
    usernameHint: "SES SMTP username",
    passwordHint: "SES SMTP password",
    help: "Replace the host region if needed (for example email-smtp.eu-west-1.amazonaws.com). Use SMTP credentials from the SES console, not your AWS access keys.",
  },
  {
    id: "mailgun",
    label: "Mailgun",
    host: "smtp.mailgun.org",
    port: 587,
    secure: false,
    usernameHint: "Mailgun SMTP login (often postmaster@your-domain)",
    passwordHint: "Mailgun SMTP password",
    help: "Use the SMTP credentials for your Mailgun domain. EU regions may use smtp.eu.mailgun.org.",
  },
  {
    id: "postmark",
    label: "Postmark",
    host: "smtp.postmarkapp.com",
    port: 587,
    secure: false,
    usernameHint: "Server API token",
    passwordHint: "Same Server API token",
    help: "Username and password are both your Postmark Server API token.",
  },
  {
    id: "brevo",
    label: "Brevo",
    host: "smtp-relay.brevo.com",
    port: 587,
    secure: false,
    usernameHint: "Brevo login email",
    passwordHint: "SMTP key",
    help: "Create an SMTP key in Brevo settings. From email must be a verified sender.",
  },
  {
    id: "custom",
    label: "Custom / Other",
    host: "",
    port: 587,
    secure: false,
    usernameHint: "SMTP username from your provider",
    passwordHint: "SMTP password or API token",
    help: "Enter the host, port, and credentials from your email provider’s SMTP documentation.",
  },
];

export function getSmtpProviderPreset(
  id: string | null | undefined,
): SmtpProviderPreset {
  return (
    SMTP_PROVIDER_PRESETS.find((preset) => preset.id === id) ??
    SMTP_PROVIDER_PRESETS.find((preset) => preset.id === "custom")!
  );
}

export function inferSmtpProviderId(host: string): SmtpProviderId {
  const normalized = host.trim().toLowerCase();
  if (!normalized) return "custom";
  if (normalized.includes("office365") || normalized.includes("outlook")) {
    return "microsoft365";
  }
  if (normalized.includes("gmail") || normalized.includes("google")) {
    return "google";
  }
  if (normalized.includes("sendgrid")) return "sendgrid";
  if (normalized.includes("amazonaws.com") || normalized.includes("email-smtp")) {
    return "amazon_ses";
  }
  if (normalized.includes("mailgun")) return "mailgun";
  if (normalized.includes("postmark")) return "postmark";
  if (normalized.includes("brevo") || normalized.includes("sendinblue")) {
    return "brevo";
  }
  return "custom";
}
