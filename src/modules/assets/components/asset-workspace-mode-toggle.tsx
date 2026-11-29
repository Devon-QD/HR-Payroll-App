"use client";

import { useEffect, useState } from "react";

import { cn } from "@/lib/utils";
import { UI_MOTION } from "@/src/config/ui-typography";
import {
  parseAssetWorkspaceMode,
  ASSET_WORKSPACE_MODE_STORAGE_KEY,
  type AssetWorkspaceMode,
} from "@/src/modules/assets/lib/asset-workspace-mode";

const MODE_EVENT = "turhc-assets-workspace-mode";

function readStoredMode(): AssetWorkspaceMode {
  try {
    return parseAssetWorkspaceMode(
      window.localStorage.getItem(ASSET_WORKSPACE_MODE_STORAGE_KEY),
    );
  } catch {
    return "standard";
  }
}

function writeStoredMode(mode: AssetWorkspaceMode) {
  try {
    window.localStorage.setItem(ASSET_WORKSPACE_MODE_STORAGE_KEY, mode);
  } catch {
    // Private mode or blocked storage — the in-memory choice still applies.
  }
  window.dispatchEvent(new Event(MODE_EVENT));
}

/**
 * Standard until hydration, then the stored choice. Does not read or write
 * the URL, so search, filters, and the open asset stay put.
 */
export function useAssetWorkspaceMode(): {
  mode: AssetWorkspaceMode;
  setMode: (mode: AssetWorkspaceMode) => void;
} {
  const [mode, setModeState] = useState<AssetWorkspaceMode>("standard");

  useEffect(() => {
    setModeState(readStoredMode());

    function sync() {
      setModeState(readStoredMode());
    }

    window.addEventListener(MODE_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(MODE_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  function setMode(next: AssetWorkspaceMode) {
    setModeState(next);
    writeStoredMode(next);
  }

  return { mode, setMode };
}

export function AssetWorkspaceModeToggle({
  className,
}: {
  className?: string;
}) {
  const { mode, setMode } = useAssetWorkspaceMode();

  return (
    <div
      role="group"
      aria-label="Asset workspace detail"
      className={cn("flex items-center gap-1", className)}
    >
      {(
        [
          ["standard", "Standard"],
          ["advanced", "Advanced"],
        ] as const
      ).map(([value, label]) => {
        const active = mode === value;
        return (
          <button
            key={value}
            type="button"
            aria-pressed={active}
            onClick={() => setMode(value)}
            className={cn(
              "rounded-md px-2.5 py-1.5 text-sm font-medium",
              UI_MOTION.control,
              active ? UI_MOTION.tabActive : UI_MOTION.tabIdle,
            )}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}
