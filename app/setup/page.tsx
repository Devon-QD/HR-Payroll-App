import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { OrganizationSetupForm } from "@/src/modules/admin/components/organization-setup-form";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";

export const metadata: Metadata = {
  title: "Name your organisation",
};

export const dynamic = "force-dynamic";

/** First sign-in on a new install: the administrator names the organisation. */
export default async function OrganizationSetupPage() {
  const [user, capabilities] = await Promise.all([getCurrentUser(), getUserCapabilities()]);
  if (!user || !capabilities) redirect("/login");
  if (!capabilities.canAny("administration.manage", "administration.manage_organization")) notFound();

  const organization = await prisma.organization.findUnique({
    where: { id: user.organizationId },
    select: { status: true },
  });
  if (organization?.status !== "DRAFT") redirect("/");

  return (
    <div className="flex min-h-svh flex-col justify-center px-4 py-16">
      <div className="mx-auto w-full max-w-md space-y-6 rounded-xl border bg-card p-6 shadow-sm">
        <div className="space-y-1.5">
          <h1 className="text-xl font-semibold">Name your organisation</h1>
          <p className="text-sm text-muted-foreground">
            This is a new install. Enter your organisation&apos;s name; it appears on the sidebar, sign-in page,
            payslips and reports. You can change it later in Settings → Company profile.
          </p>
          <p className="text-sm text-muted-foreground">
            Bringing in a backup from another install? Enter the name here first, then go to Settings → Backups →
            Restore from a file.
          </p>
        </div>
        <OrganizationSetupForm />
      </div>
    </div>
  );
}
