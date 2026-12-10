import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import { PhotoViewerTrigger } from "@/src/components/app/photo-viewer";
import { profilePhotoSizedSrc } from "@/src/modules/hr/lib/profile-photo-shared";
import type { AppArea } from "@/src/lib/theme/area-colours";

import "./record.css";
import { RecordBodyTransition } from "@/src/components/layout/page-transition";

/**
 * Record page frame: band on top, then a 232px sticky quick facts rail beside
 * the main column (a collapsible "Quick facts" card on phones and tablets).
 * Read views use CalmCard / DetailList from `./detail` (round 4).
 */
export function RecordShell({
  band,
  rail,
  hasPhoto = false,
  area,
  children,
  className,
}: {
  band: ReactNode;
  rail?: ReactNode;
  hasPhoto?: boolean;
  /**
   * Area colour for this record when it differs from the route's area
   * (e.g. a Board member's record is Payroll, though it lives under People).
   */
  area?: AppArea;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn("nx-record", className)}
      data-slot="record-shell"
      data-area={area}
      data-has-photo={hasPhoto ? "true" : "false"}
      data-has-rail={rail ? "true" : "false"}
    >
      {band}
      <div className="nx-record-body">
        {rail}
        {/* Only the body animates on a tab change; the band stays still. */}
        <RecordBodyTransition className="nx-record-main" slot="record-main">
          {children}
        </RecordBodyTransition>
      </div>
    </div>
  );
}

export { RecordSummaryRail } from "./record-summary-rail";

/** Section heading for non-overview tabs: small muted icon, 18px title. */
export function RecordSectionHead({
  icon: Icon,
  title,
  actions,
}: {
  icon: LucideIcon;
  title: string;
  actions?: ReactNode;
}) {
  return (
    <div className="nx-section-head">
      <Icon aria-hidden />
      <h2>{title}</h2>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

/**
 * @deprecated Use CalmCard from `./detail`. Kept as the same calm card
 * (1px border, no shadow, 15px title, small muted icon) for older callers.
 */
export function SectionCard({
  icon: Icon,
  title,
  meta,
  children,
  className,
  id,
  headingLevel = 3,
}: {
  icon?: LucideIcon;
  title: ReactNode;
  /** Right side of the heading row: "Last updated …", buttons, badges. */
  meta?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
  headingLevel?: 2 | 3;
}) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <section
      id={id}
      className={cn("nx-section-card", className)}
      data-slot="section-card"
    >
      <div className="nx-section-card-head">
        {Icon ? <Icon aria-hidden /> : null}
        <Heading className="nx-section-card-title">{title}</Heading>
        {meta ? <div className="nx-section-card-meta">{meta}</div> : null}
      </div>
      {children}
    </section>
  );
}

/**
 * Rounded record photo that hangs below the band (136px on desktop, centred
 * 96px on phones). Falls back to initials on the theme tint.
 */
export function RecordPhoto({
  src,
  initials,
  alt,
  name,
  subtitle,
  editor,
}: {
  src: string | null;
  initials: string;
  alt: string;
  /** Person's name for the enlarged-photo viewer (opens on click). */
  name?: string;
  /** Job title under the name in the viewer. */
  subtitle?: string | null;
  /** Edit button (ProfilePhotoEditor) for people allowed to change it. */
  editor?: ReactNode;
}) {
  return (
    <div className="nx-record-photo" data-slot="record-photo">
      {src ? (
        <PhotoViewerTrigger src={src} name={name ?? alt} subtitle={subtitle}>
          {/* eslint-disable-next-line @next/next/no-img-element -- private, auth-checked image route */}
          <img
            src={profilePhotoSizedSrc(src, 512)}
            alt={alt}
            width={136}
            height={136}
            decoding="async"
          />
        </PhotoViewerTrigger>
      ) : (
        <span className="nx-record-photo-initials" role="img" aria-label={alt}>
          {initials}
        </span>
      )}
      {editor}
    </div>
  );
}
