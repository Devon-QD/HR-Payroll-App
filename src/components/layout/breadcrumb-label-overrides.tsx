"use client";

import {
  createContext,
  useContext,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

/**
 * Path → label overrides for AppHeader crumbs (e.g. pay-run id → run number).
 * AppShell owns the registry; entity layouts register via
 * `BreadcrumbLabelOverridesProvider`.
 */

type Labels = Record<string, string>;
type Register = (sourceId: string, labels: Labels | null) => void;

/**
 * The registry is a small store, not React state in the provider: layouts
 * and pages register labels from layout effects while the page below may
 * still be streaming in, and a context change reaching a Suspense boundary
 * that has not hydrated yet makes React drop the server HTML and render that
 * page again on the client. The contexts below never change; the header
 * subscribes to the store.
 */
type LabelStore = {
  register: Register;
  get: () => Readonly<Labels>;
  subscribe: (listener: () => void) => () => void;
};

const EMPTY_LABELS: Readonly<Labels> = Object.freeze({});

function sameLabels(a: Labels | undefined, b: Labels): boolean {
  if (!a) return false;
  const keys = Object.keys(b);
  return keys.length === Object.keys(a).length && keys.every((key) => a[key] === b[key]);
}

function createLabelStore(): LabelStore {
  const registry = new Map<string, Labels>();
  const listeners = new Set<() => void>();
  let merged: Readonly<Labels> = EMPTY_LABELS;
  return {
    register: (sourceId, labels) => {
      const empty = !labels || Object.keys(labels).length === 0;
      if (empty ? !registry.has(sourceId) : sameLabels(registry.get(sourceId), labels)) return;
      if (empty) registry.delete(sourceId);
      else registry.set(sourceId, labels);
      const out: Labels = {};
      for (const entry of registry.values()) Object.assign(out, entry);
      merged = out;
      for (const listener of listeners) listener();
    },
    get: () => merged,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

const BreadcrumbLabelStoreContext = createContext<LabelStore | null>(null);
const BreadcrumbLabelRegisterContext = createContext<Register | null>(null);

let sourceSeq = 0;

export function BreadcrumbLabelRegistryProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [store] = useState(createLabelStore);
  return (
    <BreadcrumbLabelRegisterContext.Provider value={store.register}>
      <BreadcrumbLabelStoreContext.Provider value={store}>
        {children}
      </BreadcrumbLabelStoreContext.Provider>
    </BreadcrumbLabelRegisterContext.Provider>
  );
}

/**
 * Registers path→label overrides while mounted (pay-run layout chrome, etc.).
 */
export function BreadcrumbLabelOverridesProvider({
  labels,
  children,
}: {
  labels: Record<string, string>;
  children: ReactNode;
}) {
  const register = useContext(BreadcrumbLabelRegisterContext);
  const [sourceId] = useState(() => `crumb-labels-${++sourceSeq}`);

  useLayoutEffect(() => {
    if (!register) return;
    register(sourceId, labels);
    return () => register(sourceId, null);
  }, [labels, register, sourceId]);

  return <>{children}</>;
}

/**
 * Names a record in the header breadcrumb (replaces the generic "Asset",
 * "Position", … label for its `[id]` segment). Render it from the page that
 * already loaded — and access-checked — the record, so nothing extra is
 * queried and no name reaches someone who can't open the record.
 *
 *   <BreadcrumbRecordName href={`/assets/${asset.id}`} name={asset.name} />
 */
export function BreadcrumbRecordName({
  href,
  name,
}: {
  href: string;
  name: string | null | undefined;
}) {
  const register = useContext(BreadcrumbLabelRegisterContext);
  const [sourceId] = useState(() => `crumb-record-${++sourceSeq}`);
  const label = name?.trim();

  useLayoutEffect(() => {
    if (!register) return;
    register(sourceId, label ? { [href]: label } : null);
    return () => register(sourceId, null);
  }, [href, label, register, sourceId]);

  return null;
}

export function useBreadcrumbLabelOverrides(): Readonly<
  Record<string, string>
> {
  const store = useContext(BreadcrumbLabelStoreContext);
  return useSyncExternalStore(
    store ? store.subscribe : NO_SUBSCRIBE,
    store ? store.get : NO_LABELS,
    NO_LABELS,
  );
}

const NO_SUBSCRIBE = () => () => {};
const NO_LABELS = () => EMPTY_LABELS;
