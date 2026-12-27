import { describe, expect, it } from "vitest";

import { resolveEngineActorAuthority } from "@/src/modules/workflow/lib/actor-authority";
import { planReminderActions } from "@/src/modules/workflow/lib/escalation-planner";
import {
  DEFAULT_WORKFLOW_ENGINE_SETTINGS,
  parseWorkflowEngineSettings,
} from "@/src/modules/workflow/lib/workflow-engine-settings";

const NOW = new Date("2026-12-10T12:00:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3600_000);

describe("resolveEngineActorAuthority", () => {
  const base = {
    actorUserId: "u-a",
    actorEmployeeId: "e-a",
    actorPermissions: [] as string[],
    subjectEmployeeId: "e-s",
    subjectUserId: "u-s",
    task: { assigneeUserId: "u-a", capabilityCode: null },
    workflowKey: "leave",
    asOf: NOW,
    delegationsToActor: [],
    overrideCapability: "leave.manage",
  };

  it("blocks the subject even when assigned or holding override rights", () => {
    expect(
      resolveEngineActorAuthority({
        ...base,
        actorUserId: "u-s",
        actorEmployeeId: "e-s",
        actorPermissions: ["leave.manage"],
        task: { assigneeUserId: "u-s", capabilityCode: null },
      }).authority,
    ).toBe("self_blocked");
  });

  it("assigned", () => {
    expect(resolveEngineActorAuthority(base).authority).toBe("assigned");
  });

  it("delegate within dates; alternate only while the assignee is away", () => {
    const task = { assigneeUserId: "u-boss", capabilityCode: null };
    const delegation = {
      id: "d1",
      kind: "DELEGATION" as const,
      fromUserId: "u-boss",
      toUserId: "u-a",
      workflowKey: "leave",
      startsOn: hoursAgo(48),
      endsOn: null,
      revokedAt: null,
    };
    expect(
      resolveEngineActorAuthority({ ...base, task, delegationsToActor: [delegation] }),
    ).toEqual({ authority: "delegate", delegationId: "d1" });

    const alternate = { ...delegation, id: "a1", kind: "ALTERNATE" as const };
    expect(
      resolveEngineActorAuthority({ ...base, task, delegationsToActor: [alternate] }).authority,
    ).toBe("none");
    expect(
      resolveEngineActorAuthority({
        ...base,
        task,
        delegationsToActor: [alternate],
        unavailableUserIds: new Set(["u-boss"]),
      }).authority,
    ).toBe("delegate");
  });

  it("pool, override and none", () => {
    expect(
      resolveEngineActorAuthority({
        ...base,
        actorPermissions: ["leave.manage"],
        task: { assigneeUserId: null, capabilityCode: "leave.manage" },
      }).authority,
    ).toBe("pool");
    expect(
      resolveEngineActorAuthority({
        ...base,
        actorPermissions: ["leave.manage"],
        task: { assigneeUserId: "u-other", capabilityCode: null },
      }).authority,
    ).toBe("override");
    expect(
      resolveEngineActorAuthority({
        ...base,
        actorPermissions: ["leave.approve"],
        task: { assigneeUserId: "u-other", capabilityCode: null },
      }).authority,
    ).toBe("none");
  });
});

describe("planReminderActions", () => {
  const on = {
    ...DEFAULT_WORKFLOW_ENGINE_SETTINGS,
    remindersEnabled: true,
    escalationEnabled: true,
    reminderAfterHours: 24,
    escalateAfterHours: 72,
  };
  const task = (over: Partial<Parameters<typeof planReminderActions>[0][number]>) => ({
    id: "t",
    assigneeUserId: "u",
    activatedAt: hoursAgo(1),
    remindedAt: null,
    escalatedAt: null,
    ...over,
  });

  it("does nothing while switched off (default)", () => {
    expect(
      planReminderActions([task({ activatedAt: hoursAgo(500) })], DEFAULT_WORKFLOW_ENGINE_SETTINGS, NOW),
    ).toEqual([]);
  });

  it("reminds after the reminder interval, then again after another interval", () => {
    expect(planReminderActions([task({ activatedAt: hoursAgo(25) })], on, NOW)).toEqual([
      { taskId: "t", type: "REMIND" },
    ]);
    expect(
      planReminderActions([task({ activatedAt: hoursAgo(30), remindedAt: hoursAgo(5) })], on, NOW),
    ).toEqual([]);
  });

  it("escalates once after the escalation interval; pool tasks never escalate", () => {
    expect(planReminderActions([task({ activatedAt: hoursAgo(73) })], on, NOW)).toEqual([
      { taskId: "t", type: "ESCALATE" },
    ]);
    expect(
      planReminderActions(
        [task({ activatedAt: hoursAgo(100), escalatedAt: hoursAgo(20), remindedAt: hoursAgo(20) })],
        on,
        NOW,
      ),
    ).toEqual([]);
    expect(
      planReminderActions([task({ assigneeUserId: null, activatedAt: hoursAgo(100) })], on, NOW),
    ).toEqual([{ taskId: "t", type: "REMIND" }]);
  });

  it("per-step timers override the setting", () => {
    expect(
      planReminderActions([task({ activatedAt: hoursAgo(5), reminderAfterHours: 4 })], on, NOW),
    ).toEqual([{ taskId: "t", type: "REMIND" }]);
  });
});

describe("parseWorkflowEngineSettings", () => {
  it("defaults to shadow with reminders off", () => {
    expect(parseWorkflowEngineSettings(null)).toEqual(DEFAULT_WORKFLOW_ENGINE_SETTINGS);
    expect(parseWorkflowEngineSettings({ leaveMode: "bogus" }).leaveMode).toBe("SHADOW");
  });

  it("parses switches and keeps escalation after reminders", () => {
    expect(
      parseWorkflowEngineSettings({
        leaveMode: "AUTHORITATIVE",
        remindersEnabled: true,
        escalationEnabled: "yes",
        reminderAfterHours: 50,
        escalateAfterHours: 10,
      }),
    ).toEqual({
      // Appraisals stay on the earlier process until someone switches them.
      appraisalMode: "EARLIER",
      leaveMode: "AUTHORITATIVE",
      remindersEnabled: true,
      escalationEnabled: false,
      reminderAfterHours: 50,
      escalateAfterHours: 50,
    });
  });
});
