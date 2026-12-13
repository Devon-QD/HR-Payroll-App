/**
 * Off-site backup settings (Settings → Backups). The nightly backup on the
 * server reads these and copies the encrypted bundle to a USB drive and/or a
 * Windows share / NAS. Client-safe (no Prisma, no crypto).
 */
export const BACKUP_SETTING_CODE = "backup.offsite";
export const DEFAULT_USB_LABEL = "HRBACKUP";
export const DEFAULT_NETWORK_FOLDER = "hr-payroll";

export type BackupSettings = {
  usb: { enabled: boolean; label: string };
  network: {
    enabled: boolean;
    /** Normalised to //host/share (no folder). */
    share: string;
    /** Folder inside the share, forward slashes, no leading or trailing slash. */
    folder: string;
    username: string;
    /** Domain or workgroup (optional). */
    domain: string;
    /** Encrypted password ("v1:…"), never sent to the browser. */
    passwordCipher: string | null;
  };
};

export const DEFAULT_BACKUP_SETTINGS: BackupSettings = {
  usb: { enabled: true, label: DEFAULT_USB_LABEL },
  network: { enabled: false, share: "", folder: DEFAULT_NETWORK_FOLDER, username: "", domain: "", passwordCipher: null },
};

const str = (v: unknown) => (typeof v === "string" ? v : "");

/** A stored value (or nothing) → full settings with defaults. */
export function parseBackupSettings(value: unknown): BackupSettings {
  const root = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const usb = (root.usb && typeof root.usb === "object" ? root.usb : {}) as Record<string, unknown>;
  const net = (root.network && typeof root.network === "object" ? root.network : {}) as Record<string, unknown>;
  return {
    usb: {
      enabled: usb.enabled === undefined ? DEFAULT_BACKUP_SETTINGS.usb.enabled : usb.enabled === true,
      label: str(usb.label).trim() || DEFAULT_USB_LABEL,
    },
    network: {
      enabled: net.enabled === true,
      share: str(net.share),
      folder: str(net.folder) || DEFAULT_NETWORK_FOLDER,
      username: str(net.username),
      domain: str(net.domain),
      passwordCipher: str(net.passwordCipher) || null,
    },
  };
}

/**
 * Accepts \\nas\share\folder, //nas/share/folder or smb://nas/share/folder.
 * Returns the share (//host/share) and any folder after it, or null.
 */
export function parseSharePath(input: string): { share: string; folder: string } | null {
  let text = input.trim().replace(/\\/g, "/");
  text = text.replace(/^smb:\/\//i, "//");
  if (!text.startsWith("//")) return null;
  const parts = text.slice(2).split("/").filter(Boolean);
  if (parts.length < 2) return null;
  const [host, share, ...rest] = parts as [string, string, ...string[]];
  // Host: a name or IPv4 address; share: no shell or SMB-special characters.
  if (!/^[A-Za-z0-9][A-Za-z0-9.-]{0,252}$/.test(host)) return null;
  if (!/^[A-Za-z0-9 _.$-]{1,80}$/.test(share)) return null;
  if (rest.some((segment) => !isSafeFolderSegment(segment))) return null;
  return { share: `//${host}/${share}`, folder: rest.join("/") };
}

function isSafeFolderSegment(segment: string): boolean {
  return /^[A-Za-z0-9 _.-]{1,80}$/.test(segment) && segment !== "." && segment !== "..";
}

/** Folder inside the share: forward slashes, safe characters only. */
export function normaliseFolder(input: string): string | null {
  const parts = input.trim().replace(/\\/g, "/").split("/").filter(Boolean);
  if (parts.length === 0) return DEFAULT_NETWORK_FOLDER;
  return parts.every(isSafeFolderSegment) ? parts.join("/") : null;
}

/** How the share is written for people (Windows style). */
export function displayShare(share: string, folder: string): string {
  if (!share) return "";
  return `\\\\${share.slice(2).replace(/\//g, "\\")}${folder ? `\\${folder.replace(/\//g, "\\")}` : ""}`;
}

export type BackupFormInput = {
  usbEnabled: boolean;
  usbLabel: string;
  networkEnabled: boolean;
  networkPath: string;
  networkFolder: string;
  username: string;
  domain: string;
  /** Empty = keep the saved password. */
  password: string;
  hasSavedPassword: boolean;
};

/** Field errors for the form (empty when valid). */
export function validateBackupForm(input: BackupFormInput): Record<string, string> {
  const errors: Record<string, string> = {};
  if (input.usbEnabled && !/^[A-Za-z0-9_-]{1,16}$/.test(input.usbLabel.trim())) {
    errors.usbLabel = "Use the drive's label: letters, numbers, - or _ (up to 16).";
  }
  if (input.networkEnabled) {
    if (!parseSharePath(input.networkPath)) errors.networkPath = "Write it like \\\\nas\\backups (the computer, then the shared folder).";
    if (normaliseFolder(input.networkFolder) === null) errors.networkFolder = "Letters, numbers, spaces, - _ . and \\ between folders only.";
    if (!/^[^\s:;"'`\\/]{1,64}$/.test(input.username.trim())) errors.username = "Enter the user name for the share (no spaces).";
    if (input.domain.trim() && !/^[A-Za-z0-9._-]{1,64}$/.test(input.domain.trim())) errors.domain = "Letters, numbers, . - _ only.";
    if (!input.password && !input.hasSavedPassword) errors.password = "Enter the password for the share.";
    if (/[\r\n]/.test(input.password)) errors.password = "The password can't contain line breaks.";
  }
  return errors;
}

export type BackupRunStatus = "REQUESTED" | "RUNNING" | "OK" | "PARTIAL" | "FAILED";
export type BackupRunKind = "BACKUP" | "TEST" | "RESTORE" | "UPDATE";

export const BACKUP_RUN_LABELS: Record<BackupRunKind, string> = { BACKUP: "Backup", TEST: "Test", RESTORE: "Restore", UPDATE: "App update" };

/** What a copy state from the server script means, in words. */
export function copyStateLabel(state: string | null): string {
  switch (state) {
    case "ok":
      return "Copied";
    case "missing":
      return "Drive not connected";
    case "mount-failed":
      return "Drive found but couldn't be opened";
    case "unreachable":
      return "Couldn't reach the share";
    case "auth-failed":
      return "User name or password refused";
    case "failed":
      return "Copy failed";
    case "off":
    case "not-configured":
      return "Off";
    case "not-attempted":
    case null:
    case "":
      return "—";
    default:
      return state;
  }
}
