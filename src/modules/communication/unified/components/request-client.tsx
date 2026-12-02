"use client";

import { useRouter } from "next/navigation";
import { createContext, type ReactNode, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Archive, ArchiveRestore, PanelRight, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Drawer } from "@/src/components/app/overlays/drawer";
import { notifyMessagesChanged } from "@/src/modules/communication/messages/hooks/use-messages-badge";
import { useConfirm } from "@/src/components/app/overlays/confirm-dialog";
import { deleteRequestForMe, setMessagesArchived } from "@/src/modules/communication/unified/actions/unified-actions";
import { useLiveItem, useMessagesLive } from "@/src/modules/communication/unified/components/live";

/**
 * Archive (or unarchive) the open conversation or my own request, for me
 * only. Archived items wait under the Archived filter; anything new brings
 * them back.
 */
export function ArchiveItemButton({ type, id, size = "sm" }: { type: "direct" | "request"; id: string; size?: "sm" | "icon-sm" }) {
  const router = useRouter();
  const { refreshList, archived } = useMessagesLive();
  const [pending, setPending] = useState(false);
  const isArchived = archived.has(`${type === "direct" ? "d" : "r"}:${id}`);
  const label = isArchived ? "Unarchive" : "Archive";
  return (
    <Button
      type="button"
      variant={size === "icon-sm" ? "ghost" : "outline"}
      size={size}
      disabled={pending}
      aria-label={size === "icon-sm" ? label : undefined}
      title={label}
      data-testid={isArchived ? "item-unarchive" : "item-archive"}
      onClick={async () => {
        setPending(true);
        const selection = type === "direct" ? { direct: [id], requests: [] } : { direct: [], requests: [id] };
        const result = await setMessagesArchived(selection, !isArchived);
        setPending(false);
        if (result.status === "error" || result.done === 0) {
          toast.error(result.status === "error" ? result.message : "This could not be archived.");
          return;
        }
        toast.success(isArchived ? "Moved back to your list." : "Archived. Find it under Archived; anything new brings it back.");
        notifyMessagesChanged();
        await refreshList();
        if (!isArchived) router.replace("/messages");
        router.refresh();
      }}
    >
      {isArchived ? <ArchiveRestore /> : <Archive />}
      {size === "icon-sm" ? null : label}
    </Button>
  );
}

/**
 * Delete the open request from my side (requester or handler, confidential
 * included). The other side keeps their copy; an open request of mine is
 * withdrawn first so the desk knows. New activity brings it back.
 */
export function DeleteForMeButton({
  ticketId,
  number,
  asDesk,
  willWithdraw,
  otherName,
}: {
  ticketId: string;
  number: string;
  asDesk: boolean;
  /** Desk view: the requester's first name. */
  otherName: string;
  /** Requester, still open after the desk engaged: deleting withdraws it. */
  willWithdraw: boolean;
}) {
  const router = useRouter();
  const { refreshList } = useMessagesLive();
  const [confirm, dialog] = useConfirm();
  const [pending, setPending] = useState(false);
  const description = asDesk
    ? `It leaves your Messages list. ${otherName} keeps their copy, and while it is open it stays in the Desk queue. Anything new brings it back.`
    : willWithdraw
      ? "It leaves your Messages list and is withdrawn, so the desk knows it is no longer needed. The desk keeps its copy."
      : "It leaves your Messages list. The desk keeps its copy. Anything new brings it back.";
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={pending}
        data-testid="request-delete-for-me"
        onClick={async () => {
          const ok = await confirm({
            title: `Delete ${number} from your side?`,
            description,
            confirmLabel: willWithdraw ? "Withdraw and delete" : "Delete",
            tone: "destructive",
          });
          if (!ok) return;
          setPending(true);
          const result = await deleteRequestForMe(ticketId);
          setPending(false);
          if (result.status === "error") {
            toast.error(result.message);
            return;
          }
          toast.success(result.message);
          notifyMessagesChanged();
          await refreshList();
          router.replace("/messages");
          router.refresh();
        }}
      >
        <Trash2 />
        Delete
      </Button>
      {dialog}
    </>
  );
}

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
