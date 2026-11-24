import Link from "next/link";
import type { Metadata } from "next";
import {
  AlertTriangle,
  Bell,
  Mail,
  Pencil,
  RefreshCw,
  Server,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { PageActionsEnd } from "@/src/components/layout/page-actions";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import {
  DirectoryDesktopOnly,
  DirectoryMobileList,
  HubAttentionStrip,
  HubEmptyState,
} from "@/src/components/layout/hub-ui";
import { UI_ELEVATION } from "@/src/config/ui-elevation";
import { activeStateBadgeVariant } from "@/src/config/ui-colors";
import { formatDisplayDateTime } from "@/src/lib/format";
import { createTestNotification } from "@/src/modules/admin/actions/create-test-notification";
import { processSystemEmailQueue } from "@/src/modules/admin/actions/manage-system-email";
import { AdministrationNav } from "@/src/modules/admin/components/administration-nav";
import { SystemEmailTestForm } from "@/src/modules/admin/components/system-email-test-form";
import { getEmailAdministrationData } from "@/src/modules/admin/data/get-email-administration";

export const metadata: Metadata = {
  title: "System Email",
};

export const dynamic = "force-dynamic";

type SearchParams = Promise<{
  filter?: string;
}>;

type DeliveryFilter = "pending" | "failed";

function parseFilter(value: string | undefined): DeliveryFilter | null {
  if (value === "pending" || value === "failed") {
    return value;
  }
  return null;
}

function emailHref(params: { filter?: DeliveryFilter | null }): string {
  const query = new URLSearchParams();
  if (params.filter) {
    query.set("filter", params.filter);
  }
  const encoded = query.toString();
  return encoded
    ? `/administration/notifications/email?${encoded}`
    : "/administration/notifications/email";
}

function label(value: string): string {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function Detail({
  label: detailLabel,
  value,
}: {
  label: string;
  value: string | null | undefined;
}) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{detailLabel}</p>
      <p className="mt-1 break-words text-sm font-medium">
        {value?.trim() || "Not configured"}
      </p>
    </div>
  );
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
        "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs transition-colors",
        active
          ? "border-warning/40 bg-warning/15 font-medium text-warning-foreground dark:text-warning"
          : "border-warning/40 bg-background/60 text-warning-foreground dark:text-warning hover:bg-warning/10",
      )}
    >
      <span>{chipLabel}</span>
      <span className="tabular-nums opacity-80">{count}</span>
    </Link>
  );
}

function deliveryStatusBadgeVariant(
  status: string,
): "success" | "destructive" | "outline" | "warning" {
  if (status === "SENT") return "success";
  if (status === "FAILED") return "destructive";
  if (status === "PENDING" || status === "PROCESSING") return "warning";
  return "outline";
}

