import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { formatDisplayDate } from "@/src/lib/format";
import { requireAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { AddDepartmentRoleForm, EndDepartmentRoleForm } from "@/src/modules/assets/components/department-role-forms";
import { getCustodianCandidates, getDepartmentAssetDetail } from "@/src/modules/assets/data/get-departments";
import {
  DEPARTMENT_ASSET_ROLE_LABELS,
  DEPARTMENT_KIND_LABELS,
  isDepartmentAssetRole,
  isDepartmentKind,
} from "@/src/modules/assets/lib/department-tree";
import { RemoveRecordButton } from "@/src/modules/admin/components/remove-record-button";

export const metadata: Metadata = {
  title: "Department",
};

export const dynamic = "force-dynamic";

/** One department for the asset register: contacts over time, sub-departments, its assets. */
export default async function AssetDepartmentPage({ params }: { params: Promise<{ id: string }> }) {
  const access = await requireAssetAccess("view");
  const { id } = await params;
  const detail = await getDepartmentAssetDetail(access.organizationId, id, access);
  if (!detail) notFound();
  const { node } = detail;
  const canManage = access.canEverywhere("manage_permissions") && node.isActive;
  const employees = canManage ? await getCustodianCandidates(access.organizationId) : [];
  const kindLabel = node.kind && isDepartmentKind(node.kind) ? DEPARTMENT_KIND_LABELS[node.kind] : "Not classified";
  const current = detail.roles.filter((r) => r.current);
  const past = detail.roles.filter((r) => !r.current);
  const roleLabel = (role: string) => (isDepartmentAssetRole(role) ? DEPARTMENT_ASSET_ROLE_LABELS[role] : role);

  return (
    <PageShell size="lg">
      <PageHeader
        title={node.name}
        description={`${detail.path}${node.code ? ` · ${node.code}` : ""} · ${kindLabel}${node.isActive ? "" : " · inactive"}`}
      />
      <div className="mt-4 flex flex-wrap gap-3 text-sm">
        <Link href={`/people/structure/departments/${node.id}`} className="underline">
          Department record in People
        </Link>
        <Link href="/assets/people?view=departments" className="underline">
          All departments
        </Link>
      </div>

      <section className="mt-6 grid gap-6 md:grid-cols-2">
        <div className="space-y-2">
          <h2 className="text-sm font-semibold">Asset contacts</h2>
          <p className="text-xs text-muted-foreground">
            Who to ask about this department&apos;s assets. Being a contact gives no access
            {canManage ? (
              <>
                : that is chosen on{" "}
                <Link href="/assets/access" className="underline">
                  Who manages what
                </Link>
              </>
            ) : null}
            .
          </p>
          {current.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {detail.inheritsCustodianFrom ? (
                <>
                  No custodian of its own; the custodian of{" "}
                  <Link href={`/assets/departments/${detail.inheritsCustodianFrom.id}`} className="underline">
                    {detail.inheritsCustodianFrom.path}
                  </Link>{" "}
                  answers for it.
                </>
              ) : (
                "No custodian named."
              )}
            </p>
          ) : (
            <ul className="space-y-2 text-sm" data-testid="department-roles">
              {current.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <span className="font-medium">{roleLabel(r.role)}</span>: {r.employee.name}{" "}
                    <span className="text-xs text-muted-foreground">
                      #{r.employee.employeeNumber} · since {formatDisplayDate(r.effectiveFrom)}
                      {r.effectiveUntil ? ` · until ${formatDisplayDate(r.effectiveUntil)}` : ""}
                      {r.note ? ` · ${r.note}` : ""}
                    </span>
                  </span>
                  {canManage ? (
                    <span className="flex items-center gap-1">
                      <EndDepartmentRoleForm roleId={r.id} />
                      <RemoveRecordButton kind="departmentAssetRole" id={r.id} name="this contact" iconOnly />
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {past.length > 0 ? (
            <details className="text-sm">
              <summary className="cursor-pointer text-xs text-muted-foreground">Earlier contacts ({past.length})</summary>
              <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                {past.map((r) => (
                  <li key={r.id}>
                    {roleLabel(r.role)}: {r.employee.name}, {formatDisplayDate(r.effectiveFrom)} –{" "}
                    {formatDisplayDate(r.endedAt ?? r.effectiveUntil ?? r.effectiveFrom)}
                    {r.endReason ? ` (${r.endReason})` : ""}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}

          <h2 className="pt-3 text-sm font-semibold">Details</h2>
          <p className="text-sm">
            Cost centre <span className="font-mono">{detail.costCentre || "—"}</span> · budget reference{" "}
            <span className="font-mono">{detail.budgetRef || "—"}</span>
            {detail.managerPosition ? ` · headed by ${detail.managerPosition.title}` : ""}
          </p>
          {detail.names.some((n) => n.effectiveUntil) ? (
            <>
              <h2 className="pt-3 text-sm font-semibold">Names over time</h2>
              <ul className="text-sm">
                {detail.names.map((n) => (
                  <li key={n.id}>
                    {n.name}
                    {n.code ? ` (${n.code})` : ""}{" "}
                    <span className="text-xs text-muted-foreground">
                      {formatDisplayDate(n.effectiveFrom)} – {n.effectiveUntil ? formatDisplayDate(n.effectiveUntil) : "now"}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </div>

        <div className="space-y-2">
          <h2 className="text-sm font-semibold">Inside it</h2>
          {detail.children.length === 0 ? (
            <p className="text-sm text-muted-foreground">No sub-departments.</p>
          ) : (
            <ul className="text-sm">
              {detail.children.map((c) => (
                <li key={c.id}>
                  <Link href={`/assets/departments/${c.id}`} className="hover:underline">
                    {c.name}
                  </Link>
                  {c.isActive ? "" : <span className="text-xs text-muted-foreground"> · inactive</span>}
                </li>
              ))}
            </ul>
          )}

          <h2 className="pt-3 text-sm font-semibold">Assets it is responsible for</h2>
          {detail.assets.length === 0 ? (
            <p className="text-sm text-muted-foreground">None that you can see.</p>
          ) : (
            <ul className="text-sm" data-testid="department-assets">
              {detail.assets.map((a) => (
                <li key={a.id}>
                  <Link href={`/assets/${a.id}`} className="font-medium hover:underline">
                    {a.assetNumber}
                  </Link>{" "}
                  {a.label}
                  {a.department !== detail.path ? (
                    <span className="text-xs text-muted-foreground"> · {a.department}</span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {canManage ? (
        <section className="mt-10 rounded-lg border border-border/70 p-4">
          <h2 className="mb-3 text-sm font-semibold">Add a contact</h2>
          <AddDepartmentRoleForm departmentId={node.id} employees={employees} />
        </section>
      ) : null}
    </PageShell>
  );
}
