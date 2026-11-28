import type { Metadata } from "next";

import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";

import { HubEmptyState } from "@/src/components/layout/hub-ui";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { prisma } from "@/lib/prisma";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { BankExportProfileEditor } from "@/src/modules/payroll/components/bank-export-profile-editor";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";

export const metadata: Metadata = {
  title: "Bank export profiles",
};

export const dynamic = "force-dynamic";

export default async function BankExportProfilesSettingsPage() {
  const capabilities = await requirePayrollViewAccess();
  const canManage =
    capabilities.can("payroll.bank_export_profiles.manage") ||
    capabilities.can("payroll.manage");

  const sessionOrgId = await getSessionOrganizationId();

  const profiles = sessionOrgId
    ? await prisma.bankExportProfile.findMany({
        where: { organizationId: sessionOrgId },
        orderBy: [{ isDefault: "desc" }, { code: "asc" }],
      })
    : [];

  return (
    <SettingsSectionChrome
        title="Bank export profiles"
        description="Adapter configuration for payment batches. Seeded GENERIC_CSV / MANUAL_REGISTER profiles are placeholders — do not treat column layouts as official bank ACH formats."
    >
      <section>
        <SectionHeading>Profiles</SectionHeading>
        {profiles.length === 0 ? (
          <HubEmptyState
            className="mt-3"
            message="No profiles seeded yet. Run the platform seed to create MANUAL_REGISTER and GENERIC_CSV placeholders."
          />
        ) : (
          <div className="mt-2">
            {profiles.map((profile) => (
              <BankExportProfileEditor
                key={profile.id}
                canManage={canManage}
                profile={{
                  id: profile.id,
                  code: profile.code,
                  name: profile.name,
                  description: profile.description,
                  adapterKind: profile.adapterKind,
                  isDefault: profile.isDefault,
                  isPlaceholder: profile.isPlaceholder,
                  isActive: profile.isActive,
                  configurationJson: profile.configurationJson,
                }}
              />
            ))}
          </div>
        )}
      </section>
    </SettingsSectionChrome>
  );
}
