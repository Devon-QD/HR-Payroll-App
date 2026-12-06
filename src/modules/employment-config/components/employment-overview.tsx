/**
 * The configured overview renderer. No client state: the record page and
 * the configuration preview both render through these components, so the
 * preview is the production rendering.
 */
import { Fragment, type ReactNode } from "react";
import {
  Award,
  BadgeCheck,
  Briefcase,
  CalendarClock,
  ClipboardList,
  Coins,
  FileSignature,
  Gift,
  Landmark,
  ListPlus,
  ScrollText,
  TrendingUp,
  UserCog,
  Wallet,
  type LucideIcon,
} from "lucide-react";

import { CalmCard, QuickFact, QuickFacts, QuickFactsGroup } from "@/src/components/record/detail";
import { formatDisplayDate } from "@/src/lib/format";
import type { Milestone } from "@/src/modules/employment-config/lib/milestones";
import { milestoneTone } from "@/src/modules/employment-config/lib/milestones";
import {
  type ResolvedCell,
  type ResolvedFactGroup,
  type ResolvedRow,
  type ResolvedSection,
  rowColumns,
} from "@/src/modules/employment-config/lib/resolve-display";

import "@/src/components/record/record.css";
import "./employment-rows.css";

const SECTION_ICONS: Record<string, LucideIcon> = {
  employment: Briefcase,
  appointment: BadgeCheck,
  contract: ScrollText,
  acting: UserCog,
  remuneration: Wallet,
  salary_progression: TrendingUp,
  allowances: Coins,
  benefits: Award,
  leave: CalendarClock,
  gratuity: Gift,
  admin_refs: Landmark,
  approvals: FileSignature,
  milestones: ClipboardList,
  additional: ListPlus,
};

/** Renders a widget cell. Return null when the widget has nothing to show. */
export type WidgetRenderer = (field: string, context: { sectionLabel: string }) => ReactNode;

/**
 * Widgets that render their own card (with the section label as title).
 * A section holding only one of them is not wrapped in a second card.
 */
export const SELF_CARDED_WIDGETS: ReadonlySet<string> = new Set(["leave_entitlement"]);

function ValueCell({ cell, valueClassName }: { cell: ResolvedCell; valueClassName?: string }) {
  const classes = [cell.multiline ? "nx-row-value-multiline" : "", valueClassName ?? ""].filter(Boolean).join(" ");
  return (
    <div className="nx-dl-item" data-cell-span={cell.span === 1 ? undefined : cell.span} data-field={cell.field}>
      <dt>{cell.label}</dt>
      <dd className={classes || undefined} data-empty={cell.isEmpty ? "true" : undefined}>
        {cell.href ? (
          <a href={cell.href} className="underline underline-offset-2 hover:text-foreground">
            {cell.text}
          </a>
        ) : (
          cell.text
        )}
      </dd>
    </div>
  );
}

/** One configured row: value cells share a grid; widgets take the full width. */
function Row({
  row,
  renderWidget,
  sectionLabel,
  valueClassNames,
}: {
  row: ResolvedRow;
  renderWidget: WidgetRenderer;
  sectionLabel: string;
  valueClassNames?: Readonly<Record<string, string>>;
}) {
  const columns = rowColumns({ cells: row.cells.filter((cell) => cell.kind === "value") });
  const groups: Array<{ kind: "values"; cells: ResolvedCell[] } | { kind: "widget"; cell: ResolvedCell }> = [];
  for (const cell of row.cells) {
    if (cell.kind === "widget") {
      groups.push({ kind: "widget", cell });
      continue;
    }
    const last = groups.at(-1);
    if (last?.kind === "values") last.cells.push(cell);
    else groups.push({ kind: "values", cells: [cell] });
  }
  return (
    <>
      {groups.map((group, index) =>
        group.kind === "widget" ? (
          <div key={`${group.cell.field}-${index}`} className="nx-row-widget" data-field={group.cell.field}>
            {renderWidget(group.cell.field, { sectionLabel })}
          </div>
        ) : (
          <dl
            key={`values-${index}`}
            className="nx-row"
            style={{ "--cols": columns, "--cols-narrow": Math.min(columns, 2) } as React.CSSProperties}
          >
            {group.cells.map((cell) => (
              <ValueCell key={cell.field} cell={cell} valueClassName={valueClassNames?.[cell.field]} />
            ))}
          </dl>
        ),
      )}
    </>
  );
}

