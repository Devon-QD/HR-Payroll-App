/** Days carried in the address from an absence notice. Anything unusual is ignored; the form checks the rest. */
export function leaveFormDates(params: { from?: string; to?: string }): { from: string; to: string } | null {
  const day = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : "");
  const from = day(params.from);
  return from ? { from, to: day(params.to) } : null;
}
