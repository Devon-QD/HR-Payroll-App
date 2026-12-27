"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition, useActionState, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Check, Send } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormPageActions } from "@/src/components/layout/page-actions";
import { useUnsavedChangesWarning } from "@/src/lib/use-unsaved-changes";
import { PageShell } from "@/src/components/layout/page-shell";
import { formatDisplayDate } from "@/src/lib/format";
import {
  findPersonMatch,
  saveUnsentPerson,
  submitRecordDraft,
  type DraftFormState,
  type PersonMatch,
} from "@/src/modules/admin/actions/record-drafts";
import { EmergencyContactsFieldset } from "@/src/modules/hr/components/emergency-contacts-fieldset";
import { PeoplePageHeader } from "@/src/modules/hr/components/people-page-header";
import { RequirementPicker } from "@/src/modules/hr/components/requirement-picker";
import type { EmployeeFormDepartment } from "@/src/modules/hr/data/get-employee-form-data";
import { alreadyWorksHere, LEFT_FOR_LATER, METHOD_LABEL, PAYROLL_CHOICES, STANDING_LABEL, STANDINGS, type RegistrationMethod } from "@/src/modules/hr/lib/registration";
import { isFullEmployee, WORKFORCE_CATEGORY_OPTIONS } from "@/src/modules/hr/lib/workforce-category";
import type { ReturningPerson } from "@/src/modules/hr/services/returning-people";

const STAGES = {
  how: { title: "How", help: "Choose how you are adding them. This decides what is asked and whether onboarding starts." },
  person: { title: "Person", help: "Only the name is needed now. The rest helps avoid adding someone twice." },
  ids: { title: "Contacts and IDs", help: "Payroll and their employee file use these. Leave blank anything you don't have yet." },
  job: { title: "Job", help: "Their department and position decide who approves their leave." },
  setup: { title: "Set-up", help: "What should happen once someone approves this." },
  review: { title: "Review", help: "Someone else in HR approves this before the record is created. If nobody else can yet, you approve it on the next page." },
} as const;
type Stage = keyof typeof STAGES;

const METHOD_HELP: Partial<Record<RegistrationMethod, string>> = {
  NEW: "Creates their record and starts their onboarding.",
  EXISTING: "Creates their record only. Nothing is sent to them.",
  PARTIAL: "Creates their record and asks only for what you tick.",
  RETURNING: "Uses their old record and keeps everything on it.",
};

const SELECT = "mt-2 flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm disabled:opacity-50";
const idle: DraftFormState = { status: "idle", message: "" };
type Summary = { stage: Stage; rows: { label: string; value: string }[] }[];

