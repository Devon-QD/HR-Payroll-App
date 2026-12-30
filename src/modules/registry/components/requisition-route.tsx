import { DecisionForm } from "@/src/modules/governance/components/decision-forms";
import { GovernedRequestSection } from "@/src/modules/governance/components/governed-request-section";
import type { RequisitionDetail } from "@/src/modules/registry/services/registry-requisitions";

/** The decision and the steps of a requisition that follows an approval policy. */
export function RequisitionRoute({ detail }: { detail: Pick<RequisitionDetail, "route" | "over"> }) {
  if (!detail.route) return null;
  const { workflow, people } = detail.route;
  return (
    <>
      {workflow.act ? <DecisionForm act={workflow.act} /> : null}
      <GovernedRequestSection alsoTold="the Registry" workflow={workflow} people={people} intro={detail.over.length ? <p className="text-sm text-warning-ink">{detail.over.join(" ")}</p> : null} />
    </>
  );
}
