import { redirect } from "next/navigation";

/** Contract approval is one of the approval routes now; kept for old links. */
export default function MovedContractWorkflowPage() {
  redirect("/settings/approvals/contract-employment");
}
