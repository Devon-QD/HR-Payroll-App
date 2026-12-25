/** Going through To do one after another. Pure. */

/** The order it opened in, with anything that arrived since at the end. */
export function todoOrder(first: readonly string[], now: readonly string[]): string[] {
  return [...first, ...now.filter((key) => !first.includes(key))];
}

/**
 * What opens after `current`: the next one down that is still listed and not
 * yet dealt with, then any passed on the way there. Null when none is left.
 */
export function nextTodo(order: readonly string[], current: string, listed: readonly string[], dealtWith: readonly string[]): string | null {
  const at = order.indexOf(current);
  const open = (key: string) => key !== current && listed.includes(key) && !dealtWith.includes(key);
  return order.slice(at + 1).find(open) ?? order.slice(0, Math.max(at, 0)).find(open) ?? null;
}
