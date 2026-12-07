"use client";

import type { ReactNode } from "react";

import { useAssetWorkspaceMode } from "@/src/modules/assets/components/asset-workspace-mode-toggle";

/**
 * Advanced mode adds the operational side column. An asset picked in the
 * list opens in a panel docked beside it.
 * Below the xl breakpoint it stacks under the register.
 * Standard mode is the register only.
 */
export function AssetRegisterWorkspace({
  main,
  aside,
  preview = null,
}: {
  main: ReactNode;
  aside: ReactNode;
  /** The asset picked in the list: shown beside it (above it on narrow screens). */
  preview?: ReactNode;
}) {
  const { mode } = useAssetWorkspaceMode();

  if (preview) {
    // Wide screens: the panel docks to the right and the list narrows to its
    // core columns beside it (nothing is covered). Narrower: it sits above.
    return (
      <div className="flex min-w-0 flex-col-reverse gap-4 xl:grid xl:grid-cols-[minmax(0,1fr)_23rem] xl:items-start xl:gap-5">
        <div className="min-w-0" data-testid="asset-register-main">
          {main}
        </div>
        <div
          className="min-w-0 xl:sticky xl:top-4 xl:max-h-[calc(100dvh-2rem)] xl:overflow-y-auto"
          data-testid="asset-preview-dock"
        >
          {preview}
        </div>
      </div>
    );
  }

  if (mode !== "advanced") {
    return <div className="min-w-0">{main}</div>;
  }

  return (
    <div className="flex min-w-0 flex-col gap-6 xl:grid xl:grid-cols-[minmax(0,1fr)_18.5rem] xl:items-start">
      <div className="min-w-0">{main}</div>
      <div className="min-w-0">{aside}</div>
    </div>
  );
}
