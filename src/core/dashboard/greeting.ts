import { APP_TIME_ZONE } from "@/src/lib/today";

/** Morning before noon, afternoon until 5, evening after that. */
export function greetingForHour(hour: number): string {
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

/** Hour 0–23 in the business time zone. */
export function hourInTimeZone(date: Date, timeZone: string = APP_TIME_ZONE): number {
  try {
    const part = new Intl.DateTimeFormat("en-GB", {
      hour: "numeric",
      hourCycle: "h23",
      timeZone,
    })
      .formatToParts(date)
      .find((item) => item.type === "hour");
    const hour = Number(part?.value ?? "0");
    return hour === 24 ? 0 : hour;
  } catch {
    return date.getUTCHours();
  }
}

export function localGreeting(date = new Date(), timeZone: string = APP_TIME_ZONE): string {
  return greetingForHour(hourInTimeZone(date, timeZone));
}

/** "Friday, 11 December" in the business time zone. */
export function localDateLabel(date = new Date(), timeZone: string = APP_TIME_ZONE): string {
  try {
    return new Intl.DateTimeFormat("en-TT", {
      weekday: "long",
      day: "numeric",
      month: "long",
      timeZone,
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat("en-TT", {
      weekday: "long",
      day: "numeric",
      month: "long",
      timeZone: "UTC",
    }).format(date);
  }
}
