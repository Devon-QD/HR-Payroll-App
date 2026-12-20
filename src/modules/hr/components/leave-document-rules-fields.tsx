"use client";

import { useState } from "react";
import Link from "next/link";
import { Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  ANY_DOCUMENT_LABEL,
  DEFAULT_DOCUMENT_DUE_DAYS,
  DEFAULT_DOCUMENT_REMINDER_DAYS,
  DEFAULT_MISSING_DOCUMENT_MODE_FOR_NEW_TYPES,
  describeLeaveDocumentRule,
  LEAVE_DOCUMENT_RULE_KINDS,
  LEAVE_DOCUMENT_RULE_LABELS,
  LEAVE_MISSING_DOCUMENT_LABELS,
  LEAVE_MISSING_DOCUMENT_MODES,
  type LeaveDocumentRule,
  type LeaveDocumentRuleKind,
  type LeaveMissingDocumentMode,
  type LeaveRuleMatch,
} from "@/src/modules/hr/lib/leave-document-rules";

export type LeaveDocumentKindOption = { id: string; name: string; isActive: boolean };

type RuleRow = {
  key: number;
  kind: LeaveDocumentRuleKind;
  days: string;
  count: string;
  dayBasis: "CHARGEABLE" | "CALENDAR";
  period: "LEAVE_YEAR" | "LAST_MONTHS";
  periodMonths: string;
  documentKindId: string;
};

const selectClass = "h-9 rounded-md border border-input bg-background px-2 text-sm";

function toRow(rule: LeaveDocumentRule, key: number): RuleRow {
  return {
    key,
    kind: rule.kind,
    days: rule.days == null ? "" : String(rule.days),
    count: rule.count == null ? "" : String(rule.count),
    dayBasis: rule.dayBasis,
    period: rule.period ?? "LEAVE_YEAR",
    periodMonths: rule.periodMonths == null ? "12" : String(rule.periodMonths),
    documentKindId: rule.documentKindId ?? "",
  };
}

function toSaved(row: RuleRow) {
  return {
    kind: row.kind,
    days: row.days,
    count: row.count,
    dayBasis: row.dayBasis,
    period: row.period,
    periodMonths: row.periodMonths,
    documentKindId: row.documentKindId || null,
  };
}

/**
 * The Documents part of a leave type: when a document is needed (rules that
 * look at one absence across requests, totals in a period, and so on), and
 * what happens while it is missing. Saved as JSON in one hidden field.
 */
