import type { ReactNode } from "react";
import Link from "next/link";
import { Info, type LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import { PhotoViewerTrigger } from "@/src/components/app/photo-viewer";
import { profilePhotoSizedSrc } from "@/src/modules/hr/lib/profile-photo-shared";

import { RecordSummaryRail } from "./record-summary-rail";
import "./record.css";

/*
 * Record page round 4 ("clean record"): every fact once, plain label/value
 * text, calm cards. These are the read-view building blocks; real form
 * inputs keep their input styling.
 */

/** Link or button-like action shown on the right of a CalmCard title row. */
export type CalmCardAction = {
  label: string;
  href: string;
};

/**
 * Calm section card: 1px border, 12px radius, no shadow, 15px title with a
 * 16px muted icon and an optional action link on the right.
 */
export function CalmCard({
  icon: Icon,
  title,
  action,
  meta,
  children,
  className,
  id,
  headingLevel = 2,
  "data-testid": testId,
}: {
  icon?: LucideIcon;
  title: ReactNode;
  /** Text link on the right of the title row. */
  action?: CalmCardAction;
  /** Free-form right side of the title row (badges, buttons, notes). */
  meta?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
  headingLevel?: 2 | 3;
  /** Kept from hand-built cards that tests find by id. */
  "data-testid"?: string;
}) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <section
      id={id}
      className={cn("nx-calm-card", className)}
      data-slot="calm-card"
      data-testid={testId}
    >
      <div className="nx-calm-card-head">
        {Icon ? <Icon aria-hidden className="nx-calm-card-icon" /> : null}
        <Heading className="nx-calm-card-title">{title}</Heading>
        {meta || action ? (
          <div className="nx-calm-card-meta">
            {meta}
            {action ? (
              <Link href={action.href} className="nx-calm-card-action">
                {action.label}
              </Link>
            ) : null}
          </div>
        ) : null}
      </div>
      {children}
    </section>
  );
}

/**
 * Read-only details as a description list: plain label above plain value.
 * 3 columns on wide screens (4–5 when the card is very wide), 2 on tablets
 * and phones (1 below 360px).
 */
export function DetailList({
  columns = 3,
  children,
  className,
}: {
  columns?: 1 | 2 | 3;
  children: ReactNode;
  className?: string;
}) {
  // The wrapper is a size container so a 3-column list can grow to 4–5
  // columns when its card is very wide (≥1920px screens), whatever the
  // card's position in the layout.
  return (
    <div className="nx-dl-wrap">
      <dl className={cn("nx-dl", className)} data-columns={columns}>
        {children}
      </dl>
    </div>
  );
}

export function isEmptyDetail(value: ReactNode): boolean {
  return (
    value === null ||
    value === undefined ||
    value === false ||
    (typeof value === "string" && value.trim() === "")
  );
}

/** One label/value pair in a DetailList. Empty values show a muted dash. */
export function DetailItem({
  label,
  value,
  hint,
  span,
  empty = "—",
  className,
  valueClassName,
}: {
  label: ReactNode;
  value: ReactNode;
  hint?: ReactNode;
  span?: 2 | "full";
  empty?: string;
  className?: string;
  valueClassName?: string;
}) {
  const isEmpty = isEmptyDetail(value);
  return (
    <div className={cn("nx-dl-item", className)} data-span={span}>
      <dt>{label}</dt>
      <dd
        className={valueClassName}
        data-empty={isEmpty ? "true" : undefined}
      >
        {isEmpty ? empty : value}
      </dd>
      {hint ? <dd className="nx-dl-hint">{hint}</dd> : null}
    </div>
  );
}

/**
 * One line replacing every "Not provided" box:
 * "3 details missing · work email, preferred name, emergency contact · Add".
 * Renders nothing when nothing is missing.
 */
export function MissingDetails({
  items,
  action,
  note,
}: {
  items: string[];
  action?: CalmCardAction | null;
  /** Shown instead of an action when the viewer cannot add details. */
  note?: ReactNode;
}) {
  if (items.length === 0) return null;
  const count = items.length;
  return (
    <div className="nx-missing" role="note" data-slot="missing-details">
      <Info aria-hidden />
      <p>
        <b>
          {count} detail{count === 1 ? "" : "s"} missing
        </b>
        {" · "}
        {items.join(", ")}
        {!action && note ? <span className="nx-missing-note"> · {note}</span> : null}
      </p>
      {action ? (
        <Link href={action.href} className="nx-missing-action">
          {action.label}
        </Link>
      ) : null}
    </div>
  );
}

/** "Not added yet. Add emergency contact" — a calm one-line empty state. */
export function EmptyLine({
  children = "Not added yet.",
  action,
}: {
  children?: ReactNode;
  action?: CalmCardAction | null;
}) {
  return (
    <p className="nx-empty-line">
      {children}
      {action ? <Link href={action.href}>{action.label}</Link> : null}
    </p>
  );
}

/**
 * Quick facts rail. A sticky column on wide screens; a collapsible
 * "Quick facts" card on phones and tablets.
 */
