import { BookMarked, ChevronRight } from "lucide-react";

import { CalmCard } from "@/src/components/record/detail";
import { canUseLinkTarget, getRegistryViewer, hasWorkspaceAccess } from "@/src/modules/registry/data/registry-access";
import { ModuleReferencesPanel } from "@/src/modules/registry/components/registry-links-ui";
import { ISSUANCE_STATUS_LABELS, type LinkTargetType } from "@/src/modules/registry/lib/registry-rules";
import { listTargetReferences } from "@/src/modules/registry/services/registry-links";

/**
 * "Registry references" card for a module page (employee, department,
 * asset, pay run). Shows nothing unless the Registry is on and the viewer
 * can use it; lists only references the viewer may see.
 *
 * `extraTargets` adds records that belong to this one, e.g. an employee's
 * contracts and recurring pay items, labelled with `via`.
 */
export async function RegistryReferencesCard({
  target,
  returnTo,
  extraTargets = [],
  collapsed = false,
}: {
  target: { type: LinkTargetType; id: string; label: string };
  returnTo: string;
  extraTargets?: { type: LinkTargetType; id: string; via: string }[];
  /** One line that opens, for pages where references are a side matter. */
  collapsed?: boolean;
}) {
  const viewer = await getRegistryViewer();
  if (!viewer || !viewer.settings.enabled || !hasWorkspaceAccess(viewer)) return null;
  if (!canUseLinkTarget(viewer, target.type)) return null;
  const targets = [
    { type: target.type, id: target.id, via: null },
    ...extraTargets.filter((extra) => canUseLinkTarget(viewer, extra.type)),
  ];
  const rows = await listTargetReferences(viewer, targets);
  const canLink = viewer.canEdit || viewer.canGenerate;
  const params = new URLSearchParams({ linkType: target.type, linkId: target.id, returnTo });
  const generateHref = viewer.canGenerate ? `/registry/new?${params.toString()}` : null;
  const panel = (
      <ModuleReferencesPanel
        targetType={target.type}
        targetId={target.id}
        targetLabel={target.label}
        returnTo={returnTo}
        canLink={canLink}
        generateHref={generateHref}
        rows={rows.map((row) => ({
          linkId: row.linkId,
          direction: "out",
          relationLabel: row.relationLabel,
          typeLabel: row.via ? `${row.typeName} · via ${row.via.label}` : row.typeName,
          label: row.reference,
          secondary: `${row.subject} · ${ISSUANCE_STATUS_LABELS[row.issuanceStatus as keyof typeof ISSUANCE_STATUS_LABELS] ?? row.issuanceStatus}`,
          href: `/registry/${row.recordId}`,
          note: null,
          canUnlink: row.editable,
        }))}
      />
  );
  if (collapsed) {
    return (
      <details className="group/refs rounded-xl border border-border bg-card">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 rounded-xl px-5 py-3 outline-none hover:bg-muted/30 focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
          <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-open/refs:rotate-90" aria-hidden />
          <span className="text-sm font-semibold text-heading">Registry references</span>
          <span className="text-xs text-muted-foreground">{rows.length === 0 ? "None linked" : `${rows.length} linked`}</span>
        </summary>
        <div className="px-5 pb-4">{panel}</div>
      </details>
    );
  }
  return (
    <CalmCard icon={BookMarked} title="Registry references">
      {panel}
    </CalmCard>
  );
}
