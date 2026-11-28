"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

import { employeeLifecycleHref } from "@/src/modules/hr/lib/employee-lifecycle-href";

/**
 * Old Overview deep links (`#lifecycle`) redirect to the hire / exit page.
 */
export function EmployeeLifecycleHashRedirect({
  employeeId,
}: {
  employeeId: string;
}) {
  const router = useRouter();

  useEffect(() => {
    if (typeof window === "undefined") return;
    const hash = window.location.hash.replace(/^#/, "");
    if (
      hash !== "lifecycle" &&
      hash !== "onboarding" &&
      hash !== "offboarding"
    ) {
      return;
    }
    router.replace(
      employeeLifecycleHref(
        employeeId,
        hash as "lifecycle" | "onboarding" | "offboarding",
      ),
    );
  }, [employeeId, router]);

  return null;
}
