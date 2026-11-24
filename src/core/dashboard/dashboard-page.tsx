import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import {
  CalendarClock,
  ClipboardCheck,
  FileSignature,
  Hourglass,
  Users,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import {
  HubAttentionStrip,
  HubMetricGrid,
  HubMetricTile,
  HubPanel,
  HubQueuePanel,
  HubQueueScroll,
  hubMetricColumns,
} from "@/src/components/layout/hub-ui";
import { PageAlert } from "@/src/components/ui/page-alert";
import { getOperationalHomeDashboard } from "@/src/core/dashboard/get-operational-home";
import { UI_MOTION } from "@/src/config/ui-typography";
import { formatDisplayDate } from "@/src/lib/format";
import { getApplicationChrome } from "@/src/modules/admin/data/get-application-chrome";
import { PROBATION_WARNING_DAYS } from "@/src/modules/hr/lib/contract-probation";

function greetingForHour(hour: number): string {
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function contractUrgency(days: number): {
  label: string;
  variant: "destructive" | "warning" | "outline" | "secondary";
} {
  if (days < 0) return { label: "Expired", variant: "destructive" };
  if (days <= 30) return { label: `${days}d`, variant: "warning" };
  if (days <= 60) return { label: `${days}d`, variant: "outline" };
  return { label: `${days}d`, variant: "secondary" };
}

function probationUrgency(days: number): {
  label: string;
  variant: "warning" | "secondary";
} {
  if (days === 0) return { label: "Today", variant: "warning" };
  if (days <= PROBATION_WARNING_DAYS) {
    return { label: `${days}d`, variant: "warning" };
  }
  return { label: `${days}d`, variant: "secondary" };
}

export async function DashboardPage() {
  const [dashboard, chrome] = await Promise.all([
    getOperationalHomeDashboard(),
    getApplicationChrome(),
  ]);

  if (!dashboard) {
    return (
      <PageShell size="lg">
        <PageHeader
          title="Dashboard"
          description={`Sign in to see operational work for ${chrome.organizationName}.`}
        />
      </PageShell>
    );
  }

  const hour = new Date().getHours();
  const greeting = greetingForHour(hour);
  const todayLabel = new Intl.DateTimeFormat("en-TT", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date());

  const metrics: Array<{
    key: string;
    href?: string;
    label: string;
    value: number;
    hint: string;
    icon: LucideIcon;
    emphasize?: boolean;
  }> = [];

  const nextProbation = dashboard.probationsEnding[0] ?? null;
  const canSeeAnyMetric =
    dashboard.canApproveLeave ||
    dashboard.canViewLeave ||
    dashboard.canViewContracts;

  if (dashboard.canApproveLeave && dashboard.pendingLeaveCount > 0) {
    metrics.push({
      key: "pending-leave",
      href: "/people/leave#approvals",
      label: "Awaiting your decision",
      value: dashboard.pendingLeaveCount,
      hint: "Leave requests to approve",
      icon: ClipboardCheck,
      emphasize: true,
    });
  }

  if (dashboard.canViewLeave && dashboard.currentlyOnLeaveCount > 0) {
    metrics.push({
      key: "on-leave",
      href: "/people/leave?view=on-leave",
      label: "Currently on leave",
      value: dashboard.currentlyOnLeaveCount,
      hint: "Approved leave covering today",
      icon: Users,
    });
  }

  if (dashboard.canViewContracts && dashboard.contractsExpiringUrgentCount > 0) {
    metrics.push({
      key: "contracts-urgent",
      href: "/contracts?expiring=30",
      label: "Contracts · 30 days",
      value: dashboard.contractsExpiringUrgentCount,
      hint: "Renew or close soon",
      icon: FileSignature,
      emphasize: true,
    });
  }

  if (dashboard.canViewContracts && dashboard.contractsExpiringCount > 0) {
    metrics.push({
      key: "contracts-90",
      href: "/contracts?within=90",
      label: "Contracts · 90 days",
      value: dashboard.contractsExpiringCount,
      hint: "Watch list for monitoring",
      icon: CalendarClock,
    });
  }

  if (dashboard.canViewContracts && nextProbation) {
    metrics.push({
      key: "probation-ending",
      href: "#probation",
      label: "On probation",
      value: dashboard.probationsEndingCount,
      hint: `Next ends ${formatDisplayDate(nextProbation.probationEndDate)} · ${nextProbation.employeeName}`,
      icon: Hourglass,
      emphasize: dashboard.probationsEndingSoonCount > 0,
    });
  }

  const showProbationQueue =
    dashboard.canViewContracts && dashboard.probationsEnding.length > 0;
  const queueCount =
    (dashboard.canApproveLeave ? 1 : 0) +
    (dashboard.canViewContracts ? 1 : 0) +
    (showProbationQueue ? 1 : 0);
  const hasQueues = queueCount > 0;
  const attentionParts: string[] = [];
  if (dashboard.pendingLeaveCount > 0) {
    attentionParts.push(
      `${dashboard.pendingLeaveCount} leave approval${dashboard.pendingLeaveCount === 1 ? "" : "s"}`,
    );
  }
  if (dashboard.contractsExpiringUrgentCount > 0) {
    attentionParts.push(
      `${dashboard.contractsExpiringUrgentCount} contract${dashboard.contractsExpiringUrgentCount === 1 ? "" : "s"} within 30 days`,
    );
  }
  if (dashboard.canViewContracts && dashboard.probationsEndingSoonCount > 0) {
    attentionParts.push(
      `${dashboard.probationsEndingSoonCount} probation${dashboard.probationsEndingSoonCount === 1 ? "" : "s"} ending within ${PROBATION_WARNING_DAYS} days`,
    );
  }

  return (
    <PageShell size="lg">
      <PageHeader
        title={`${greeting}, ${dashboard.firstName}`}
        description={`${todayLabel} · ${chrome.organizationName}. Focus on what needs attention today.`}
      />

      {dashboard.vacationForfeitureWarning ? (
        <PageAlert
          severity={
            dashboard.vacationForfeitureWarning.isUrgent
              ? "critical"
              : "warning"
          }
          title="Mandatory vacation cannot roll over"
        >
          <p>{dashboard.vacationForfeitureWarning.message}</p>
          <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
            <Link
              href="/me/leave/new"
              className="font-medium underline underline-offset-2 hover:text-foreground"
            >
              Request vacation leave
            </Link>
            <Link
              href="/me/leave?focus=forfeiture"
              className="font-medium underline underline-offset-2 hover:text-foreground"
            >
              Open My Leave
            </Link>
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Leave must finish on or before{" "}
            {dashboard.vacationForfeitureWarning.contractEndDateIso}.
          </p>
        </PageAlert>
      ) : null}

      {attentionParts.length > 0 ? (
        <HubAttentionStrip>
          <span className="font-medium">Needs attention · </span>
          {attentionParts.join(" · ")}
        </HubAttentionStrip>
      ) : canSeeAnyMetric ? (
        <p className="text-sm text-muted-foreground">
          Nothing urgent in your queues right now.
        </p>
      ) : null}

      {metrics.length > 0 ? (
        <HubMetricGrid columns={hubMetricColumns(metrics.length)}>
          {metrics.map((metric) => (
            <HubMetricTile
              key={metric.key}
              href={metric.href}
              label={metric.label}
              value={metric.value}
              hint={metric.hint}
              icon={metric.icon}
              emphasize={metric.emphasize}
            />
          ))}
        </HubMetricGrid>
      ) : canSeeAnyMetric ? null : (
        <HubPanel>
          <p className="text-sm text-muted-foreground">
            No leave or contract monitoring permissions on this account. Use the
            sidebar, or ask an administrator for access.
          </p>
        </HubPanel>
      )}

      {hasQueues ? (
        <div
          className={cn(
            "grid gap-5",
            queueCount >= 3
              ? "lg:grid-cols-2 xl:grid-cols-3"
              : queueCount === 2
                ? "lg:grid-cols-2"
                : "lg:grid-cols-1",
          )}
        >
          {dashboard.canApproveLeave ? (
            <HubQueuePanel
              title="Leave awaiting decision"
              icon={ClipboardCheck}
              href="/people/leave#approvals"
              linkLabel="Open leave"
              count={dashboard.pendingLeaveCount}
              empty="No leave requests are waiting for your decision."
            >
              <HubQueueScroll>
                <ul className="divide-y divide-border/70">
                  {dashboard.pendingLeaveForMe.map((request) => (
                    <li key={request.id}>
                      <Link
                        href={`/people/leave/${request.id}`}
                        className={cn(
                          "-mx-2 flex items-start justify-between gap-3 rounded-lg px-2 py-3",
                          UI_MOTION.interactive,
                          "hover:bg-muted/40",
                        )}
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">
                            {request.employeeName}
                          </p>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {request.leaveTypeName}
                            {request.requestNumber
                              ? ` · ${request.requestNumber}`
                              : ""}
                          </p>
                        </div>
                        <span className="shrink-0 text-right text-xs text-muted-foreground">
                          {formatDisplayDate(request.startDate)}
                          <span className="mt-0.5 block">
                            to {formatDisplayDate(request.endDate)}
                          </span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </HubQueueScroll>
              {dashboard.pendingLeaveCount >
              dashboard.pendingLeaveForMe.length ? (
                <p className="mt-3 text-xs text-muted-foreground">
                  Showing {dashboard.pendingLeaveForMe.length} of{" "}
                  {dashboard.pendingLeaveCount}.{" "}
                  <Link
                    href="/people/leave#approvals"
                    className="font-medium underline-offset-2 hover:underline"
                  >
                    View all
                  </Link>
                </p>
              ) : null}
            </HubQueuePanel>
          ) : null}

          {dashboard.canViewContracts ? (
            <HubQueuePanel
              title="Contracts expiring"
              icon={FileSignature}
              href="/contracts?within=90"
              linkLabel="Monitor"
              count={dashboard.contractsExpiringCount}
              empty="No current contracts expire within 90 days."
            >
              <HubQueueScroll>
                <ul className="divide-y divide-border/70">
                  {dashboard.contractsExpiring.map((contract) => {
                    const urgency = contractUrgency(contract.daysUntilExpiry);
                    return (
                      <li key={contract.id}>
                        <Link
                          href={`/people/employees/${contract.employeeId}/contracts/${contract.id}`}
                          className={cn(
                            "-mx-2 flex items-start justify-between gap-3 rounded-lg px-2 py-3",
                            UI_MOTION.interactive,
                            "hover:bg-muted/40",
                          )}
                        >
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium">
                              {contract.employeeName}
                            </p>
                            <p className="mt-0.5 truncate text-xs text-muted-foreground">
                              {contract.positionTitle}
                            </p>
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-1">
                            <Badge variant={urgency.variant}>
                              {urgency.label}
                            </Badge>
                            <span className="text-xs text-muted-foreground">
                              {formatDisplayDate(contract.endDate)}
                            </span>
                          </div>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </HubQueueScroll>
              {dashboard.contractsExpiringCount >
              dashboard.contractsExpiring.length ? (
                <p className="mt-3 text-xs text-muted-foreground">
                  Showing {dashboard.contractsExpiring.length} of{" "}
                  {dashboard.contractsExpiringCount}.{" "}
                  <Link
                    href="/contracts?within=90"
                    className="font-medium underline-offset-2 hover:underline"
                  >
                    View all
                  </Link>
                </p>
              ) : null}
            </HubQueuePanel>
          ) : null}

          {showProbationQueue ? (
            <div id="probation" className="scroll-mt-6">
              <HubQueuePanel
                title="Probation ending"
                icon={Hourglass}
                href="/contracts"
                linkLabel="Contracts"
                count={dashboard.probationsEndingCount}
                empty="No employees are currently on probation."
              >
                <HubQueueScroll>
                  <ul className="divide-y divide-border/70">
                    {dashboard.probationsEnding.map((probation) => {
                      const urgency = probationUrgency(probation.daysUntilEnd);
                      return (
                        <li key={probation.id}>
                          <Link
                            href={`/people/employees/${probation.employeeId}/contracts/${probation.id}`}
                            className={cn(
                              "-mx-2 flex items-start justify-between gap-3 rounded-lg px-2 py-3",
                              UI_MOTION.interactive,
                              "hover:bg-muted/40",
                            )}
                          >
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium">
                                {probation.employeeName}
                              </p>
                              <p className="mt-0.5 truncate text-xs text-muted-foreground">
                                {probation.positionTitle}
                              </p>
                            </div>
                            <div className="flex shrink-0 flex-col items-end gap-1">
                              <Badge variant={urgency.variant}>
                                {urgency.label}
                              </Badge>
                              <span className="text-xs text-muted-foreground">
                                {formatDisplayDate(probation.probationEndDate)}
                              </span>
                            </div>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </HubQueueScroll>
                {dashboard.probationsEndingCount >
                dashboard.probationsEnding.length ? (
                  <p className="mt-3 text-xs text-muted-foreground">
                    Showing the next {dashboard.probationsEnding.length} of{" "}
                    {dashboard.probationsEndingCount}.
                  </p>
                ) : null}
              </HubQueuePanel>
            </div>
          ) : null}
        </div>
      ) : null}

    </PageShell>
  );
}
