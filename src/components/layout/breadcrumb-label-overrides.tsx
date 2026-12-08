"use client";

import {
  createContext,
  startTransition,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

/**
 * Path → label overrides for AppHeader crumbs (e.g. pay-run id → run number).
 * AppShell owns the registry; entity layouts register via
 * `BreadcrumbLabelOverridesProvider`.
 */

type Registry = Map<string, Record<string, string>>;

const BreadcrumbLabelOverridesContext = createContext<
  Readonly<Record<string, string>>
>({});

const BreadcrumbLabelRegisterContext = createContext<
  | ((
      sourceId: string,
      labels: Record<string, string> | null,
    ) => void)
  | null
>(null);

let sourceSeq = 0;

function sameLabels(a: Record<string, string> | undefined, b: Record<string, string>): boolean {
  if (!a) return false;
  const keys = Object.keys(b);
  return keys.length === Object.keys(a).length && keys.every((key) => a[key] === b[key]);
}

export function BreadcrumbLabelRegistryProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [registry, setRegistry] = useState<Registry>(() => new Map());

  const register = useCallback(
    (sourceId: string, labels: Record<string, string> | null) => {
      // A transition: layouts register from layout effects while the page
      // below may still be streaming in. An urgent context change reaching a
      // Suspense boundary that has not hydrated yet makes React drop the
      // server HTML and render that page again on the client.
      startTransition(() => {
        setRegistry((prev) => {
          const empty = !labels || Object.keys(labels).length === 0;
          if (empty ? !prev.has(sourceId) : sameLabels(prev.get(sourceId), labels)) return prev;
          const next = new Map(prev);
          if (empty) {
            next.delete(sourceId);
          } else {
            next.set(sourceId, labels);
          }
          return next;
        });
      });
    },
    [],
  );

  const merged = useMemo(() => {
    const out: Record<string, string> = {};
    for (const labels of registry.values()) {
      Object.assign(out, labels);
    }
    return out;
  }, [registry]);

  return (
    <BreadcrumbLabelRegisterContext.Provider value={register}>
      <BreadcrumbLabelOverridesContext.Provider value={merged}>
        {children}
      </BreadcrumbLabelOverridesContext.Provider>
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
  return useContext(BreadcrumbLabelOverridesContext);
}
