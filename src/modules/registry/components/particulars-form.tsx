"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Save } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CalmCard } from "@/src/components/record/detail";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";
import { useUnsavedFormWarning } from "@/src/lib/use-unsaved-changes";
import { updateParticularsAction, type RegistryActionState } from "@/src/modules/registry/actions/registry-actions";
import { AREA, CONTROL, HINT, LABEL, useToastAction } from "@/src/modules/registry/components/ui";
import {
  APPROVAL_STATUSES,
  APPROVAL_STATUS_LABELS,
  CONFIDENTIALITY_LABELS,
  CONFIDENTIALITY_LEVELS,
  DECISION_OUTCOMES,
  DECISION_OUTCOME_LABELS,
  IMPLEMENTATION_STATUSES,
  IMPLEMENTATION_STATUS_LABELS,
} from "@/src/modules/registry/lib/registry-rules";

type Option = { id: string; name: string };

export type ParticularsValues = {
  id: string;
  version: number;
  issued: boolean;
  subject: string;
  description: string;
  departmentId: string;
  destinationId: string;
  categoryId: string;
  responsibleOfficer: string;
  recordDate: string;
  confidentiality: string;
  approvalStatus: string;
  implementationStatus: string;
  locationId: string;
  businessUnitId: string;
  responsibleDepartmentId: string;
  retentionClass: string;
  tags: string;
  notes: string;
  submittedAt: string;
  meetingDate: string;
  agendaItem: string;
  decisionDate: string;
  decisionReference: string;
  minuteNumber: string;
  outcome: string;
  conditions: string;
  followUpDate: string;
  estimatedAmount: string;
  approvedAmount: string;
  fundingSource: string;
  budgetReference: string;
};

const IDLE: RegistryActionState = { status: "idle", message: "" };

function Select({ name, label, value, options, empty = "Not specified (optional)" }: { name: string; label: string; value: string; options: Option[]; empty?: string }) {
  return (
    <label className={LABEL}>
      {label}
      <select name={name} className={CONTROL} defaultValue={value}>
        <option value="">{empty}</option>
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.name}
          </option>
        ))}
      </select>
    </label>
  );
}

function Text({ name, label, value, type = "text", placeholder }: { name: string; label: string; value: string; type?: string; placeholder?: string }) {
  return (
    <label className={LABEL}>
      {label}
      <Input name={name} type={type} defaultValue={value} className="mt-1.5" maxLength={type === "text" ? 200 : undefined} placeholder={placeholder} />
    </label>
  );
}

/**
 * Detailed administrative record. Every saved change is kept in the record
 * history with its previous value; issued subjects and descriptions need a
 * reason. Submission and decision fields appear for tracked types.
 */
