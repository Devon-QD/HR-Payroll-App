"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import { Plus, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormPageActions } from "@/src/components/layout/page-actions";
import { PageShell } from "@/src/components/layout/page-shell";
import { PeoplePageHeader } from "@/src/modules/hr/components/people-page-header";
import { FieldHint } from "@/src/components/ui/field";
import {
  createJobDescription,
  updateJobDescription,
  type JobDescriptionFormState,
} from "@/src/modules/hr/actions/save-job-description";
import type {
  JobDescriptionOrgOptions,
  JobDescriptionPositionOrg,
  JobDescriptionRecord,
} from "@/src/modules/hr/data/get-job-descriptions";
import {
  createEmptyDutyGroup,
  dutyGroupsFromCriteria,
  kpiLinesFromCriteria,
  mergeNarrativeWithCriteria,
  type DutyGroupRow,
} from "@/src/modules/hr/lib/job-description-form-sections";

type JobDescriptionFormProps = {
  position: JobDescriptionPositionOrg;
  orgOptions: JobDescriptionOrgOptions;
  jobDescription?: JobDescriptionRecord;
};

const initialState: JobDescriptionFormState = {
  status: "idle",
  message: "",
};

function formatOrgPositionLabel(
  option: JobDescriptionOrgOptions["positions"][number],
) {
  const holders =
    option.currentHolderNames.length > 0
      ? option.currentHolderNames.join(", ")
      : "Vacant";
  const code = option.code ? ` (${option.code})` : "";

  return `${option.title}${code} · ${option.departmentName} · ${holders}`;
}

function todayInputValue() {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
}

function jobSummaryValue(jobDescription?: JobDescriptionRecord) {
  return jobDescription?.summary ?? jobDescription?.positionPurpose ?? "";
}