export function LeaveDocumentRulesFields({
  rules,
  match,
  mode,
  dueDays,
  reminderDays,
  allowsWaiver,
  documentKinds,
  isNew,
  error,
  fieldErrors,
}: {
  rules: LeaveDocumentRule[];
  match: LeaveRuleMatch;
  mode: LeaveMissingDocumentMode | null;
  dueDays: number | null;
  reminderDays: number | null;
  allowsWaiver: boolean;
  documentKinds: LeaveDocumentKindOption[];
  isNew: boolean;
  error?: string;
  fieldErrors?: Record<string, string>;
}) {
  const [rows, setRows] = useState<RuleRow[]>(() => rules.map(toRow));
  const [nextKey, setNextKey] = useState(rules.length);
  const [missingMode, setMissingMode] = useState<LeaveMissingDocumentMode>(
    mode ?? (isNew ? DEFAULT_MISSING_DOCUMENT_MODE_FOR_NEW_TYPES : "BEFORE_SUBMIT"),
  );
  const kindName = (id: string) => documentKinds.find((kind) => kind.id === id)?.name ?? null;
  const update = (key: number, patch: Partial<RuleRow>) =>
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));

  return (
    <fieldset className="space-y-4 border-b border-border py-6" data-testid="leave-type-documents">
      <legend className="text-sm font-medium">Supporting documents</legend>
      <p className="text-xs text-muted-foreground">
        When someone has to bring a document for this leave. Requests next to each other (with a gap no longer than
        the one on{" "}
        <Link className="underline" href="/people/leave/rules">
          Leave rules
        </Link>
        ) count as one absence, so a certificate can be asked for even when the days were sent as several requests.
        No rules: no document is asked for.
      </p>
      <input type="hidden" name="documentRules" value={JSON.stringify(rows.map(toSaved))} />

      {rows.length > 0 ? (
        <ul className="space-y-3" data-testid="leave-document-rule-rows">
          {rows.map((row, index) => (
            <li key={row.key} className="space-y-2 rounded-lg border border-border p-3" data-testid="leave-document-rule-row">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="w-10 text-muted-foreground">{index === 0 ? "When" : match === "ALL" ? "and" : "or"}</span>
                <select
                  aria-label={`Rule ${index + 1}: what it looks at`}
                  className={selectClass}
                  value={row.kind}
                  onChange={(event) => update(row.key, { kind: event.target.value as LeaveDocumentRuleKind })}
                >
                  {LEAVE_DOCUMENT_RULE_KINDS.map((kind) => (
                    <option key={kind} value={kind}>
                      {LEAVE_DOCUMENT_RULE_LABELS[kind]}
                    </option>
                  ))}
                </select>
                {row.kind === "CONTINUOUS_OVER" || row.kind === "TOTAL_OVER" ? (
                  <>
                    <Input
                      aria-label={`Rule ${index + 1}: days`}
                      className="w-20"
                      inputMode="decimal"
                      value={row.days}
                      onChange={(event) => update(row.key, { days: event.target.value })}
                    />
                    <select
                      aria-label={`Rule ${index + 1}: which days`}
                      className={selectClass}
                      value={row.dayBasis}
                      onChange={(event) => update(row.key, { dayBasis: event.target.value as RuleRow["dayBasis"] })}
                    >
                      <option value="CHARGEABLE">leave days</option>
                      <option value="CALENDAR">calendar days</option>
                    </select>
                  </>
                ) : null}
                {row.kind === "ABSENCES_OVER" ? (
                  <Input
                    aria-label={`Rule ${index + 1}: absences`}
                    className="w-20"
                    inputMode="numeric"
                    value={row.count}
                    onChange={(event) => update(row.key, { count: event.target.value })}
                  />
                ) : null}
                {row.kind === "TOTAL_OVER" || row.kind === "ABSENCES_OVER" ? (
                  <>
                    <select
                      aria-label={`Rule ${index + 1}: period`}
                      className={selectClass}
                      value={row.period}
                      onChange={(event) => update(row.key, { period: event.target.value as RuleRow["period"] })}
                    >
                      <option value="LEAVE_YEAR">in the leave year</option>
                      <option value="LAST_MONTHS">in the last … months</option>
                    </select>
                    {row.period === "LAST_MONTHS" ? (
                      <Input
                        aria-label={`Rule ${index + 1}: months`}
                        className="w-16"
                        inputMode="numeric"
                        value={row.periodMonths}
                        onChange={(event) => update(row.key, { periodMonths: event.target.value })}
                      />
                    ) : null}
                  </>
                ) : null}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove rule ${index + 1}`}
                  onClick={() => setRows((current) => current.filter((item) => item.key !== row.key))}
                >
                  <Trash2 />
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-2 pl-12 text-sm">
                <span className="text-muted-foreground">Ask for</span>
                <select
                  aria-label={`Rule ${index + 1}: document`}
                  className={selectClass}
                  value={row.documentKindId}
                  onChange={(event) => update(row.key, { documentKindId: event.target.value })}
                >
                  <option value="">{ANY_DOCUMENT_LABEL} (any)</option>
                  {documentKinds.map((kind) => (
                    <option key={kind.id} value={kind.id}>
                      {kind.name}
                      {kind.isActive ? "" : " (no longer offered)"}
                    </option>
                  ))}
                </select>
              </div>
              <p className="pl-12 text-xs text-muted-foreground">
                {describeLeaveDocumentRule({
                  kind: row.kind,
                  days: row.days === "" ? null : Number(row.days),
                  count: row.count === "" ? null : Number(row.count),
                  dayBasis: row.dayBasis,
                  period: row.kind === "TOTAL_OVER" || row.kind === "ABSENCES_OVER" ? row.period : null,
                  periodMonths: Number(row.periodMonths) || null,
                  documentKindId: row.documentKindId || null,
                  documentKindName: row.documentKindId ? kindName(row.documentKindId) : null,
                })}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">No document is asked for.</p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid="leave-document-rule-add"
          onClick={() => {
            setRows((current) => [
              ...current,
              { key: nextKey, kind: "CONTINUOUS_OVER", days: "2", count: "3", dayBasis: "CHARGEABLE", period: "LEAVE_YEAR", periodMonths: "12", documentKindId: "" },
            ]);
            setNextKey((key) => key + 1);
          }}
        >
          <Plus />
          Add a rule
        </Button>
        <Link className="text-xs underline text-muted-foreground" href="/people/leave/document-kinds">
          Document kinds
        </Link>
      </div>
      {error ? <p className="text-xs text-destructive">{error}</p> : null}

      {rows.length > 1 ? (
        <div className="space-y-1 text-sm">
          <span className="text-muted-foreground">With more than one rule, a document is needed when</span>
          <label className="flex items-center gap-2">
            <input type="radio" name="documentRulesMatch" value="ANY" defaultChecked={match !== "ALL"} />
            any rule applies
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name="documentRulesMatch" value="ALL" defaultChecked={match === "ALL"} />
            all of the rules apply
          </label>
        </div>
      ) : (
        <input type="hidden" name="documentRulesMatch" value={match} />
      )}

      {rows.length > 0 ? (
        <div className="space-y-4">
          <div className="space-y-1 text-sm">
            <span className="text-muted-foreground">If the document is not there yet</span>
            {LEAVE_MISSING_DOCUMENT_MODES.map((option) => (
              <label key={option} className="flex items-center gap-2">
                <input
                  type="radio"
                  name="missingDocumentMode"
                  value={option}
                  checked={missingMode === option}
                  onChange={() => setMissingMode(option)}
                />
                {LEAVE_MISSING_DOCUMENT_LABELS[option]}
              </label>
            ))}
          </div>
          {missingMode !== "BEFORE_SUBMIT" ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-sm font-medium" htmlFor="documentDueDays">
                  Working days to bring it
                </label>
                <Input id="documentDueDays" name="documentDueDays" inputMode="numeric" defaultValue={dueDays ?? DEFAULT_DOCUMENT_DUE_DAYS} />
                <p className="text-xs text-muted-foreground">Counted from the day after the leave ends.</p>
                {fieldErrors?.documentDueDays ? <p className="text-xs text-destructive">{fieldErrors.documentDueDays}</p> : null}
              </div>
              <div className="space-y-1">
                <label className="text-sm font-medium" htmlFor="documentReminderDays">
                  Remind every (days)
                </label>
                <Input
                  id="documentReminderDays"
                  name="documentReminderDays"
                  inputMode="numeric"
                  defaultValue={reminderDays ?? DEFAULT_DOCUMENT_REMINDER_DAYS}
                />
                <p className="text-xs text-muted-foreground">0: no reminders before the due date.</p>
                {fieldErrors?.documentReminderDays ? <p className="text-xs text-destructive">{fieldErrors.documentReminderDays}</p> : null}
              </div>
            </div>
          ) : null}
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="allowsDocumentWaiver" className="mt-0.5 size-4" defaultChecked={allowsWaiver} />
            <span>
              <span className="block font-medium">HR may waive the document</span>
              <span className="block text-xs text-muted-foreground">
                For one request, with a reason. The reason and who waived it are kept on the request and in the audit log.
              </span>
            </span>
          </label>
        </div>
      ) : (
        <input type="hidden" name="missingDocumentMode" value={mode ?? ""} />
      )}
    </fieldset>
  );
}
