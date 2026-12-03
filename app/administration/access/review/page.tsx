import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { AccessReviewView } from "@/src/modules/admin/components/access-review-view";
import { getAccessReview } from "@/src/modules/admin/data/get-access-review";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

export const metadata: Metadata = {
  title: "Access Review",
};

export const dynamic = "force-dynamic";

export default async function AccessReviewPage() {
  const [capabilities, organizationId] = await Promise.all([getUserCapabilities(), getSessionOrganizationId()]);
  if (!capabilities || !organizationId) redirect("/login");
  if (!capabilities.can("administration.view")) notFound();
  const data = await getAccessReview(organizationId);
  return (
    <SettingsSectionChrome
      title="Access review"
      description="Every 90 days, check who can sign in and what they can do: flagged accounts first. Recording the review keeps an audit entry."
    >
      <AccessReviewView data={data} canRecord={capabilities.can("identity.role.manage")} />
    </SettingsSectionChrome>
  );
}
