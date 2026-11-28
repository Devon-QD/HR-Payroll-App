/**
 * Infer a coarse leave-type category from code/name substrings.
 * Mirrors the heuristics historically used by employment-span leave banding
 * (`categorizeLeaveType` / `resolveLeaveBandColor`).
 */
export type InferredLeaveTypeCategory =
  | "VACATION"
  | "SICK"
  | "PERSONAL"
  | "OTHER";

export const LEAVE_TYPE_CATEGORY_OPTIONS: {
  value: InferredLeaveTypeCategory;
  label: string;
}[] = [
  { value: "VACATION", label: "Vacation" },
  { value: "SICK", label: "Sick" },
  { value: "PERSONAL", label: "Personal" },
  { value: "OTHER", label: "Other" },
];

export function inferLeaveTypeCategory(
  code: string,
  name: string,
): InferredLeaveTypeCategory {
  const haystack = `${code} ${name}`.toUpperCase();

  if (
    haystack.includes("VACATION") ||
    haystack.includes("ANNUAL") ||
    /\bAL\b/.test(haystack) ||
    haystack.includes("HOLIDAY")
  ) {
    return "VACATION";
  }
  if (
    haystack.includes("SICK") ||
    haystack.includes("MEDICAL") ||
    haystack.includes("ILLNESS")
  ) {
    return "SICK";
  }
  if (
    haystack.includes("PERSONAL") ||
    haystack.includes("COMPASSIONATE") ||
    haystack.includes("BEREAVEMENT") ||
    haystack.includes("FAMILY") ||
    haystack.includes("UNPAID") ||
    haystack.includes("SPECIAL")
  ) {
    return "PERSONAL";
  }
  return "OTHER";
}

export function isLeaveTypeCategory(
  value: string,
): value is InferredLeaveTypeCategory {
  return (
    value === "VACATION" ||
    value === "SICK" ||
    value === "PERSONAL" ||
    value === "OTHER"
  );
}
