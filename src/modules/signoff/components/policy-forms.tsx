"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FilePlus2, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Drawer } from "@/src/components/app/overlays/drawer";
import { useToastFormAction } from "@/src/lib/use-toast-action";
import { useUnsavedFormWarning } from "@/src/lib/use-unsaved-changes";
import {
  createPolicy,
  publishPolicyVersion,
  updatePolicyDetails,
  type SignOffFormState,
} from "@/src/modules/signoff/actions/manage-policies";
import { PolicyRulesFields } from "@/src/modules/signoff/components/policy-rules-fields";
import type { PolicyMode, QuizQuestion } from "@/src/modules/signoff/lib/policy-modes";
import type { AudienceOptions } from "@/src/modules/signoff/data/get-sign-off";

const idle: SignOffFormState = { status: "idle", message: "" };
const SELECT = "mt-1.5 h-10 w-full rounded-lg border border-input bg-card px-3 text-sm";

const KINDS = [
  { value: "ALL", label: "All staff" },
  { value: "DEPARTMENT", label: "Departments" },
  { value: "LOCATION", label: "Locations" },
  { value: "POSITION", label: "Positions" },
  { value: "ROLE", label: "Roles" },
] as const;

function AudiencePicker({ options, kind, ids }: { options: AudienceOptions; kind: string; ids: string[] }) {
  const [current, setCurrent] = useState(kind);
  const list =
    current === "DEPARTMENT" ? options.departments : current === "LOCATION" ? options.locations : current === "ROLE" ? options.roles : current === "POSITION" ? options.positions : [];
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">Who it is for</legend>
      <select name="audienceKind" className={SELECT} value={current} onChange={(e) => setCurrent(e.target.value)} aria-label="Who it is for">
        {KINDS.map((k) => (
          <option key={k.value} value={k.value}>
            {k.label}
          </option>
        ))}
      </select>
      {current !== "ALL" ? (
        list.length ? (
          <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-lg border border-border p-2.5">
            {list.map((item) => (
              <label key={item.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" name={`audience_${current}`} value={item.id} defaultChecked={ids.includes(item.id)} className="size-4" />
                {item.name}
              </label>
            ))}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">Nothing to choose from yet.</p>
        )
      ) : (
        <p className="text-xs text-muted-foreground">Everyone on staff, including people who join later. Board members are never asked.</p>
      )}
    </fieldset>
  );
}

export type PolicyDetailsValues = {
  id: string;
  title: string;
  summary: string | null;
  audienceKind: string;
  audienceIds: string[];
  signBy: string | null;
  required: boolean;
  reference: string | null;
  category: string | null;
  departmentId: string | null;
  contactUserId: string | null;
  reviewOn: string | null;
};