function Field({ name, label, hint, error, className, children }: { name: string; label: string; hint?: ReactNode; error?: string; className?: string; children: ReactNode }) {
  return (
    <div className={className}>
      <label htmlFor={name} className="text-sm font-medium">{label}</label>
      {children}
      {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
      {error ? <p className="mt-1 text-xs text-destructive">{error}</p> : null}
    </div>
  );
}

/** What has been filled in, read from the form itself so it can't drift from what is sent. */
function summarise(form: HTMLFormElement): Summary {
  return [...form.querySelectorAll<HTMLElement>("[data-stage]")].flatMap((section) => {
    const rows: Summary[number]["rows"] = [];
    for (const el of section.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("input, select, textarea")) {
      if (!el.name || el.type === "hidden" || el.disabled) continue;
      if (el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio")) {
        if (el.checked && el.dataset.reviewLabel) rows.push({ label: el.dataset.reviewLabel, value: el.dataset.reviewValue ?? "Yes" });
        continue;
      }
      if (!el.value.trim()) continue;
      const value = el instanceof HTMLSelectElement ? (el.selectedOptions[0]?.text ?? "") : el.type === "date" ? formatDisplayDate(el.value) : el.value;
      rows.push({ label: el.labels?.[0]?.textContent?.trim() || el.getAttribute("aria-label") || el.name, value });
    }
    return rows.length ? [{ stage: section.dataset.stage as Stage, rows }] : [];
  });
}

const fieldsOf = (form: HTMLFormElement) => [...new FormData(form).entries()].filter((f): f is [string, string] => typeof f[1] === "string" && f[0] !== "draftId");

/**
 * Adding a person, one step at a time. Every step stays in the page, so going
 * back loses nothing, and the entry saves itself once it has a name.
 */
export function RegisterPersonForm({
  departments,
  templates,
  leavers,
  returning,
  canManage,
  initialMethod,
  initialCategory,
  draft,
}: {
  departments: EmployeeFormDepartment[];
  templates: { id: string; name: string }[];
  leavers: { id: string; name: string; number: string; lastDay: string | null }[];
  returning: ReturningPerson | null;
  /** HR. Others may enter new people and people who already work here. */
  canManage: boolean;
  initialMethod: RegistrationMethod;
  initialCategory: string;
  draft: { id: string; returnNote: string | null } | null;
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [state, dispatch, sending] = useActionState(submitRecordDraft, idle);
  const [method, setMethod] = useState<RegistrationMethod>(returning ? "RETURNING" : initialMethod);
  const [category, setCategory] = useState(returning?.fields.workforceCategory ?? initialCategory);
  const [departmentId, setDepartmentId] = useState("");
  const [payroll, setPayroll] = useState("LATER");
  const [standing, setStanding] = useState("");
  const [stage, setStage] = useState<Stage>("how");
  const [reached, setReached] = useState(draft ? 99 : 0);
  const [summary, setSummary] = useState<Summary>([]);
  const [match, setMatch] = useState<PersonMatch | null>(null);
  const [checking, setChecking] = useState(false);
  const [saved, setSaved] = useState<"idle" | "saving" | "saved" | string>("idle");
  /** Typed since the last automatic save: leaving now would lose it. */
  const [unsent, setUnsent] = useState(false);
  const unsavedDialog = useUnsavedChangesWarning(unsent);

  const board = category === "BOARD";
  const staff = isFullEmployee(category);
  const here = !board && alreadyWorksHere(method);
  const back = !board && method === "RETURNING";
  const stages = (Object.keys(STAGES) as Stage[]).filter((s) => s !== "setup" || !board);
  const at = stages.indexOf(stage);
  const positions = useMemo(() => departments.find((d) => d.id === departmentId)?.positions ?? [], [departmentId, departments]);
  const was = returning?.fields;
  const err = (name: string) => state.fieldErrors?.[name];

  // --- saving as they type
  const draftId = useRef(draft?.id ?? null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const inFlight = useRef<Promise<void>>(Promise.resolve());
  const sent = useRef(false);
  const save = () => {
    clearTimeout(timer.current);
    inFlight.current = inFlight.current.then(async () => {
      const form = formRef.current;
      if (!form || sent.current) return;
      const fields = fieldsOf(form);
      if (!fields.some(([key, value]) => (key === "firstName" || key === "lastName") && value.trim())) return;
      setSaved("saving");
      try {
        const result = await saveUnsentPerson(draftId.current, fields);
        if (!result.ok) return setSaved(result.message);
        if (!draftId.current) {
          draftId.current = result.id;
          window.history.replaceState(null, "", `/people/employees/new?draft=${result.id}`);
        }
        setSaved("saved");
        setUnsent(false);
      } catch {
        setSaved("Not saved. Check your connection.");
      }
    });
    return inFlight.current;
  };
  const changed = () => {
    setUnsent(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(save, 1500);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  // --- moving between steps
  const show = (next: Stage) => {
    if (next === "review" && formRef.current) setSummary(summarise(formRef.current));
    setStage(next);
    setReached((r) => Math.max(r, stages.indexOf(next)));
    window.scrollTo({ top: 0 });
  };
  /** The first field with a problem in this step, shown by the browser. */
  const complete = (which: Stage) => {
    const section = formRef.current?.querySelector(`[data-stage="${which}"]`);
    const bad = [...(section?.querySelectorAll<HTMLInputElement>("input, select, textarea") ?? [])].find((el) => !el.checkValidity());
    if (!bad) return true;
    if (which !== stage) setStage(which);
    requestAnimationFrame(() => bad.reportValidity());
    return false;
  };
  const next = async () => {
    if (!formRef.current || !complete(stage)) return;
    if (stage === "person" || stage === "ids") {
      setChecking(true);
      const found = await findPersonMatch(draftId.current, fieldsOf(formRef.current)).catch(() => null);
      setChecking(false);
      setMatch(found);
      if (found) return;
    }
    show(stages[at + 1] ?? "review");
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (stage !== "review") return void next();
    const form = event.currentTarget;
    if (sending || !stages.every(complete)) return;
    clearTimeout(timer.current);
    await inFlight.current;
    sent.current = true;
    const formData = new FormData(form);
    if (draftId.current) formData.set("draftId", draftId.current);
    startTransition(() => dispatch(formData));
  };
  // Refused: let saving go on, and open the step that holds the first problem.
  useEffect(() => {
    if (state.status !== "error") return;
    sent.current = false;
    const names = Object.keys(state.fieldErrors ?? {});
    const field = names.map((name) => formRef.current?.querySelector(`[name="${name}"]`)).find(Boolean);
    const section = field?.closest<HTMLElement>("[data-stage]")?.dataset.stage as Stage | undefined;
    if (section) setStage(section);
  }, [state]);

  const choose = (value: RegistrationMethod) => {
    // Someone's old details must not carry over into a different entry.
    if (returning && value !== "RETURNING") return router.push(`/people/employees/new?method=${value}`);
    setMethod(value);
  };
  const methods: RegistrationMethod[] = canManage ? ["NEW", "EXISTING", "PARTIAL", "RETURNING"] : ["NEW", "EXISTING"];
  const blank = stage === "review" ? LEFT_FOR_LATER.filter((item) => {
    const field = formRef.current?.elements.namedItem(item.name);
    const value = field instanceof RadioNodeList ? (field[0] as HTMLInputElement | undefined)?.value : (field as HTMLInputElement | null)?.value;
    return field !== null && field !== undefined && !value?.trim();
  }) : [];
  const section = (name: Stage, children: ReactNode) => (
    <section data-stage={name} hidden={stage !== name} aria-label={STAGES[name].title}>{children}</section>
  );
  const stuck = back && (!returning || returning.blocker !== null);

  return (
    <form ref={formRef} onSubmit={submit} onInput={changed} noValidate data-testid="employee-form">
      {unsavedDialog}
      <input type="hidden" name="draftKind" value="EMPLOYEE" />
      <PageShell>
        <PeoplePageHeader
          title="Add a person"
          description={STAGES[stage].help}
          actions={
            <FormPageActions cancelHref="/people">
              <span className="text-xs text-muted-foreground" role="status" data-testid="entry-saved">
                {saved === "idle" ? "" : saved === "saving" ? "Saving…" : saved === "saved" ? "Saved. You can finish later." : saved}
              </span>
            </FormPageActions>
          }
        />

        <ol className="flex flex-wrap gap-2" aria-label="Steps">
          {stages.map((name, i) => (
            <li key={name}>
              <button
                type="button"
                disabled={i > reached || stuck}
                aria-current={name === stage ? "step" : undefined}
                onClick={() => (i <= at || complete(stage)) && show(name)}
                className="flex items-center gap-2 rounded-full border border-border px-3 py-1.5 text-sm text-muted-foreground enabled:hover:bg-muted aria-[current=step]:border-primary aria-[current=step]:font-medium aria-[current=step]:text-foreground"
              >
                {i < at ? <Check className="size-3.5" aria-hidden /> : <span className="text-xs">{i + 1}</span>}
                {STAGES[name].title}
              </button>
            </li>
          ))}
        </ol>

        {draft?.returnNote ? <p className="rounded-lg border bg-muted/40 p-3 text-sm">Returned to you: &ldquo;{draft.returnNote}&rdquo;</p> : null}
        {state.status === "error" ? <div role="alert" className="border-y border-destructive/40 bg-destructive/5 py-3 text-sm text-destructive">{state.message}</div> : null}
        {match && (stage === "person" || stage === "ids") ? (
          <div role="alert" data-testid="person-match" className="rounded-lg border border-warning/50 bg-warning/10 p-3 text-sm">
            {match.message}{" "}
            {match.href ? <Link href={match.href} className="font-medium underline">{match.kind === "LEFT" ? "Bring them back on their old record" : match.kind === "HERE" ? "Open their record" : "Open the list"}</Link> : null}
            <p className="mt-1 text-muted-foreground">If this is someone else, add something that tells them apart, such as a date of birth.</p>
          </div>
        ) : null}

        {section("how", (
          <div className="space-y-6">
            <Field name="workforceCategory" label="Who are they?" className="max-w-sm" hint={staff ? undefined : "Paid through payroll on a contract with an end date. They have no employee file."}>
              <select id="workforceCategory" name="workforceCategory" value={category} onChange={(e) => { setCategory(e.target.value); if (!isFullEmployee(e.target.value)) setDepartmentId(""); }} className={SELECT}>
                {WORKFORCE_CATEGORY_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </Field>
            {board ? null : (
              <fieldset className="space-y-2">
                <legend className="mb-2 text-sm font-medium">How are you adding them?</legend>
                {methods.map((value) => (
                  <label key={value} className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3 text-sm has-checked:border-primary has-checked:bg-primary/5">
                    <input type="radio" name="registrationMethod" value={value} checked={method === value} onChange={() => choose(value)} data-review-label="How" data-review-value={METHOD_LABEL[value]} className="mt-0.5 size-4 accent-primary" />
                    <span><span className="font-medium">{METHOD_LABEL[value]}</span><span className="block text-muted-foreground">{METHOD_HELP[value]}</span></span>
                  </label>
                ))}
              </fieldset>
            )}
            {back ? (
              <Field name="returningEmployeeId" label="Who is coming back?" className="max-w-md" error={err("returningEmployeeId")} hint={leavers.length === 0 ? "Nobody on file has left." : undefined}>
                <select id="returningEmployeeId" name="returningEmployeeId" required value={returning?.id ?? ""} onChange={(e) => e.target.value && router.push(`/people/employees/new?returning=${e.target.value}`)} className={SELECT}>
                  <option value="">Choose</option>
                  {leavers.map((p) => <option key={p.id} value={p.id}>{`${p.name} (${p.number})${p.lastDay ? `, left ${formatDisplayDate(p.lastDay)}` : ""}`}</option>)}
                </select>
              </Field>
            ) : null}
            {back && returning?.blocker ? (
              <p role="alert" className="text-sm text-destructive">{returning.blocker} <Link href={`/people/employees/${returning.id}/lifecycle`} className="font-medium underline">Open their record</Link></p>
            ) : null}
            {canManage ? (
              <p className="text-sm text-muted-foreground">
                Many people at once? <Link href="/people/employees/import" className="font-medium text-primary underline-offset-2 hover:underline">Import them from a file</Link>.{" "}
                Someone changing job? <Link href="/people" className="font-medium text-primary underline-offset-2 hover:underline">Open their record</Link> instead.
              </p>
            ) : null}
          </div>
        ))}

        {section("person", (
          <div className="grid gap-5 md:grid-cols-2">
            <Field name="firstName" label="First name" error={err("firstName")}><Input id="firstName" name="firstName" defaultValue={was?.firstName} minLength={2} required className="mt-2" /></Field>
            <Field name="middleName" label="Middle name"><Input id="middleName" name="middleName" defaultValue={was?.middleName} className="mt-2" /></Field>
            <Field name="lastName" label="Last name" error={err("lastName")}><Input id="lastName" name="lastName" defaultValue={was?.lastName} minLength={2} required className="mt-2" /></Field>
            <Field name="preferredName" label="Preferred name"><Input id="preferredName" name="preferredName" defaultValue={was?.preferredName} className="mt-2" /></Field>
            <Field name="dateOfBirth" label="Date of birth" error={err("dateOfBirth")}><Input id="dateOfBirth" name="dateOfBirth" type="date" defaultValue={was?.dateOfBirth} className="mt-2" /></Field>
            <Field name="phone" label="Phone"><Input id="phone" name="phone" type="tel" defaultValue={was?.phone} className="mt-2" /></Field>
            <Field name="personalEmail" label="Personal email" error={err("personalEmail")} hint={board ? "For contact only. Board members don't sign in." : "Used to sign in. Without one they can't sign in until you add it."}>
              <Input id="personalEmail" name="personalEmail" type="email" defaultValue={was?.personalEmail} autoComplete="off" className="mt-2" />
            </Field>
            <Field name="address" label="Address" className="md:col-span-2"><Textarea id="address" name="address" rows={3} defaultValue={was?.address} className="mt-2" /></Field>
            {back ? <p className="text-xs text-muted-foreground md:col-span-2">Filled in from their old record. Clearing something here does not remove it from the record.</p> : null}
          </div>
        ))}

        {section("ids", (
          <div className="grid gap-5 md:grid-cols-2">
            {board ? null : <EmergencyContactsFieldset className="md:col-span-2" contacts={returning?.contacts ?? []} fieldErrors={state.fieldErrors} />}
            <Field name="nisNumber" label="NIS number"><Input id="nisNumber" name="nisNumber" defaultValue={was?.nisNumber} className="mt-2" /></Field>
            <Field name="birNumber" label="BIR number"><Input id="birNumber" name="birNumber" defaultValue={was?.birNumber} className="mt-2" /></Field>
            <Field name="idType" label="ID type" error={err("idType")}>
              <select id="idType" name="idType" defaultValue={was?.idType ?? ""} className={SELECT}>
                <option value="">Not set</option>
                <option value="NATIONAL_ID">National ID</option>
                <option value="DRIVERS_PERMIT">Driver&apos;s permit</option>
                <option value="NON_NATIONAL">Passport or foreign ID</option>
              </select>
            </Field>
            <Field name="idNumber" label="ID number" error={err("idNumber")}><Input id="idNumber" name="idNumber" defaultValue={was?.idNumber} className="mt-2" /></Field>
          </div>
        ))}

        {section("job", (
          <div className="grid gap-5 md:grid-cols-2">
            {board ? <input type="hidden" name="employmentType" value="CONSULTANT" /> : (
              <Field name="employmentType" label="Employment type" error={err("employmentType")}>
                <select id="employmentType" name="employmentType" key={category} defaultValue={was?.employmentType ?? (staff ? "PERMANENT" : "CONSULTANT")} className={SELECT}>
                  <option value="PERMANENT">Permanent</option>
                  <option value="CONTRACT">Contract</option>
                  <option value="TEMPORARY">Temporary</option>
                  <option value="PART_TIME">Part time</option>
                  <option value="INTERN">Intern</option>
                  <option value="CONSULTANT">Consultant</option>
                </select>
              </Field>
            )}
            {here ? (
              <Field name="employmentStatus" label="Status" error={err("employmentStatus")}>
                <select id="employmentStatus" name="employmentStatus" defaultValue="ACTIVE" className={SELECT}>
                  <option value="ACTIVE">Active</option>
                  <option value="ON_LEAVE">On leave</option>
                  <option value="SUSPENDED">Suspended</option>
                </select>
              </Field>
            ) : <input type="hidden" name="employmentStatus" value="ACTIVE" />}
            <Field name="hireDate" label={board ? "Board appointment start" : here ? "Hire date" : back ? "New start date" : "Start date"} error={err("hireDate")}>
              <Input id="hireDate" name="hireDate" type="date" required className="mt-2" />
            </Field>
            {back ? (
              returning?.lastDay
                ? <p className="self-end text-sm text-muted-foreground">They worked here from {formatDisplayDate(returning.startDate)} to {formatDisplayDate(returning.lastDay)}. That stays on their record.</p>
                : <Field name="lastDay" label="Their last day before" error={err("lastDay")} hint="Not on file. Needed so their earlier time here is kept."><Input id="lastDay" name="lastDay" type="date" required className="mt-2" /></Field>
            ) : null}
            {here ? (
              <Field name="existingNumber" label="Employee number" error={err("existingNumber")} hint="Their present number. Leave blank to give them the next one.">
                <Input id="existingNumber" name="existingNumber" maxLength={30} className="mt-2" />
              </Field>
            ) : null}
            <Field name="workEmail" label="Work email" error={err("workEmail")} hint="For contact only. They sign in with their personal email."><Input id="workEmail" name="workEmail" type="email" defaultValue={was?.workEmail} className="mt-2" /></Field>
            {staff ? (
              <>
                <Field name="departmentId" label="Department">
                  <select id="departmentId" name="departmentId" value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} className={SELECT}>
                    <option value="">Not decided yet</option>
                    {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </select>
                </Field>
                <Field name="positionId" label="Position">
                  <select key={departmentId} id="positionId" name="positionId" defaultValue="" disabled={!departmentId} className={SELECT}>
                    <option value="">Not decided yet</option>
                    {positions.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
                  </select>
                </Field>
                {here && departmentId ? (
                  <Field name="jobStartDate" label="In this job since" error={err("jobStartDate")}><Input id="jobStartDate" name="jobStartDate" type="date" required className="mt-2" /></Field>
                ) : null}
              </>
            ) : null}
          </div>
        ))}

        {board ? null : section("setup", (
          <div className="space-y-6">
            {method === "NEW" || back ? (
              <Field name="onboardingTemplateId" label="Onboarding" className="max-w-md" hint="Starts when this is approved. Each department sees its own tasks in To do.">
                <select id="onboardingTemplateId" name="onboardingTemplateId" defaultValue="" className={SELECT}>
                  <option value="">Start with the template that matches</option>
                  {templates.map((t) => <option key={t.id} value={t.id}>{`Start with ${t.name}`}</option>)}
                  <option value="NONE">Don&apos;t start it yet</option>
                </select>
              </Field>
            ) : null}
            {method === "PARTIAL" ? (
              <div>
                <p className="mb-3 text-sm font-medium">What is still missing?</p>
                <RequirementPicker />
                {err("requirementKeys") ? <p className="mt-2 text-xs text-destructive">{err("requirementKeys")}</p> : null}
                <p className="mt-3 text-xs text-muted-foreground">Each one closes by itself once it is done on its own page.</p>
              </div>
            ) : null}
            {method === "EXISTING" ? (
              <div className="grid max-w-2xl gap-5 md:grid-cols-2">
                <Field name="standing" label="Their onboarding" error={err("standing")} hint="You can change this later on their record.">
                  <select id="standing" name="standing" value={standing} onChange={(e) => setStanding(e.target.value)} className={SELECT}>
                    <option value="">Not assessed</option>
                    {STANDINGS.map((s) => <option key={s} value={s}>{STANDING_LABEL[s]}</option>)}
                  </select>
                </Field>
                {standing ? <Field name="standingNote" label="Note"><Input id="standingNote" name="standingNote" maxLength={500} className="mt-2" /></Field> : null}
              </div>
            ) : null}
            <div className="grid max-w-2xl gap-5 md:grid-cols-2">
              <Field name="payrollChoice" label="Set up payroll" error={err("payrollChoice")} hint="They are added either way. A missing salary stays unknown, never zero.">
                <select id="payrollChoice" name="payrollChoice" value={payroll} onChange={(e) => setPayroll(e.target.value)} className={SELECT}>
                  {Object.entries(PAYROLL_CHOICES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </Field>
              {payroll === "NOT_HERE" ? <Field name="payrollNote" label="Who pays them?" error={err("payrollNote")}><Input id="payrollNote" name="payrollNote" maxLength={300} required className="mt-2" /></Field> : null}
            </div>
            {returning?.login ? (
              <p className="text-sm text-muted-foreground">
                {returning.login === "CLOSED" ? "Their old sign-in is closed and stays closed. Open it again from Settings, Access, and check their roles there." : "Their old sign-in is still open. Check their roles in Settings, Access."}
              </p>
            ) : (
              <label key={method} className="flex items-start gap-2.5 text-sm">
                <input type="checkbox" name="sendInvite" value="on" defaultChecked={!here} data-review-label="Invitation" data-review-value="Emailed when approved" className="mt-0.5 size-4 accent-primary" />
                <span>Email them an invitation to sign in when this is approved<span className="block text-xs text-muted-foreground">Needs a personal email. You can also send it later from Access.</span></span>
              </label>
            )}
          </div>
        ))}

        <section hidden={stage !== "review"} aria-label="Review" className="space-y-6" data-testid="entry-review">
          {summary.map((group) => (
            <div key={group.stage}>
              <div className="mb-1 flex items-center justify-between gap-2">
                <h2 className="text-[0.9375rem] font-semibold text-heading">{STAGES[group.stage].title}</h2>
                <Button type="button" variant="ghost" size="sm" onClick={() => show(group.stage)}>Change</Button>
              </div>
              <dl className="grid grid-cols-[minmax(8rem,auto)_1fr] gap-x-4 gap-y-1 text-sm">
                {group.rows.map((row, i) => <div key={i} className="contents"><dt className="text-muted-foreground">{row.label}</dt><dd className="min-w-0 break-words">{row.value}</dd></div>)}
              </dl>
            </div>
          ))}
          {blank.length ? (
            <div className="rounded-lg border bg-muted/40 p-3 text-sm" data-testid="left-for-later">
              <p className="font-medium">Left for later</p>
              <ul className="mt-1 space-y-0.5">{blank.map((item) => <li key={item.name}>{item.label}. <span className="text-muted-foreground">{item.waits}</span></li>)}</ul>
            </div>
          ) : null}
        </section>

        <div className="flex items-center justify-between gap-3 border-t border-border pt-4">
          <Button type="button" variant="outline" onClick={() => show(stages[at - 1] ?? "how")} disabled={at === 0}><ArrowLeft />Back</Button>
          {stage === "review"
            ? <Button key="send" type="submit" disabled={sending}><Send />{sending ? "Sending…" : "Submit for review"}</Button>
            : <Button key="next" type="button" onClick={next} disabled={checking || stuck}>{checking ? "Checking…" : "Next"}<ArrowRight /></Button>}
        </div>
      </PageShell>
    </form>
  );
}
