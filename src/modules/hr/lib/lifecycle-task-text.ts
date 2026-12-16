import { formatDisplayDate } from "@/src/lib/format";
import type { MyLifecycleTask } from "@/src/modules/hr/data/get-my-lifecycle-tasks";

/** What a joining or leaving task asks of you, in the words To do and Home both use. */
export function lifecycleTaskText(task: MyLifecycleTask): string {
  return LIFECYCLE_TEXT[task.state](task);
}

const LIFECYCLE_TEXT: Record<MyLifecycleTask["state"], (task: MyLifecycleTask) => string> = {
  TODO: (t) =>
    t.canFinish
      ? t.why === "shared"
        ? "Do this, then mark it done. It is shared with others in your department or role; it leaves everyone's list once one of you has done it."
        : "Do this, then mark it done."
      : t.closesWhen.length
        ? `This closes by itself when: ${t.closesWhen.join("; ")}. It can take up to 15 minutes.`
        : t.link?.href.endsWith("/lifecycle")
          ? "Open the case to do this step and mark it done."
          : "Do this, then let HR know. HR marks this step done.",
  CHECK: () => "Someone says this is done. Check it, then confirm or send it back.",
  HR_BLOCKED: () => "Something is in the way. Sort it out, then open the case and unblock the task.",
  WAITING: () => "You have done your part. Someone in HR now has to check it.",
  BLOCKED: () => "HR has been told that something is in the way.",
  PUT_OFF: (t) => `Put off until ${t.deferredUntil ? formatDisplayDate(t.deferredUntil) : "later"}. It comes back to your To do then.`,
  EARLIER_STEP: () => "An earlier step has to be done first. It moves to your To do after that.",
  DONE: () => "This is done.",
};
