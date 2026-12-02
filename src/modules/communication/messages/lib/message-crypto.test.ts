import { afterEach, describe, expect, it, vi } from "vitest";

import {
  availableMasterKeys,
  ciphertextKeyVersion,
  currentMasterKey,
  decryptWithDataKey,
  encryptWithDataKey,
  generateDataKey,
  isMessagesKeyConfigured,
  unwrapDataKey,
  wrapDataKey,
} from "@/src/modules/communication/messages/lib/message-crypto";
// The rotation script runs in the container without tsx: same derivation.
import { deriveMasterKey, unwrap, wrap } from "@/scripts/messages/rewrap-message-keys.mjs";

const KEY_A = "a".repeat(40);
const KEY_B = "b".repeat(40);

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("message crypto: master key handling", () => {
  it("fails closed in production without MESSAGES_ENCRYPTION_KEY", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("MESSAGES_ENCRYPTION_KEY", "");
    vi.stubEnv("AUTH_SECRET", "x".repeat(48));
    expect(isMessagesKeyConfigured()).toBe(false);
    expect(() => currentMasterKey()).toThrow(/MESSAGES_ENCRYPTION_KEY/);
    expect(() => wrapDataKey(generateDataKey(), { conversationId: "c", keyVersion: 1 })).toThrow(/MESSAGES_ENCRYPTION_KEY/);
  });

  it("rejects a short key in production (no AUTH_SECRET fallback there)", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("MESSAGES_ENCRYPTION_KEY", "too-short");
    vi.stubEnv("AUTH_SECRET", "x".repeat(48));
    expect(isMessagesKeyConfigured()).toBe(false);
  });

  it("uses the dedicated key in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("MESSAGES_ENCRYPTION_KEY", KEY_A);
    expect(isMessagesKeyConfigured()).toBe(true);
    expect(currentMasterKey().id).toBe(deriveMasterKey(KEY_A).id);
  });

  it("derives a development key from AUTH_SECRET outside production, different from the real key", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("MESSAGES_ENCRYPTION_KEY", "");
    vi.stubEnv("AUTH_SECRET", "s".repeat(48));
    expect(isMessagesKeyConfigured()).toBe(true);
    expect(currentMasterKey().id).not.toBe(deriveMasterKey("s".repeat(48)).id);
  });

  it("lists the previous key during a rotation", () => {
    vi.stubEnv("MESSAGES_ENCRYPTION_KEY", KEY_B);
    vi.stubEnv("MESSAGES_ENCRYPTION_KEY_PREVIOUS", KEY_A);
    expect(availableMasterKeys().map((k) => k.id)).toEqual([deriveMasterKey(KEY_B).id, deriveMasterKey(KEY_A).id]);
  });
});

