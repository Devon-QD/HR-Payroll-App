import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ChevronRight, Settings } from "lucide-react";

import Link from "@/src/components/app/link";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { PhonePageMenu } from "@/src/components/layout/phone-page-menu";
import { getAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { ASSETS_SHELL_SIZE } from "@/src/modules/assets/lib/assets-shell";
import { resourceSetup } from "@/src/modules/assets/lib/setup-links";
import { getInventoryAccess } from "@/src/modules/inventory/data/inventory-access";

export const metadata: Metadata = { title: "Setup" };
export const dynamic = "force-dynamic";

/** Everything set once for Resources, in one list. */
export default async function ResourceSetupPage() {
  const [access, stock] = await Promise.all([getAssetAccess(), getInventoryAccess()]);
  const groups = resourceSetup(access?.can("view") ? access : null, (permission) => stock?.can(permission) ?? false);
  if (groups.length === 0) notFound();
  return (
    <PageShell size={ASSETS_SHELL_SIZE}>
      <PhonePageMenu />
      <PageHeader title="Setup" description="Things you set once for equipment and supplies." icon={Settings} />
      <div className="grid items-start gap-4 lg:grid-cols-2" data-testid="resource-setup">
        {groups.map((group) => (
          <section key={group.title} aria-label={group.title} className="rounded-xl border bg-card shadow-card">
            <h2 className="border-b px-4 py-3 text-base font-semibold text-heading">{group.title}</h2>
            <ul className="divide-y">
              {group.links.map((link) => (
                <li key={link.id}>
                  <Link href={link.href} className="flex min-h-14 items-center gap-3 px-4 py-3 hover:bg-muted/50">
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium text-heading">{link.title}</span>
                      <span className="block text-sm text-muted-foreground">{link.detail}</span>
                    </span>
                    <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </PageShell>
  );
}
