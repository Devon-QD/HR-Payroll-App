import { isUniqueConstraintError } from "@/src/lib/db-concurrency";
import type { InventoryFormState } from "@/src/modules/inventory/lib/form-types";
import { InventoryRefusal } from "@/src/modules/inventory/services/stock-engine";

export type { InventoryFormState };

/** A problem with what was typed, shown beside the field. */
export class FormError extends Error {
  constructor(
    message: string,
    readonly field?: string,
  ) {
    super(message);
    this.name = "FormError";
  }
}

export function text(formData: FormData, name: string, max = 200): string | null {
  const value = formData.get(name);
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > max) throw new FormError(`Keep it under ${max} characters.`, name);
  return trimmed;
}

export function required(formData: FormData, name: string, label: string, max = 200): string {
  const value = text(formData, name, max);
  if (!value) throw new FormError(`Enter ${label}.`, name);
  return value;
}

export function checked(formData: FormData, name: string): boolean {
  const v = formData.get(name);
  return v === "on" || v === "true" || v === "1";
}

/** A non-negative number (blank = null), at most 3 decimals. */
export function quantity(formData: FormData, name: string, { allowZero = true } = {}): number | null {
  const raw = text(formData, name, 30);
  if (raw === null) return null;
  const value = Number(raw.replace(/,/g, ""));
  if (!Number.isFinite(value) || value < 0 || (!allowZero && value === 0)) throw new FormError("Enter a number of zero or more.", name);
  if (Math.round(value * 1000) !== value * 1000) throw new FormError("Use at most three decimal places.", name);
  if (value > 99_999_999_999) throw new FormError("That number is too large.", name);
  return value;
}

export function wholeNumber(formData: FormData, name: string, max = 3650): number | null {
  const raw = text(formData, name, 10);
  if (raw === null) return null;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0 || value > max) throw new FormError(`Enter a whole number from 0 to ${max}.`, name);
  return value;
}

export function fail(error: unknown, fallback: string): InventoryFormState {
  if (error instanceof FormError) {
    return { status: "error", message: error.message, fieldErrors: error.field ? { [error.field]: error.message } : undefined };
  }
  if (error instanceof InventoryRefusal) return { status: "error", message: error.message };
  if (isUniqueConstraintError(error)) return { status: "error", message: "That name, code or barcode is already in use." };
  console.error(`[inventory] ${fallback}`, error);
  return { status: "error", message: fallback };
}
