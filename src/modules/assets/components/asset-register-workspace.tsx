import type { ReactNode } from "react";

/**
 * The register, with the asset picked in the list docked beside it.
 * Below the xl breakpoint the panel sits above the list instead.
 */
export function AssetRegisterWorkspace({
  main,
  preview = null,
}: {
  main: ReactNode;
  /** The asset picked in the list: shown beside it (above it on narrow screens). */
  preview?: ReactNode;
}) {
  if (!preview) return <div className="min-w-0">{main}</div>;

  // Wide screens: the panel docks to the right and the list narrows to its
  // core columns beside it (nothing is covered). Narrower: it sits above.
  return (
    <div className="flex min-w-0 flex-col-reverse gap-4 xl:grid xl:grid-cols-[minmax(0,1fr)_22rem] xl:items-start xl:gap-5 2xl:grid-cols-[minmax(0,1fr)_24rem]">
      <div className="min-w-0" data-testid="asset-register-main">
        {main}
      </div>
      <div className="min-w-0 xl:sticky xl:top-4" data-testid="asset-preview-dock">
        {preview}
      </div>
    </div>
  );
}
