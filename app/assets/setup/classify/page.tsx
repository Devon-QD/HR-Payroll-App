import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Check, ListChecks } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ASSETS_SHELL_SIZE } from "@/src/modules/assets/lib/assets-shell";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import {
  AssetSectionTabs,
  AssetSetupTabs,
} from "@/src/modules/assets/components/asset-section-tabs";
import { requireAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import {
  CategorySectionForm,
  DepartmentSectionForm,
  LocationClassifyForm,
} from "@/src/modules/assets/components/classify-forms";
import {
  CLASSIFY_PAGE_SIZE,
  getClassificationOverview,
} from "@/src/modules/assets/data/get-classification";

export const metadata: Metadata = {
  title: "Classify records",
};

export const dynamic = "force-dynamic";

/**
 * Classification wizard (slice 1e): records made before the asset platform
 * get a configured category, a responsible department and, for locations, a
 * type and a place in the tree. Proposals are worked out each time; nothing
 * changes until an officer confirms, and a confirmation only fills fields
 * that are still empty. Officers see only the assets they may edit.
 */
type StepKey = "categories" | "departments" | "locations";

export default async function ClassifyRecordsPage({
  searchParams,
}: {
  searchParams: Promise<{ step?: string }>;
}) {
  const access = await requireAssetAccess("edit");
  const [overview, params] = await Promise.all([
    getClassificationOverview(access),
    searchParams,
  ]);
  // One step at a time: categories, then departments, then location types.
  const steps: Array<{
    key: StepKey;
    label: string;
    remaining: number;
    blocked?: string;
  }> = [
    {
      key: "categories",
      label: "Categories",
      remaining: overview.categoriesSetUp ? overview.category.remaining : 0,
      blocked: overview.categoriesSetUp ? undefined : "Set up first",
    },
    {
      key: "departments",
      label: "Departments",
      remaining: overview.department.remaining,
    },
    ...(overview.location
      ? [
          {
            key: "locations" as const,
            label: "Locations",
            remaining: overview.location.remaining,
          },
        ]
      : []),
  ];
  const asked = steps.find((step) => step.key === params.step);
  const current =
    asked ??
    steps.find((step) => step.remaining > 0 || step.blocked) ??
    steps[0];
  const next =
    steps
      .slice(steps.indexOf(current) + 1)
      .find((step) => step.remaining > 0) ?? null;
  const more = (remaining: number) =>
    remaining > CLASSIFY_PAGE_SIZE
      ? ` Showing the first ${CLASSIFY_PAGE_SIZE}; the rest follow once these are done.`
      : "";

  return (
    <PageShell size={ASSETS_SHELL_SIZE}>
      <PageHeader
        title="Classify records"
        icon={ListChecks}
        description="Confirm or correct the proposed category, department and location type for records made before categories, departments and the location tree existed. Nothing changes until you confirm, and nothing already set is replaced."
      />
      <AssetSectionTabs access={access} current="setup" />
      <AssetSetupTabs access={access} current="classify" />

      <ol
        aria-label="Steps"
        className="mt-6 grid gap-2 sm:grid-cols-3"
        data-testid="classify-steps"
      >
        {steps.map((step, index) => {
          const active = step.key === current.key;
          const done = step.remaining === 0 && !step.blocked;
          return (
            <li key={step.key}>
              <Link
                href={`/assets/setup/classify?step=${step.key}`}
                aria-current={active ? "step" : undefined}
                className={cn(
                  "flex min-h-14 items-center gap-3 rounded-xl border px-4 py-2.5 transition-colors",
                  active
                    ? "border-primary bg-primary/10"
                    : "border-border bg-card hover:bg-muted/60",
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    "inline-flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
                    done
                      ? "bg-success/10 text-success"
                      : active
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted text-muted-foreground",
                  )}
                >
                  {done ? <Check className="size-4" /> : index + 1}
                </span>
                <span className="min-w-0">
                  <span
                    className={cn(
                      "block text-sm font-medium",
                      active ? "text-primary" : undefined,
                    )}
                  >
                    {step.label}
                  </span>
                  <span
                    className={cn(
                      "block text-xs",
                      done
                        ? "text-success"
                        : step.remaining > 0
                          ? "text-warning-ink"
                          : "text-muted-foreground",
                    )}
                  >
                    {step.blocked ??
                      (done ? "Done" : `${step.remaining} to check`)}
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ol>

      {current.key === "categories" ? (
        <section
          className="mt-6 space-y-3"
          data-testid="classify-category-section"
        >
          <h2 className="text-sm font-semibold">
            Categories{" "}
            <span className="font-normal text-muted-foreground">
              · {overview.category.remaining} without one
            </span>
          </h2>
          {!overview.categoriesSetUp ? (
            <p className="text-sm text-muted-foreground">
              No categories are set up yet.{" "}
              <Link href="/assets/setup" className="underline">
                Set up groups and categories
              </Link>{" "}
              first.
            </p>
          ) : overview.category.remaining === 0 ? (
            <p className="text-sm text-muted-foreground">
              Every asset you can edit has a category.
            </p>
          ) : (
            <>
              <p className="text-xs text-muted-foreground">
                Only categories that match each asset&apos;s current built-in
                category are offered, so nothing entered is changed. To move an
                asset to a different kind of category, edit the asset.
                {more(overview.category.remaining)}
              </p>
              {overview.category.sections.map((section) => (
                <CategorySectionForm
                  key={`${section.builtIn}|${section.proposal?.id ?? ""}`}
                  section={section}
                />
              ))}
            </>
          )}
        </section>
      ) : null}

      {current.key === "departments" ? (
        <section
          className="mt-6 space-y-3"
          data-testid="classify-department-section"
        >
          <h2 className="text-sm font-semibold">
            Responsible departments{" "}
            <span className="font-normal text-muted-foreground">
              · {overview.department.remaining} without one
            </span>
          </h2>
          {overview.department.remaining === 0 ? (
            <p className="text-sm text-muted-foreground">
              Every asset you can edit has a responsible department.
            </p>
          ) : overview.department.options.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No active departments yet.
            </p>
          ) : (
            <>
              {more(overview.department.remaining) ? (
                <p className="text-xs text-muted-foreground">
                  {more(overview.department.remaining)}
                </p>
              ) : null}
              {overview.department.sections.map((section) => (
                <DepartmentSectionForm
                  key={section.proposal?.id ?? "none"}
                  section={section}
                  options={overview.department.options}
                />
              ))}
            </>
          )}
        </section>
      ) : null}

      {current.key === "locations" && overview.location ? (
        <section
          className="mt-6 space-y-3"
          data-testid="classify-location-section"
        >
          <h2 className="text-sm font-semibold">
            Locations{" "}
            <span className="font-normal text-muted-foreground">
              · {overview.location.remaining} without a type or a place in the
              tree
            </span>
          </h2>
          {overview.location.remaining === 0 ? (
            <p className="text-sm text-muted-foreground">
              Every active location has a type and a place.
            </p>
          ) : (
            <>
              <p className="text-xs text-muted-foreground">
                Tick locations, then confirm the proposed types and, for the
                ones still at top level, choose the building or floor they are
                in. A location that already has a type or a place keeps it.
              </p>
              <LocationClassifyForm
                rows={overview.location.rows}
                parents={overview.location.parents}
              />
            </>
          )}
        </section>
      ) : null}

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
        <p className="text-sm text-muted-foreground">
          {next
            ? `Next: ${next.label.toLowerCase()}, ${next.remaining} to check.`
            : "Nothing else waiting after this step."}
        </p>
        {next ? (
          <Button
            variant="outline"
            nativeButton={false}
            render={<Link href={`/assets/setup/classify?step=${next.key}`} />}
          >
            {current.remaining > 0 ? "Skip for now" : "Next step"}
            <ArrowRight />
          </Button>
        ) : (
          <Button
            variant="outline"
            nativeButton={false}
            render={<Link href="/assets" />}
          >
            Back to the register
          </Button>
        )}
      </div>
    </PageShell>
  );
}
