"use client";

import { todayIsoDate } from "@/src/lib/today";
import { useState } from "react";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatDisplayDate } from "@/src/lib/format";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { AssetAssignmentDatesForm } from "@/src/modules/assets/components/asset-assign-return-forms";
import type { AssetDetail } from "@/src/modules/assets/data/get-assets";
import { labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";
import { employeeDisplayName } from "@/src/modules/assets/lib/employee-label";
import { assetHolderAssetsHref } from "@/src/modules/assets/lib/asset-holder";
import { BoardHolderChip } from "@/src/modules/assets/components/board-holder-chip";
import { formatHistoricalDate } from "@/src/modules/assets/lib/asset-certainty";

type Assignment = AssetDetail["assignments"][number];

/** Inclusive calendar days held; open assignments use today. */
function custodyDays(outDate: string, backDate: string | null): number | null {
  const start = new Date(`${outDate}T00:00:00`);
  const end = backDate
    ? new Date(`${backDate}T00:00:00`)
    : new Date(`${todayIsoDate()}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return null;
  }
  const ms = end.getTime() - start.getTime();
  if (ms < 0) return null;
  return Math.floor(ms / (1000 * 60 * 60 * 24)) + 1;
}

/**
 * Custody timeline — every time this asset went out and came back.
 */
export function AssetMovementHistory({
  assetId,
  assignments,
  canManage,
  registeredAt = null,
}: {
  assetId: string;
  assignments: Assignment[];
  canManage: boolean;
  /** Asset.createdAt. Shown as the register event, not a custody row. */
  registeredAt?: string | null;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);

  return (
    <div>
      <SectionHeading>Asset timeline</SectionHeading>
      <p className="mt-1 mb-5 text-sm text-muted-foreground">
        Custody records only. Each row is an assignment.
      </p>
      {assignments.length === 0 && !registeredAt ? (
        <p className="text-sm text-muted-foreground">
          No movements recorded yet.
        </p>
      ) : (
        <ol className="relative space-y-0 border-l border-border/80 ml-2 pl-6">
          {assignments.map((assignment, index) => {
            const outDate = assignment.assignedAt.slice(0, 10);
            const backDate = assignment.returnedAt?.slice(0, 10) ?? null;
            // Days held only count from an exact start (phase C).
            const isHistorical = Boolean(assignment.originalAssignedPrecision);
            const daysHeld = isHistorical ? null : custodyDays(outDate, backDate);
            const isEditing = editingId === assignment.id;
            const isCurrent = !backDate;

            return (
              <li key={assignment.id} className="relative pb-8 last:pb-0">
                <span
                  className={cn(
                    "absolute -left-[1.55rem] top-1.5 size-2.5 rounded-full ring-4 ring-background",
                    isCurrent
                      ? "bg-primary"
                      : index === 0
                        ? "bg-foreground/50"
                        : "bg-muted-foreground/40",
                  )}
                  aria-hidden
                />
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  {assignment.employee ? (
                    <span className="inline-flex flex-wrap items-baseline gap-1.5">
                      <Link
                        href={assetHolderAssetsHref(assignment.employee)}
                        className="font-medium underline-offset-2 hover:underline"
                      >
                        {employeeDisplayName(assignment.employee)}
                        <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                          #{assignment.employee.employeeNumber}
                        </span>
                      </Link>
                      <BoardHolderChip holder={assignment.employee} />
                    </span>
                  ) : assignment.location ? (
                    <span className="font-medium">
                      Office · {assignment.location.name}
                      <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                        {assignment.location.code}
                      </span>
                    </span>
                  ) : (
                    <span className="font-medium text-muted-foreground">
                      Unknown custodian
                    </span>
                  )}
                  <div className="flex items-center gap-2">
                    {isCurrent ? (
                      <Badge variant="secondary">Out now</Badge>
                    ) : null}
                    <span className="text-xs text-muted-foreground">
                      {labelAssetEnum(assignment.assignmentType)}
                    </span>
                  </div>
                </div>
                <dl className="mt-2 grid gap-1 text-xs text-muted-foreground sm:grid-cols-2">
                  <div>
                    <span className="font-medium text-foreground">Out · </span>
                    {isHistorical
                      ? `${formatHistoricalDate(assignment.originalAssignedOn, assignment.originalAssignedPrecision)} (recorded ${formatDisplayDate(outDate)})`
                      : formatDisplayDate(outDate)}
                    {assignment.conditionAtIssue
                      ? ` · ${labelAssetEnum(assignment.conditionAtIssue)}`
                      : ""}
                  </div>
                  <div>
                    <span className="font-medium text-foreground">Back · </span>
                    {backDate
                      ? `${formatDisplayDate(backDate)}${
                          assignment.conditionAtReturn
                            ? ` · ${labelAssetEnum(assignment.conditionAtReturn)}`
                            : ""
                        }`
                      : assignment.location
                        ? "Still at location"
                        : "Still with employee"}
                  </div>
                  {assignment.receiptAcknowledgedAt ? (
                    <div className="sm:col-span-2">
                      <span className="font-medium text-foreground">
                        Receipt ·{" "}
                      </span>
                      Acknowledged{" "}
                      {formatDisplayDate(
                        assignment.receiptAcknowledgedAt.slice(0, 10),
                      )}
                    </div>
                  ) : null}
                  {assignment.expectedReturnAt ? (
                    <div className="sm:col-span-2">
                      <span className="font-medium text-foreground">
                        Due ·{" "}
                      </span>
                      {formatDisplayDate(assignment.expectedReturnAt)}
                      {isCurrent &&
                      new Date(
                        `${assignment.expectedReturnAt}T00:00:00.000Z`,
                      ).getTime() <
                        new Date(
                          `${todayIsoDate()}T00:00:00.000Z`,
                        ).getTime() ? (
                        <Badge variant="destructive" className="ml-2">
                          Overdue
                        </Badge>
                      ) : null}
                    </div>
                  ) : null}
                  {daysHeld != null ? (
                    <div className="sm:col-span-2">
                      Held {daysHeld} day{daysHeld === 1 ? "" : "s"}
                    </div>
                  ) : null}
                </dl>
                {assignment.notes ? (
                  <p className="mt-2 text-xs text-muted-foreground">
                    {assignment.notes}
                  </p>
                ) : null}
                {canManage ? (
                  isEditing ? (
                    <div className="mt-3">
                      <AssetAssignmentDatesForm
                        assetId={assetId}
                        assignmentId={assignment.id}
                        assignedAt={outDate}
                        expectedReturnAt={assignment.expectedReturnAt}
                        returnedAt={backDate}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="mt-1"
                        onClick={() => setEditingId(null)}
                      >
                        Cancel
                      </Button>
                    </div>
                  ) : (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="mt-2"
                      onClick={() => setEditingId(assignment.id)}
                    >
                      Correct dates
                    </Button>
                  )
                ) : null}
              </li>
            );
          })}
          {registeredAt ? (
            <li className="relative pb-0">
              <span
                className="absolute -left-[1.55rem] top-1.5 size-2.5 rounded-full bg-muted-foreground/40 ring-4 ring-background"
                aria-hidden
              />
              <p className="font-medium">Registered</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Added to the register {formatDisplayDate(registeredAt.slice(0, 10))}
              </p>
            </li>
          ) : null}
        </ol>
      )}
    </div>
  );
}
