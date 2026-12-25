/** "Gross is 3.1% higher than November 2026.", from the last two regular runs. */
export function grossChangeNote(recent: readonly { label: string; gross: number }[]): string | null {
  const now = recent.at(-1);
  const before = recent.at(-2);
  if (!now || !before || !(before.gross > 0)) return null;
  const change = Math.round(((now.gross - before.gross) / before.gross) * 1000) / 10;
  if (change === 0) return `Gross is about the same as ${before.label}.`;
  return `Gross is ${Math.abs(change).toFixed(1)}% ${change > 0 ? "higher" : "lower"} than ${before.label}.`;
}
