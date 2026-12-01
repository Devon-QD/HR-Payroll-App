"use client";

import {
  createContext,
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

export function BreadcrumbLabelRegistryProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [registry, setRegistry] = useState<Registry>(() => new Map());

  const register = useCallback(
    (sourceId: string, labels: Record<string, string> | null) => {
      setRegistry((prev) => {
        const next = new Map(prev);
        if (!labels || Object.keys(labels).length === 0) {
          next.delete(sourceId);
        } else {
          next.set(sourceId, labels);
        }
        return next;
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
