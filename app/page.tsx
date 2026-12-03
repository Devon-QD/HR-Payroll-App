import { redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { DashboardPage } from "@/src/core/dashboard/dashboard-page";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";

export default async function Home() {
  const capabilities = await getUserCapabilities();

  // Expired / revoked / suspended session: the edge only checks the cookie
  // signature, so the DB-backed check here decides.
  if (!capabilities) {
    redirect("/login");
  }

  // New install: the administrator names the organisation before anything else.
  if (capabilities.canAny("administration.manage", "administration.manage_organization")) {
    const user = await getCurrentUser();
    const organization = user
      ? await prisma.organization.findUnique({ where: { id: user.organizationId }, select: { status: true } })
      : null;
    if (organization?.status === "DRAFT") {
      redirect("/setup");
    }
  }

  // Self-service employees land on /me, not the operational dashboard.
  if (capabilities?.isEmployeeOnly) {
    redirect("/me");
  }

  return <DashboardPage />;
}
