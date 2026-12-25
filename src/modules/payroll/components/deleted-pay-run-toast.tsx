"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

/** Says a run was deleted after its own page has gone. */
export function DeletedPayRunToast({ deletedRunNumber }: { deletedRunNumber: string | null }) {
  const router = useRouter();
  const shownRef = useRef(false);

  useEffect(() => {
    if (!deletedRunNumber || shownRef.current) return;
    shownRef.current = true;
    toast.success(`Pay run ${deletedRunNumber} deleted.`);
    router.replace("/payroll/runs");
  }, [deletedRunNumber, router]);

  return null;
}
