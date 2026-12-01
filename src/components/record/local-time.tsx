"use client";

import { useEffect, useState } from "react";

function format(timeZone: string, now: Date): string {
  return new Intl.DateTimeFormat("en-TT", {
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  }).format(now);
}

/** Current time in a time zone, refreshed every minute. */
export function LocalTime({ timeZone }: { timeZone: string }) {
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- clock starts after mount (no SSR mismatch)
    setNow(new Date());
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <span suppressHydrationWarning>
      {now ? format(timeZone, now) : "—"} local time
    </span>
  );
}
