import type { ReactNode } from "react";
import Link from "next/link";
import { Banknote, FileText, Landmark, ReceiptText, Settings2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { BreadcrumbLabelOverridesProvider } from "@/src/components/layout/breadcrumb-label-overrides";
import { PageShell } from "@/src/components/layout/page-shell";
import { DataTable } from "@/src/components/app/collection";
import { HubEmptyState } from "@/src/components/layout/hub-ui";
import { MoneyAmount } from "@/src/components/money-amount";
import {
  RecordBand,
  RecordBandChip,
  RecordBandTabs,
  type RecordChipTone,
} from "@/src/components/record/record-band";
import { RecordSectionHead, RecordShell } from "@/src/components/record/record-shell";
import {
  CalmCard,
  DetailItem,
  DetailList,
  QuickFact,
  QuickFacts,
  QuickFactsGroup,
} from "@/src/components/record/detail";
import { formatDisplayDate, humanizeEnum } from "@/src/lib/format";
import { boardMemberRecordHref } from "@/src/modules/hr/lib/staff-only";
import {
  boardPayeStatusLabel,
  type BoardMemberRecord,
} from "@/src/modules/payroll/data/get-board-members";

export type BoardRecordTab = "payroll" | "payslips" | "assets";

/** What the viewer may see on a Board record. */
export type BoardRecordAccess = {
  /** payroll.view / setup / manage: Payroll and Payslips tabs, bank and profile. */
  payroll: boolean;
  /** assets.view / manage (assets feature on): Assets tab and "Assets held". */
  assets: boolean;
};

function statusTone(status: string): RecordChipTone {
  switch (status) {
    case "ACTIVE":
      return "success";
    case "TERMINATED":
    case "SUSPENDED":
      return "danger";
    default:
      return "neutral";
  }
}

function yesNo(value: boolean): string {
  return value ? "Yes" : "No";
}

/**
 * Board record (owner decisions, 2 Dec 2026): band with name and a "Board
 * member" chip, quick facts (contact, bank masked, payroll profile, assets
 * held) and three tabs, Payroll, Payslips and Assets (Board members may hold
 * company assets, which are tracked). No leave, contracts, documents or HR
 * actions. Tabs follow the viewer's access: payroll staff see Payroll and
 * Payslips; the Asset Officer sees Assets.
 */
export function BoardMemberRecordFrame({
  record,
  current,
  canSetup,
  access = { payroll: true, assets: false },
  assetsHeld = null,
  bandOnly = false,
  children,
}: {
  record: BoardMemberRecord;
  current: BoardRecordTab;
  /** payroll.setup / payroll.manage: link to the payroll setup forms. */
  canSetup: boolean;
  access?: BoardRecordAccess;
  /** Open custody count, shown in quick facts when the viewer sees assets. */
  assetsHeld?: number | null;
  /** Band only (payroll setup forms render their own sections below). */
  bandOnly?: boolean;
  children?: ReactNode;
}) {
  const base = boardMemberRecordHref(record.id);
  const tabs = [
    ...(access.payroll
      ? [
          { id: "payroll", href: base, label: "Payroll", current: current === "payroll" },
          {
            id: "payslips",
            href: `${base}/payslips`,
            label: "Payslips",
            current: current === "payslips",
          },
        ]
      : []),
    ...(access.assets
      ? [
          {
            id: "assets",
            href: `${base}/assets`,
            label: "Assets",
            current: current === "assets",
          },
        ]
      : []),
  ];
  const band = (
    <RecordBand
      title={record.displayName}
      eyebrow="Board member"
      subtitle="Paid through payroll only"
      icon={<Landmark />}
      chips={
        <>
          <RecordBandChip
            label={humanizeEnum(record.employmentStatus)}
            tone={statusTone(record.employmentStatus)}
          />
          <RecordBandChip label="Board member" />
        </>
      }
      actions={
        canSetup && access.payroll && !bandOnly ? (
          <Button
            nativeButton={false}
            variant="outline"
            render={<Link href={`/payroll/employees/${record.id}`} />}
          >
            <Settings2 />
            Payroll setup
          </Button>
        ) : undefined
      }
      tabs={
        <RecordBandTabs ariaLabel="Board member sections" tabs={tabs} />
      }
    />
  );

  const email = record.workEmail ?? record.personalEmail;
  const profile = record.payrollProfile;
  const rail = (
    <QuickFacts>
      <QuickFactsGroup title="Quick facts">
        <QuickFact label="Appointed" value={formatDisplayDate(record.appointedOn)} />
        {record.phone ? (
          <QuickFact
            label="Phone"
            value={<a href={`tel:${record.phone.replace(/[^+\d]/g, "")}`}>{record.phone}</a>}
          />
        ) : null}
        {email ? (
          <QuickFact label="Email" value={<a href={`mailto:${email}`}>{email}</a>} />
        ) : null}
        {access.assets && assetsHeld != null ? (
          <QuickFact
            label="Assets held"
            value={
              <Link href={`${base}/assets`} data-testid="board-assets-held">
                {assetsHeld}
              </Link>
            }
          />
        ) : null}
      </QuickFactsGroup>
      {access.payroll ? (
        <>
      <QuickFactsGroup title="Bank">
        {record.bank ? (
          <>
            <QuickFact label="Bank" value={record.bank.bankName} />
            <QuickFact
              label="Account"
              value={<span className="tabular-nums">•••• {record.bank.lastFour}</span>}
            />
            <QuickFact label="Verified" value={yesNo(record.bank.isVerified)} />
          </>
        ) : (
          <p className="nx-qf-note">No payroll bank account</p>
        )}
      </QuickFactsGroup>
      <QuickFactsGroup title="Payroll profile">
        {profile ? (
          <>
            <QuickFact label="Frequency" value={humanizeEnum(profile.payFrequency)} />
            <QuickFact label="Payment" value={humanizeEnum(profile.paymentMethod)} />
            <QuickFact label="Tax" value={boardPayeStatusLabel(record.payeStatus)} />
          </>
        ) : (
          <p className="nx-qf-note">No payroll profile yet</p>
        )}
      </QuickFactsGroup>
        </>
      ) : null}
    </QuickFacts>
  );

  return (
    <BreadcrumbLabelOverridesProvider labels={{ [base]: record.displayName }}>
      <PageShell
        size="lg"
        className={bandOnly ? "pb-0 sm:pb-0 md:pb-0 lg:pb-0" : undefined}
      >
        <RecordShell band={band} rail={bandOnly ? undefined : rail}>
          {children}
        </RecordShell>
      </PageShell>
    </BreadcrumbLabelOverridesProvider>
  );
}

/** Payroll tab: engagement fee and statutory treatment. */
export function BoardMemberPayrollTab({ record }: { record: BoardMemberRecord }) {
  const engagement = record.engagement;
  const profile = record.payrollProfile;
  const latest = record.payslips[0] ?? null;

  return (
    <div className="space-y-4">
      <CalmCard icon={Banknote} title="Fee">
        {engagement ? (
          <DetailList>
            <DetailItem
              label="Fee"
              value={<MoneyAmount value={engagement.fee} fallback="Not known yet" currency={engagement.currency} size="sm" />}
            />
            <DetailItem label="Engagement" value={engagement.contractNumber} />
            <DetailItem
              label="Period"
              value={`${formatDisplayDate(engagement.startDate)} – ${
                engagement.endDate ? formatDisplayDate(engagement.endDate) : "open"
              }`}
            />
          </DetailList>
        ) : (
          <p className="text-sm text-muted-foreground">
            No live engagement, so no fee is paid.
          </p>
        )}
      </CalmCard>

      <CalmCard icon={ReceiptText} title="Statutory">
        <DetailList>
          <DetailItem label="PAYE" value={boardPayeStatusLabel(record.payeStatus)} />
          <DetailItem
            label="NIS"
            value={profile ? (profile.exemptFromNis ? "Exempt" : "Deducted") : null}
          />
          <DetailItem
            label="Health Surcharge"
            value={
              profile ? (profile.exemptFromHealthSurcharge ? "Exempt" : "Deducted") : null
            }
          />
          <DetailItem
            label="BIR number"
            value={record.birNumber ? `•••${record.birNumber.slice(-3)}` : null}
          />
        </DetailList>
      </CalmCard>

      <CalmCard
        icon={FileText}
        title="Latest payslip"
        action={
          record.payslips.length > 0
            ? { label: "All payslips", href: `${boardMemberRecordHref(record.id)}/payslips` }
            : undefined
        }
      >
        {latest ? (
          <DetailList>
            <DetailItem
              label="Period"
              value={
                <Link
                  href={`/payroll/runs/${latest.payRunId}/payslips/${latest.id}`}
                  className="font-medium text-primary underline-offset-2 hover:underline"
                >
                  {latest.periodName}
                </Link>
              }
            />
            <DetailItem
              label="Gross"
              value={<MoneyAmount value={latest.grossPay} currency={latest.currency} size="sm" />}
            />
            <DetailItem
              label="PAYE"
              value={<MoneyAmount value={latest.payeAmount} currency={latest.currency} size="sm" />}
            />
            <DetailItem
              label="Net"
              value={<MoneyAmount value={latest.netPay} currency={latest.currency} size="sm" />}
            />
            <DetailItem label="Run" value={latest.runNumber} />
            <DetailItem label="Status" value={humanizeEnum(latest.status)} />
          </DetailList>
        ) : (
          <p className="text-sm text-muted-foreground">No payslips yet.</p>
        )}
      </CalmCard>
    </div>
  );
}

/** Payslips tab: every payslip for this Board member, newest first. */
export function BoardMemberPayslipsTab({ record }: { record: BoardMemberRecord }) {
  return (
    <div className="space-y-3">
      <RecordSectionHead icon={FileText} title="Payslips" />
      <DataTable
        caption={`Payslips for ${record.displayName}`}
        rows={record.payslips}
        getRowId={(row) => row.id}
        rowHref={(row) => `/payroll/runs/${row.payRunId}/payslips/${row.id}`}
        rowLabel={(row) => `Open payslip for ${row.periodName}`}
        empty={<HubEmptyState message="No payslips yet." />}
        columns={[
          { id: "period", header: "Period", card: "title", cell: (row) => row.periodName },
          {
            id: "run",
            header: "Run",
            mono: true,
            hideBelow: "sm",
            cell: (row) =>
              row.runKind === "REGULAR" ? row.runNumber : `${row.runNumber} · ${humanizeEnum(row.runKind)}`,
          },
          {
            id: "gross",
            header: "Gross",
            align: "end",
            cell: (row) => <MoneyAmount value={row.grossPay} currency={row.currency} size="sm" align="end" />,
          },
          {
            id: "paye",
            header: "PAYE",
            align: "end",
            cell: (row) => <MoneyAmount value={row.payeAmount} currency={row.currency} size="sm" align="end" />,
          },
          {
            id: "net",
            header: "Net",
            align: "end",
            cell: (row) => <MoneyAmount value={row.netPay} currency={row.currency} size="sm" align="end" />,
          },
          {
            id: "status",
            header: "Status",
            hideBelow: "md",
            cell: (row) => humanizeEnum(row.status),
          },
        ]}
      />
    </div>
  );
}
