import type { ReactNode } from "react";
import Link from "next/link";
import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

import "./record.css";

/**
 * Record page v2 frame: band on top, then a 240px sticky summary rail beside
 * the main column (a collapsible "Summary" card on phones and tablets).
 */
export function RecordShell({
  band,
  rail,
  hasPhoto = false,
  children,
  className,
}: {
  band: ReactNode;
  rail?: ReactNode;
  hasPhoto?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn("nx-record", className)}
      data-slot="record-shell"
      data-has-photo={hasPhoto ? "true" : "false"}
      data-has-rail={rail ? "true" : "false"}
    >
      {band}
      <div className="nx-record-body">
        {rail}
        <div className="nx-record-main" data-slot="record-main">
          {children}
        </div>
      </div>
    </div>
  );
}

export { RecordSummaryRail } from "./record-summary-rail";

export function RailGroup({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="nx-rail-group" role="group" aria-label={title}>
      <h2 className="nx-rail-heading">{title}</h2>
      {children}
    </div>
  );
}

export function RailLine({
  icon: Icon,
  children,
  note,
}: {
  icon: LucideIcon;
  children: ReactNode;
  /** Muted second line. */
  note?: ReactNode;
}) {
  return (
    <div className="nx-rail-line">
      <Icon aria-hidden />
      <div className="nx-rail-line-text">
        {children}
        {note ? <small>{note}</small> : null}
      </div>
    </div>
  );
}

/** Label on the left, figure on the right (totals, balances). */
export function RailStat({
  label,
  value,
}: {
  label: ReactNode;
  value: ReactNode;
}) {
  return (
    <div className="nx-rail-stat">
      <span>{label}</span>
      <b>{value}</b>
    </div>
  );
}

export function RailMeter({
  percent,
  label,
}: {
  percent: number;
  label: string;
}) {
  const clamped = Math.max(0, Math.min(100, percent));
  return (
    <div
      className="nx-rail-meter"
      role="img"
      aria-label={label}
    >
      <i style={{ width: `${clamped}%` }} />
    </div>
  );
}

/** Icon in a rounded tint tile, beside section and card headings. */
export function IconTile({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <span className="nx-icon-tile" aria-hidden>
      <Icon />
    </span>
  );
}

/** Section heading for the main column: icon tile, 22px title, actions. */
export function RecordSectionHead({
  icon,
  title,
  actions,
}: {
  icon: LucideIcon;
  title: string;
  actions?: ReactNode;
}) {
  return (
    <div className="nx-section-head">
      <IconTile icon={icon} />
      <h2>{title}</h2>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

/** White card with an icon tile and an 18px heading. */
export function SectionCard({
  icon,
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
        {icon ? <IconTile icon={icon} /> : null}
        <Heading className="nx-section-card-title">{title}</Heading>
        {meta ? <div className="nx-section-card-meta">{meta}</div> : null}
      </div>
      {children}
    </section>
  );
}

/** Read-view field grid: 4 columns on wide screens, 3 on tablets, 2 on phones. */
export function FieldGrid({
  columns = 4,
  children,
  className,
}: {
  columns?: 2 | 3 | 4;
  children: ReactNode;
  className?: string;
}) {
  return (
    <dl className={cn("nx-field-grid", className)} data-columns={columns}>
      {children}
    </dl>
  );
}

/**
 * One read-only field: label above a soft value box. Empty values render
 * the `empty` text in muted colour.
 */
export function Field({
  label,
  value,
  span,
  hint,
  empty = "Not provided",
  className,
  valueClassName,
}: {
  label: string;
  value: ReactNode;
  span?: 2 | "full";
  hint?: ReactNode;
  empty?: string;
  className?: string;
  valueClassName?: string;
}) {
  const isEmpty =
    value === null ||
    value === undefined ||
    value === false ||
    (typeof value === "string" && value.trim() === "");
  return (
    <div className={cn("nx-field", className)} data-span={span}>
      <dt className="nx-field-label">{label}</dt>
      <dd
        className={cn("nx-field-value", valueClassName)}
        data-empty={isEmpty ? "true" : undefined}
      >
        {isEmpty ? empty : value}
      </dd>
      {hint ? <dd className="nx-field-hint">{hint}</dd> : null}
    </div>
  );
}

/**
 * Rounded record photo that hangs below the band (208px on desktop, centred
 * 96px on phones). Falls back to initials on the theme tint.
 */
export function RecordPhoto({
  src,
  initials,
  alt,
  editor,
}: {
  src: string | null;
  initials: string;
  alt: string;
  /** Edit button (ProfilePhotoEditor) for people allowed to change it. */
  editor?: ReactNode;
}) {
  return (
    <div className="nx-record-photo" data-slot="record-photo">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- private, auth-checked image route
        <img src={src} alt={alt} width={208} height={208} decoding="async" />
      ) : (
        <span className="nx-record-photo-initials" role="img" aria-label={alt}>
          {initials}
        </span>
      )}
      {editor}
    </div>
  );
}

/** Person card in the rail (manager, employee, custodian). */
export function RailPerson({
  name,
  subtitle,
  initials,
  photoSrc,
  href,
}: {
  name: string;
  subtitle?: string | null;
  initials: string;
  photoSrc?: string | null;
  href?: string | null;
}) {
  const content = (
    <>
      <span className="nx-rail-person-avatar" aria-hidden>
        {photoSrc ? (
          // eslint-disable-next-line @next/next/no-img-element -- private, auth-checked image route
          <img src={photoSrc} alt="" width={36} height={36} />
        ) : (
          initials
        )}
      </span>
      <span className="min-w-0">
        <b className="block truncate text-[0.8125rem] font-semibold text-heading">
          {name}
        </b>
        {subtitle ? (
          <small className="block truncate text-xs text-muted-foreground">
            {subtitle}
          </small>
        ) : null}
      </span>
    </>
  );
  return href ? (
    <Link href={href} className="nx-rail-person">
      {content}
    </Link>
  ) : (
    <div className="nx-rail-person">{content}</div>
  );
}