export function JobDescriptionForm({
  position,
  orgOptions,
  jobDescription,
}: JobDescriptionFormProps) {
  const retired = jobDescription?.status === "RETIRED";
  const action = jobDescription ? updateJobDescription : createJobDescription;
  const [state, formAction, pending] = useActionState(action, initialState);
  const mergedNarrative = useMemo(
    () =>
      jobDescription
        ? mergeNarrativeWithCriteria({
            qualifications: jobDescription.qualifications,
            requiredExperience: jobDescription.requiredExperience,
            knowledgeSkillsAbilities: jobDescription.knowledgeSkillsAbilities,
            criteria: jobDescription.criteria,
          })
        : {
            qualifications: "",
            requiredExperience: "",
            knowledgeSkillsAbilities: "",
            otherResponsibilities: "",
          },
    [jobDescription],
  );
  const [dutyGroups, setDutyGroups] = useState<DutyGroupRow[]>(() => {
    const groups = jobDescription
      ? dutyGroupsFromCriteria(jobDescription.criteria)
      : [];
    return groups.length > 0
      ? groups
      : [{ rowId: "duty-group-1", heading: "", bullets: "" }];
  });

  const otherPositions = useMemo(
    () => orgOptions.positions.filter((item) => item.id !== position.id),
    [orgOptions.positions, position.id],
  );

  const positionsByDepartment = useMemo(() => {
    const groups = new Map<string, typeof otherPositions>();

    for (const option of otherPositions) {
      const current = groups.get(option.departmentName) ?? [];
      current.push(option);
      groups.set(option.departmentName, current);
    }

    return [...groups.entries()];
  }, [otherPositions]);

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    }

    if (state.status === "conflict") {
      toast.warning(state.message);
    }
  }, [state]);

  function updateDutyGroup(rowId: string, values: Partial<DutyGroupRow>) {
    setDutyGroups((current) =>
      current.map((group) =>
        group.rowId === rowId ? { ...group, ...values } : group,
      ),
    );
  }

  return (
    <form action={formAction}>
      <PageShell size="lg">
        <PeoplePageHeader
          title={
            jobDescription
              ? `Edit job description · Version ${jobDescription.versionNumber}`
              : "New job description"
          }
          description={`${position.title} · ${position.department.name}`}
          backHref={`/people/structure/positions/${position.id}/job-descriptions`}
          backLabel="Versions"
          actions={
            <FormPageActions
              cancelHref={`/people/structure/positions/${position.id}/job-descriptions`}
            >
              <Button type="submit" disabled={pending}>
                <Save />
                {pending ? "Saving…" : "Save job description"}
              </Button>
            </FormPageActions>
          }
        />

        <input type="hidden" name="positionId" value={position.id} />
        <input
          type="hidden"
          name="positionUpdatedAt"
          value={position.updatedAt}
        />

        {jobDescription && (
          <>
            <input type="hidden" name="id" value={jobDescription.id} />
            <input
              type="hidden"
              name="updatedAt"
              value={jobDescription.updatedAt}
            />
          </>
        )}

        {state.status !== "idle" && (
          <div className="border-y border-destructive/40 bg-destructive/5 py-3 text-sm text-destructive">
            {state.message}
          </div>
        )}

        {retired ? (
          <p className="text-sm text-muted-foreground">
            This version is retired. Document text is locked; organisation lines
            can still be updated for the live position.
          </p>
        ) : (
          <FieldHint className="mt-0">
            Complete the same sections as the printed job description. Saving
            updates this role across the organisation chart, employee file, and
            My Profile.
          </FieldHint>
        )}

        <fieldset disabled={retired} className="contents">
          <section>
            <h2 className="mb-4 text-sm font-semibold tracking-wide uppercase">
              Document header
            </h2>

            <div className="grid gap-5 md:grid-cols-2">
              <div className="md:col-span-2">
                <label className="text-sm font-medium" htmlFor="title">
                  Job title
                </label>
                <Input
                  id="title"
                  name="title"
                  defaultValue={jobDescription?.title ?? position.title}
                  className="mt-2"
                  required={!retired}
                />
              </div>
            </div>
          </section>
        </fieldset>

        <section>
          <h2 className="mb-4 text-sm font-semibold tracking-wide uppercase">
            Organisation lines
          </h2>
          <FieldHint className="mb-4 mt-0">
            Pick live departments and positions. These lines update the
            organisation chart and every job description for this role.
          </FieldHint>

          <div className="grid gap-5 md:grid-cols-2">
            <div>
              <label className="text-sm font-medium" htmlFor="departmentId">
                Department
              </label>
              <select
                id="departmentId"
                name="departmentId"
                defaultValue={position.department.id}
                className="mt-2 flex h-9 w-full border border-input bg-transparent px-3 text-sm"
                required
              >
                {orgOptions.departments.map((department) => (
                  <option key={department.id} value={department.id}>
                    {department.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-sm font-medium" htmlFor="subDepartmentId">
                Sub-department
              </label>
              <select
                id="subDepartmentId"
                name="subDepartmentId"
                defaultValue={position.subDepartmentId ?? ""}
                className="mt-2 flex h-9 w-full border border-input bg-transparent px-3 text-sm"
              >
                <option value="">None</option>
                {orgOptions.departments.map((department) => (
                  <option key={department.id} value={department.id}>
                    {department.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                className="text-sm font-medium"
                htmlFor="reportsToPositionId"
              >
                Reports to
              </label>
              <select
                id="reportsToPositionId"
                name="reportsToPositionId"
                defaultValue={position.reportsToPositionId ?? ""}
                className="mt-2 flex h-9 w-full border border-input bg-transparent px-3 text-sm"
              >
                <option value="">No reporting position — top level</option>
                {otherPositions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {formatOrgPositionLabel(option)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                className="text-sm font-medium"
                htmlFor="headOfDepartmentPositionId"
              >
                Head of department
              </label>
              <select
                id="headOfDepartmentPositionId"
                name="headOfDepartmentPositionId"
                defaultValue={position.headOfDepartmentPositionId ?? ""}
                className="mt-2 flex h-9 w-full border border-input bg-transparent px-3 text-sm"
              >
                <option value="">Same as reports to</option>
                {otherPositions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {formatOrgPositionLabel(option)}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <p className="text-sm font-medium">Supervision provided to</p>
              <FieldHint className="mt-1">
                Positions checked here will report to this role across the
                organisation.
              </FieldHint>
              {positionsByDepartment.length === 0 ? (
                <p className="mt-2 text-sm text-muted-foreground">
                  No other positions are available to supervise.
                </p>
              ) : (
                <div className="mt-3 max-h-72 space-y-4 overflow-y-auto border border-border p-3">
                  {positionsByDepartment.map(([departmentName, options]) => (
                    <div key={departmentName}>
                      <p className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                        {departmentName}
                      </p>
                      <div className="space-y-2">
                        {options.map((option) => (
                          <label
                            key={option.id}
                            className="flex items-start gap-2 text-sm"
                          >
                            <input
                              type="checkbox"
                              name="supervisedPositionIds"
                              value={option.id}
                              defaultChecked={position.supervisedPositionIds.includes(
                                option.id,
                              )}
                              className="mt-0.5 size-4"
                            />
                            <span>{formatOrgPositionLabel(option)}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>

        <fieldset disabled={retired} className="contents">
          <section>
            <h2 className="mb-4 text-sm font-semibold tracking-wide uppercase">
              Job summary
            </h2>
            <Textarea
              name="summary"
              defaultValue={jobSummaryValue(jobDescription)}
              rows={5}
              className="mt-2"
            />
          </section>

          <section>
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold tracking-wide uppercase">
                  Primary duties &amp; responsibilities
                </h2>
                <FieldHint className="mt-1">
                  Add a group heading, then one duty per line — the same layout
                  as the printed document.
                </FieldHint>
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  setDutyGroups((current) => [
                    ...current,
                    createEmptyDutyGroup(),
                  ])
                }
              >
                <Plus />
                Add duty group
              </Button>
            </div>

            <div className="space-y-6">
              {dutyGroups.map((group, index) => (
                <article
                  key={group.rowId}
                  className="space-y-4 border-b border-border pb-6"
                >
                  <input
                    type="hidden"
                    name="dutyGroupRowIds"
                    value={group.rowId}
                  />
                  <div>
                    <label className="text-sm font-medium">
                      Group {index + 1} heading
                    </label>
                    <Input
                      name={`dutyHeading:${group.rowId}`}
                      value={group.heading}
                      onChange={(event) =>
                        updateDutyGroup(group.rowId, {
                          heading: event.target.value,
                        })
                      }
                      className="mt-2"
                      placeholder="e.g. User Support, Training and Service Desk Coordination"
                    />
                  </div>
                  <div>
                    <label className="text-sm font-medium">
                      Duties in this group
                    </label>
                    <Textarea
                      name={`dutyBullets:${group.rowId}`}
                      value={group.bullets}
                      onChange={(event) =>
                        updateDutyGroup(group.rowId, {
                          bullets: event.target.value,
                        })
                      }
                      rows={6}
                      className="mt-2"
                      placeholder="One duty per line"
                    />
                  </div>
                  {dutyGroups.length > 1 ? (
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      onClick={() =>
                        setDutyGroups((current) =>
                          current.filter((item) => item.rowId !== group.rowId),
                        )
                      }
                    >
                      <Trash2 />
                      Remove group
                    </Button>
                  ) : null}
                </article>
              ))}
            </div>
          </section>

          <section>
            <h2 className="mb-4 text-sm font-semibold tracking-wide uppercase">
              Key performance indicators
            </h2>
            <FieldHint className="mb-2 mt-0">One indicator per line.</FieldHint>
            <Textarea
              name="kpiLines"
              defaultValue={
                jobDescription
                  ? kpiLinesFromCriteria(jobDescription.criteria)
                  : ""
              }
              rows={7}
              className="mt-2"
            />
          </section>

          <section>
            <h2 className="mb-4 text-sm font-semibold tracking-wide uppercase">
              Working conditions
            </h2>
            <FieldHint className="mb-2 mt-0">One item per line.</FieldHint>
            <Textarea
              name="workingConditions"
              defaultValue={jobDescription?.workingConditions ?? ""}
              rows={5}
              className="mt-2"
            />
          </section>

          <section>
            <h2 className="mb-4 text-sm font-semibold tracking-wide uppercase">
              Decision-making authority
            </h2>
            <FieldHint className="mb-2 mt-0">One item per line.</FieldHint>
            <Textarea
              name="decisionMakingAuthority"
              defaultValue={jobDescription?.decisionMakingAuthority ?? ""}
              rows={5}
              className="mt-2"
            />
          </section>

          <section>
            <h2 className="mb-4 text-sm font-semibold tracking-wide uppercase">
              Qualifications &amp; experience
            </h2>
            <div className="grid gap-5 md:grid-cols-2">
              <div>
                <label className="text-sm font-medium">Qualifications</label>
                <Textarea
                  name="qualifications"
                  defaultValue={mergedNarrative.qualifications}
                  rows={6}
                  className="mt-2"
                />
              </div>
              <div>
                <label className="text-sm font-medium">
                  Required experience
                </label>
                <Textarea
                  name="requiredExperience"
                  defaultValue={mergedNarrative.requiredExperience}
                  rows={6}
                  className="mt-2"
                />
              </div>
            </div>
          </section>

          <section>
            <h2 className="mb-4 text-sm font-semibold tracking-wide uppercase">
              Knowledge, skills and abilities
            </h2>
            <FieldHint className="mb-2 mt-0">One item per line.</FieldHint>
            <Textarea
              name="knowledgeSkillsAbilities"
              defaultValue={mergedNarrative.knowledgeSkillsAbilities}
              rows={6}
              className="mt-2"
            />
          </section>

          <section>
            <h2 className="mb-4 text-sm font-semibold tracking-wide uppercase">
              Confidentiality, ethics and conduct
            </h2>
            <Textarea
              name="confidentiality"
              defaultValue={jobDescription?.confidentiality ?? ""}
              rows={5}
              className="mt-2"
            />
          </section>

          <section>
            <h2 className="mb-4 text-sm font-semibold tracking-wide uppercase">
              Other responsibilities
            </h2>
            <FieldHint className="mb-2 mt-0">
              Optional. One item per line.
            </FieldHint>
            <Textarea
              name="otherResponsibilities"
              defaultValue={mergedNarrative.otherResponsibilities}
              rows={4}
              className="mt-2"
            />
          </section>

          <section>
            <h2 className="mb-4 text-sm font-semibold tracking-wide uppercase">
              Revisions
            </h2>
            <FieldHint className="mb-2 mt-0">
              Leave blank to use the standard management-reserve wording.
            </FieldHint>
            <Textarea
              name="revisionsNote"
              defaultValue={jobDescription?.revisionsNote ?? ""}
              rows={3}
              className="mt-2"
            />
          </section>

          <section>
            <h2 className="mb-4 text-sm font-semibold tracking-wide uppercase">
              Effective dates
            </h2>
            <div className="grid gap-5 md:grid-cols-2">
              <div>
                <label className="text-sm font-medium">Effective from</label>
                <Input
                  name="effectiveFrom"
                  type="date"
                  defaultValue={
                    jobDescription?.effectiveFrom ?? todayInputValue()
                  }
                  className="mt-2"
                  required={!retired}
                />
              </div>
              <div>
                <label className="text-sm font-medium">Effective until</label>
                <Input
                  name="effectiveUntil"
                  type="date"
                  defaultValue={jobDescription?.effectiveUntil ?? ""}
                  className="mt-2"
                />
              </div>
            </div>
          </section>
        </fieldset>

        <footer className="flex justify-end border-t border-border pt-5">
          <Button type="submit" disabled={pending}>
            <Save />
            {pending ? "Saving…" : "Save job description"}
          </Button>
        </footer>
      </PageShell>
    </form>
  );
}
