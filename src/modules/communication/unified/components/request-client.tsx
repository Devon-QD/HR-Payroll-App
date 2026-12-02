"use client";

import { useRouter } from "next/navigation";
import { createContext, type ReactNode, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { PanelRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Drawer } from "@/src/components/app/overlays/drawer";
import { useLiveItem, useMessagesLive } from "@/src/modules/communication/unified/components/live";

/**
 * The open request follows the page's live poller: when its marker changes
 * (a reply, a note for the desk, a status or assignment change), the server
 * re-renders it — the server decides again what this viewer may see.
 */
export function RequestLive() {
  const router = useRouter();
  const { refreshList } = useMessagesLive();
  useLiveItem(() => {
    router.refresh();
    void refreshList();
  });
  return null;
}

/** Keeps the thread scrolled to the newest entry unless the reader scrolled up. */
export function ThreadScroller({ count, children }: { count: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  useEffect(() => {
    const el = ref.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [count]);
  return (
    <div
      ref={ref}
      className="min-h-[16rem] flex-1 overflow-y-auto px-4 py-4 sm:px-6"
      onScroll={(e) => {
        const el = e.currentTarget;
        stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
      }}
      aria-live="polite"
      data-testid="request-messages"
    >
      {children}
    </div>
  );
}

// ── Details panel: beside the chat when wide, a drawer otherwise ─────────

const WIDE_QUERY = "(min-width: 1400px)";

function subscribeWide(callback: () => void) {
  const mq = window.matchMedia(WIDE_QUERY);
  mq.addEventListener("change", callback);
  return () => mq.removeEventListener("change", callback);
}

function useWide(): boolean {
  return useSyncExternalStore(
    subscribeWide,
    () => window.matchMedia(WIDE_QUERY).matches,
    () => true,
  );
}

type DetailsState = { wide: boolean; open: boolean; setOpen: (open: boolean) => void };
const DetailsContext = createContext<DetailsState>({ wide: true, open: false, setOpen: () => {} });

export function DetailsProvider({ children }: { children: ReactNode }) {
  const wide = useWide();
  const [open, setOpen] = useState(false);
  return <DetailsContext.Provider value={{ wide, open, setOpen }}>{children}</DetailsContext.Provider>;
}

/** Header button; only on narrower screens, where the panel is a drawer. */
export function DetailsToggle() {
  const { wide, setOpen } = useContext(DetailsContext);
  if (wide) return null;
  return (
    <Button variant="outline" size="sm" onClick={() => setOpen(true)} data-testid="request-details-toggle">
      <PanelRight />
      Details
    </Button>
  );
}

export function DetailsPanel({ children }: { children: ReactNode }) {
  const { wide, open, setOpen } = useContext(DetailsContext);
  if (wide) {
    return (
      <aside
        aria-label="Request details"
        className="hidden w-[18.5rem] shrink-0 overflow-y-auto border-l border-border bg-card min-[1400px]:block"
        data-testid="request-details"
      >
        {children}
      </aside>
    );
  }
  return (
    <Drawer open={open} onOpenChange={setOpen} title="Request details">
      <div data-testid="request-details">{children}</div>
    </Drawer>
  );
}
