import { NotFoundState } from "@/src/components/app/states/states";

/** Board members are payroll-only; the help desk is not offered to them. */
export function HelpDeskNotForBoard() {
  return (
    <NotFoundState
      title="Help desk not available"
      description="The HR, Accounts and Assets desks are for staff. Board matters go through the Board secretary."
    />
  );
}
