import { describe, expect, it } from "vitest";

import {
  deskHasEngaged,
  nextStatus,
  requesterRemoval,
} from "@/src/modules/communication/helpdesk/lib/help-desk-rules";

const base = { status: "OPEN" as const, firstRepliedAt: null, requesterUserId: "emp" };
const request = { kind: "REQUEST" as const, authorUserId: "emp" };

describe("has the desk engaged?", () => {
  it("not while only the requester has written", () => {
    expect(deskHasEngaged({ ...base, messages: [request, request] })).toBe(false);
  });

  it("not for the automatic assignment of a confidential ticket (no author)", () => {
    expect(deskHasEngaged({ ...base, messages: [request, { kind: "EVENT", authorUserId: null }] })).toBe(false);
  });

  it("yes after a desk reply, an internal note, or an action by a desk member", () => {
    expect(deskHasEngaged({ ...base, messages: [request, { kind: "REPLY", authorUserId: "hr" }] })).toBe(true);
    // An internal note counts, even though the requester never sees it.
    expect(deskHasEngaged({ ...base, messages: [request, { kind: "NOTE", authorUserId: "hr" }] })).toBe(true);
    // Assignment or priority change by a desk member.
    expect(deskHasEngaged({ ...base, messages: [request, { kind: "EVENT", authorUserId: "hr" }] })).toBe(true);
  });

  it("yes once the status moved or a first reply was recorded", () => {
    for (const status of ["IN_PROGRESS", "WAITING_ON_STAFF", "RESOLVED", "CLOSED"] as const) {
      expect(deskHasEngaged({ ...base, status, messages: [request] }), status).toBe(true);
    }
    expect(deskHasEngaged({ ...base, firstRepliedAt: new Date(), messages: [request] })).toBe(true);
  });
});

describe("requester delete / withdraw", () => {
  it("delete only for the requester, only while open and untouched", () => {
    expect(requesterRemoval({ viewerIsRequester: true, status: "OPEN", engaged: false })).toEqual({ canDelete: true, canWithdraw: false });
    expect(requesterRemoval({ viewerIsRequester: true, status: "OPEN", engaged: true })).toEqual({ canDelete: false, canWithdraw: true });
    expect(requesterRemoval({ viewerIsRequester: false, status: "OPEN", engaged: false })).toEqual({ canDelete: false, canWithdraw: false });
  });

  it("withdraw once engaged, while not resolved or closed", () => {
    expect(requesterRemoval({ viewerIsRequester: true, status: "IN_PROGRESS", engaged: true }).canWithdraw).toBe(true);
    expect(requesterRemoval({ viewerIsRequester: true, status: "WAITING_ON_STAFF", engaged: true }).canWithdraw).toBe(true);
    for (const status of ["RESOLVED", "CLOSED"] as const) {
      expect(requesterRemoval({ viewerIsRequester: true, status, engaged: true }), status).toEqual({ canDelete: false, canWithdraw: false });
    }
    // A desk handler never gets either.
    expect(requesterRemoval({ viewerIsRequester: false, status: "IN_PROGRESS", engaged: true }).canWithdraw).toBe(false);
  });

  it("withdrawing closes; not from resolved or closed", () => {
    expect(nextStatus("IN_PROGRESS", "WITHDRAW")).toBe("CLOSED");
    expect(nextStatus("WAITING_ON_STAFF", "WITHDRAW")).toBe("CLOSED");
    expect(nextStatus("OPEN", "WITHDRAW")).toBe("CLOSED");
    expect(nextStatus("RESOLVED", "WITHDRAW")).toHaveProperty("error");
    expect(nextStatus("CLOSED", "WITHDRAW")).toHaveProperty("error");
  });
});