export default async function SystemEmailPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const params = await searchParams;
  const filter = parseFilter(params.filter);
  const data = await getEmailAdministrationData();

  const smtpHost = data.smtp.host
    ? `${data.smtp.host}:${data.smtp.port}`
    : null;
  const smtpSender = [data.smtp.fromName, data.smtp.fromEmail]
    .filter(Boolean)
    .join(" · ");

  const attentionChips = [
    data.totals.pending > 0
      ? {
          key: "pending" as const,
          label: "Pending",
          count: data.totals.pending,
        }
      : null,
    data.totals.failed > 0
      ? {
          key: "failed" as const,
          label: "Failed",
          count: data.totals.failed,
        }
      : null,
  ].filter(Boolean) as Array<{
    key: DeliveryFilter;
    label: string;
    count: number;
  }>;

  const filteredDeliveries = data.recent.filter((delivery) => {
    if (filter === "pending") {
      return (
        delivery.status === "PENDING" || delivery.status === "PROCESSING"
      );
    }
    if (filter === "failed") {
      return delivery.status === "FAILED";
    }
    return true;
  });

  return (
    <PageShell size="lg">
      <AdministrationNav />

      <PageHeader
        title="System Email"
        description="SMTP configuration, delivery queue, and system notification email status."
        backHref="/administration"
        backLabel="Administration"
        actions={
          <PageActionsEnd>
            <Button
              nativeButton={false}
              variant="outline"
              render={
                <Link href="/administration/notifications/email/setup" />
              }
            >
              <Pencil />
              Configure SMTP
            </Button>
            <form action={processSystemEmailQueue}>
              <Button type="submit" variant="outline">
                <RefreshCw />
                Process queue
              </Button>
            </form>
          </PageActionsEnd>
        }
      />

      {attentionChips.length > 0 ? (
        <HubAttentionStrip className="flex flex-wrap items-center gap-2">
          <span className="mr-1 font-medium">Needs attention</span>
          {attentionChips.map((chip) => (
            <AttentionChip
              key={chip.key}
              href={emailHref({
                filter: filter === chip.key ? null : chip.key,
              })}
              label={chip.label}
              count={chip.count}
              active={filter === chip.key}
            />
          ))}
        </HubAttentionStrip>
      ) : null}

      {filter ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4 text-sm">
          <p className="text-muted-foreground">
            {filter === "pending"
              ? "Showing pending and processing deliveries in the recent list."
              : "Showing failed deliveries in the recent list."}
          </p>
          <Link
            href={emailHref({})}
            className="text-xs text-muted-foreground hover:text-foreground"
          >
            Clear filter
          </Link>
        </div>
      ) : null}

      <section aria-labelledby="smtp-heading">
        <div className="mb-4 flex items-center gap-2">
          <Server className="size-4 text-muted-foreground" />
          <h2
            id="smtp-heading"
            className="text-sm font-semibold tracking-wide uppercase"
          >
            SMTP status
          </h2>
        </div>

        <div className="grid gap-6 sm:grid-cols-3">
          <div>
            <p className="text-xs text-muted-foreground">Delivery</p>
            <div className="mt-2">
              <Badge variant={activeStateBadgeVariant(data.smtp.enabled)}>
                {data.smtp.enabled ? "Enabled" : "Disabled"}
              </Badge>
            </div>
          </div>
          <Detail label="SMTP server" value={smtpHost} />
          <Detail label="Sender" value={smtpSender || null} />
        </div>

        {data.smtp.configurationErrors.length > 0 ? (
          <Link
            href="/administration/notifications/email/setup"
            className="mt-5 block space-y-1.5 border-y border-destructive/30 py-3 transition-colors hover:bg-destructive/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <div className="flex items-center gap-2 text-sm font-medium text-destructive">
              <AlertTriangle className="size-4 shrink-0" />
              SMTP configuration requires attention
            </div>
            {data.smtp.configurationErrors.map((error) => (
              <p key={error} className="text-xs text-muted-foreground">
                {error}
              </p>
            ))}
            <p className="pt-1 text-xs font-medium text-destructive">
              Open SMTP setup to configure your provider →
            </p>
          </Link>
        ) : (
          <p className="mt-4 text-xs text-muted-foreground">
            Source:{" "}
            {data.smtp.source === "organization"
              ? "Organization settings"
              : "Environment variables"}
            <span className="mx-1.5 text-border">·</span>
            <Link
              href="/administration/notifications/email/setup"
              className="text-foreground hover:underline"
            >
              Edit SMTP
            </Link>
          </p>
        )}

        <p className="mt-4 text-xs text-muted-foreground">
          Payslip email needs SMTP configured, a posted pay run’s{" "}
          <span className="text-foreground">Release &amp; email payslips</span>
          , then Process queue (or{" "}
          <code className="text-foreground">npm run email:process</code>).
        </p>
      </section>

      <section
        aria-labelledby="tools-heading"
        className="border-t border-border pt-8"
      >
        <div className="mb-4 flex items-center gap-2">
          <Mail className="size-4 text-muted-foreground" />
          <h2
            id="tools-heading"
            className="text-sm font-semibold tracking-wide uppercase"
          >
            Tools
          </h2>
        </div>

        <div className="grid gap-8 md:grid-cols-2">
          <div>
            <p className="text-sm font-medium">Connection test</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Send a one-off SMTP probe to a recipient address.
            </p>
            <div className="mt-3">
              <SystemEmailTestForm />
            </div>
          </div>

          <div>
            <p className="text-sm font-medium">Notification test</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Create an in-app notification and queue the matching email.
            </p>
            <form action={createTestNotification} className="mt-3">
              <Button type="submit" variant="outline">
                <Bell />
                Create test notification
              </Button>
            </form>
          </div>
        </div>
      </section>

      <section
        aria-labelledby="deliveries-heading"
        className="border-t border-border pt-8"
      >
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div className="flex items-center gap-2">
            <Mail className="size-4 text-muted-foreground" />
            <h2
              id="deliveries-heading"
              className="text-sm font-semibold tracking-wide uppercase"
            >
              Recent deliveries
            </h2>
            <span className="text-xs tabular-nums text-muted-foreground">
              {filteredDeliveries.length}
            </span>
          </div>
          {!filter ? (
            <p className="text-xs text-muted-foreground">
              <span className="tabular-nums">{data.totals.sent}</span> sent
              <span className="mx-1.5 text-border">·</span>
              <span className="tabular-nums">{data.totals.cancelled}</span>{" "}
              cancelled
            </p>
          ) : null}
        </div>

        {filteredDeliveries.length === 0 ? (
          <HubEmptyState
            message={
              filter
                ? "No matching deliveries in the recent list."
                : "No system emails have been queued."
            }
          />
        ) : (
          <>
            <DirectoryMobileList>
              {filteredDeliveries.map((delivery) => (
                <div
                  key={delivery.id}
                  className={cn("rounded-xl p-4", UI_ELEVATION.surface)}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-medium">{delivery.subject}</p>
                    <Badge
                      variant={deliveryStatusBadgeVariant(delivery.status)}
                    >
                      {label(delivery.status)}
                    </Badge>
                  </div>
                  <p className="mt-1 break-all text-xs text-muted-foreground">
                    {delivery.recipientName
                      ? `${delivery.recipientName} · `
                      : ""}
                    {delivery.recipientEmail}
                  </p>
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    {delivery.attemptCount}/{delivery.maximumAttempts} attempts
                    <span className="mx-1.5 text-border">·</span>
                    {formatDisplayDateTime(delivery.createdAt)}
                  </p>
                  {delivery.lastError ? (
                    <p className="mt-1.5 text-xs text-destructive">
                      {delivery.lastError}
                    </p>
                  ) : null}
                </div>
              ))}
            </DirectoryMobileList>

            <DirectoryDesktopOnly>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] table-fixed text-left text-sm">
                  <colgroup>
                    <col className="w-[46%]" />
                    <col className="w-[16%]" />
                    <col className="w-[16%]" />
                    <col className="w-[22%]" />
                  </colgroup>
                  <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="px-3 py-3 font-medium">Delivery</th>
                      <th className="px-3 py-3 font-medium">Status</th>
                      <th className="px-3 py-3 font-medium">Attempts</th>
                      <th className="px-3 py-3 font-medium">Created</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {filteredDeliveries.map((delivery) => (
                      <tr key={delivery.id} className="hover:bg-muted/30">
                        <td className="px-3 py-3 align-top">
                          <p className="font-medium">{delivery.subject}</p>
                          <p className="mt-0.5 break-all text-xs text-muted-foreground">
                            {delivery.recipientName
                              ? `${delivery.recipientName} · `
                              : ""}
                            {delivery.recipientEmail}
                          </p>
                          {delivery.lastError ? (
                            <p className="mt-1.5 text-xs text-destructive">
                              {delivery.lastError}
                            </p>
                          ) : null}
                        </td>
                        <td className="px-3 py-3 align-top">
                          <Badge
                            variant={deliveryStatusBadgeVariant(
                              delivery.status,
                            )}
                          >
                            {label(delivery.status)}
                          </Badge>
                        </td>
                        <td className="px-3 py-3 align-top tabular-nums text-muted-foreground">
                          {delivery.attemptCount} / {delivery.maximumAttempts}
                        </td>
                        <td className="px-3 py-3 align-top text-xs text-muted-foreground">
                          {formatDisplayDateTime(delivery.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </DirectoryDesktopOnly>
          </>
        )}
      </section>
    </PageShell>
  );
}
