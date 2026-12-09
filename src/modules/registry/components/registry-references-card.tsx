import { BookMarked } from "lucide-react";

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
}: {
  target: { type: LinkTargetType; id: string; label: string };
  returnTo: string;
  extraTargets?: { type: LinkTargetType; id: string; via: string }[];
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
  return (
    <CalmCard icon={BookMarked} title="Registry references">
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
    </CalmCard>
  );
}
