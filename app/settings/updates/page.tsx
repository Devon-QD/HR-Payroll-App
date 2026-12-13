import type { Metadata } from "next";

import { NotFoundState } from "@/src/components/app/states/states";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { buildLabel } from "@/src/config/app.config";
import { UpdateCheckPanel } from "@/src/modules/admin/components/update-check";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = { title: "Updates" };
export const dynamic = "force-dynamic";

/** Settings → System → Updates: is there a newer released version on GitHub? */
export default async function UpdatesPage() {
  const capabilities = await requireAuthenticatedCapabilities();
  if (!capabilities.can("administration.view")) return <NotFoundState />;
  return (
    <PageShell size="md">
      <PageHeader title="Updates" description="See whether a newer version of the app has been released, and what it brings." />
      <UpdateCheckPanel running={buildLabel()} />
    </PageShell>
  );
}