/** New policy (with its PDF), or edit an existing policy's details. */
export function PolicyDetailsDrawer({
  options,
  today,
  policy,
}: {
  options: AudienceOptions;
  today: string;
  policy?: PolicyDetailsValues;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [run, pending] = useToastFormAction(policy ? updatePolicyDetails : createPolicy, idle, (result) => {
    setOpen(false);
    if (!policy && result.id) router.push(`/announcements/policies/${result.id}`);
    else router.refresh();
  });
  const formId = `policy-${policy?.id ?? "new"}`;
  const [formElement, setFormElement] = useState<HTMLFormElement | null>(null);
  const unsavedDialog = useUnsavedFormWarning(formElement);
  return (
    <Drawer
      open={open}
      onOpenChange={setOpen}
      trigger={
        policy ? (
          <Button type="button" variant="outline" size="sm">
            Edit details
          </Button>
        ) : (
          <Button type="button" data-testid="new-policy">
            <Plus />
            New policy
          </Button>
        )
      }
      title={policy ? `Edit ${policy.title}` : "New policy"}
      description={
        policy
          ? "Changing who it is for asks anyone newly included. To change the document or what people are asked to do, publish a new version."
          : "Upload the policy as a PDF. Everyone it is for is told in the app straight away."
      }
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button type="submit" form={formId} disabled={pending} data-testid="save-policy">
            {pending ? "Saving…" : policy ? "Save" : "Publish"}
          </Button>
        </>
      }
    >
      {unsavedDialog}
      <form ref={setFormElement} id={formId} onSubmit={run} className="space-y-4" encType="multipart/form-data">
        {policy ? <input type="hidden" name="id" value={policy.id} /> : null}
        <label className="block text-sm font-medium">
          Title
          <Input name="title" required minLength={3} maxLength={160} defaultValue={policy?.title} className="mt-1.5" placeholder="e.g. Code of conduct" />
        </label>
        <label className="block text-sm font-medium">
          Summary <span className="font-normal text-muted-foreground">(optional)</span>
          <Textarea
            name="summary"
            rows={2}
            maxLength={1000}
            defaultValue={policy?.summary ?? ""}
            className="mt-1.5"
            placeholder="e.g. How we treat each other, conflicts of interest and gifts."
          />
        </label>
        <AudiencePicker options={options} kind={policy?.audienceKind ?? "ALL"} ids={policy?.audienceIds ?? []} />
        <label className="block text-sm font-medium">
          Finish by <span className="font-normal text-muted-foreground">(optional)</span>
          <Input type="date" name="signBy" min={today} defaultValue={policy?.signBy ?? ""} className="mt-1.5" />
        </label>
        {policy ? null : <PolicyRulesFields />}
        {policy ? null : (
          <label className="block text-sm font-medium">
            Policy document
            <Input type="file" name="file" accept="application/pdf" required className="mt-1.5" data-testid="policy-file" />
            <span className="mt-1 block text-xs font-normal text-muted-foreground">PDF, up to 15 MB.</span>
          </label>
        )}
        <details className="rounded-lg border border-border p-3" open={Boolean(policy)}>
          <summary className="cursor-pointer text-sm font-medium">More details</summary>
          <div className="mt-3 space-y-4">
            <label className="block text-sm font-medium">
              Must everyone do it?
              <select name="required" className={SELECT} defaultValue={policy?.required === false ? "no" : "yes"}>
                <option value="yes">Yes, it is required</option>
                <option value="no">No, it is optional</option>
              </select>
              <span className="mt-1 block text-xs font-normal text-muted-foreground">An optional policy is never overdue and holds nothing up.</span>
            </label>
            <label className="block text-sm font-medium">
              Who answers questions
              <select name="contactUserId" className={SELECT} defaultValue={policy?.contactUserId ?? ""}>
                <option value="">HR</option>
                {options.contacts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <label className="block text-sm font-medium">
              Responsible department
              <select name="departmentId" className={SELECT} defaultValue={policy?.departmentId ?? ""}>
                <option value="">Not set</option>
                {options.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm font-medium">Reference<Input name="reference" maxLength={60} defaultValue={policy?.reference ?? ""} className="mt-1.5" /></label>
              <label className="block text-sm font-medium">Category<Input name="category" maxLength={80} defaultValue={policy?.category ?? ""} className="mt-1.5" /></label>
            </div>
            <label className="block text-sm font-medium">Review it on<Input type="date" name="reviewOn" defaultValue={policy?.reviewOn ?? ""} className="mt-1.5" /></label>
          </div>
        </details>
      </form>
    </Drawer>
  );
}

/** Publish a new file for a policy. */
export function NewVersionDrawer({ policyId, nextVersion, current, doneCount }: {
  policyId: string;
  nextVersion: number;
  current: { mode: PolicyMode; quiz: QuizQuestion[]; passMark: number | null; verifyBy: string | null };
  /** People who have done the version that is live now. */
  doneCount: number;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [run, pending] = useToastFormAction(publishPolicyVersion, idle, () => {
    setOpen(false);
    router.refresh();
  });
  const formId = `policy-version-${policyId}`;
  const [formElement, setFormElement] = useState<HTMLFormElement | null>(null);
  const unsavedDialog = useUnsavedFormWarning(formElement);
  return (
    <Drawer
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button type="button" variant="outline" size="sm" data-testid="new-policy-version">
          <FilePlus2 />
          New version
        </Button>
      }
      title={`Publish version ${nextVersion}`}
      description="Upload the updated PDF and say what changed."
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button type="submit" form={formId} disabled={pending}>
            {pending ? "Publishing…" : "Publish"}
          </Button>
        </>
      }
    >
      {unsavedDialog}
      <form ref={setFormElement} id={formId} onSubmit={run} className="space-y-4" encType="multipart/form-data">
        <input type="hidden" name="id" value={policyId} />
        <label className="block text-sm font-medium">
          Updated document
          <Input type="file" name="file" accept="application/pdf" required className="mt-1.5" />
        </label>
        <label className="block text-sm font-medium">
          What changed
          <Textarea name="changeNote" required minLength={3} rows={2} className="mt-1.5" placeholder="e.g. New section on working from home." />
        </label>
        <PolicyRulesFields current={current} />
        <fieldset className="space-y-2 text-sm">
          <legend className="font-medium">{doneCount === 1 ? "1 person has already done this policy" : `${doneCount} people have already done this policy`}</legend>
          <label className="flex items-start gap-2">
            <input type="radio" name="asksAgain" value="yes" defaultChecked className="mt-0.5 size-4" />
            <span>
              Everyone does it again
              <span className="block text-xs text-muted-foreground">For a change in what people agree to.</span>
            </span>
          </label>
          <label className="flex items-start gap-2">
            <input type="radio" name="asksAgain" value="no" className="mt-0.5 size-4" />
            <span>
              Small correction, keep what they did
              <span className="block text-xs text-muted-foreground">Typos or formatting. Nobody is asked again.</span>
            </span>
          </label>
        </fieldset>
      </form>
    </Drawer>
  );
}
