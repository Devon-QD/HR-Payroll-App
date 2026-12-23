import { createDecipheriv, createHash } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  IDENTITY_CIPHER_PREFIX,
  decryptIdentity,
  decryptIdentityKeysDeep,
  encryptIdentity,
  encryptIdentityKeysDeep,
  isEncryptedIdentity,
  tryDecryptIdentity,
} from "./identity-crypto";

describe("identity-crypto", () => {
  const previousBank = process.env.BANK_ACCOUNT_ENCRYPTION_KEY;

  beforeEach(() => {
    process.env.BANK_ACCOUNT_ENCRYPTION_KEY = "test-bank-key-at-least-16";
  });

  afterEach(() => {
    if (previousBank === undefined) delete process.env.BANK_ACCOUNT_ENCRYPTION_KEY;
    else process.env.BANK_ACCOUNT_ENCRYPTION_KEY = previousBank;
  });

  it("round-trips a number with a fresh IV each time", () => {
    const a = encryptIdentity("00125849");
    const b = encryptIdentity("00125849");
    expect(a.startsWith(IDENTITY_CIPHER_PREFIX)).toBe(true);
    expect(a).not.toBe(b);
    expect(a).not.toContain("00125849");
    expect(decryptIdentity(a)).toBe("00125849");
    expect(decryptIdentity(b)).toBe("00125849");
  });

  it("leaves blank, null, masked and already-encrypted values alone", () => {
    expect(encryptIdentity(null)).toBeNull();
    expect(encryptIdentity(undefined)).toBeUndefined();
    expect(encryptIdentity("  ")).toBe("  ");
    expect(encryptIdentity("••••5849")).toBe("••••5849");
    const once = encryptIdentity("1000026-2");
    expect(encryptIdentity(once)).toBe(once);
  });

  it("passes legacy plain text through on read", () => {
    expect(decryptIdentity("19850503005")).toBe("19850503005");
    expect(decryptIdentity(null)).toBeNull();
  });

  it("returns a value it can't open exactly as stored, never null", () => {
    const stored = encryptIdentity("00125849");
    process.env.BANK_ACCOUNT_ENCRYPTION_KEY = "a-different-bank-key-16";
    expect(tryDecryptIdentity(stored)).toBeNull();
    expect(decryptIdentity(stored)).toBe(stored);
    // Re-saving it writes the same ciphertext back.
    expect(encryptIdentity(stored)).toBe(stored);
  });

  it("uses a key separate from the bank key", () => {
    // The bank key (sha256 of the raw material) can't open id1 values.
    const stored = encryptIdentity("00125849");
    const payload = Buffer.from(stored.slice(IDENTITY_CIPHER_PREFIX.length), "base64url");
    const bankKey = createHash("sha256").update("test-bank-key-at-least-16").digest();
    const decipher = createDecipheriv("aes-256-gcm", bankKey, payload.subarray(0, 12));
    decipher.setAuthTag(payload.subarray(12, 28));
    expect(() => Buffer.concat([decipher.update(payload.subarray(28)), decipher.final()])).toThrow();
    expect(isEncryptedIdentity(stored)).toBe(true);
    expect(isEncryptedIdentity("v1:abc")).toBe(false);
  });

  describe("deep walk", () => {
    it("encrypts identity keys in columns, nested writes, set and JSON", () => {
      const when = new Date("2026-01-01");
      const data = {
        firstName: "Ann",
        nisNumber: "00125849",
        birNumber: { set: "1000026-2" },
        idNumber: null,
        hiredOn: when,
        payslips: { create: [{ nisNumber: "00125849", snapshot: { employee: { birNumber: "1000026-2" } } }] },
      };
      const out = encryptIdentityKeysDeep(data);
      expect(out).not.toBe(data);
      expect(data.nisNumber).toBe("00125849"); // input not mutated
      expect(isEncryptedIdentity(out.nisNumber)).toBe(true);
      expect(isEncryptedIdentity(out.birNumber.set)).toBe(true);
      expect(out.idNumber).toBeNull();
      expect(out.hiredOn).toBe(when);
      expect(out.firstName).toBe("Ann");
      const slip = out.payslips.create[0];
      expect(isEncryptedIdentity(slip.nisNumber)).toBe(true);
      expect(isEncryptedIdentity(slip.snapshot.employee.birNumber)).toBe(true);

      const back = decryptIdentityKeysDeep(out);
      expect(back.nisNumber).toBe("00125849");
      expect(back.birNumber.set).toBe("1000026-2");
      expect(back.payslips.create[0].snapshot.employee.birNumber).toBe("1000026-2");
    });

    it("encrypts a change request's from and to", () => {
      const changes = { nisNumber: { from: "00125849", to: "00999999" }, firstName: { from: "A", to: "B" } };
      const out = encryptIdentityKeysDeep(changes);
      expect(isEncryptedIdentity(out.nisNumber.from)).toBe(true);
      expect(isEncryptedIdentity(out.nisNumber.to)).toBe(true);
      expect(out.firstName).toBe(changes.firstName);
      expect(decryptIdentityKeysDeep(out)).toEqual(changes);
    });

    it("returns the same object when nothing changes", () => {
      const rows = [{ id: "a", name: "x", nested: { list: [1, 2] } }];
      expect(encryptIdentityKeysDeep(rows)).toBe(rows);
      expect(decryptIdentityKeysDeep(rows)).toBe(rows);
    });

    it("does not enter class instances", () => {
      class Money {
        nisNumber = "should-stay";
      }
      const value = { amount: new Money() };
      expect(encryptIdentityKeysDeep(value).amount.nisNumber).toBe("should-stay");
    });

    it("leaves other keys holding the same text alone", () => {
      const out = encryptIdentityKeysDeep({ employeeNumber: "00125849", note: "00125849" });
      expect(out).toEqual({ employeeNumber: "00125849", note: "00125849" });
    });
  });
});
