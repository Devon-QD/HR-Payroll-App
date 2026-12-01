"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Megaphone, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { fetchAnnouncementsToAcknowledge } from "@/src/modules/communication/announcements/actions/manage-announcements";

type Pending = { id: string; title: string; acknowledgeBy: string | null };

const HIDDEN_KEY = "announcement-banner-hidden";

/**
 * In-app banner while the person has announcements to acknowledge. Hidden on
 * the announcement pages themselves; "Later" hides it for this browser
 * session only (it comes back until they acknowledge).
 */
export function AnnouncementBanner() {
  const pathname = usePathname();
  const [pending, setPending] = useState<Pending[]>([]);
  const [hidden, setHidden] = useState<string | null>(null);

  useEffect(() => {
    if (pathname.startsWith("/login") || pathname.startsWith("/account")) return;
    let cancelled = false;
    fetchAnnouncementsToAcknowledge()
      .then((list) => {
        if (cancelled) return;
        let stored: string | null = null;
        try {
          stored = window.sessionStorage.getItem(HIDDEN_KEY);
        } catch {
          // storage unavailable: always show
        }
        setHidden(stored);
        setPending(list);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [pathname]);

  const signature = pending.map((p) => p.id).join(",");
  if (pending.length === 0 || pathname.startsWith("/announcements") || hidden === signature) return null;
  const first = pending[0]!;

  return (
    <div
      role="region"
      aria-label="Announcements to acknowledge"
      className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-info/25 bg-info-bg px-4 py-2.5 text-sm text-foreground md:px-6 lg:px-8"
      data-testid="announcement-banner"
    >
      <Megaphone className="size-4 shrink-0 text-info" aria-hidden />
      <p className="min-w-0 flex-1">
        <span className="font-medium">{first.title}</span>
        {pending.length > 1 ? ` and ${pending.length - 1} more` : ""} · please read and acknowledge
      </p>
      <Button nativeButton={false} size="sm" render={<Link href={pending.length > 1 ? "/announcements?view=feed" : `/announcements/${first.id}`} />}>
        Read now
      </Button>
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        aria-label="Hide until next time"
        title="Hide until next time"
        onClick={() => {
          setHidden(signature);
          try {
            window.sessionStorage.setItem(HIDDEN_KEY, signature);
          } catch {
            // ignore
          }
        }}
      >
        <X />
      </Button>
    </div>
  );
}
