/**
 * The Employment profiles pages, rendered from a THROW-AWAY database
 * (HR_TEST_DATABASE_URL, migrations applied; never staging).
 */
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { day, makeDbOrg } from "@/src/modules/governance/services/db-fixture";

const signedIn = vi.hoisted(() => ({ organizationId: "" }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }), usePathname: () => "/people/leave/profiles" }));
vi.mock("@/src/components/settings/settings-section-chrome", () => ({ SettingsSectionChrome: ({ title, children }: { title: string; children: ReactNode }) => createElement("main", null, createElement("h1", null, title), children) }));
vi.mock("@/src/modules/hr/data/require-people-access", () => ({ requireLeaveManageAccess: async () => undefined }));
vi.mock("@/src/modules/auth/lib/organization-scope", () => ({ getSessionOrganizationId: async () => signedIn.organizationId }));
vi.mock("@/src/lib/today", async (original) => ({ ...(await original<object>()), todayIsoDate: () => "2026-12-14" }));

const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("employment profile pages (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let list: typeof import("@/app/people/leave/profiles/page").default;
  let detail: typeof import("@/app/people/leave/profiles/[profileId]/page").default;
  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = (await import("@/lib/prisma")).prisma;
    list = (await import("@/app/people/leave/profiles/page")).default;
    detail = (await import("@/app/people/leave/profiles/[profileId]/page")).default;
  }, 60_000);

  it("shows the empty list, then the profile, its people, its versions and who a draft would touch", async () => {
    const o = await makeDbOrg(prisma);
    signedIn.organizationId = o.organizationId;
    expect(renderToStaticMarkup(await list())).toContain("No profiles yet");

    const vacation = await prisma.leaveType.findFirstOrThrow({ where: { organizationId: o.organizationId } });
    await o.leave("ao1", { from: "2026-12-21", to: "2026-12-23", days: 3 });
    const profile = await prisma.employmentProfile.create({
      data: {
        organizationId: o.organizationId,
        name: "Public officers",
        versions: {
          create: [
            { version: 1, status: "ACTIVATED", effectiveFrom: day("2026-12-01"), changeNote: "First terms", leave: { create: [{ leaveTypeId: vacation.id, isOffered: true, displayName: "Annual leave" }] } },
            { version: 2, leave: { create: [{ leaveTypeId: vacation.id, isOffered: false }] } },
          ],
        },
        assignments: { create: { employeeId: o.employee.ao1, startsOn: day("2026-12-01"), reason: "Letter of 1 December" } },
      },
    });
    const listed = renderToStaticMarkup(await list());
    expect(listed).toContain("Public officers");
    expect(listed).toContain("Version 1 in force · draft version 2 · 1 person");

    const page = renderToStaticMarkup(await detail({ params: Promise.resolve({ profileId: profile.id }) }));
    expect(page).toContain("Draft: version 2");
    expect(page).toContain("Offer at least one kind of leave.");
    expect(page).toContain("Ana One: Vacation, 17 days left, 1 open request");
    expect(page).toContain("Letter of 1 December");
    expect(page).toContain("Annual leave (Vacation)");
    expect(page).toContain("Note: First terms");
  });

  it("does not open another organisation's profile", async () => {
    const mine = await makeDbOrg(prisma);
    const other = await makeDbOrg(prisma);
    const theirs = await prisma.employmentProfile.create({ data: { organizationId: other.organizationId, name: "Secret terms" } });
    signedIn.organizationId = mine.organizationId;
    expect(renderToStaticMarkup(await detail({ params: Promise.resolve({ profileId: theirs.id }) }))).not.toContain("Secret terms");
  });
});
