"use client";

import { useState } from "react";

import { Input } from "@/components/ui/input";
import { CONTROL, ERROR, HINT, LABEL } from "@/src/modules/registry/components/ui";
import {
  CORRESPONDENCE_CHANNELS,
  CORRESPONDENCE_CHANNEL_LABELS,
  CORRESPONDENCE_DIRECTIONS,
  CORRESPONDENCE_DIRECTION_LABELS,
  DECISION_CLASSIFICATIONS,
  DECISION_CLASSIFICATION_LABELS,
  MEETING_STATUSES,
  MEETING_STATUS_LABELS,
} from "@/src/modules/registry/lib/registry-rules";

type Option = { id: string; name: string };
type Errors = Record<string, string | undefined>;

export type KindFieldOptions = {
  people: Option[];
  meetings: Option[];
  submissions: Option[];
};

/** Current values (record page) or defaults (generate form). */
export type KindFieldValues = Record<string, string | boolean | null | undefined>;

function str(values: KindFieldValues, key: string): string {
  const value = values[key];
  return typeof value === "string" ? value : "";
}

function Err({ errors, name }: { errors: Errors; name: string }) {
  return errors[name] ? <span className={ERROR}>{errors[name]}</span> : null;
}

export function CorrespondenceFields({ values, errors, people }: { values: KindFieldValues; errors: Errors; people: Option[] }) {
  const [direction, setDirection] = useState(str(values, "direction") || "INCOMING");
  const [responseRequired, setResponseRequired] = useState(values.responseRequired === true);
  const party = direction === "INCOMING" ? "From" : direction === "OUTGOING" ? "To" : "To (person or unit)";
  return (
    <div className="grid gap-4 sm:grid-cols-2" data-testid="correspondence-fields">
      <fieldset className="sm:col-span-2">
        <legend className={LABEL}>Direction</legend>
        <div className="mt-1.5 flex flex-wrap gap-4 text-sm">
          {CORRESPONDENCE_DIRECTIONS.map((option) => (
            <label key={option} className="inline-flex items-center gap-2">
              <input type="radio" name="direction" value={option} checked={direction === option} onChange={() => setDirection(option)} />
              {CORRESPONDENCE_DIRECTION_LABELS[option]}
            </label>
          ))}
        </div>
        <Err errors={errors} name="direction" />
      </fieldset>
      <label className={LABEL}>
        {party}: name
        <Input name="counterpartName" defaultValue={str(values, "counterpartName")} maxLength={200} className="mt-1.5" autoComplete="off" />
        <Err errors={errors} name="counterpartName" />
      </label>
      <label className={LABEL}>
        Organisation
        <Input name="counterpartOrganisation" defaultValue={str(values, "counterpartOrganisation")} maxLength={200} className="mt-1.5" autoComplete="off" />
      </label>
      <label className={LABEL}>
        Their reference <span className="font-normal text-muted-foreground">(optional)</span>
        <Input name="theirReference" defaultValue={str(values, "theirReference")} maxLength={120} className="mt-1.5" autoComplete="off" />
      </label>
      <label className={LABEL}>
        Dated <span className="font-normal text-muted-foreground">(on the letter)</span>
        <Input name="theirDate" type="date" defaultValue={str(values, "theirDate")} className="mt-1.5" />
        <Err errors={errors} name="theirDate" />
      </label>
      <label className={LABEL}>
        {direction === "INCOMING" ? "Received on" : "Sent on"}
        <Input name="transmittedOn" type="date" defaultValue={str(values, "transmittedOn")} className="mt-1.5" />
        <Err errors={errors} name="transmittedOn" />
      </label>
      <label className={LABEL}>
        How
        <select name="channel" defaultValue={str(values, "channel") || "LETTER"} className={CONTROL}>
          {CORRESPONDENCE_CHANNELS.map((option) => (
            <option key={option} value={option}>
              {CORRESPONDENCE_CHANNEL_LABELS[option]}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-start gap-2 text-sm sm:col-span-2">
        <input
          type="checkbox"
          name="responseRequired"
          checked={responseRequired}
          onChange={(event) => setResponseRequired(event.target.checked)}
          className="mt-1"
        />
        <span>
          A reply is needed
          <span className={HINT}>It shows under Awaiting reply until a reply is recorded, and the person handling it is reminded.</span>
        </span>
      </label>
      {responseRequired ? (
        <>
          <label className={LABEL}>
            Reply due by
            <Input name="responseDueDate" type="date" defaultValue={str(values, "responseDueDate")} className="mt-1.5" required />
            <Err errors={errors} name="responseDueDate" />
          </label>
          <label className={LABEL}>
            Handled by
            <select name="assignedToUserId" defaultValue={str(values, "assignedToUserId")} className={CONTROL}>
              <option value="">Not assigned</option>
              {people.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </select>
          </label>
        </>
      ) : null}
    </div>
  );
}

export function MeetingFields({ values, errors }: { values: KindFieldValues; errors: Errors }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2" data-testid="meeting-fields">
      <label className={LABEL}>
        Board, committee or council
        <Input name="bodyName" defaultValue={str(values, "bodyName")} maxLength={200} className="mt-1.5" placeholder="e.g. Board of Directors" required />
        <Err errors={errors} name="bodyName" />
      </label>
      <label className={LABEL}>
        Meeting number <span className="font-normal text-muted-foreground">(optional)</span>
        <Input name="meetingNumber" defaultValue={str(values, "meetingNumber")} maxLength={60} className="mt-1.5" placeholder="e.g. 12/2026" />
      </label>
      <label className={LABEL}>
        Date
        <Input name="meetingDate" type="date" defaultValue={str(values, "meetingDate")} className="mt-1.5" required />
        <Err errors={errors} name="meetingDate" />
      </label>
      <label className={LABEL}>
        Where <span className="font-normal text-muted-foreground">(optional)</span>
        <Input name="meetingLocation" defaultValue={str(values, "location")} maxLength={200} className="mt-1.5" />
      </label>
      <label className={LABEL}>
        Status
        <select name="meetingStatus" defaultValue={str(values, "status") || "SCHEDULED"} className={CONTROL}>
          {MEETING_STATUSES.map((option) => (
            <option key={option} value={option}>
              {MEETING_STATUS_LABELS[option]}
            </option>
          ))}
        </select>
      </label>
      <label className={LABEL}>
        Minutes confirmed on <span className="font-normal text-muted-foreground">(optional)</span>
        <Input name="minutesConfirmedOn" type="date" defaultValue={str(values, "minutesConfirmedOn")} className="mt-1.5" />
        <Err errors={errors} name="minutesConfirmedOn" />
      </label>
    </div>
  );
}

export function DecisionFields({
  values,
  errors,
  meetings,
  submissions,
}: {
  values: KindFieldValues;
  errors: Errors;
  meetings: Option[];
  submissions: Option[];
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2" data-testid="decision-fields">
      <label className={LABEL}>
        Taken at meeting
        <select name="meetingRecordId" defaultValue={str(values, "meetingRecordId")} className={CONTROL}>
          <option value="">Not recorded</option>
          {meetings.map((option) => (
            <option key={option.id} value={option.id}>
              {option.name}
            </option>
          ))}
        </select>
        {meetings.length === 0 ? <span className={HINT}>Set up a Meeting reference type to choose meetings here.</span> : null}
      </label>
      <label className={LABEL}>
        On submission <span className="font-normal text-muted-foreground">(optional)</span>
        <select name="submissionRecordId" defaultValue={str(values, "submissionRecordId")} className={CONTROL}>
          <option value="">None</option>
          {submissions.map((option) => (
            <option key={option.id} value={option.id}>
              {option.name}
            </option>
          ))}
        </select>
      </label>
      <label className={LABEL}>
        Put to the meeting
        <select name="classification" defaultValue={str(values, "classification") || "FOR_APPROVAL"} className={CONTROL}>
          {DECISION_CLASSIFICATIONS.map((option) => (
            <option key={option} value={option}>
              {DECISION_CLASSIFICATION_LABELS[option]}
            </option>
          ))}
        </select>
      </label>
      <label className={LABEL}>
        Agenda item number <span className="font-normal text-muted-foreground">(optional)</span>
        <Input name="agendaOrder" type="number" min={0} max={9999} defaultValue={str(values, "agendaOrder")} className="mt-1.5" />
        <Err errors={errors} name="agendaOrder" />
      </label>
      <p className="text-xs text-muted-foreground sm:col-span-2">The outcome, conditions and decision date go under the decision&apos;s details once it is taken.</p>
    </div>
  );
}

export const KIND_CARD_TITLES: Record<string, string> = {
  CORRESPONDENCE: "Correspondence",
  MEETING: "Meeting",
  DECISION: "Decision",
};

/** The details block for a kind, or nothing for General and Submission. */
export function KindFields({
  kind,
  values,
  errors,
  options,
}: {
  kind: string;
  values: KindFieldValues;
  errors: Errors;
  options: KindFieldOptions;
}) {
  if (kind === "CORRESPONDENCE") return <CorrespondenceFields values={values} errors={errors} people={options.people} />;
  if (kind === "MEETING") return <MeetingFields values={values} errors={errors} />;
  if (kind === "DECISION") return <DecisionFields values={values} errors={errors} meetings={options.meetings} submissions={options.submissions} />;
  return null;
}
