import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Check, FileText, FolderInput, Hash, KeyRound, Landmark, Library, Plus } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { RegistrySettingsForm } from "@/src/modules/registry/components/settings-forms";
import { getRegistryOverview } from "@/src/modules/registry/data/get-registry-config";
import { requireRegistrySettingsViewer } from "@/src/modules/registry/data/registry-access";
import { REFERENCE_TYPE_TEMPLATES } from "@/src/modules/registry/lib/registry-rules";

export const metadata: Metadata = { title: "Registry set-up" };
export const dynamic = "force-dynamic";

const STARTERS = ["BN", "MEMO", "COR", "EC", "SEC", "CP"];

function Step({ number, done, title, intro, children }: { number: number; done: boolean; title: string; intro: string; children: ReactNode }) {
  return (
    <section className="nx-calm-card" data-testid={`registry-step-${number}`}>
      <div className="flex items-start gap-3">
        <span
          aria-hidden
          className={`mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${
            done ? "bg-success text-white" : "border border-border-strong text-muted-foreground"
          }`}
        >
          {done ? <Check className="size-4" /> : number}
        </span>
        <div className="min-w-0 flex-1 space-y-3">
          <div>
            <h2 className="text-[0.9375rem] font-semibold">
              {title}
              {done ? <span className="sr-only"> (done)</span> : null}
            </h2>
            <p className="text-sm text-muted-foreground">{intro}</p>
          </div>
          {children}
        </div>
      </div>
    </section>
  );
}

/**
 * Settings → Registry. Set-up in three steps: what you number (each type
 * with its number format), who can use it, and switching it on. Everything
 * else is one link away.
 */
export default async function RegistrySettingsPage() {
  const viewer = await requireRegistrySettingsViewer();
  const overview = await getRegistryOverview(viewer.organizationId, viewer.timeZone);
  // External types need no numbering: they are ready once switched on.
  const usable = (type: (typeof overview.types)[number]) => type.isActive && (type.issuerMode === "EXTERNAL" || Boolean(type.next));
  const ready = overview.types.filter(usable);
  const issuers = overview.roles.filter((role) => role.issues && !role.isSystemAdministrator);
  const name = viewer.settings.displayName;

  return (
    <PageShell size="lg">
      <PageHeader
        title={name}
        description="Official reference numbers for notes, memos and letters, kept in one register you can search."
      />
      <div className="space-y-4">
        <Step
          number={1}
          done={ready.length > 0}
          title="What do you number?"
          intro="Add each kind of document that gets an official number, and choose how its numbers look."
        >
          {overview.types.length > 0 ? (
            <ul className="divide-y divide-border rounded-lg border border-border">
              {overview.types.map((type) => (
                <li key={type.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="font-medium">
                      {type.name} <span className="font-mono text-xs text-muted-foreground">{type.code}</span>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {type.issuerMode === "EXTERNAL" ? (
                        "Numbers issued by another authority; registered, not generated"
                      ) : type.next ? (
                        <>
                          Next: <span className="font-mono text-foreground">{type.next}</span> · {type.format}
                        </>
                      ) : (
                        "Choose how its numbers look"
                      )}
                      {type._count.records > 0 ? ` · ${type._count.records} ${type.issuerMode === "EXTERNAL" ? "registered" : "issued"}` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {usable(type) ? <Badge variant="info">In use</Badge> : <Badge variant="outline">Not in use</Badge>}
                    {viewer.canManage ? (
                      <Button size="sm" variant="outline" nativeButton={false} render={<Link href={`/settings/registry/types/${type.id}`} />}>
                        Edit
                      </Button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
          {viewer.canManage ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" nativeButton={false} render={<Link href="/settings/registry/types/new" />}>
                <Plus />
                Add a reference type
              </Button>
              <Button size="sm" variant="outline" nativeButton={false} render={<Link href="/settings/registry/library" />}>
                <Library />
                Type library and profiles
              </Button>
              <Button size="sm" variant="outline" nativeButton={false} render={<Link href="/settings/registry/templates" />}>
                <FileText />
                Document templates
              </Button>
              <Button size="sm" variant="outline" nativeButton={false} render={<Link href="/settings/registry/integrations" />}>
                <KeyRound />
                Integrations
              </Button>
              {overview.types.length === 0 ? (
                <span className="text-sm text-muted-foreground">
                  or start from:{" "}
                  {STARTERS.map((code, index) => {
                    const template = REFERENCE_TYPE_TEMPLATES.find((row) => row.code === code)!;
                    return (
                      <span key={code}>
                        {index > 0 ? ", " : ""}
                        <Link href={`/settings/registry/types/new?template=${code}`} className="text-primary underline">
                          {template.name}
                        </Link>
                      </span>
                    );
                  })}
                </span>
              ) : null}
            </div>
          ) : null}
        </Step>

        <Step
          number={2}
          done={issuers.length > 0}
          title="Who can use it?"
          intro="Access comes from roles. To let staff issue references, give their role “Generate official references” on the Roles page."
        >
          <ul className="divide-y divide-border rounded-lg border border-border text-sm">
            {overview.roles.map((role) => (
              <li key={role.id} className="flex flex-wrap items-baseline justify-between gap-2 px-3 py-2">
                <span className="font-medium">
                  {role.name}{" "}
                  <span className="font-normal text-muted-foreground">
                    ({role.people} {role.people === 1 ? "person" : "people"})
                  </span>
                </span>
                <span className="text-muted-foreground">Can {role.can.join(", ")}</span>
              </li>
            ))}
          </ul>
          <Button size="sm" variant="outline" nativeButton={false} render={<Link href="/administration/access?tab=roles" />}>
            Open the Roles page
          </Button>
        </Step>

        <Step
          number={3}
          done={viewer.settings.enabled}
          title="Switch it on"
          intro="Until then nobody sees the Registry. Switching it off later hides it again; nothing issued is lost."
        >
          {viewer.canManage ? (
            <RegistrySettingsForm enabled={viewer.settings.enabled} displayName={viewer.settings.displayName} off={viewer.settings.off} ceiling={viewer.settings.ceiling} />
          ) : (
            <p className="text-sm">{viewer.settings.enabled ? "On." : "Off."}</p>
          )}
        </Step>

        <div className="grid gap-3 pt-2 sm:grid-cols-3">
          {[
            { href: "/settings/registry/lists", icon: Landmark, label: "Destinations & categories", text: `Where references go${overview.destinations ? ` (${overview.destinations} set up)` : ""}.`, show: viewer.canManage },
            { href: "/settings/registry/import", icon: FolderInput, label: "Import an earlier register", text: "Bring in references issued by hand.", show: viewer.canManage },
            { href: "/settings/registry/sequences", icon: Hash, label: "Numbering (advanced)", text: "Version history, per-department counters, scheduled changes.", show: viewer.canManageNumbering },
          ]
            .filter((link) => link.show)
            .map(({ href, icon: Icon, label, text }) => (
              <Link key={href} href={href} className="rounded-xl border border-border p-3 transition-colors hover:bg-muted/50">
                <span className="flex items-center gap-2 text-sm font-medium">
                  <Icon aria-hidden className="size-4 text-muted-foreground" />
                  {label}
                </span>
                <span className="mt-0.5 block text-xs text-muted-foreground">{text}</span>
              </Link>
            ))}
        </div>
      </div>
    </PageShell>
  );
}
