/**
 * Prisma client extension: NIS, BIR and ID numbers are encrypted at rest.
 *
 * Every write on every model has its `data` (and an upsert's `create` /
 * `update`) walked, and each string under `nisNumber`, `birNumber` or
 * `idNumber` is encrypted, so the Employee and Payslip columns, nested
 * writes and JSON copies (payslip snapshots, change requests, audit values)
 * are all covered without each caller remembering to. Every result is
 * walked the same way and decrypted, so callers only ever see plain numbers.
 *
 * Filters are never rewritten: ciphertext uses a fresh IV, so an equality
 * filter on these fields can't match. Nothing filters, sorts or searches on
 * them today; a future lookup by number needs a separate keyed-hash column.
 *
 * Raw SQL ($queryRaw / $executeRaw) bypasses this. None reads or writes these
 * columns; keep it that way, or encrypt and decrypt explicitly.
 *
 * See src/modules/hr/lib/identity-crypto.ts for the format and key.
 */

import { Prisma } from "@/generated/prisma/client";
import {
  decryptIdentityKeysDeep,
  encryptIdentityKeysDeep,
} from "@/src/modules/hr/lib/identity-crypto";

const WRITE_OPERATIONS = new Set([
  "create",
  "createMany",
  "createManyAndReturn",
  "update",
  "updateMany",
  "updateManyAndReturn",
  "upsert",
]);

const WRITE_ARG_KEYS = ["data", "create", "update"] as const;

/** The write's args with every identity number in its data encrypted. */
export function encryptIdentityWriteArgs<A>(operation: string, args: A): A {
  if (!WRITE_OPERATIONS.has(operation) || !args || typeof args !== "object") return args;
  const current = args as Record<string, unknown>;
  let out: Record<string, unknown> | null = null;
  for (const key of WRITE_ARG_KEYS) {
    if (!(key in current)) continue;
    const next = encryptIdentityKeysDeep(current[key]);
    if (next !== current[key]) {
      out ??= { ...current };
      out[key] = next;
    }
  }
  return (out ?? args) as A;
}

export const identityEncryptionExtension = Prisma.defineExtension({
  name: "identity-encryption",
  query: {
    $allModels: {
      async $allOperations({ operation, args, query }) {
        const result = await query(encryptIdentityWriteArgs(operation, args));
        return decryptIdentityKeysDeep(result);
      },
    },
  },
});

export function withIdentityEncryption<C extends { $extends: (extension: typeof identityEncryptionExtension) => unknown }>(
  client: C,
): C {
  return client.$extends(identityEncryptionExtension) as C;
}
