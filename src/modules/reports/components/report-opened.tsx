"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

/** Tells the server which report is on screen. Sent from the page itself, so a prefetch never counts. */
export function ReportOpened() {
  const pathname = usePathname();
  useEffect(() => {
    // Reports, the overview and the print views are not reports of their own.
    if (pathname.split("/").length < 4 || pathname.endsWith("/print")) return;
    navigator.sendBeacon?.("/api/reports/opened", new Blob([JSON.stringify({ path: pathname })], { type: "application/json" }));
  }, [pathname]);
  return null;
}