describe("message crypto: envelope encryption", () => {
  it("round-trips a body; the stored form is ciphertext, not the text", () => {
    vi.stubEnv("MESSAGES_ENCRYPTION_KEY", KEY_A);
    const dataKey = generateDataKey();
    const context = { kind: "message" as const, conversationId: "conv-1", messageId: "msg-1" };
    const text = "Salary review: Riley's bank form is in the pack — PIN 4821";
    const stored = encryptWithDataKey(text, dataKey, 1, context);
    expect(stored.startsWith("dm1:1:")).toBe(true);
    expect(stored).not.toContain("Salary");
    expect(stored).not.toContain("4821");
    expect(Buffer.from(stored.slice(6), "base64").toString("utf8")).not.toContain("Salary");
    expect(ciphertextKeyVersion(stored)).toBe(1);
    expect(decryptWithDataKey(stored, dataKey, context)).toBe(text);
  });

  it("uses a fresh IV: the same text never encrypts the same way twice", () => {
    const dataKey = generateDataKey();
    const context = { kind: "message" as const, conversationId: "c", messageId: "m" };
    expect(encryptWithDataKey("hi", dataKey, 1, context)).not.toBe(encryptWithDataKey("hi", dataKey, 1, context));
  });

  it("binds a body to its conversation and message (a moved row does not decrypt)", () => {
    const dataKey = generateDataKey();
    const stored = encryptWithDataKey("secret", dataKey, 1, { kind: "message", conversationId: "c1", messageId: "m1" });
    expect(() => decryptWithDataKey(stored, dataKey, { kind: "message", conversationId: "c1", messageId: "m2" })).toThrow();
    expect(() => decryptWithDataKey(stored, dataKey, { kind: "message", conversationId: "c2", messageId: "m1" })).toThrow();
    expect(() => decryptWithDataKey(stored, dataKey, { kind: "title", conversationId: "c1" })).toThrow();
  });

  it("another conversation's data key cannot read it", () => {
    const stored = encryptWithDataKey("secret", generateDataKey(), 1, { kind: "title", conversationId: "c1" });
    expect(() => decryptWithDataKey(stored, generateDataKey(), { kind: "title", conversationId: "c1" })).toThrow();
  });

  it("wraps the data key under the master key, bound to the conversation", () => {
    vi.stubEnv("MESSAGES_ENCRYPTION_KEY", KEY_A);
    const dataKey = generateDataKey();
    const row = { ...wrapDataKey(dataKey, { conversationId: "c1", keyVersion: 1 }), keyVersion: 1 };
    expect(row.wrappedKey.startsWith("wk1:")).toBe(true);
    expect(row.wrappedKey).not.toContain(dataKey.toString("base64"));
    expect(unwrapDataKey([row], "c1", 1).equals(dataKey)).toBe(true);
    expect(() => unwrapDataKey([row], "c2", 1)).toThrow();
  });

  it("a different master key cannot unwrap it", () => {
    vi.stubEnv("MESSAGES_ENCRYPTION_KEY", KEY_A);
    const row = { ...wrapDataKey(generateDataKey(), { conversationId: "c1", keyVersion: 1 }), keyVersion: 1 };
    vi.stubEnv("MESSAGES_ENCRYPTION_KEY", KEY_B);
    expect(() => unwrapDataKey([row], "c1", 1)).toThrow(/No configured master key/);
  });
});

describe("master key rotation (scripts/messages/rewrap-message-keys.mjs)", () => {
  it("the script's re-wrapped row opens with the new key; message rows are untouched", () => {
    vi.stubEnv("MESSAGES_ENCRYPTION_KEY", KEY_A);
    const dataKey = generateDataKey();
    const body = encryptWithDataKey("before rotation", dataKey, 1, { kind: "message", conversationId: "c1", messageId: "m1" });
    const oldRow = { ...wrapDataKey(dataKey, { conversationId: "c1", keyVersion: 1 }), keyVersion: 1 };

    // What the script does: unwrap with the previous key, add a row for the new one.
    const previous = deriveMasterKey(KEY_A);
    const next = deriveMasterKey(KEY_B);
    expect(previous.id).toBe(oldRow.masterKeyId);
    const recovered: Buffer = unwrap(oldRow.wrappedKey, previous.kek, "c1", 1);
    const newRow = { masterKeyId: next.id, wrappedKey: wrap(recovered, next.kek, "c1", 1), keyVersion: 1 };

    // During the rotation both keys are configured; afterwards only the new one.
    vi.stubEnv("MESSAGES_ENCRYPTION_KEY", KEY_B);
    vi.stubEnv("MESSAGES_ENCRYPTION_KEY_PREVIOUS", KEY_A);
    expect(unwrapDataKey([oldRow], "c1", 1).equals(dataKey)).toBe(true);
    vi.stubEnv("MESSAGES_ENCRYPTION_KEY_PREVIOUS", "");
    const key = unwrapDataKey([oldRow, newRow], "c1", 1);
    expect(decryptWithDataKey(body, key, { kind: "message", conversationId: "c1", messageId: "m1" })).toBe("before rotation");
  });
});
