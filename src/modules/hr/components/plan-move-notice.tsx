import Link from "next/link";

import { Button } from "@/components/ui/button";

/** Someone with a position is moved by a planned change, not from the position's page. */
export function PlanMoveNotice({ employee, positionId }: { employee: { id: string; firstName: string; positionTitle: string | null }; positionId: string }) {
  return (
    <div className="space-y-3 rounded-lg border border-border p-4 text-sm">
      <p>{employee.firstName} is now {employee.positionTitle}. Plan the change first: you see what it affects, someone else approves it, and it takes effect on its own day.</p>
      <Button size="sm" nativeButton={false} render={<Link href={`/people/employees/${employee.id}/assignments/new?position=${positionId}`} />}>Plan the change</Button>
    </div>
  );
}
