/**
 * Which primary band tabs fit on one row; the rest go into "More".
 * Pure so it can be unit tested; RecordBandTabs feeds it measured widths.
 *
 * - `widths`: rendered width of each primary tab, in order.
 * - `moreWidth`: width of the "More" trigger (with the label it will show).
 * - `hasFixedMore`: there are secondary tabs that always live in "More", so
 *   the trigger is needed even when every primary tab fits.
 * - `activeIndex`: the current primary tab (or -1); it always stays visible.
 *
 * Returns the indexes of primary tabs shown inline, in their original order.
 */
export function fitBandTabs(input: {
  widths: number[];
  moreWidth: number;
  available: number;
  gap: number;
  activeIndex: number;
  hasFixedMore: boolean;
}): number[] {
  const { widths, moreWidth, available, gap, activeIndex, hasFixedMore } = input;
  const all = widths.map((_, index) => index);
  const rowWidth = (indexes: number[], withMore: boolean) =>
    indexes.reduce((sum, index) => sum + widths[index], 0) +
    (withMore ? moreWidth : 0) +
    gap * Math.max(0, indexes.length + (withMore ? 1 : 0) - 1);

  if (!hasFixedMore && rowWidth(all, false) <= available) return all;

  // Keep the active tab, then fill with the others in order.
  const shown = new Set<number>();
  if (activeIndex >= 0 && activeIndex < widths.length) shown.add(activeIndex);
  for (const index of all) {
    if (shown.has(index)) continue;
    const next = [...shown, index].sort((a, b) => a - b);
    if (rowWidth(next, true) <= available) shown.add(index);
    else break;
  }
  return [...shown].sort((a, b) => a - b);
}
