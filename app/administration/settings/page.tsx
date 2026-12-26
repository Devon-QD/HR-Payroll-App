import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { EyeOff, Pencil, Settings2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { PageActionsEnd } from "@/src/components/layout/page-actions";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import {
  DirectoryDesktopOnly,
  DirectoryListCard,
  DirectoryMobileList,
  HubAttentionStrip,
  HubEmptyState,
} from "@/src/components/layout/hub-ui";
import { recordStatusBadgeVariant } from "@/src/config/ui-colors";
import { isEditableInAdvanced, isRetiredSetting, settingOwner } from "@/src/modules/admin/lib/setting-owners";
import {
  getDomainSettings,
  type DomainSettingRecord,
} from "@/src/modules/admin/data/get-domain-settings";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";

export const metadata: Metadata = {
  title: "Advanced settings",
};

export const dynamic = "force-dynamic";

type SearchParams = Promise<{
  filter?: string;
}>;

type SettingsFilter = "inactive";

function parseFilter(value: string | undefined): SettingsFilter | null {
  return value === "inactive" ? "inactive" : null;
}

function settingsHref(params: { filter?: SettingsFilter | null }): string {
  const query = new URLSearchParams();
  if (params.filter) {
    query.set("filter", params.filter);
  }
  const encoded = query.toString();
  return encoded
    ? `/administration/settings?${encoded}`
    : "/administration/settings";
}

function label(value: string): string {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function isSettingActive(setting: DomainSettingRecord): boolean {
  return setting.status === "ACTIVE";
}

function settingValue(setting: DomainSettingRecord): string {
  if (setting.isSensitive) {
    return "Sensitive value hidden";
  }

  if (setting.value === null || typeof setting.value === "undefined") {
    return "Not configured";
  }

  if (setting.dataType === "BOOLEAN") {
    return setting.value === true ? "Enabled" : "Disabled";
  }

  if (setting.dataType === "JSON") {
    const serialized = JSON.stringify(setting.value);
    return serialized.length > 80
      ? `${serialized.slice(0, 77)}…`
      : serialized;
  }

  return String(setting.value);
}

function AttentionChip({
  href,
  label: chipLabel,
  count,
  active = false,
}: {
  href: string;
  label: string;
  count: number;
  active?: boolean;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "inline-flex min-h-10 items-center gap-1.5 rounded-md border px-3 py-2 text-sm transition-colors xl:min-h-0 xl:px-2.5 xl:py-1 xl:text-xs",
        active
          ? "border-warning/40 bg-warning/15 font-medium text-warning-ink"
          : "border-warning/40 bg-background/60 text-warning-ink hover:bg-warning/10",
      )}
    >
      <span>{chipLabel}</span>
      <span className="tabular-nums opacity-80">{count}</span>
    </Link>
  );
}

function SettingStatusBadges({ setting }: { setting: DomainSettingRecord }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <Badge variant={recordStatusBadgeVariant(setting.status)}>
        {label(setting.status)}
      </Badge>
      {setting.isSensitive ? (
        <Badge variant="secondary">
          <EyeOff />
          Sensitive
        </Badge>
      ) : null}
    </span>
  );
}

function SettingPageLink({ settingCode }: { settingCode: string }) {
  if (isRetiredSetting(settingCode)) return <span className="text-muted-foreground">No longer used</span>;
  const owner = settingOwner(settingCode);
  return (
    <Link
      href={owner?.href ?? "/administration/settings/edit"}
      className="font-medium text-primary underline-offset-2 hover:underline"
    >
      {owner?.label ?? "Here"}
    </Link>
  );
}

