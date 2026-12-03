import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BookOpen } from "lucide-react";

import { CalmCard } from "@/src/components/record/detail";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { guideSectionsFor } from "@/src/config/guides";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";

export const metadata: Metadata = {
  title: "Guides",
};

export const dynamic = "force-dynamic";

/** Account menu → Guides: short how-tos, only the sections that apply to you. */
export default async function GuidesPage() {
  const capabilities = await getUserCapabilities();
  if (!capabilities) redirect("/login");
  const sections = guideSectionsFor({
    hasEmployee: Boolean(capabilities.employeeId),
    canAny: (...codes) => capabilities.canAny(...codes),
  });

  return (
    <PageShell size="md">
      <PageHeader title="Guides" description="Short how-tos for what you can do here." icon={BookOpen} />
      <nav aria-label="Guide sections" className="flex flex-wrap gap-2 text-sm">
        {sections.map((section) => (
          <a key={section.id} href={`#${section.id}`} className="rounded-full border px-3 py-1 hover:bg-muted">
            {section.title}
          </a>
        ))}
      </nav>
      <div className="flex flex-col gap-4" data-testid="guides">
        {sections.map((section) => (
          <CalmCard key={section.id} id={section.id} title={section.title}>
            <div className="flex flex-col gap-4">
              {section.topics.map((topic) => (
                <div key={topic.id} className="space-y-1.5" data-testid="guide-topic">
                  <h3 className="text-sm font-semibold">{topic.title}</h3>
                  <ol className="list-decimal space-y-1 pl-5 text-sm">
                    {topic.steps.map((step) => (
                      <li key={step}>{step}</li>
                    ))}
                  </ol>
                  {topic.link ? (
                    <Link href={topic.link.href} className="text-sm font-medium text-primary hover:underline">
                      Go to {topic.link.label} →
                    </Link>
                  ) : null}
                </div>
              ))}
            </div>
          </CalmCard>
        ))}
        {sections.length === 0 ? <p className="text-sm text-muted-foreground">No guides for your account yet.</p> : null}
      </div>
    </PageShell>
  );
}
