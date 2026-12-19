import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Button } from "@/components/ui/button";
import { PageActionsEnd } from "@/src/components/layout/page-actions";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import {
  CancelVerificationCampaignButton,
  CloseVerificationCampaignButton,
  EditVerificationCampaignButton,
  ReconcileLineForm,
  RecordObservationForm,
  StartVerificationCampaignButton,
} from "@/src/modules/assets/components/verification-campaign-forms";
import { getAssetLocations } from "@/src/modules/assets/data/get-assets";
import { getVerificationCampaignById } from "@/src/modules/assets/data/get-verifications";
import { requireVerificationAccess } from "@/src/modules/assets/data/require-assets-access";
import { labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";
import { BreadcrumbRecordName } from "@/src/components/layout/breadcrumb-label-overrides";
import { RemoveRecordButton } from "@/src/modules/admin/components/remove-record-button";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const campaign = await getVerificationCampaignById(id);
  return { title: campaign ? campaign.name : "Verification" };
}

export default async function VerificationCampaignDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { canManage } = await requireVerificationAccess();
  const { id } = await params;
  const campaign = await getVerificationCampaignById(id);
  if (!campaign) notFound();
  const editable = canManage && (campaign.status === "DRAFT" || campaign.status === "OPEN");
  const locations = editable && campaign.status === "DRAFT" ? await getAssetLocations() : [];

  const scanHref = `/assets/by-tag?mode=verify&campaign=${campaign.id}`;

  return (
    <>
      <BreadcrumbRecordName href={`/assets/verifications/${campaign.id}`} name={campaign.name} />
      <PageShell size="lg">
        <PageHeader
          title={campaign.name}
          description={`${labelAssetEnum(campaign.status)} · ${
            campaign.notes ??
            "Observations persist on campaign lines; reconcile before register changes."
          }`}
          actions={
            canManage ? (
              <PageActionsEnd>
                {editable ? (
                  <EditVerificationCampaignButton
                    campaign={{
                      id: campaign.id,
                      name: campaign.name,
                      notes: campaign.notes,
                      status: campaign.status,
                      scopeLocationId: campaign.scopeLocationId,
                      scopeCategory: campaign.scopeCategory,
                      scopeAssetType: campaign.scopeAssetType,
                    }}
                    locations={locations}
                  />
                ) : null}
                {campaign.status === "DRAFT" ? (
                  <StartVerificationCampaignButton campaignId={campaign.id} />
                ) : null}
                {campaign.status === "OPEN" ? (
                  <>
                    <Button
                      nativeButton={false}
                      render={<Link href={scanHref} />}
                    >
                      Scan to verify
                    </Button>
                    <CloseVerificationCampaignButton campaignId={campaign.id} />
                  </>
                ) : null}
                {campaign.status === "DRAFT" || campaign.status === "OPEN" ? (
                  <CancelVerificationCampaignButton campaignId={campaign.id} />
                ) : null}
                <RemoveRecordButton kind="assetVerificationCampaign" id={campaign.id} name={campaign.name} size="default" />
              </PageActionsEnd>
            ) : null
          }
        />

        <div className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
          <p>
            <span className="text-muted-foreground">Expected</span>{" "}
            <span className="font-medium">{campaign.expectedCount}</span>
          </p>
          <p>
            <span className="text-muted-foreground">Observed</span>{" "}
            <span className="font-medium">{campaign.observedCount}</span>
          </p>
          <p>
            <span className="text-muted-foreground">Variance</span>{" "}
            <span className="font-medium">{campaign.varianceCount}</span>
          </p>
        </div>

        {campaign.lines.length === 0 ? (
          <p className="mt-8 text-sm text-muted-foreground">
            {campaign.status === "DRAFT"
              ? "Start the campaign to snapshot in-scope assets."
              : "No lines in this campaign."}
          </p>
        ) : (
          <ul className="mt-8 divide-y divide-border/70 border-y border-border/70">
            {campaign.lines.map((line) => (
              <li key={line.id} className="space-y-3 px-1 py-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <Link
                      href={`/assets/${line.assetId}`}
                      className="font-medium hover:underline"
                    >
                      {line.snapshotAssetNumber}
                    </Link>
                    {line.snapshotAssetTag ? (
                      <span className="ml-2 text-xs text-muted-foreground">
                        {line.snapshotAssetTag}
                      </span>
                    ) : null}
                    {line.isUnexpected ? (
                      <span className="ml-2 text-xs text-warning-ink">
                        unexpected
                      </span>
                    ) : null}
                    <p className="text-xs text-muted-foreground">
                      Snapshot: {labelAssetEnum(line.snapshotStatus)} ·{" "}
                      {labelAssetEnum(line.snapshotCondition)}
                      {line.snapshotEmployeeLabel
                        ? ` · ${line.snapshotEmployeeLabel}`
                        : ""}
                      {line.snapshotLocationLabel
                        ? ` · ${line.snapshotLocationLabel}`
                        : ""}
                    </p>
                  </div>
                  <p className="text-sm font-medium">
                    {labelAssetEnum(line.observation)}
                    {line.observedCondition
                      ? ` · ${labelAssetEnum(line.observedCondition)}`
                      : ""}
                  </p>
                </div>

                {line.observedNotes ? (
                  <p className="text-sm text-muted-foreground">{line.observedNotes}</p>
                ) : null}

                {canManage &&
                campaign.status === "OPEN" &&
                !line.reconciledAt ? (
                  <RecordObservationForm
                    campaignId={campaign.id}
                    assetId={line.assetId}
                    compact
                  />
                ) : null}

                {canManage &&
                !line.reconciledAt &&
                line.observation !== "PENDING" &&
                line.observation !== "OK" ? (
                  <ReconcileLineForm
                    lineId={line.id}
                    observation={line.observation}
                  />
                ) : null}

                {line.reconciledAt ? (
                  <p className="text-xs text-muted-foreground">
                    Reconciled via {line.reconcileAction ?? "—"}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </PageShell>
    </>
  );
}
