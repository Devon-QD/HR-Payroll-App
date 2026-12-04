"use client";

import { useEffect } from "react";
import Link from "next/link";
import {
  Building2Icon,
  CheckCircle2Icon,
  CircleAlertIcon,
  Globe2Icon,
  Network,
  SaveIcon,
} from "lucide-react";
import { toast } from "sonner";

import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { FormPageActions } from "@/src/components/layout/page-actions";
import { OverflowMenu } from "@/src/components/overflow-menu";
import { FieldError, FieldHint, FieldLabel } from "@/src/components/ui/field";
import {
  updateOrganization,
  type OrganizationFormState,
} from "@/src/modules/admin/actions/update-organization";
import type { OrganizationProfile } from "@/src/modules/admin/data/get-organization-profile";

type OrganizationFormProps = {
  organization: OrganizationProfile;
  updatedAtLabel: string;
  canManageReporting?: boolean;
  brandAccent?: string;
};

const initialState: OrganizationFormState = {
  status: "idle",
  message: "",
};


export function OrganizationForm({
  organization,
  updatedAtLabel,
  canManageReporting = false,
  brandAccent,
}: OrganizationFormProps) {
  const [state, formAction, isPending] = useKeepValuesFormAction(
    updateOrganization,
    initialState,
  );

  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message);
    }

    if (state.status === "error") {
      toast.error(state.message);
    }

    if (state.status === "conflict") {
      toast.warning(state.message);
    }
  }, [state]);

  return (
    <SettingsSectionChrome
        title="Edit organization"
        description="Manage organization identity, contact information, regional defaults, operational status and reporting lines."
        actions={
          <>
            <FormPageActions cancelHref="/administration/organization">
              <Button type="submit" form="organization-profile-form" disabled={isPending}>
                <SaveIcon />
                {isPending ? "Saving…" : "Save changes"}
              </Button>
            </FormPageActions>
            {canManageReporting ? (
              <OverflowMenu
                label="Organization form actions"
                items={[
                  {
                    key: "reporting-lines",
                    label: "Reporting lines",
                    href: "/administration/organization/reporting",
                  },
                ]}
              />
            ) : null}
          </>
        }
      >
      

      <form
        key={`${organization.id}-v${organization.version}`}
        id="organization-profile-form"
        onSubmit={formAction}
        className="flex flex-col gap-8"
      >
        <input type="hidden" name="id" value={organization.id} />
        <input type="hidden" name="version" value={organization.version} />

        {state.status !== "idle" && (
          <div
            className={
              state.status === "success"
                ? ""
                : "border-y border-destructive/40 bg-destructive/5 py-3"
            }
            role={state.status === "success" ? "status" : "alert"}
          >
            <div className="flex items-start gap-3 px-1">
              {state.status === "success" ? (
                <CheckCircle2Icon className="mt-0.5 size-4 shrink-0" />
              ) : (
                <CircleAlertIcon className="mt-0.5 size-4 shrink-0 text-destructive" />
              )}
              <p className="text-sm">{state.message}</p>
            </div>
          </div>
        )}

        <section aria-labelledby="identity-heading">
          <div className="mb-4 flex items-center gap-2">
            <Building2Icon className="size-4 text-muted-foreground" />
            <h2
              id="identity-heading"
              className="text-[0.9375rem] font-semibold text-heading"
            >
              Organization identity
            </h2>
          </div>

          <div className="grid gap-5 md:grid-cols-2">
            <div>
              <FieldLabel htmlFor="name">Display name</FieldLabel>
              <Input
                id="name"
                name="name"
                defaultValue={organization.name}
                required
                maxLength={160}
                className="mt-2"
                aria-invalid={Boolean(state.errors?.name)}
                aria-describedby={state.errors?.name ? "name-error" : undefined}
              />
              {state.errors?.name ? (
                <FieldError id="name-error">{state.errors?.name}</FieldError>
              ) : null}
            </div>

            <div>
              <FieldLabel htmlFor="code">Organization code</FieldLabel>
              <Input
                id="code"
                name="code"
                defaultValue={organization.code}
                required
                maxLength={20}
                className="mt-2 font-mono uppercase"
                aria-invalid={Boolean(state.errors?.code)}
                aria-describedby={state.errors?.code ? "code-error" : undefined}
              />
              {state.errors?.code ? (
                <FieldError id="code-error">{state.errors?.code}</FieldError>
              ) : null}
            </div>

            <div>
              <FieldLabel htmlFor="legalName">Legal name</FieldLabel>
              <Input
                id="legalName"
                name="legalName"
                defaultValue={organization.legalName ?? ""}
                maxLength={200}
                className="mt-2"
                aria-invalid={Boolean(state.errors?.legalName)}
                aria-describedby={
                  state.errors?.legalName ? "legal-name-error" : undefined
                }
              />
              {state.errors?.legalName ? (
                <FieldError id="legal-name-error">{state.errors?.legalName}</FieldError>
              ) : null}
            </div>

            <div>
              <FieldLabel htmlFor="shortName">Short name</FieldLabel>
              <Input
                id="shortName"
                name="shortName"
                defaultValue={organization.shortName ?? ""}
                maxLength={50}
                className="mt-2"
                placeholder="Shown in the sidebar"
                aria-invalid={Boolean(state.errors?.shortName)}
                aria-describedby={
                  state.errors?.shortName ? "short-name-error" : undefined
                }
              />
              {state.errors?.shortName ? (
                <FieldError id="short-name-error">{state.errors?.shortName}</FieldError>
              ) : null}
            </div>
          </div>
        </section>

        <section aria-labelledby="brand-heading" className="border-t border-border pt-8">
          <div className="mb-4 flex items-center gap-2">
            <h2
              id="brand-heading"
              className="text-[0.9375rem] font-semibold text-heading"
            >
              Brand appearance
            </h2>
          </div>
          {/*
            The colour theme moved to Settings → Appearance. The stored brand
            accent is kept (read-only) and offered there as the custom theme;
            this form no longer posts a brandAccent field, so saving the
            profile never rewrites it.
          */}
          <p className="text-sm text-muted-foreground">
            The colour theme is chosen in{" "}
            <Link
              href="/administration/appearance"
              className="font-medium text-primary underline-offset-4 hover:underline"
            >
              Settings → Appearance
            </Link>
            .
            {brandAccent ? (
              <>
                {" "}
                Your existing brand accent ({brandAccent}) is kept and can be
                used there as a custom theme.
              </>
            ) : null}
          </p>
        </section>

        <section aria-labelledby="contact-heading">
          <div className="mb-4 flex items-center gap-2">
            <Globe2Icon className="size-4 text-muted-foreground" />
            <h2
              id="contact-heading"
              className="text-[0.9375rem] font-semibold text-heading"
            >
              Contact information
            </h2>
          </div>

          <div className="grid gap-5 md:grid-cols-2">
            <div>
              <FieldLabel htmlFor="email">General email</FieldLabel>
              <Input
                id="email"
                name="email"
                type="email"
                defaultValue={organization.email ?? ""}
                className="mt-2"
                aria-invalid={Boolean(state.errors?.email)}
                aria-describedby={
                  state.errors?.email ? "email-error" : undefined
                }
              />
              {state.errors?.email ? (
                <FieldError id="email-error">{state.errors?.email}</FieldError>
              ) : null}
            </div>

            <div>
              <FieldLabel htmlFor="phone">Telephone</FieldLabel>
              <Input
                id="phone"
                name="phone"
                type="tel"
                defaultValue={organization.phone ?? ""}
                className="mt-2"
              />
            </div>

            <div className="md:col-span-2">
              <FieldLabel htmlFor="website">Website</FieldLabel>
              <Input
                id="website"
                name="website"
                type="url"
                placeholder="https://example.com"
                defaultValue={organization.website ?? ""}
                className="mt-2"
                aria-invalid={Boolean(state.errors?.website)}
                aria-describedby={
                  state.errors?.website ? "website-error" : undefined
                }
              />
              {state.errors?.website ? (
                <FieldError id="website-error">{state.errors?.website}</FieldError>
              ) : null}
            </div>
          </div>
        </section>

        <section aria-labelledby="regional-heading">
          <h2
            id="regional-heading"
            className="mb-4 text-[0.9375rem] font-semibold text-heading"
          >
            Regional defaults
          </h2>

          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            <div>
              <FieldLabel htmlFor="defaultTimeZone">Time zone</FieldLabel>
              <select
                id="defaultTimeZone"
                name="defaultTimeZone"
                defaultValue={organization.defaultTimeZone}
                className="mt-2 flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <option value="America/Port_of_Spain">
                  America/Port_of_Spain
                </option>
                <option value="America/New_York">America/New_York</option>
                <option value="America/Toronto">America/Toronto</option>
                <option value="Europe/London">Europe/London</option>
                <option value="UTC">UTC</option>
              </select>
              {state.errors?.defaultTimeZone ? (
                <FieldError id="timezone-error">{state.errors?.defaultTimeZone}</FieldError>
              ) : null}
            </div>

            <div>
              <FieldLabel htmlFor="defaultCurrency">Currency</FieldLabel>
              <select
                id="defaultCurrency"
                name="defaultCurrency"
                defaultValue={organization.defaultCurrency}
                className="mt-2 flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <option value="TTD">TTD — Trinidad and Tobago Dollar</option>
                <option value="USD">USD — United States Dollar</option>
                <option value="CAD">CAD — Canadian Dollar</option>
                <option value="GBP">GBP — Pound Sterling</option>
                <option value="EUR">EUR — Euro</option>
              </select>
              {state.errors?.defaultCurrency ? (
                <FieldError id="currency-error">{state.errors?.defaultCurrency}</FieldError>
              ) : null}
            </div>

            <div>
              <FieldLabel htmlFor="defaultLanguage">Language</FieldLabel>
              <select
                id="defaultLanguage"
                name="defaultLanguage"
                defaultValue={organization.defaultLanguage}
                className="mt-2 flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <option value="en">English</option>
                <option value="en-TT">English — Trinidad and Tobago</option>
                <option value="es">Spanish</option>
                <option value="fr">French</option>
              </select>
              {state.errors?.defaultLanguage ? (
                <FieldError id="language-error">{state.errors?.defaultLanguage}</FieldError>
              ) : null}
            </div>

            <div>
              <FieldLabel htmlFor="dateFormat">Date format</FieldLabel>
              <select
                id="dateFormat"
                name="dateFormat"
                defaultValue={organization.dateFormat}
                className="mt-2 flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <option value="dd/MM/yyyy">DD/MM/YYYY</option>
                <option value="MM/dd/yyyy">MM/DD/YYYY</option>
                <option value="yyyy-MM-dd">YYYY-MM-DD</option>
              </select>
              {state.errors?.dateFormat ? (
                <FieldError id="date-format-error">{state.errors?.dateFormat}</FieldError>
              ) : null}
            </div>

            <div>
              <FieldLabel htmlFor="firstDayOfWeek">First day of week</FieldLabel>
              <select
                id="firstDayOfWeek"
                name="firstDayOfWeek"
                defaultValue={String(organization.firstDayOfWeek)}
                className="mt-2 flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <option value="0">Sunday</option>
                <option value="1">Monday</option>
                <option value="2">Tuesday</option>
                <option value="3">Wednesday</option>
                <option value="4">Thursday</option>
                <option value="5">Friday</option>
                <option value="6">Saturday</option>
              </select>
              {state.errors?.firstDayOfWeek ? (
                <FieldError id="first-day-error">{state.errors?.firstDayOfWeek}</FieldError>
              ) : null}
            </div>
          </div>
        </section>

        <section aria-labelledby="status-heading">
          <h2
            id="status-heading"
            className="mb-4 text-[0.9375rem] font-semibold text-heading"
          >
            Operational status
          </h2>

          <div className="grid gap-6 md:grid-cols-2">
            <div>
              <FieldLabel htmlFor="status">Organization status</FieldLabel>
              <select
                id="status"
                name="status"
                defaultValue={organization.status}
                className="mt-2 flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <option value="DRAFT">Draft</option>
                <option value="ACTIVE">Active</option>
                <option value="SUSPENDED">Suspended</option>
                <option value="INACTIVE">Inactive</option>
                <option value="ARCHIVED">Archived</option>
              </select>
              {state.errors?.status ? (
                <FieldError id="status-error">{state.errors?.status}</FieldError>
              ) : null}
            </div>

            <div className="flex items-start gap-3 pt-1 md:pt-7">
              <input
                id="isActive"
                name="isActive"
                type="checkbox"
                defaultChecked={organization.isActive}
                className="mt-0.5 size-4"
              />
              <div>
                <FieldLabel htmlFor="isActive">Organization is active</FieldLabel>
                <FieldHint className="mt-1">
                  Inactive Organizations should not permit normal operational
                  transactions.
                </FieldHint>
              </div>
            </div>
          </div>
        </section>

        <footer className="flex flex-col gap-3 border-t border-border pt-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <Badge variant="outline">Version {organization.version}</Badge>
            <span>Last updated {updatedAtLabel}</span>
          </div>

          <Button type="submit" disabled={isPending}>
            <SaveIcon />
            {isPending ? "Saving…" : "Save changes"}
          </Button>
        </footer>
      </form>

      <section
        aria-labelledby="reporting-lines-callout-heading"
        className="rounded-xl border border-border p-4"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Network className="size-4 text-muted-foreground" />
              <h2
                id="reporting-lines-callout-heading"
                className="text-[0.9375rem] font-semibold text-heading"
              >
                Reporting lines
              </h2>
            </div>
            <p className="mt-2 text-sm text-muted-foreground">
              Configure which position each role reports to. This is separate
              from organization name and code, and uses the same position
              hierarchy as Employees → Organization.
            </p>
          </div>

          {canManageReporting ? (
            <Button
              nativeButton={false}
              variant="outline"
              render={<Link href="/administration/organization/reporting" />}
            >
              <Network />
              Edit reporting lines
            </Button>
          ) : (
            <p className="text-xs text-muted-foreground">
              Requires people.manage to edit.
            </p>
          )}
        </div>
      </section>
    </SettingsSectionChrome>
  );
}
