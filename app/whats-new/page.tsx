import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Sparkles } from "lucide-react";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { appConfig } from "@/src/config/app.config";
import { loadReleaseNotes } from "@/src/lib/release-notes/load";
import {
  parseReleaseMarkdown,
  releaseTitle,
  userFacingSection,
  type Inline,
  type ReleaseListItem,
} from "@/src/lib/release-notes/parse";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";

export const metadata: Metadata = {
  title: "What's new",
};

export const dynamic = "force-dynamic";

function Text({ parts }: { parts: Inline[] }) {
  return (
    <>
      {parts.map((part, index) =>
        part.code ? (
          <code key={index} className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">
            {part.text}
          </code>
        ) : part.bold ? (
          <strong key={index} className="font-semibold text-heading">
            {part.text}
          </strong>
        ) : part.italic ? (
          <em key={index}>{part.text}</em>
        ) : (
          <span key={index}>{part.text}</span>
        ),
      )}
    </>
  );
}

function List({ items }: { items: ReleaseListItem[] }) {
  return (
    <ul className="list-disc space-y-1.5 pl-5 marker:text-muted-foreground">
      {items.map((item, index) => (
        <li key={index}>
          <Text parts={item.text} />
          {item.children.length ? (
            <div className="mt-1.5">
              <List items={item.children} />
            </div>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/** Account menu → What's new: the running version's release notes. */
export default async function WhatsNewPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const notes = await loadReleaseNotes(appConfig.version);
  const blocks = notes ? parseReleaseMarkdown(userFacingSection(notes.markdown)) : [];
  const title = notes ? releaseTitle(notes.markdown) : null;

  return (
    <PageShell size="md">
      <PageHeader
        title="What's new"
        icon={Sparkles}
        description={
          notes
            ? `Version ${notes.version}${title ? ` · ${title}` : ""}`
            : "Release notes for this version aren't available."
        }
      />
      {blocks.length ? (
        <article
          className="space-y-4 rounded-xl border border-border bg-card p-5 text-sm leading-relaxed text-foreground sm:p-6"
          data-testid="whats-new-notes"
        >
          {blocks.map((block, index) =>
            block.kind === "heading" ? (
              block.level === 2 ? (
                <h2 key={index} className="pt-2 text-base font-semibold text-heading">
                  <Text parts={block.text} />
                </h2>
              ) : (
                <h3 key={index} className="pt-1 text-[0.9375rem] font-semibold text-heading">
                  <Text parts={block.text} />
                </h3>
              )
            ) : block.kind === "paragraph" ? (
              <p key={index}>
                <Text parts={block.text} />
              </p>
            ) : (
              <List key={index} items={block.items} />
            ),
          )}
        </article>
      ) : (
        <p className="text-sm text-muted-foreground">
          There are no notes to show for this version yet.
        </p>
      )}
    </PageShell>
  );
}
