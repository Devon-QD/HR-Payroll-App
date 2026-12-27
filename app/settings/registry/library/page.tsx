import type { Metadata } from "next";
import Link from "next/link";

import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { LibraryPicker, ProfilePicker } from "@/src/modules/registry/components/type-library-ui";
import { requireRegistrySettingsViewer } from "@/src/modules/registry/data/registry-access";

export const metadata: Metadata = { title: "Reference type library" };
export const dynamic = "force-dynamic";

/** Settings → Registry → Type library: starter profiles and the full library (R4). */
export default async function TypeLibraryPage() {
  const viewer = await requireRegistrySettingsViewer("manage");
  const existing = (
    await prisma.registryReferenceType.findMany({ where: { organizationId: viewer.organizationId }, select: { code: true } })
  ).map((row) => row.code);
  return (
    <PageShell size="lg">
      <PageHeader
        title="Reference type library"
        description="Ready-made reference types to start from. Anything you add arrives switched off, so nothing appears for staff until you have reviewed it and switched it on."
      />
      <div className="space-y-6">
        <section className="nx-calm-card space-y-3">
          <div>
            <h2 className="text-[0.9375rem] font-semibold">Start from a profile</h2>
            <p className="text-sm text-muted-foreground">
              A profile is only a starting set. Rename, remove or add types afterwards; nothing limits you to it.
            </p>
          </div>
          <ProfilePicker existing={existing} />
        </section>
        <section className="nx-calm-card space-y-3">
          <div>
            <h2 className="text-[0.9375rem] font-semibold">Or pick from the full library</h2>
            <p className="text-sm text-muted-foreground">
              Types already set up in your organisation (same short code) are marked Added and stay as they are. To name your own,{" "}
              <Link href="/settings/registry/types/new" className="text-primary underline">
                add a reference type
              </Link>
              .
            </p>
          </div>
          <LibraryPicker existing={existing} />
        </section>
      </div>
    </PageShell>
  );
}
