import Link from "next/link";
import type { ReactNode } from "react";
import { CheckCircle2, ChevronRight, CircleDashed } from "lucide-react";

import { cn } from "@/lib/utils";
import { Term } from "@/src/components/ui/term";
import type { TaxYearChecklist } from "@/src/modules/payroll/lib/tax-year-checklist";

import { StartTaxYearProfilesButton } from "./start-tax-year-profiles-button";

function Item({
  done,
  title,
  detail,
  action,
}: {
  done: boolean;
  title: string;
  detail: string;
  action?: ReactNode;
}) {
  const Icon = done ? CheckCircle2 : CircleDashed;
  return (
    <li className="flex items-start gap-3 py-3">
      <Icon
        aria-hidden
        className={cn("mt-0.5 size-5 shrink-0", done ? "text-success" : "text-warning-ink")}
      />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">
          {title}
          <span className="sr-only">{done ? " (done)" : " (to do)"}</span>
        </p>
        <p className="text-xs text-muted-foreground">{detail}</p>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </li>
  );
}

const linkClass =
  "inline-flex h-8 items-center rounded-full border border-border bg-card px-3 text-xs font-medium hover:bg-muted";

/**
 * "Get ready for 2027" on Payroll → Readiness (October–March). Each line is
 * one thing January's payroll needs; nothing here changes pay on its own. One
 * line until there is something to press.
 */
export function TaxYearChecklistCard({
  checklist,
  canManage,
}: {
  checklist: TaxYearChecklist;
  canManage: boolean;
}) {
  const { taxYear, paye, healthSurcharge, nis, profiles } = checklist;
  const done = [
    paye.hasYear,
    healthSurcharge.hasYear,
    nis.hasYear,
    profiles.withTd1 >= profiles.needing,
  ].filter(Boolean).length;
  const missingProfiles = profiles.needing - profiles.withProfile;

  const td1Left = Math.max(0, profiles.needing - profiles.withTd1);
  const ratesLeft = [
    paye.hasYear ? null : "PAYE rates",
    healthSurcharge.hasYear ? null : "Health Surcharge",
    nis.hasYear ? null : "NIS schedule",
  ].filter(Boolean);
  const left = [
    ...ratesLeft,
    td1Left > 0 ? `${td1Left} ${td1Left === 1 ? "TD1" : "TD1s"}` : null,
  ].filter(Boolean);
  // Open when there is a button to press; otherwise one line is enough.
  const hasAction = canManage && (ratesLeft.length > 0 || missingProfiles > 0);

  return (
    <details
      open={hasAction}
      className="group/year rounded-xl border border-border bg-card px-5"
      data-testid="tax-year-checklist"
    >
      <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 rounded-sm py-3 outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-open/year:rotate-90" aria-hidden />
        <h2 className="text-sm font-semibold">
          {checklist.complete ? `Ready for ${taxYear}` : `Get ready for ${taxYear}`}
        </h2>
        <span className="min-w-0 flex-1 basis-48 text-sm text-muted-foreground">
          {done} of 4 done.{left.length > 0 ? ` Left: ${left.join(", ")}.` : ""}
        </span>
        <span
          className="flex h-2 w-28 overflow-hidden rounded-full bg-muted"
          role="meter"
          aria-label={`${done} of 4 done`}
          aria-valuemin={0}
          aria-valuemax={4}
          aria-valuenow={done}
        >
          <span className="h-full rounded-full bg-primary" style={{ width: `${(done / 4) * 100}%` }} />
        </span>
      </summary>

      <p className="text-xs text-muted-foreground">
        Until new rates are added, January payroll uses the previous year&apos;s.{" "}
        <Term code="TD1">TD1s</Term> do not carry over.
      </p>
      <ul className="mt-2 divide-y divide-border">
        <Item
          done={paye.hasYear}
          title={`PAYE rates for ${taxYear}`}
          detail={
            paye.hasYear
              ? `A ${taxYear} PAYE version is on file.`
              : `Not added yet${paye.latestYear ? `: the ${paye.latestYear} allowance and bands carry forward` : ""}. Add ${taxYear} once the figures are confirmed, with the source (budget statement or BIR notice).`
          }
          action={
            !paye.hasYear && canManage ? (
              <Link
                className={linkClass}
                href={
                  paye.copyFromId
                    ? `/payroll/settings/paye/new?copyFrom=${paye.copyFromId}`
                    : "/payroll/settings/paye/new"
                }
              >
                Add {taxYear} rates
              </Link>
            ) : undefined
          }
        />
        <Item
          done={healthSurcharge.hasYear}
          title={`Health Surcharge for ${taxYear}`}
          detail={
            healthSurcharge.hasYear
              ? `A ${taxYear} Health Surcharge version is on file.`
              : `Not confirmed yet${healthSurcharge.latestYear ? `: the ${healthSurcharge.latestYear} amounts carry forward` : ""}. If nothing changed, add a ${taxYear} version with the same amounts so the year is on record.`
          }
          action={
            !healthSurcharge.hasYear && canManage ? (
              <Link
                className={linkClass}
                href={
                  healthSurcharge.copyFromId
                    ? `/payroll/settings/health/new?copyFrom=${healthSurcharge.copyFromId}`
                    : "/payroll/settings/health/new"
                }
              >
                Confirm {taxYear}
              </Link>
            ) : undefined
          }
        />
        <Item
          done={nis.hasYear}
          title={`NIS schedule for ${taxYear}`}
          detail={
            nis.hasYear
              ? `The ${taxYear} NIS contribution schedule is loaded.`
              : `Not loaded yet${nis.latestYear ? `: the ${nis.latestYear} schedule carries forward` : ""}.`
          }
          action={
            !nis.hasYear && canManage ? (
              <Link className={linkClass} href="/payroll/settings/nis">
                Open NIS
              </Link>
            ) : undefined
          }
        />
        <Item
          done={profiles.withTd1 >= profiles.needing}
          title={`${taxYear} tax profiles and TD1s`}
          detail={`${profiles.withProfile} of ${profiles.needing} have a ${taxYear} profile · ${profiles.withTd1} with a TD1 recorded. Without one, PAYE is higher because no personal allowance is given.`}
          action={
            canManage && missingProfiles > 0 ? (
              <StartTaxYearProfilesButton taxYear={taxYear} count={missingProfiles} />
            ) : undefined
          }
        />
      </ul>
    </details>
  );
}
