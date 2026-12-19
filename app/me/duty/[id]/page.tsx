import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CircleAlert, ClipboardCheck, PenLine, Printer } from "lucide-react";

import { Button } from "@/components/ui/button";
import { BreadcrumbRecordName } from "@/src/components/layout/breadcrumb-label-overrides";
import { PageShell } from "@/src/components/layout/page-shell";
import { CalmCard, DetailItem, DetailList } from "@/src/components/record/detail";
import { Term } from "@/src/components/ui/term";
import { formatDisplayDate, formatDisplayDateTime } from "@/src/lib/format";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { DutyAside, DutyStepForm, WithdrawCallBackButton } from "@/src/modules/hr/components/duty-form";
import { PeoplePageHeader } from "@/src/modules/hr/components/people-page-header";
import { getDutyPage, type DutyPage } from "@/src/modules/hr/data/get-duty-sign-offs";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import { DUTY_STATUS_LABEL, DUTY_TITLE, dutyDeclaration, gapAdvice, resumeRange } from "@/src/modules/hr/lib/duty-sign-off";

export const metadata: Metadata = { title: "Duty form" };
export const dynamic = "force-dynamic";

function NextStep({ page }: { page: DutyPage }) {
  const { can, details, kind, expectedOn, today } = page;
  const range = { ...resumeRange(kind, details, today), id: page.id };
  const likely = expectedOn <= today ? expectedOn : today;
  const signed = page.employee?.day ?? likely;
  if (can.sign) return (
    <CalmCard icon={PenLine} title="Sign">
      <DutyStepForm key="sign" {...range} step="SIGN" day={likely} dayLabel={kind === "LEAVE" ? "The day I came back to work" : "The day I started work"} noteLabel="Anything to add" agree="This is true, and I sign it." button="Sign" />
    </CalmCard>
  );
  if (can.resign) return (
    <CalmCard icon={PenLine} title="Change what you signed">
      <div className="space-y-4">
        <p className="text-sm">You can correct this until it is confirmed.</p>
        <DutyStepForm key={`again-${page.employee?.at}`} {...range} step="SIGN" day={signed} note={page.employee?.note ?? ""} dayLabel={kind === "LEAVE" ? "The day I came back to work" : "The day I started work"} noteLabel="Anything to add" agree="This is true, and I sign it." button="Sign again" />
      </div>
    </CalmCard>
  );
  if (can.confirm) return (
    <CalmCard icon={PenLine} title="Confirm">
      {kind === "LEAVE" && details.to && signed <= details.to ? <p className="mb-4 text-sm">This is before the leave ends. When you confirm it, the leave ends and the days not taken go back to their balance.</p> : null}
      <DutyStepForm key="confirm" {...range} step="CONFIRM" day={signed} dayLabel={`The day ${details.name} was at work from`} noteLabel="Anything to add" button="Confirm" />
    </CalmCard>
  );
  if (can.settle) {
    const advice = gapAdvice(kind, page.gap);
    return (
      <CalmCard icon={PenLine} title="For HR">
        <div className="space-y-4">
          {advice ? <p className="text-sm">{advice} {page.subjectHref ? <Link href={page.subjectHref} className="font-medium underline underline-offset-4">{kind === "LEAVE" ? "Open the leave request" : "Open the contract"}</Link> : null}</p> : <p className="text-sm">They have no supervisor who can confirm, so HR does.</p>}
          <DutyStepForm key="settle" {...range} step="SETTLE" askDay={!page.supervisor} day={signed} dayLabel={`The day ${details.name} was at work from`} noteLabel="What was done" noteRequired={page.gap != null} button="Settle" />
        </div>
      </CalmCard>
    );
  }
  return null;
}

