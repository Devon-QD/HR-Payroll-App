/** Leave cover limits: reading the form. Client-safe. */

const MOST = 9999;

/** A whole number of people, or blank for "not set". */
export function readPeopleCount(raw: FormDataEntryValue | null, least = 0): { ok: true; value: number | null } | { ok: false } {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text) return { ok: true, value: null };
  if (!/^\d{1,4}$/.test(text)) return { ok: false };
  const value = Number(text);
  return value >= least && value <= MOST ? { ok: true, value } : { ok: false };
}

export type MinimumChange = { departmentId: string; from: number | null; to: number | null };

/** The departments whose number was changed on the form (`minimum:<id>` against `was:<id>`). */
export function readMinimumChanges(formData: FormData): { ok: true; changes: MinimumChange[] } | { ok: false; message: string } {
  const changes: MinimumChange[] = [];
  for (const [key, raw] of formData.entries()) {
    if (!key.startsWith("minimum:")) continue;
    const departmentId = key.slice("minimum:".length);
    const to = readPeopleCount(raw);
    const from = readPeopleCount(formData.get(`was:${departmentId}`));
    if (!to.ok || !from.ok) return { ok: false, message: "People needed at work must be whole numbers, or blank when there is no minimum." };
    if (to.value !== from.value) changes.push({ departmentId, from: from.value, to: to.value });
  }
  return { ok: true, changes };
}
