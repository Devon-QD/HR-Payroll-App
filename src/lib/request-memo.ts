import { AsyncLocalStorage } from "node:async_hooks";
import { cache } from "react";

/**
 * Per-request memory for API routes and server actions.
 *
 * React's `cache()` only dedupes while a page renders: in Route Handlers and
 * Server Actions it does nothing (Next docs, Authentication guide), so a
 * helper like the signed-in user ran again on every call inside one request
 * (the sidebar counts route rebuilt the user and permissions ~18 times).
 *
 * - `requestCache(fn)` behaves like `cache(fn)` while rendering, and inside
 *   `withRequestMemo` it remembers each result for the rest of that call.
 * - `withRequestMemo(work)` opens that memory around one route or action.
 *   Opt-in on purpose: an action that changes roles and then checks
 *   permissions again must not see a remembered answer.
 *
 * Arguments are keyed by JSON, so use it only for helpers whose arguments
 * are plain values (ids, flags).
 */
const memoStore = new AsyncLocalStorage<Map<unknown, Map<string, Promise<unknown>>>>();

export function withRequestMemo<T>(work: () => Promise<T>): Promise<T> {
  return memoStore.run(new Map(), work);
}

export function requestCache<Args extends unknown[], Result>(
  fn: (...args: Args) => Promise<Result>,
): (...args: Args) => Promise<Result> {
  const rendered = cache(fn);
  return (...args: Args): Promise<Result> => {
    const memo = memoStore.getStore();
    if (!memo) return rendered(...args);
    let byArgs = memo.get(fn);
    if (!byArgs) {
      byArgs = new Map();
      memo.set(fn, byArgs);
    }
    const key = JSON.stringify(args);
    const known = byArgs.get(key);
    if (known) return known as Promise<Result>;
    const result = fn(...args);
    byArgs.set(key, result);
    return result;
  };
}
