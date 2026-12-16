"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { PreviewCard } from "@base-ui/react/preview-card";

import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { UI_ELEVATION } from "@/src/config/ui-elevation";
import { PhotoOrInitials } from "@/src/components/app/photo-or-initials";
import { profilePhotoSizedSrc } from "@/src/modules/hr/lib/profile-photo-shared";
import { loadPersonPreview } from "@/src/core/dashboard/person-preview-data";

import "./person-preview.css";
import type { PersonPreview as PersonPreviewData } from "@/src/core/dashboard/person-preview-model";

/** One look-up per person per page view; a refresh of Home starts again. */
const seen = new Map<string, Promise<PersonPreviewData | null>>();

function lookUp(employeeId: string) {
  let found = seen.get(employeeId);
  if (!found) {
    found = loadPersonPreview(employeeId).catch(() => null);
    seen.set(employeeId, found);
  }
  return found;
}

const shortDay = new Intl.DateTimeFormat("en-TT", { day: "numeric", month: "short", timeZone: "UTC" });

function awayText(away: PersonPreviewData["away"], today: string): string {
  if (!away) return "In today";
  if (away.until === null) return "Away today";
  if (away.until === today) return "Away, back tomorrow";
  return `Away until ${shortDay.format(new Date(`${away.until}T12:00:00Z`))}`;
}

/**
 * Rest on someone's photo or name on Home to see who they are: job,
 * department, who they report to and whether they are in today. It only
 * opens on hover; the item itself still opens as before when clicked.
 * People the viewer may not see get no card at all.
 */
export function PersonPreview({
  employeeId,
  children,
  className,
}: {
  employeeId: string;
  children: React.ReactNode;
  className?: string;
}) {
  const [data, setData] = useState<PersonPreviewData | null | undefined>(undefined);
  const [open, setOpen] = useState(false);

  return (
    <PreviewCard.Root
      open={open && data !== null}
      onOpenChange={(next) => {
        setOpen(next);
        if (next && data === undefined) lookUp(employeeId).then(setData);
      }}
    >
      <PreviewCard.Trigger
        delay={450}
        closeDelay={150}
        render={<span className={cn("nx-person-preview-trigger", className)} data-testid="person-preview-trigger" />}
      >
        {children}
      </PreviewCard.Trigger>
      <PreviewCard.Portal>
        <PreviewCard.Positioner className="isolate z-50 outline-none" side="bottom" align="start" sideOffset={8}>
          <PreviewCard.Popup
            data-testid="person-preview"
            className={cn(
              "w-72 max-w-[calc(100vw-1rem)] origin-(--transform-origin) bg-popover p-4 text-sm text-popover-foreground outline-none",
              "duration-menu ease-motion data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
              UI_ELEVATION.raised,
            )}
          >
            {data ? <PreviewBody data={data} /> : <PreviewSkeleton />}
          </PreviewCard.Popup>
        </PreviewCard.Positioner>
      </PreviewCard.Portal>
    </PreviewCard.Root>
  );
}

function PreviewBody({ data }: { data: PersonPreviewData }) {
  const initials = data.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <span className="nx-person-avatar" data-size="medium" aria-hidden>
          {data.photoUrl ? (
            <PhotoOrInitials key={data.photoUrl} src={profilePhotoSizedSrc(data.photoUrl, 64)} initials={initials} size={48} />
          ) : (
            <span>{initials}</span>
          )}
        </span>
        <div className="min-w-0">
          <p className="truncate font-semibold text-heading">{data.name}</p>
          {data.jobTitle ? <p className="truncate text-xs text-muted-foreground">{data.jobTitle}</p> : null}
        </div>
      </div>
      <dl className="nx-person-preview-facts">
        {data.departmentName ? (
          <div>
            <dt>Department</dt>
            <dd>{data.departmentName}</dd>
          </div>
        ) : null}
        {data.managerName ? (
          <div>
            <dt>Reports to</dt>
            <dd>{data.managerName}</dd>
          </div>
        ) : null}
        {data.awayKnown ? (
          <div>
            <dt>Today</dt>
            <dd data-testid="person-preview-today" data-away={data.away ? "true" : "false"}>
              <span className="nx-person-preview-dot" data-away={data.away ? "true" : "false"} aria-hidden />
              {awayText(data.away, data.today)}
            </dd>
          </div>
        ) : null}
      </dl>
      {data.profileHref ? (
        <Link href={data.profileHref} className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
          Open their profile
          <ArrowUpRight className="size-3.5" aria-hidden />
        </Link>
      ) : null}
    </div>
  );
}

function PreviewSkeleton() {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading">
      <div className="flex items-center gap-3">
        <Skeleton className="size-12 rounded-full" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-3 w-1/2" />
        </div>
      </div>
      <Skeleton className="h-3 w-full" />
      <Skeleton className="h-3 w-2/3" />
    </div>
  );
}