/** For the employee, their supervisor and HR. Each sees the step that is theirs. */
export default async function DutyPageView({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requireAuthenticatedCapabilities();
  const { id } = await params;
  const page = await getDutyPage(await requireSessionOrganizationId(), id, viewer);
  if (!page) notFound();
  const { details, can, employee, supervisor } = page;
  const range = { ...resumeRange(page.kind, details, page.today), id: page.id };
  return (
    <PageShell>
      <BreadcrumbRecordName href={`/me/duty/${page.id}`} name={page.reference} />
      <PeoplePageHeader
        title={DUTY_TITLE[page.kind]}
        description={`${details.name} · ${page.kind === "LEAVE" ? `back from ${details.about.toLowerCase()}` : details.about} · ${DUTY_STATUS_LABEL[page.status].replace(/^./, (letter) => letter.toLowerCase())}`}
        actions={<Button variant="outline" nativeButton={false} render={<Link href={`/me/duty/${page.id}/print`} prefetch={false} />}><Printer />Print</Button>}
      />
      {page.cancelled ? <p role="note" className="text-sm font-medium text-warning-ink">Cancelled{page.cancelled.by ? ` by ${page.cancelled.by}` : ""}, {formatDisplayDateTime(page.cancelled.at)}. {page.cancelled.reason}</p> : null}
      {page.notBack && !employee ? <p role="note" className="flex items-start gap-2 text-sm font-medium text-warning-ink"><CircleAlert className="mt-0.5 size-4 shrink-0" />{page.notBack.by ?? "Their supervisor"} told HR on {formatDisplayDateTime(page.notBack.at)} that they are not at work.{page.notBack.note ? ` ${page.notBack.note}` : ""}</p> : null}
      {page.recalled ? <p role="note" className="text-sm font-medium text-warning-ink">Called back to work{page.recalled.by ? ` by ${page.recalled.by}` : ""} for {formatDisplayDate(page.recalled.day)}. {page.recalled.reason}</p> : null}
      {page.endedEarly ? <p role="note" className="text-sm" data-testid="duty-ended-early">The leave was due to end on {formatDisplayDate(page.endedEarly.was)}. It ended early.{page.endedEarly.daysReturned > 0 ? ` Days given back to the balance: ${page.endedEarly.daysReturned}.` : ""}</p> : null}
      <CalmCard
        icon={ClipboardCheck}
        title="The form"
        meta={
          <Term code={page.kind === "LEAVE" ? "RESUMPTION_OF_DUTY" : "ASSUMPTION_OF_DUTY"} className="text-sm text-muted-foreground">
            What is this form?
          </Term>
        }
      >
        <div className="space-y-5">
          <p className="text-sm">{dutyDeclaration(page.kind, details, supervisor?.day ?? employee?.day ?? null, page.recalled != null)}</p>
          <DetailList>
            <DetailItem label="Position" value={[details.position, details.department].filter(Boolean).join(", ")} />
            <DetailItem label={page.kind === "LEAVE" ? "Leave" : "Contract"} value={`${formatDisplayDate(details.from)} to ${details.to ? formatDisplayDate(details.to) : "no end date"}`} />
            <DetailItem label="Expected at work" value={formatDisplayDate(page.expectedOn)} />
            <DetailItem label="Supervisor" value={details.supervisor ?? "None who can confirm"} />
            <DetailItem label="Employee" value={employee ? `Signed by ${employee.name}${page.onPaper ? " on paper" : `, ${formatDisplayDateTime(employee.at)}`}${employee.note ? `. ${employee.note}` : ""}` : "Not signed"} span="full" />
            <DetailItem label="Confirmed" value={supervisor ? `${supervisor.recordedBy ? `On paper, recorded by ${supervisor.recordedBy}` : `By ${supervisor.name}`}, ${formatDisplayDateTime(supervisor.at)}${supervisor.note ? `. ${supervisor.note}` : ""}` : "Not confirmed"} span="full" />
            {page.settled ? <DetailItem label="HR" value={`Settled${page.settled.by ? ` by ${page.settled.by}` : ""}, ${formatDisplayDateTime(page.settled.at)}${can.hr && page.settled.note ? `. ${page.settled.note}` : ""}`} span="full" /> : null}
          </DetailList>
        </div>
      </CalmCard>
      <NextStep page={page} />
      {can.notBack && can.own ? <div className="flex flex-wrap gap-3"><DutyAside id={page.id} kind={page.kind === "LEAVE" ? "NOT_BACK_SELF" : "NOT_STARTED_SELF"} /></div> : null}
      {can.notBack && !can.own ? (
        <CalmCard icon={PenLine} title="Not signed yet">
          <div className="space-y-3 text-sm"><p>If {details.name} is at work, ask them to sign. If not, tell HR.</p>{page.notBack ? <p className="text-muted-foreground">HR has been told.</p> : <DutyAside id={page.id} kind="NOT_BACK" />}</div>
        </CalmCard>
      ) : null}
      {can.paper ? (
        <CalmCard icon={Printer} title="Signed on paper?">
          <div className="space-y-3 text-sm">
            <p>Print the form, have both of them sign it, then record it here.</p>
            <DutyStepForm key="paper" {...range} step="PAPER" day={employee?.day ?? (page.expectedOn <= page.today ? page.expectedOn : page.today)} dayLabel="The day written on the form" noteLabel="Where the paper is kept, or anything else" agree="I have the form, signed by the employee and their supervisor." button="Record paper form" />
          </div>
        </CalmCard>
      ) : null}
      {can.dropRecall || can.cancel || can.reopen || can.remove ? (
        <div className="flex flex-wrap items-start gap-3">
          {can.dropRecall ? <WithdrawCallBackButton id={page.id} /> : null}
          {can.cancel || can.reopen ? <DutyAside key={page.status} id={page.id} kind={can.cancel ? "CANCEL" : "REOPEN"} /> : null}
          {can.remove ? <DutyAside id={page.id} kind="DELETE" /> : null}
        </div>
      ) : null}
    </PageShell>
  );
}
