/** The Events page of a leave type, rendered from a THROW-AWAY database (HR_TEST_DATABASE_URL). */
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { day, makeDbOrg } from "@/src/modules/governance/services/db-fixture";

const signedIn = vi.hoisted(() => ({ organizationId: "" }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }), usePathname: () => "/people/leave/types" }));
vi.mock("@/src/components/settings/settings-section-chrome", () => ({ SettingsSectionChrome: ({ title, children }: { title: string; children: ReactNode }) => createElement("main", null, createElement("h1", null, title), children) }));
vi.mock("@/src/modules/hr/data/require-people-access", () => ({ requireLeaveManageAccess: async () => undefined }));
vi.mock("@/src/modules/auth/lib/organization-scope", () => ({ getSessionOrganizationId: async () => signedIn.organizationId }));
vi.mock("@/src/lib/today", async (original) => ({ ...(await original<object>()), todayIsoDate: () => "2026-12-14" }));

const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("events page (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let page: typeof import("@/app/people/leave/types/[id]/events/page").default;
  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = (await import("@/lib/prisma")).prisma;
    page = (await import("@/app/people/leave/types/[id]/events/page")).default;
  }, 60_000);
  const show = async (id: string) => renderToStaticMarkup(await page({ params: Promise.resolve({ id }) }));

  it("starts empty, then shows the draft with what is wrong, and every version", async () => {
    const o = await makeDbOrg(prisma);
    signedIn.organizationId = o.organizationId;
    const type = await prisma.leaveType.create({ data: { organizationId: o.organizationId, code: "BEREAVE", name: "Bereavement leave", category: "OTHER", requiresBalance: false } });
    expect(await show(type.id)).toContain("Set up events");

    const kind = { key: "death", name: "Death in the family", relationships: ["Parent"], daysAllowed: 3 };
    await prisma.leaveEventVersion.create({ data: { leaveTypeId: type.id, version: 1, status: "ACTIVATED", effectiveFrom: day("2026-12-01"), activatedByUserId: o.user.adm, changeNote: "Circular", kinds: { create: kind } } });
    await prisma.leaveEventVersion.create({ data: { leaveTypeId: type.id, version: 2, kinds: { create: { ...kind, name: "" } } } });
    const both = await show(type.id);
    expect(both).toContain("Version 2 · Draft");
    expect(both).toContain("text-destructive");
    expect(both).toContain("Up to 3 working days for each event");
    expect(both).toContain("for leave from");
    expect(both).toContain("Activated by Alicia Thompson.");
    expect(both).toContain("Only the employee and HR see the event and its documents.");
    expect(both).not.toContain("both limits apply");
  });

  it("says when a balance is used too, and stays inside the organisation", async () => {
    const mine = await makeDbOrg(prisma);
    const other = await makeDbOrg(prisma);
    const vacation = await prisma.leaveType.findFirstOrThrow({ where: { organizationId: mine.organizationId } });
    signedIn.organizationId = mine.organizationId;
    expect(await show(vacation.id)).toContain("both limits apply");
    signedIn.organizationId = other.organizationId;
    expect(await show(vacation.id)).not.toContain("Events for Vacation");
  });
});
