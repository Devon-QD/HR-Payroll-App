import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BookOpen } from "lucide-react";

import { CalmCard } from "@/src/components/record/detail";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { guideSectionsFor } from "@/src/config/guides";
import { glossaryAlphabetical } from "@/src/lib/glossary";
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
  const glossary = glossaryAlphabetical();

  return (
    <PageShell size="md">
      <PageHeader title="Guides" description="Short how-tos for what you can do here." icon={BookOpen} helpHref={null} />
      <nav aria-label="Guide sections" className="flex flex-wrap gap-2 text-sm">
        {sections.map((section) => (
          <a key={section.id} href={`#${section.id}`} className="inline-flex items-center rounded-full border px-3 py-1 hover:bg-muted">
            {section.title}
          </a>
        ))}
        <a href="#words-we-use" className="inline-flex items-center rounded-full border px-3 py-1 hover:bg-muted">
          Words we use
        </a>
      </nav>
      <div className="flex flex-col gap-4" data-testid="guides">
        {sections.map((section) => (
          <CalmCard key={section.id} id={section.id} title={section.title}>
            <div className="flex flex-col gap-4">
              {section.topics.map((topic) => (
                <div key={topic.id} id={topic.id} className="scroll-mt-24 space-y-1.5" data-testid="guide-topic">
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
      {/* Same meanings as the dotted-underline words across the app (<Term>). */}
      <CalmCard id="words-we-use" title="Words we use">
        <p className="mb-3 text-sm text-muted-foreground">
          What the short forms and payroll words in this app mean, A to Z.
        </p>
        <dl className="flex flex-col gap-3" data-testid="guide-glossary">
          {glossary.map((entry) => (
            <div key={entry.anchor} id={entry.anchor} className="scroll-mt-24 target:rounded-md target:bg-muted/60 target:px-2 target:py-1">
              <dt className="text-sm font-semibold">
                {entry.term}
                {entry.fullName ? <span className="font-normal text-muted-foreground"> · {entry.fullName}</span> : null}
              </dt>
              <dd className="text-sm text-muted-foreground">{entry.meaning}</dd>
            </div>
          ))}
        </dl>
      </CalmCard>
    </PageShell>
  );
}
