/**
 * A category's code from its name, for categories added by hand: "Copiers
 * and scanners" → COPIERS_AND_SCANNERS. Codes are 2–40 capital letters,
 * digits or underscores, starting with a letter (SETUP_CODE_PATTERN).
 */
export function codeFromName(name: string): string {
  const base = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 36)
    .replace(/_+$/, "");
  if (!base) return "CATEGORY";
  const lettered = /^[A-Z]/.test(base) ? base : `C_${base}`;
  return lettered.length >= 2 ? lettered : `${lettered}_CATEGORY`;
}

/** The code, or the code with _2, _3 … when it is taken. */
export function uniqueCode(code: string, taken: Set<string>): string {
  if (!taken.has(code)) return code;
  for (let n = 2; ; n += 1) {
    const next = `${code.slice(0, 36)}_${n}`;
    if (!taken.has(next)) return next;
  }
}
