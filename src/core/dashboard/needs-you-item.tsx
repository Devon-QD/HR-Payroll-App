import {
  Bell,
  CalendarDays,
  ClipboardCheck,
  FileClock,
  FileText,
  Hourglass,
  Package,
  UserCheck,
} from "lucide-react";

import type { NeedsYouAction, NeedsYouCategoryId } from "@/src/core/dashboard/get-needs-you-actions";
import { dueLabel, dueTone } from "@/src/core/dashboard/needs-you-queue";
import { PersonAvatar } from "@/src/core/dashboard/person-avatar";

const CATEGORY_ICON: Record<NeedsYouCategoryId, typeof Bell> = {
  leave: CalendarDays,
  contracts: FileText,
  probation: Hourglass,
  documents: FileClock,
  assets: Package,
  changes: UserCheck,
  lifecycle: ClipboardCheck,
  personal: CalendarDays,
  "follow-up": Bell,
};

/** The kind of work, said before the date on the item in focus. */
const CATEGORY_WORD: Record<NeedsYouCategoryId, string> = {
  leave: "Leave",
  contracts: "Contract",
  probation: "Probation",
  documents: "Document",
  assets: "Asset",
  changes: "Change request",
  lifecycle: "Joining and leaving",
  personal: "Your leave",
  "follow-up": "Follow-up",
};

function kindWord(action: NeedsYouAction): string {
  if (action.id.startsWith("stockreq-")) return "Stock request";
  return action.id.startsWith("stock-") ? "Stock" : CATEGORY_WORD[action.category];
}

/** The person's photo, or an icon for the kind of work. */
export function ItemMark({
  action,
  size = "small",
}: {
  action: NeedsYouAction;
  size?: "small" | "medium" | "large";
}) {
  if (action.personName) {
    return (
      <PersonAvatar
        name={action.personName}
        photoUrl={action.photoUrl}
        size={size}
        employeeId={action.employeeId}
      />
    );
  }
  const Icon = CATEGORY_ICON[action.category];
  return (
    <span className="nx-person-avatar" data-size={size} aria-hidden>
      <Icon />
    </span>
  );
}

export function DuePill({
  action,
  short = false,
  withKind = false,
}: {
  action: NeedsYouAction;
  short?: boolean;
  /** Says the kind of work first: "Probation · 24 days left". */
  withKind?: boolean;
}) {
  const days = action.dueInDays;
  const kind = withKind ? kindWord(action) : null;
  if (days === undefined && (short || action.urgency !== "high")) {
    return kind ? <span className="nx-focus-due">{kind}</span> : null;
  }
  const overdue = days !== undefined && days < 0;
  const when =
    days === undefined
      ? "Urgent"
      : short
        ? days > 0
          ? `${days}d`
          : days < 0
            ? `${-days}d late`
            : "Today"
        : overdue
          ? `Overdue · ${dueLabel(days)}`
          : dueLabel(days);
  return (
    <span className="nx-focus-due" data-tone={overdue ? "overdue" : dueTone(action)}>
      {kind ? `${kind} · ${when}` : when}
    </span>
  );
}
