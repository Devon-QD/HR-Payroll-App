import { identifierKey } from "@/src/modules/assets/lib/asset-certainty";

/**
 * Serial numbers for a batch, as typed, pasted from a spreadsheet column or
 * scanned (a scanner ends each one with Enter). One per line; a tab, comma
 * or semicolon also separates them. Client-safe.
 */
export function parseSerialLines(raw: string | null | undefined): string[] {
  return (raw ?? "")
    .split(/[\r\n\t,;]+/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line.length > 0);
}

export type SerialLineProblem = {
  serial: string;
  /** "repeat": the same serial twice in this batch (spaces, dashes and case ignored); "blank": "N/A" and the like. */
  kind: "repeat" | "blank";
  message: string;
};

/**
 * What is wrong inside the batch itself, before the register is asked:
 * a serial entered twice (also across the two lists) or a placeholder.
 */
export function batchSerialProblems(primary: string[], accessory: string[] = []): SerialLineProblem[] {
  const problems: SerialLineProblem[] = [];
  const seen = new Map<string, string>();
  for (const serials of [primary, accessory]) {
    for (const serial of serials) {
      const key = identifierKey(serial);
      if (!key) {
        problems.push({ serial, kind: "blank", message: `"${serial}" is not a serial number. Leave a machine out until you have its serial.` });
        continue;
      }
      const earlier = seen.get(key);
      if (earlier !== undefined) {
        problems.push({
          serial,
          kind: "repeat",
          message: earlier === serial ? `${serial} is entered twice.` : `${serial} is the same serial as ${earlier}.`,
        });
      } else {
        seen.set(key, serial);
      }
    }
  }
  return problems;
}
