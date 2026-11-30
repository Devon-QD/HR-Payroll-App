import { redirect } from "next/navigation";

import { DashboardPage } from "@/src/core/dashboard/dashboard-page";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";

export default async function Home() {
  const capabilities = await getUserCapabilities();

  // Expired / revoked / suspended session: the edge only checks the cookie
  // signature, so the DB-backed check here decides.
  if (!capabilities) {
    redirect("/login");
  }

  // Self-service employees land on /me, not the operational dashboard.
  if (capabilities?.isEmployeeOnly) {
    redirect("/me");
  }

  return <DashboardPage />;
}
