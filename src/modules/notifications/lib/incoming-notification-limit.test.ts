import { describe, expect, it } from "vitest";

import { incomingNotificationsToAnnounce } from "./incoming-notification-limit";
import type { AppNotification } from "@/src/types/notifications";

function note(id: string): AppNotification {
  return {
    id,
    title: id,
    message: "",
    severity: "information",
    moduleSource: "notifications",
    createdAt: new Date().toISOString(),
    read: false,
  };
}

describe("incomingNotificationsToAnnounce", () => {
  it("caps stacked incoming toasts at two", () => {
    expect(
      incomingNotificationsToAnnounce([note("a"), note("b"), note("c")]).map(
        (item) => item.id,
      ),
    ).toEqual(["a", "b"]);
  });
});
