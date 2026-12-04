import { describe, expect, it } from "vitest";

import {
  DEFAULT_NETWORK_FOLDER,
  displayShare,
  normaliseFolder,
  parseBackupSettings,
  parseSharePath,
  validateBackupForm,
  type BackupFormInput,
} from "@/src/modules/admin/lib/backup-settings";

describe("parseSharePath", () => {
  it("accepts Windows, forward-slash and smb:// forms", () => {
    expect(parseSharePath("\\\\nas\\backups")).toEqual({ share: "//nas/backups", folder: "" });
    expect(parseSharePath("//10.1.1.50/HR Backups/turhc")).toEqual({ share: "//10.1.1.50/HR Backups", folder: "turhc" });
    expect(parseSharePath("smb://nas.local/backups/a/b")).toEqual({ share: "//nas.local/backups", folder: "a/b" });
  });
  it("refuses anything that isn't a share or has unsafe characters", () => {
    expect(parseSharePath("nas/backups")).toBeNull();
    expect(parseSharePath("\\\\nas")).toBeNull();
    expect(parseSharePath("//nas/back;rm -rf")).toBeNull();
    expect(parseSharePath("//nas/backups/../etc")).toBeNull();
    expect(parseSharePath("//-nas/backups")).toBeNull();
  });
});

describe("normaliseFolder", () => {
  it("defaults, normalises slashes and refuses traversal", () => {
    expect(normaliseFolder("")).toBe(DEFAULT_NETWORK_FOLDER);
    expect(normaliseFolder("\\hr\\nightly\\")).toBe("hr/nightly");
    expect(normaliseFolder("hr/../x")).toBeNull();
  });
});

describe("displayShare", () => {
  it("writes the share Windows-style", () => {
    expect(displayShare("//nas/backups", "hr-payroll")).toBe("\\\\nas\\backups\\hr-payroll");
    expect(displayShare("", "x")).toBe("");
  });
});

describe("parseBackupSettings", () => {
  it("fills defaults: USB on with HRBACKUP, network off", () => {
    const s = parseBackupSettings(null);
    expect(s.usb).toEqual({ enabled: true, label: "HRBACKUP" });
    expect(s.network.enabled).toBe(false);
    expect(s.network.folder).toBe(DEFAULT_NETWORK_FOLDER);
  });
  it("keeps saved values", () => {
    const s = parseBackupSettings({ usb: { enabled: false, label: "X" }, network: { enabled: true, share: "//nas/b", username: "u", passwordCipher: "v1:abc" } });
    expect(s.usb.enabled).toBe(false);
    expect(s.network).toMatchObject({ enabled: true, share: "//nas/b", username: "u", passwordCipher: "v1:abc" });
  });
});

describe("validateBackupForm", () => {
  const base: BackupFormInput = {
    usbEnabled: true,
    usbLabel: "HRBACKUP",
    networkEnabled: true,
    networkPath: "\\\\nas\\backups",
    networkFolder: "hr-payroll",
    username: "backup",
    domain: "",
    password: "secret",
    hasSavedPassword: false,
  };
  it("passes a complete form", () => {
    expect(validateBackupForm(base)).toEqual({});
  });
  it("needs a password the first time, not after it is saved", () => {
    expect(validateBackupForm({ ...base, password: "" })).toHaveProperty("password");
    expect(validateBackupForm({ ...base, password: "", hasSavedPassword: true })).toEqual({});
  });
  it("checks the share, user name and label", () => {
    const errors = validateBackupForm({ ...base, networkPath: "backups", username: "a b", usbLabel: "bad label!" });
    expect(Object.keys(errors).sort()).toEqual(["networkPath", "usbLabel", "username"]);
  });
  it("ignores network fields when the share is off", () => {
    expect(validateBackupForm({ ...base, networkEnabled: false, networkPath: "", username: "", password: "" })).toEqual({});
  });
});
