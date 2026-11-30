import {
  createHash,
  randomBytes,
  scrypt,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";

const HASH_PREFIX = "scrypt";
const KEY_LENGTH = 64;

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, KEY_LENGTH).toString("hex");
  return `${HASH_PREFIX}$${salt}$${derived}`;
}

export function verifyPassword(
  password: string,
  passwordHash: string | null | undefined,
): boolean {
  if (!passwordHash) {
    return false;
  }

  const [prefix, salt, expected] = passwordHash.split("$");

  if (prefix !== HASH_PREFIX || !salt || !expected) {
    return false;
  }

  const derived = scryptSync(password, salt, KEY_LENGTH);
  const expectedBuffer = Buffer.from(expected, "hex");

  if (derived.length !== expectedBuffer.length) {
    return false;
  }

  return timingSafeEqual(derived, expectedBuffer);
}

function scryptAsync(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, KEY_LENGTH, (error, derived) => {
      if (error) {
        reject(error);
      } else {
        resolve(derived);
      }
    });
  });
}

/**
 * Same check as `verifyPassword`, but scrypt runs on the libuv thread pool so
 * a burst of sign-ins does not block every other request in the process.
 */
export async function verifyPasswordAsync(
  password: string,
  passwordHash: string | null | undefined,
): Promise<boolean> {
  if (!passwordHash) {
    return false;
  }

  const [prefix, salt, expected] = passwordHash.split("$");

  if (prefix !== HASH_PREFIX || !salt || !expected) {
    return false;
  }

  const derived = await scryptAsync(password, salt);
  const expectedBuffer = Buffer.from(expected, "hex");

  if (derived.length !== expectedBuffer.length) {
    return false;
  }

  return timingSafeEqual(derived, expectedBuffer);
}

/** Non-blocking `hashPassword` (scrypt on the libuv pool). */
export async function hashPasswordAsync(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const derived = await scryptAsync(password, salt);
  return `${HASH_PREFIX}$${salt}$${derived.toString("hex")}`;
}

// Fixed hash used to spend the same scrypt time on unknown emails, so
// response timing does not reveal which accounts exist.
const DUMMY_PASSWORD_HASH = `${HASH_PREFIX}$${"0".repeat(32)}$${"0".repeat(KEY_LENGTH * 2)}`;

export async function burnPasswordCheckTime(password: string): Promise<void> {
  await verifyPasswordAsync(password, DUMMY_PASSWORD_HASH);
}

export const MIN_PASSWORD_LENGTH = 10;

/** Basic strength rules shared by change / reset / invite / admin-reset flows. */
export function validateNewPassword(
  password: string,
  context: { email?: string | null } = {},
): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  }

  if (password.length > 200) {
    return "Password is too long.";
  }

  const classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((re) =>
    re.test(password),
  ).length;

  if (classes < 3) {
    return "Use at least three of: lowercase, uppercase, numbers, symbols.";
  }

  const local = context.email?.split("@")[0]?.toLowerCase();
  if (local && local.length >= 3 && password.toLowerCase().includes(local)) {
    return "Password must not contain your email name.";
  }

  return null;
}

export function fingerprintSecret(secret: string): string {
  return createHash("sha256").update(secret).digest("hex").slice(0, 12);
}
