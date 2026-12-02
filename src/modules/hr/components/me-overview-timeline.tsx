import { EmployeeTimelinePanel } from "@/src/modules/hr/components/employee-timeline-panel";
import { getMeEmployeeTimeline } from "@/src/modules/hr/data/get-employee-timeline";
import type { EmploymentSpanInput } from "@/src/modules/hr/lib/employee-employment-span";

/**
 * `/me` History tab — horizontal employment span + every activity event.
 */
export type MeOverviewTimelineProps = {
  /** ESS-safe span input — `offboardingHref` is always forced null on `/me`. */
  employment: EmploymentSpanInput;
};

/**
 * Self-service Timeline: same graph as HR Overview, without quick-action CTAs.
 * Request leave / Open file live elsewhere on `/me`; HR Overview keeps its own.
 */
export async function MeOverviewTimeline({
  employment,
}: MeOverviewTimelineProps) {
  const timeline = await getMeEmployeeTimeline();

  return (
    <div id="timeline" className="scroll-mt-24" data-slot="me-overview-timeline">
      <EmployeeTimelinePanel
        events={timeline.events}
        employment={{
          ...employment,
          leaves: timeline.leaves,
          renewals: timeline.renewals,
          lifecycle: timeline.lifecycle,
          offboardingHref: null,
        }}
        stickyActions
        limit={null}
      />
    </div>
  );
}
