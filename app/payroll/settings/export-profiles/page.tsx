import type { Metadata } from "next";

import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";

import { HubEmptyState } from "@/src/components/layout/hub-ui";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { prisma } from "@/lib/prisma";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { BankExportProfileEditor } from "@/src/modules/payroll/components/bank-export-profile-editor";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";

export const metadata: Metadata = {
  title: "Bank file formats",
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
        title="Bank file formats"
        description="The files and worksheets used to pay people through the bank. Ask your bank before using a format marked “Not confirmed with the bank”."
    >
      <section>
        <SectionHeading>Formats</SectionHeading>
        {profiles.length === 0 ? (
          <HubEmptyState
            className="mt-3"
            message="There are no bank file formats yet."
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