export function ParticularsForm({
  values,
  departments,
  destinations,
  categories,
  locations,
  businessUnits,
  tracking,
}: {
  values: ParticularsValues;
  departments: Option[];
  destinations: Option[];
  categories: Option[];
  locations: Option[];
  businessUnits: Option[];
  tracking: boolean;
}) {
  const router = useRouter();
  const [state, action, pending] = useToastAction(updateParticularsAction, IDLE, (result) => {
    if (result.status === "success") router.push(`/registry/${values.id}`);
  });
  const [formElement, setFormElement] = useState<HTMLFormElement | null>(null);
  const unsavedDialog = useUnsavedFormWarning(formElement, state.status === "success" ? state : null);
  return (
    <form ref={setFormElement} onSubmit={submitKeepingValues(action)} className="space-y-5">
      {unsavedDialog}
      <input type="hidden" name="recordId" value={values.id} />
      <input type="hidden" name="version" value={values.version} />

      <CalmCard title="Subject and description">
        <div className="space-y-4">
          <label className={LABEL}>
            Subject
            <Input name="subject" defaultValue={values.subject} className="mt-1.5" maxLength={300} required placeholder="e.g. Proposal to revise the staff travel allowance" />
          </label>
          <label className={LABEL}>
            Description
            <Textarea name="description" defaultValue={values.description} className={AREA} rows={5} maxLength={8000} placeholder="What the document is about, in one or two sentences" />
          </label>
          {values.issued ? (
            <label className={LABEL}>
              Reason for change
              <Input name="reason" className="mt-1.5" maxLength={500} placeholder="e.g. Corrected the title to match the signed note" />
              <span className={HINT}>The original wording is kept in the history either way.</span>
            </label>
          ) : null}
        </div>
      </CalmCard>

      <CalmCard title="Administrative particulars">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Select name="departmentId" label="Originating department" value={values.departmentId} options={departments} />
          <Select name="responsibleDepartmentId" label="Responsible department" value={values.responsibleDepartmentId} options={departments} />
          <Select name="destinationId" label="Sent to (authority)" value={values.destinationId} options={destinations} />
          <Select name="categoryId" label="Category" value={values.categoryId} options={categories} />
          <Text name="responsibleOfficer" label="Responsible officer" value={values.responsibleOfficer} placeholder="e.g. Human Resources Manager" />
          <Text name="recordDate" label="Document date" value={values.recordDate} type="date" />
          {locations.length > 0 ? <Select name="locationId" label="Location" value={values.locationId} options={locations} /> : null}
          {businessUnits.length > 0 ? <Select name="businessUnitId" label="Branch" value={values.businessUnitId} options={businessUnits} /> : null}
          <label className={LABEL}>
            Confidentiality
            <select name="confidentiality" className={CONTROL} defaultValue={values.confidentiality}>
              {CONFIDENTIALITY_LEVELS.map((level) => (
                <option key={level} value={level}>
                  {CONFIDENTIALITY_LABELS[level]}
                </option>
              ))}
            </select>
          </label>
          <label className={LABEL}>
            Approval status
            <select name="approvalStatus" className={CONTROL} defaultValue={values.approvalStatus}>
              {APPROVAL_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {APPROVAL_STATUS_LABELS[status]}
                </option>
              ))}
            </select>
            <span className={HINT}>Separate from the number: issued is not submitted, submitted is not approved.</span>
          </label>
          <label className={LABEL}>
            Implementation
            <select name="implementationStatus" className={CONTROL} defaultValue={values.implementationStatus}>
              {IMPLEMENTATION_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {IMPLEMENTATION_STATUS_LABELS[status]}
                </option>
              ))}
            </select>
          </label>
          <Text name="retentionClass" label="Retention class" value={values.retentionClass} placeholder="e.g. Permanent, 7 years" />
          <label className={`${LABEL} sm:col-span-2 lg:col-span-3`}>
            Tags
            <Input name="tags" defaultValue={values.tags} className="mt-1.5" maxLength={400} placeholder="Separate with commas" />
          </label>
        </div>
        <label className={`${LABEL} mt-4`}>
          Administrative notes
          <Textarea name="notes" defaultValue={values.notes} className={AREA} rows={2} maxLength={4000} placeholder="Anything else the register should show" />
        </label>
      </CalmCard>

      {tracking ? (
        <>
          <CalmCard title="Submission">
            <div className="grid gap-4 sm:grid-cols-3">
              <Text name="submittedAt" label="Submission date" value={values.submittedAt} type="date" />
              <Text name="meetingDate" label="Meeting date" value={values.meetingDate} type="date" />
              <Text name="agendaItem" label="Agenda item" value={values.agendaItem} placeholder="e.g. Item 4.2" />
            </div>
          </CalmCard>
          <CalmCard title="Decision received">
            <p className="mb-3 text-xs text-muted-foreground">
              Record a decision of the Board, Executive Council, Secretary or other authority exactly as received. An
              internal sign-off or an uploaded document is not a decision.
            </p>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Text name="decisionDate" label="Decision date" value={values.decisionDate} type="date" />
              <Text name="decisionReference" label="Decision reference" value={values.decisionReference} placeholder="e.g. Board Decision 14/2026" />
              <Text name="minuteNumber" label="Minute / resolution number" value={values.minuteNumber} placeholder="e.g. Minute 12/2026" />
              <label className={LABEL}>
                Outcome
                <select name="outcome" className={CONTROL} defaultValue={values.outcome}>
                  <option value="">Not recorded yet</option>
                  {DECISION_OUTCOMES.map((outcome) => (
                    <option key={outcome} value={outcome}>
                      {DECISION_OUTCOME_LABELS[outcome]}
                    </option>
                  ))}
                </select>
              </label>
              <Text name="followUpDate" label="Follow-up date" value={values.followUpDate} type="date" />
            </div>
            <label className={`${LABEL} mt-4`}>
              Conditions
              <Textarea name="conditions" defaultValue={values.conditions} className={AREA} rows={2} maxLength={4000} placeholder="e.g. Subject to funding being confirmed" />
            </label>
          </CalmCard>
          <CalmCard title="Financial implications">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Text name="estimatedAmount" label="Estimated amount" value={values.estimatedAmount} placeholder="e.g. 25000.00" />
              <Text name="approvedAmount" label="Approved amount" value={values.approvedAmount} placeholder="e.g. 20000.00" />
              <Text name="fundingSource" label="Funding source" value={values.fundingSource} placeholder="e.g. Recurrent budget" />
              <Text name="budgetReference" label="Budget reference" value={values.budgetReference} placeholder="e.g. Vote 02, item 003" />
            </div>
            <p className="mt-3 text-xs text-muted-foreground">For the record only: nothing here affects payroll or payments.</p>
          </CalmCard>
        </>
      ) : null}

      {state.status === "error" ? (
        <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2.5 text-sm text-destructive">
          {state.message}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>
          <Save />
          {pending ? "Saving…" : "Save changes"}
        </Button>
        <Button type="button" variant="outline" onClick={() => router.push(`/registry/${values.id}`)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
