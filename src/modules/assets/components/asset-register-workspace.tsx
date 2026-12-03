"use client";

import type { ReactNode } from "react";

import { useAssetWorkspaceMode } from "@/src/modules/assets/components/asset-workspace-mode-toggle";

/**
 * Advanced mode adds the operational side column.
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
    return (
      <div className="flex min-w-0 flex-col-reverse gap-4 xl:grid xl:grid-cols-[minmax(0,1fr)_22rem] xl:items-start">
        <div className="min-w-0">{main}</div>
        <div className="min-w-0">{preview}</div>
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
