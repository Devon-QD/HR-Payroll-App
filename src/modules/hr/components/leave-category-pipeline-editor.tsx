"use client";

import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { OverflowMenu } from "@/src/components/overflow-menu";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { UI_MOTION } from "@/src/config/ui-typography";
import type { WorkflowPositionOption } from "@/src/modules/hr/data/get-workflow-position-options";
import {
  DEFAULT_LEAVE_CATEGORY_PIPELINES,
  LEAVE_CATEGORY_PIPELINE_KEYS,
  LEAVE_MANAGE_CAPABILITY_CODE,
  LEAVE_PIPELINE_ASSIGNEE_KINDS,
  LEAVE_PIPELINE_KINDS,
  cloneLeaveCategoryPipeline,
  cloneLeaveCategoryPipelines,
  leaveCategoryPipelineGuidance,
  leaveCategoryPipelineKeyLabel,
  leaveCategoryPipelinePreviewLine,
  leavePipelineAssigneeKindLabel,
  leavePipelineKindLabel,
  leavePipelineTerminalForKind,
  type LeaveCategoryPipeline,
  type LeaveCategoryPipelineKey,
  type LeaveCategoryPipelineStep,
  type LeaveCategoryPipelines,
  type LeavePipelineAssigneeKind,
  type LeavePipelineKind,
} from "@/src/modules/hr/lib/leave-category-pipeline-api";

export type LeavePipelineCapabilityOption = {
  code: string;
  name: string;
};

type LeaveCategoryPipelineEditorProps = {
  pipelines: LeaveCategoryPipelines;
  onChange: (next: LeaveCategoryPipelines) => void;
  activeCategory: LeaveCategoryPipelineKey;
  onActiveCategoryChange: (key: LeaveCategoryPipelineKey) => void;
  positions: WorkflowPositionOption[];
  capabilities: LeavePipelineCapabilityOption[];
};

function emptyStep(): LeaveCategoryPipelineStep {
  return {
    assigneeKind: "IMMEDIATE_SUPERVISOR",
    capabilityCode: null,
    positionId: null,
    label: leavePipelineAssigneeKindLabel("IMMEDIATE_SUPERVISOR"),
  };
}

function normalizeStep(
  step: LeaveCategoryPipelineStep,
): LeaveCategoryPipelineStep {
  if (step.assigneeKind === "CAPABILITY") {
    return {
      ...step,
      capabilityCode: step.capabilityCode || LEAVE_MANAGE_CAPABILITY_CODE,
      positionId: null,
      label: step.label || leavePipelineAssigneeKindLabel("CAPABILITY"),
    };
  }

  if (step.assigneeKind === "POSITION") {
    return {
      ...step,
      capabilityCode: null,
      positionId: step.positionId || null,
      label: step.label || leavePipelineAssigneeKindLabel("POSITION"),
    };
  }

  return {
    ...step,
    capabilityCode: null,
    positionId: null,
    label: step.label || leavePipelineAssigneeKindLabel(step.assigneeKind),
  };
}

function terminalHint(kind: LeavePipelineKind): string {
  return leavePipelineTerminalForKind(kind) === "RECEIVED"
    ? "HR records the absence. The employee is told the days taken and the balance left."
    : "HR finishes the request. The employee is told it was approved, with the balance before and after.";
}