export function QuickFacts({
  children,
  label = "Quick facts",
}: {
  children: ReactNode;
  label?: string;
}) {
  return (
    <RecordSummaryRail label={label}>
      <div className="nx-qf">{children}</div>
    </RecordSummaryRail>
  );
}

export function QuickFactsGroup({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div
      className="nx-qf-group"
      role="group"
      aria-label={title}
      // The phone card's summary already says "Quick facts".
      data-echo={title === "Quick facts" ? "true" : undefined}
    >
      <h2 className="nx-qf-heading">{title}</h2>
      {children}
    </div>
  );
}

/** Muted label on the left, value on the right. */
export function QuickFact({
  label,
  value,
}: {
  label: ReactNode;
  value: ReactNode;
}) {
  return (
    <div className="nx-qf-row">
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}

/** Person line (manager, employee, custodian): small avatar, name, title. */
export function QuickFactPerson({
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
  const avatar = (
    <span className="nx-qf-avatar" aria-hidden>
      {photoSrc ? (
        // eslint-disable-next-line @next/next/no-img-element -- private, auth-checked image route
        <img
          src={profilePhotoSizedSrc(photoSrc, 64)}
          alt=""
          width={30}
          height={30}
          loading="lazy"
        />
      ) : (
        initials
      )}
    </span>
  );
  const content = (
    <>
      {href ? (
        // Inside a link to the person's record: the whole line navigates
        // (a button can't sit inside a link); the record page enlarges it.
        avatar
      ) : (
        <PhotoViewerTrigger
          src={photoSrc}
          name={name}
          className="h-auto w-auto flex-none rounded-full"
        >
          {avatar}
        </PhotoViewerTrigger>
      )}
      <span className="min-w-0">
        <b>{name}</b>
        {subtitle ? <small>{subtitle}</small> : null}
      </span>
    </>
  );
  return href ? (
    <Link href={href} className="nx-qf-person">
      {content}
    </Link>
  ) : (
    <div className="nx-qf-person">{content}</div>
  );
}

/** Slim meter under a quick fact (vacation used, etc.). */
export function QuickFactMeter({
  percent,
  label,
}: {
  percent: number;
  label: string;
}) {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));
  return (
    <div className="nx-qf-meter" role="img" aria-label={label}>
      <i style={{ width: `${clamped}%` }} />
    </div>
  );
}

function utcDay(iso: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) return null;
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

export type SpanBarModel = {
  /** Percent of the bar covered by probation (0 when none). */
  probationPercent: number;
  /** Today's position, or null when it is off the bar / open-ended. */
  todayPercent: number | null;
};

/** Pure geometry for SpanBar (tested). */
export function spanBarModel(input: {
  start: string;
  end: string | null;
  probationEnd?: string | null;
  today?: Date;
}): SpanBarModel | null {
  const start = utcDay(input.start);
  const end = input.end ? utcDay(input.end) : null;
  if (start === null || end === null || end <= start) return null;
  const now = input.today ?? new Date();
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const length = end - start;
  const pct = (value: number) =>
    Math.max(0, Math.min(100, ((value - start) / length) * 100));
  const probationEnd = input.probationEnd ? utcDay(input.probationEnd) : null;
  return {
    probationPercent: probationEnd !== null && probationEnd > start ? pct(probationEnd) : 0,
    todayPercent: today < start || today > end ? null : pct(today),
  };
}

/**
 * Slim term bar with a today marker: probation (warning tint) then the rest
 * of the term (primary tint). Renders nothing for open-ended terms.
 */
export function SpanBar({
  start,
  end,
  probationEnd,
  startLabel,
  endLabel,
  today,
}: {
  start: string;
  end: string | null;
  probationEnd?: string | null;
  startLabel: string;
  endLabel: string;
  today?: Date;
}) {
  const model = spanBarModel({ start, end, probationEnd, today });
  if (!model) return null;
  const { probationPercent, todayPercent } = model;
  return (
    <div className="nx-span" data-slot="span-bar">
      <div
        className="nx-span-track"
        role="img"
        aria-label={`${startLabel}; ${endLabel}${
          todayPercent !== null ? `; today is ${Math.round(todayPercent)}% through` : ""
        }`}
      >
        {probationPercent > 0 ? (
          <i data-part="probation" style={{ left: 0, width: `${probationPercent}%` }} />
        ) : null}
        <i
          data-part="term"
          style={{ left: `${probationPercent}%`, width: `${100 - probationPercent}%` }}
        />
        {todayPercent !== null ? (
          <span className="nx-span-now" style={{ left: `${todayPercent}%` }} />
        ) : null}
      </div>
      <div className="nx-span-labels" aria-hidden>
        <span>{startLabel}</span>
        {todayPercent !== null ? <span>Today</span> : null}
        <span>{endLabel}</span>
      </div>
    </div>
  );
}

/** Small muted footnote under a record body ("Pay is on the Pay tab"). */
export function RecordFootnote({ children }: { children: ReactNode }) {
  return <p className="nx-record-footnote">{children}</p>;
}
