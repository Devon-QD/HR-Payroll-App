import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const sent = vi.hoisted(() => ({ list: [] as { title: string; message: string; actionUrl?: string; recipients: { userId: string }[] }[], people: [] as { userId: string }[], fail: false }));
vi.mock("@/src/modules/assets/services/asset-alert-recipients", () => ({ assetAlertRecipients: () => async () => sent.people }));
vi.mock("@/src/modules/notifications/services/create-system-notification", () => ({
  createSystemNotification: async (n: (typeof sent.list)[number]) => {
    if (sent.fail) throw new Error("down");
    sent.list.push(n);
  },
}));

import { notifyDamageReported } from "./notify-damage-reported";

const report = {
  organizationId: "o", reportId: "r", reporterUserId: "me", reporterName: "Ana Taker", needsRepair: true, condition: "Poor", notes: "The screen is cracked.",
  asset: { id: "a", assetNumber: "AST-1", category: "COMPUTER_EQUIPMENT", categoryDefinitionId: null, locationId: null, responsibleDepartmentId: null },
} as Parameters<typeof notifyDamageReported>[0];

describe("telling people about a damage report", () => {
  beforeEach(() => Object.assign(sent, { list: [], people: [], fail: false }));

  it("tells whoever looks after it, never the person who reported it", async () => {
    sent.people = [{ userId: "manager" }, { userId: "me" }];
    expect(await notifyDamageReported(report)).toBe(1);
    expect(sent.list).toMatchObject([{ title: "Needs repair: AST-1", actionUrl: "/assets/a", recipients: [{ userId: "manager" }] }]);
    expect(sent.list[0].message).toContain("The screen is cracked.");
  });

  it("says nobody was told when nobody is set, or when sending fails", async () => {
    expect(await notifyDamageReported(report)).toBe(0);
    Object.assign(sent, { people: [{ userId: "manager" }], fail: true });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await notifyDamageReported(report)).toBe(0);
  });
});