export default async function DomainSettingsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const capabilities = await getUserCapabilities();
  if (!capabilities) redirect("/login");
  if (!capabilities.can("administration.view")) notFound();
  const params = await searchParams;
  const filter = parseFilter(params.filter);

  const settings = await getDomainSettings();

  const inactiveSettings = settings.filter(
    (setting) => !isSettingActive(setting),
  );
  const visibleSettings =
    filter === "inactive" ? inactiveSettings : settings;

  const groupedSettings = visibleSettings.reduce<
    Record<string, DomainSettingRecord[]>
  >((groups, setting) => {
    groups[setting.moduleKey] ??= [];
    groups[setting.moduleKey].push(setting);
    return groups;
  }, {});


  return (
    <SettingsSectionChrome
        title="Advanced settings"
        description="Every value the app has stored, to look at. Each one is changed on its own page; only the few without a page can be changed here."
        actions={
          <PageActionsEnd>
            <Button
              variant="outline"
              nativeButton={false}
              render={<Link href="/privacy" />}
            >
              Privacy notice
            </Button>
            {settings.some((setting) => isEditableInAdvanced(setting.settingCode)) ? (
              <Button
                variant="outline"
                nativeButton={false}
                render={<Link href="/administration/settings/edit" />}
              >
                <Pencil />
                Edit the ones without a page
              </Button>
            ) : null}
          </PageActionsEnd>
        }
      >
      

      {inactiveSettings.length > 0 ? (
        <HubAttentionStrip className="flex flex-wrap items-center gap-2">
          <span className="mr-1 font-medium">Needs attention</span>
          <AttentionChip
            href={settingsHref({
              filter: filter === "inactive" ? null : "inactive",
            })}
            label="Inactive"
            count={inactiveSettings.length}
            active={filter === "inactive"}
          />
        </HubAttentionStrip>
      ) : null}

      {filter ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4 text-sm">
          <p className="text-muted-foreground">
            Showing inactive advanced settings.
          </p>
          <Link
            href={settingsHref({})}
            className="text-xs text-muted-foreground hover:text-foreground"
          >
            Clear filter
          </Link>
        </div>
      ) : null}

      {visibleSettings.length === 0 ? (
        <HubEmptyState
          message={
            filter
              ? "No inactive advanced settings."
              : "No advanced settings are configured."
          }
        />
      ) : (
        <section aria-labelledby="settings-heading">
          <div className="mb-4 flex items-center gap-2">
            <Settings2 className="size-4 text-muted-foreground" />
            <h2
              id="settings-heading"
              className="text-[0.9375rem] font-semibold text-heading"
            >
              Settings
            </h2>
            <span className="text-xs tabular-nums text-muted-foreground">
              {visibleSettings.length}
            </span>
          </div>

          <DirectoryMobileList className="gap-6">
            {Object.entries(groupedSettings).map(
              ([moduleKey, moduleSettings]) => (
                <div key={moduleKey} className="flex flex-col gap-3">
                  <div className="flex items-center gap-2">
                    <h3 className="text-xs font-semibold tracking-wide uppercase text-muted-foreground">
                      {label(moduleKey)}
                    </h3>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {moduleSettings.length}
                    </span>
                  </div>
                  {moduleSettings.map((setting) => (
                    <DirectoryListCard
                      key={setting.id}
                      href={settingOwner(setting.settingCode)?.href ?? (isRetiredSetting(setting.settingCode) ? "/administration/settings" : "/administration/settings/edit")}
                      title={setting.name}
                      subtitle={setting.settingCode}
                      meta={settingValue(setting)}
                      badges={<SettingStatusBadges setting={setting} />}
                    />
                  ))}
                </div>
              ),
            )}
          </DirectoryMobileList>

          <DirectoryDesktopOnly>
            <div className="overflow-x-auto">
              <table className="phone-cards w-full min-w-[720px] table-fixed text-left text-sm">
                <colgroup>
                  <col className="w-[32%]" />
                  <col className="w-[32%]" />
                  <col className="w-[22%]" />
                  <col className="w-[14%]" />
                </colgroup>
                <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-3 py-3 font-medium">Setting</th>
                    <th className="px-3 py-3 font-medium">Value</th>
                    <th className="px-3 py-3 font-medium">Changed in</th>
                    <th className="px-3 py-3 font-medium">Status</th>
                  </tr>
                </thead>
                {Object.entries(groupedSettings).map(
                  ([moduleKey, moduleSettings]) => (
                    <tbody
                      key={moduleKey}
                      className="border-b border-border last:border-b-0"
                    >
                      <tr className="bg-muted/25">
                        <th
                          colSpan={4}
                          scope="colgroup"
                          className="px-3 py-2.5 text-left text-xs font-semibold tracking-wide uppercase text-muted-foreground"
                        >
                          <span className="inline-flex items-center gap-2">
                            <span>{label(moduleKey)}</span>
                            <span className="font-normal tabular-nums">
                              {moduleSettings.length}
                            </span>
                          </span>
                        </th>
                      </tr>
                      {moduleSettings.map((setting) => (
                        <tr
                          key={setting.id}
                          className="border-t border-border/70 hover:bg-muted/30"
                        >
                          <td className="px-3 py-3 align-top">
                            <p className="font-medium">{setting.name}</p>
                            <p className="mt-0.5 break-all font-mono text-xs text-muted-foreground">
                              {setting.settingCode}
                            </p>
                          </td>
                          <td data-label="Value" className="px-3 py-3 align-top">
                            <p className="break-words text-sm font-medium">
                              {settingValue(setting)}
                            </p>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              {label(setting.dataType)}
                            </p>
                          </td>
                          <td data-label="Changed in" className="px-3 py-3 align-top">
                            <SettingPageLink settingCode={setting.settingCode} />
                          </td>
                          <td data-label="Status" className="px-3 py-3 align-top">
                            <SettingStatusBadges setting={setting} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  ),
                )}
              </table>
            </div>
          </DirectoryDesktopOnly>
        </section>
      )}

    </SettingsSectionChrome>
  );
}
