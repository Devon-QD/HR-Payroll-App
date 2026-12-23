import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { isEncryptedIdentity } from "@/src/modules/hr/lib/identity-crypto";

import { encryptIdentityWriteArgs } from "./prisma-identity-encryption";

describe("encryptIdentityWriteArgs", () => {
  const previousBank = process.env.BANK_ACCOUNT_ENCRYPTION_KEY;
  beforeEach(() => {
    process.env.BANK_ACCOUNT_ENCRYPTION_KEY = "test-bank-key-at-least-16";
  });
  afterEach(() => {
    if (previousBank === undefined) delete process.env.BANK_ACCOUNT_ENCRYPTION_KEY;
    else process.env.BANK_ACCOUNT_ENCRYPTION_KEY = previousBank;
  });

  it("encrypts data on create, update and createMany", () => {
    for (const operation of ["create", "update", "updateMany"]) {
      const out = encryptIdentityWriteArgs(operation, { where: { id: "e1" }, data: { nisNumber: "00125849" } });
      expect(isEncryptedIdentity(out.data.nisNumber)).toBe(true);
    }
    const many = encryptIdentityWriteArgs("createMany", { data: [{ birNumber: "1" }, { birNumber: "2" }] });
    expect(many.data.every((row) => isEncryptedIdentity(row.birNumber))).toBe(true);
  });

  it("encrypts both halves of an upsert", () => {
    const out = encryptIdentityWriteArgs("upsert", {
      where: { id: "e1" },
      create: { idNumber: "19850503005" },
      update: { idNumber: { set: "19850503005" } },
    });
    expect(isEncryptedIdentity(out.create.idNumber)).toBe(true);
    expect(isEncryptedIdentity(out.update.idNumber.set)).toBe(true);
  });

  it("never rewrites a filter or a read", () => {
    const where = { nisNumber: "00125849" };
    expect(encryptIdentityWriteArgs("update", { where, data: {} }).where).toBe(where);
    const read = { where, select: { nisNumber: true } };
    expect(encryptIdentityWriteArgs("findMany", read)).toBe(read);
  });

  it("returns the args untouched when there is nothing to encrypt", () => {
    const args = { data: { firstName: "Ann" } };
    expect(encryptIdentityWriteArgs("create", args)).toBe(args);
  });
});
