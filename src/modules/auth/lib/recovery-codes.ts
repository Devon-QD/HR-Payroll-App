/**
 * One-time recovery codes: 10 per issue, format `xxxxx-xxxxx` from an
 * unambiguous alphabet (~50 bits each). Stored only as keyed hashes.
 */

import { randomInt } from "node:crypto";

export const RECOVERY_CODE_COUNT = 10;

// No 0/O, 1/l/I to avoid transcription errors.
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
const GROUP_LENGTH = 5;

function randomGroup(): string {
  let output = "";
  for (let index = 0; index < GROUP_LENGTH; index += 1) {
    output += ALPHABET[randomInt(ALPHABET.length)];
  }
  return output;
}

export function generateRecoveryCodes(count = RECOVERY_CODE_COUNT): string[] {
  const codes = new Set<string>();

  while (codes.size < count) {
    codes.add(`${randomGroup()}-${randomGroup()}`);
  }

  return [...codes];
}

/** Lower-case, strip spaces and dashes so typing variations still match. */
export function normalizeRecoveryCode(input: string): string {
  return input.toLowerCase().replace(/[\s-]/g, "");
}

/** Recovery codes are 10 alphabet characters once normalised. */
export function looksLikeRecoveryCode(input: string): boolean {
  const normalized = normalizeRecoveryCode(input);
  return (
    normalized.length === GROUP_LENGTH * 2 &&
    [...normalized].every((character) => ALPHABET.includes(character))
  );
}
