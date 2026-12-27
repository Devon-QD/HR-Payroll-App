import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { RoleMigrationReview } from "@/src/modules/admin/components/role-migration-review";
import { getRoleMigrationData } from "@/src/modules/admin/data/get-role-migration";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

export const metadata: Metadata = {
  title: "Replace old roles",
};

export const dynamic = "force-dynamic";

export default async function RoleMigrationPage() {
  const [capabilities, organizationId] = await Promise.all([
    getUserCapabilities(),
    getSessionOrganizationId(),
  ]);

  if (!capabilities || !organizationId) {
    redirect("/login");
  }

  if (!capabilities.can("identity.role.manage")) {
    notFound();
  }

  const data = await getRoleMigrationData({
    organizationId,
    actor: capabilities,
  });

  return (
    <SettingsSectionChrome
      title="Replace old roles"
      description="Give people the new roles first, then switch off the old ones once nobody depends on them."
    >
      <RoleMigrationReview data={data} />
    </SettingsSectionChrome>
  );
}
