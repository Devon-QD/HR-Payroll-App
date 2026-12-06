import { Prisma } from "@/generated/prisma/client";

/**
 * The message for a unique-identifier clash on an asset write. Serial numbers
 * and asset tags are compared in normalised form (case, spaces and dashes
 * ignored), so "PF-4X 7821" and "pf4x7821" are the same serial. Returns null
 * when the error is not such a clash.
 */
export function assetIdentifierConflictMessage(error: unknown, batch = false): string | null {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") return null;
  const target = JSON.stringify(error.meta ?? {});
  if (/assetTag/i.test(target)) {
    return batch
      ? "An asset tag in this batch is already on another asset. Check the register."
      : "That asset tag is already on another asset. Check the register, or correct the tag.";
  }
  return batch
    ? "A serial number in this batch is already registered (spaces, dashes and case are ignored). Check the register."
    : "That serial number is already registered (spaces, dashes and case are ignored). Check the register or clear the serial.";
}