export function LeaveCategoryPipelineEditor({
  pipelines,
  onChange,
  activeCategory,
  onActiveCategoryChange,
  positions,
  capabilities,
}: LeaveCategoryPipelineEditorProps) {
  const pipeline = pipelines[activeCategory];
  const preview = leaveCategoryPipelinePreviewLine(pipeline);

  function updateActive(next: LeaveCategoryPipeline) {
    onChange({
      ...pipelines,
      [activeCategory]: cloneLeaveCategoryPipeline(next),
    });
  }

  function updateStep(
    index: number,
    patch: Partial<LeaveCategoryPipelineStep> & {
      assigneeKind?: LeavePipelineAssigneeKind;
    },
  ) {
    const steps = pipeline.steps.map((step, stepIndex) => {
      if (stepIndex !== index) {
        return step;
      }
      return normalizeStep({ ...step, ...patch });
    });
    updateActive({ ...pipeline, steps });
  }

  function moveStep(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= pipeline.steps.length) {
      return;
    }
    const steps = [...pipeline.steps];
    const [item] = steps.splice(index, 1);
    steps.splice(target, 0, item);
    updateActive({ ...pipeline, steps });
  }

  function removeStep(index: number) {
    if (pipeline.steps.length <= 1) {
      return;
    }
    updateActive({
      ...pipeline,
      steps: pipeline.steps.filter((_, stepIndex) => stepIndex !== index),
    });
  }

  function addStep() {
    updateActive({
      ...pipeline,
      steps: [...pipeline.steps, emptyStep()],
    });
  }

  function resetActiveToDefault() {
    updateActive(DEFAULT_LEAVE_CATEGORY_PIPELINES[activeCategory]);
  }

  function resetAllToDefaults() {
    onChange(cloneLeaveCategoryPipelines(DEFAULT_LEAVE_CATEGORY_PIPELINES));
  }

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <SectionHeading>Category pipelines</SectionHeading>
          <p className="mt-1 text-sm text-muted-foreground">
            Default path is one supervisory action, then HR. Leave types inherit
            the pipeline for their category. Entitlements stay on the contract
            year — this page only configures who must act.
          </p>
        </div>
        <OverflowMenu
          label="Pipeline actions"
          items={[
            {
              key: "reset-active",
              label: `Reset ${leaveCategoryPipelineKeyLabel(activeCategory)} to default`,
              onSelect: resetActiveToDefault,
            },
            {
              key: "reset-all",
              label: "Reset all categories to defaults",
              onSelect: resetAllToDefaults,
              separatorBefore: true,
            },
            {
              key: "leave-types",
              label: "Manage leave types",
              href: "/people/leave/types",
              separatorBefore: true,
            },
          ]}
        />
      </div>

      <nav
        aria-label="Leave category pipelines"
        className="flex flex-wrap gap-1 border-b border-border/70 pb-3"
      >
        {LEAVE_CATEGORY_PIPELINE_KEYS.map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => onActiveCategoryChange(key)}
            aria-current={activeCategory === key ? "page" : undefined}
            className={cn(
              "rounded-md px-2.5 py-1.5 text-sm font-medium",
              UI_MOTION.control,
              activeCategory === key ? UI_MOTION.tabActive : UI_MOTION.tabIdle,
            )}
          >
            {leaveCategoryPipelineKeyLabel(key)}
          </button>
        ))}
      </nav>

      <p className="text-sm text-muted-foreground">
        {leaveCategoryPipelineGuidance(activeCategory)}
      </p>

      <div className="space-y-4 rounded-md border border-border/60 bg-card p-4">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <label
              className="text-sm font-medium"
              htmlFor={`pipeline-kind-${activeCategory}`}
            >
              How this leave finishes
            </label>
            <select
              id={`pipeline-kind-${activeCategory}`}
              value={pipeline.kind}
              onChange={(event) => {
                if (
                  LEAVE_PIPELINE_KINDS.includes(
                    event.target.value as LeavePipelineKind,
                  )
                ) {
                  updateActive({
                    ...pipeline,
                    kind: event.target.value as LeavePipelineKind,
                  });
                }
              }}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            >
              {LEAVE_PIPELINE_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {leavePipelineKindLabel(kind)}
                </option>
              ))}
            </select>
            <p className="text-xs text-muted-foreground">
              {terminalHint(pipeline.kind)}
            </p>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium">Preview</p>
            <p className="rounded-md border border-border/50 bg-muted/20 px-3 py-2 text-sm text-muted-foreground">
              {preview}
            </p>
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-medium">Ordered steps</p>
            <Button type="button" variant="outline" size="sm" onClick={addStep}>
              <Plus />
              Add step
            </Button>
          </div>

          <ol className="space-y-3">
            {pipeline.steps.map((step, index) => (
              <li
                key={`${activeCategory}-${index}-${step.assigneeKind}`}
                className="grid gap-3 rounded-md border border-border/50 bg-background/70 p-3 md:grid-cols-[auto_minmax(0,1fr)_auto]"
              >
                <div className="flex items-center gap-2 self-start pt-2">
                  <span className="inline-flex size-7 items-center justify-center rounded-md border border-border/70 text-xs font-semibold tabular-nums text-muted-foreground">
                    {index + 1}
                  </span>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5 sm:col-span-2">
                    <label className="text-xs font-medium text-muted-foreground">
                      Who acts
                    </label>
                    <select
                      value={step.assigneeKind}
                      onChange={(event) => {
                        const assigneeKind =
                          event.target.value as LeavePipelineAssigneeKind;
                        if (
                          !LEAVE_PIPELINE_ASSIGNEE_KINDS.includes(assigneeKind)
                        ) {
                          return;
                        }
                        updateStep(index, {
                          assigneeKind,
                          capabilityCode:
                            assigneeKind === "CAPABILITY"
                              ? LEAVE_MANAGE_CAPABILITY_CODE
                              : null,
                          positionId: null,
                          label: leavePipelineAssigneeKindLabel(assigneeKind),
                        });
                      }}
                      className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                    >
                      {LEAVE_PIPELINE_ASSIGNEE_KINDS.map((kind) => (
                        <option key={kind} value={kind}>
                          {leavePipelineAssigneeKindLabel(kind)}
                        </option>
                      ))}
                    </select>
                  </div>

                  {step.assigneeKind === "CAPABILITY" ? (
                    <div className="space-y-1.5 sm:col-span-2">
                      <label className="text-xs font-medium text-muted-foreground">
                        Capability
                      </label>
                      <select
                        value={step.capabilityCode ?? ""}
                        onChange={(event) =>
                          updateStep(index, {
                            capabilityCode: event.target.value || null,
                          })
                        }
                        className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                      >
                        <option value="">Select capability…</option>
                        {capabilities.map((capability) => (
                          <option key={capability.code} value={capability.code}>
                            {capability.name} ({capability.code})
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : null}

                  {step.assigneeKind === "POSITION" ? (
                    <div className="space-y-1.5 sm:col-span-2">
                      <label className="text-xs font-medium text-muted-foreground">
                        Position
                      </label>
                      <select
                        value={step.positionId ?? ""}
                        onChange={(event) =>
                          updateStep(index, {
                            positionId: event.target.value || null,
                          })
                        }
                        className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                      >
                        <option value="">Select position…</option>
                        {positions.map((position) => (
                          <option key={position.id} value={position.id}>
                            {position.title}
                            {position.departmentName
                              ? ` · ${position.departmentName}`
                              : ""}
                            {position.holderName
                              ? ` · ${position.holderName}`
                              : " · Vacant"}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : null}

                  <div className="space-y-1.5 sm:col-span-2">
                    <label className="text-xs font-medium text-muted-foreground">
                      Label (optional)
                    </label>
                    <input
                      type="text"
                      value={step.label ?? ""}
                      onChange={(event) =>
                        updateStep(index, {
                          label: event.target.value.trim() || null,
                        })
                      }
                      className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                      placeholder={leavePipelineAssigneeKindLabel(
                        step.assigneeKind,
                      )}
                    />
                  </div>
                </div>

                <div className="flex items-start gap-1 justify-self-end">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label="Move step up"
                    disabled={index === 0}
                    onClick={() => moveStep(index, -1)}
                  >
                    <ArrowUp />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label="Move step down"
                    disabled={index === pipeline.steps.length - 1}
                    onClick={() => moveStep(index, 1)}
                  >
                    <ArrowDown />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label="Remove step"
                    disabled={pipeline.steps.length <= 1}
                    onClick={() => removeStep(index)}
                  >
                    <Trash2 />
                  </Button>
                </div>
              </li>
            ))}
          </ol>
        </div>

        <label className="flex items-start gap-3 border-t border-border/60 pt-4 text-sm">
          <input
            type="checkbox"
            className="mt-0.5 size-4"
            checked={pipeline.returnToDutyRequired === true}
            onChange={(event) =>
              updateActive({
                ...pipeline,
                returnToDutyRequired: event.target.checked,
              })
            }
          />
          <span>
            <span className="font-medium">Confirm return to duty</span>
            <span className="mt-0.5 block text-xs text-muted-foreground">
              After HR finishes, the employee or HR confirms the person is back.
              Requests already submitted keep the rule they started with.
            </span>
          </span>
        </label>
      </div>
    </section>
  );
}
