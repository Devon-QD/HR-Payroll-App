import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { BreadcrumbLabelOverridesProvider } from "@/src/components/layout/breadcrumb-label-overrides";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { ParticularsForm } from "@/src/modules/registry/components/particulars-form";
import { getRegisterLookups, getRegistryRecord } from "@/src/modules/registry/data/get-registry";
import { canEditRecord, requireRegistryViewer } from "@/src/modules/registry/data/registry-access";
import { coerceTrackingMode } from "@/src/modules/registry/lib/registry-rules";

export const metadata: Metadata = { title: "Edit registry record" };
export const dynamic = "force-dynamic";

const day = (value: Date | null) => (value ? value.toISOString().slice(0, 10) : "");

export default async function EditRegistryRecordPage({ params }: { params: Promise<{ id: string }> }) {
  const [viewer, { id }] = await Promise.all([requireRegistryViewer(), params]);
  const record = await getRegistryRecord(viewer, id);
  if (!record || !canEditRecord(viewer, record)) notFound();
  const lookups = await getRegisterLookups(viewer.organizationId);
  const mode = coerceTrackingMode(record.referenceType.trackingMode);
  const hasTracked = Boolean(record.submittedAt || record.decisionDate || record.decisionReference || record.estimatedAmount);
  // Keep inactive choices that the record already uses.
  const keep = <T extends { id: string; isActive?: boolean }>(rows: T[], current: string | null) =>
    rows.filter((row) => row.isActive !== false || row.id === current);
  return (
    <BreadcrumbLabelOverridesProvider labels={{ [`/registry/${record.id}`]: record.referenceNumber ?? "Draft" }}>
      <PageShell size="lg">
        <PageHeader
          title={`Edit ${record.referenceNumber ?? "draft"}`}
          description="Changes are kept in the record's history with the previous value. The reference number itself never changes."
        />
        <ParticularsForm
          values={{
            id: record.id,
            version: record.version,
            issued: record.referenceNumber !== null,
            subject: record.subject,
            description: record.description ?? "",
            departmentId: record.departmentId ?? "",
            destinationId: record.destinationId ?? "",
            categoryId: record.categoryId ?? "",
            responsibleOfficer: record.responsibleOfficer ?? "",
            recordDate: day(record.recordDate),
            confidentiality: record.confidentiality,
            approvalStatus: record.approvalStatus,
            implementationStatus: record.implementationStatus,
            locationId: record.locationId ?? "",
            businessUnitId: record.businessUnitId ?? "",
            responsibleDepartmentId: record.responsibleDepartmentId ?? "",
            retentionClass: record.retentionClass ?? "",
            tags: record.tags.join(", "),
            notes: record.notes ?? "",
            submittedAt: day(record.submittedAt),
            meetingDate: day(record.meetingDate),
            agendaItem: record.agendaItem ?? "",
            decisionDate: day(record.decisionDate),
            decisionReference: record.decisionReference ?? "",
            minuteNumber: record.minuteNumber ?? "",
            outcome: record.outcome ?? "",
            conditions: record.conditions ?? "",
            followUpDate: day(record.followUpDate),
            estimatedAmount: record.estimatedAmount?.toFixed(2) ?? "",
            approvedAmount: record.approvedAmount?.toFixed(2) ?? "",
            fundingSource: record.fundingSource ?? "",
            budgetReference: record.budgetReference ?? "",
          }}
          departments={lookups.departments.map((row) => ({ id: row.id, name: row.name }))}
          destinations={keep(lookups.destinations, record.destinationId).map((row) => ({ id: row.id, name: row.name }))}
          categories={keep(lookups.categories, record.categoryId).map((row) => ({ id: row.id, name: row.name }))}
          locations={lookups.locations.map((row) => ({ id: row.id, name: row.name }))}
          businessUnits={lookups.businessUnits.map((row) => ({ id: row.id, name: row.name }))}
          tracking={mode !== "NUMBERING_ONLY" || hasTracked}
        />
      </PageShell>
    </BreadcrumbLabelOverridesProvider>
  );
}