export function EmploymentRows({
  rows,
  renderWidget,
  sectionLabel,
  valueClassNames,
}: {
  rows: ResolvedRow[];
  renderWidget: WidgetRenderer;
  sectionLabel: string;
  valueClassNames?: Readonly<Record<string, string>>;
}) {
  return (
    <div className="nx-rows">
      {rows.map((row, index) => (
        <Row key={index} row={row} renderWidget={renderWidget} sectionLabel={sectionLabel} valueClassNames={valueClassNames} />
      ))}
    </div>
  );
}

/** Configured overview sections, each in the record page's calm card. */
export function EmploymentOverviewSections({
  sections,
  renderWidget,
  valueClassNames,
}: {
  sections: ResolvedSection[];
  renderWidget: WidgetRenderer;
  valueClassNames?: Readonly<Record<string, string>>;
}) {
  return (
    <>
      {sections.map((section) => {
        const only = section.rows.length === 1 && section.rows[0].cells.length === 1 ? section.rows[0].cells[0] : null;
        if (only && only.kind === "widget" && SELF_CARDED_WIDGETS.has(only.field)) {
          return <div key={section.key} data-section={section.key}>{renderWidget(only.field, { sectionLabel: section.label })}</div>;
        }
        const body = (
          <EmploymentRows
            rows={section.rows}
            renderWidget={renderWidget}
            sectionLabel={section.label}
            valueClassNames={valueClassNames}
          />
        );
        return (
          <CalmCard key={section.key} id={`section-${section.key}`} icon={SECTION_ICONS[section.key] ?? ListPlus} title={section.label}>
            {section.collapsed ? (
              <details className="nx-section-details">
                <summary>
                  <span className="nx-summary-closed">Show details</span>
                  <span className="nx-summary-open">Hide details</span>
                </summary>
                {body}
              </details>
            ) : (
              body
            )}
          </CalmCard>
        );
      })}
    </>
  );
}

/** Configured Quick Facts. `person` renders the employee card fact. */
export function EmploymentQuickFacts({
  groups,
  person,
  valueClassNames,
}: {
  groups: ResolvedFactGroup[];
  person: ReactNode;
  valueClassNames?: Readonly<Record<string, string>>;
}) {
  return (
    <QuickFacts>
      {groups.map((group) => (
        <QuickFactsGroup key={group.key} title={group.label}>
          {group.facts.map((fact) =>
            fact.field === "employee_card" ? (
              <Fragment key={fact.field}>{person}</Fragment>
            ) : (
              <QuickFact
                key={fact.field}
                label={fact.label}
                value={
                  valueClassNames?.[fact.field] ? (
                    <span className={valueClassNames[fact.field]}>{fact.text}</span>
                  ) : fact.isEmpty ? (
                    <span className="text-muted-foreground">{fact.text}</span>
                  ) : (
                    fact.text
                  )
                }
              />
            ),
          )}
        </QuickFactsGroup>
      ))}
    </QuickFacts>
  );
}

const TONE_CLASS: Record<ReturnType<typeof milestoneTone>, string> = {
  destructive: "text-destructive",
  warning: "text-warning-foreground",
  success: "text-foreground",
  neutral: "text-muted-foreground",
};

/** Milestone list (overview widget; the timeline for open-ended records). */
export function EmploymentMilestoneList({ milestones }: { milestones: readonly Milestone[] }) {
  if (milestones.length === 0) {
    return <p className="text-sm text-muted-foreground">No milestones are recorded.</p>;
  }
  return (
    <ul className="nx-milestone-list">
      {milestones.map((milestone) => (
        <li key={`${milestone.kind}-${milestone.date}`} className="nx-milestone-item">
          <span>
            <span className="font-medium text-heading">{milestone.label}</span>{" "}
            <span className="text-muted-foreground">· {formatDisplayDate(milestone.date)}</span>
          </span>
          <span className={TONE_CLASS[milestoneTone(milestone.state)]}>{milestone.detail}</span>
        </li>
      ))}
    </ul>
  );
}
