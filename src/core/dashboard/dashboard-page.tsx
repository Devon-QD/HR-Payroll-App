import Link from "next/link";
import { cookies } from "next/headers";

import {
  BarChart3,
  CalendarDays,
  CalendarPlus,
  FileSignature,
  type LucideIcon,
  PackagePlus,
  UserPlus,
  Users,
  Wallet,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { PageShell } from "@/src/components/layout/page-shell";
import {
  DASHBOARD_DISMISS_COOKIE,
  parseDashboardDismissals,
} from "@/src/core/dashboard/dashboard-dismissals";
import { getNeedsYouActions } from "@/src/core/dashboard/get-needs-you-actions";
import { getDashboardSummary } from "@/src/core/dashboard/get-dashboard-summary";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getOperationalHomeDashboard } from "@/src/core/dashboard/get-operational-home";
import { NeedsYouStream } from "@/src/core/dashboard/needs-you-stream";
import { UI_MOTION } from "@/src/config/ui-typography";
import { getApplicationChrome } from "@/src/modules/admin/data/get-application-chrome";
import { getUnreadNotificationCount } from "@/src/modules/notifications/data/get-user-notifications";
import {
  NOTIFICATION_INBOX_PATH,
  notificationInboxFilterHref,
} from "@/src/modules/notifications/lib/notification-inbox-filters";

function greetingForHour(hour: number): string {
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

type MonitorFact = {
  key: string;
  label: string;
  value: number;
  href: string;
};

export async function DashboardPage() {
  const [dashboard, chrome, cookieStore, unreadAlertCount] = await Promise.all([
    getOperationalHomeDashboard(),
    getApplicationChrome(),
    cookies(),
    getUnreadNotificationCount(),
  ]);
  const needsYou = dashboard
    ? await getNeedsYouActions(dashboard)
    : { actions: [], categories: [], attentionTotal: 0 };

  if (!dashboard) {
    return (
      <PageShell size="lg" className="gap-0">
        <section className="nx-dashboard-hero">
          <p className="font-mono text-xs font-semibold tracking-tight text-muted-foreground">
            {chrome.organizationCode}
          </p>
          <h1 className="nx-dashboard-brand mt-2">{chrome.organizationName}</h1>
          <p className="mt-3 max-w-xl text-[0.9375rem] leading-relaxed text-muted-foreground">
            Sign in to see operational work for {chrome.organizationName}.
          </p>
        </section>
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

  const canSeeOps =
    dashboard.canApproveLeave ||
    dashboard.canViewLeave ||
    dashboard.canViewContracts ||
    dashboard.canViewAssets;

  /** Informational facts that are not already in the Needs you stream. */
  const monitor: MonitorFact[] = [];
  if (dashboard.canViewLeave && dashboard.currentlyOnLeaveCount > 0) {
    monitor.push({
      key: "on-leave",
      label: "On leave today",
      value: dashboard.currentlyOnLeaveCount,
      href: "/people/leave?view=on-leave",
    });
  }
  if (dashboard.canViewAssets && dashboard.assetAttention.availableCount > 0) {
    monitor.push({
      key: "assets-available",
      label: "Assets available",
      value: dashboard.assetAttention.availableCount,
      href: "/assets?status=AVAILABLE",
    });
  }

  const hasAttention = needsYou.attentionTotal > 0;
  const dismissCookieRaw = cookieStore.get(DASHBOARD_DISMISS_COOKIE)?.value;
  let dismissCookieValue: string | null = null;
  if (dismissCookieRaw) {
    try {
      dismissCookieValue = decodeURIComponent(dismissCookieRaw);
    } catch {
      dismissCookieValue = dismissCookieRaw;
    }
  }
  const initialDismissedIds = parseDashboardDismissals(
    dismissCookieValue,
    dashboard.userId,
  );

  const capabilities = await getUserCapabilities();
  const summary = await getDashboardSummary({
    canViewPeople: dashboard.canViewPeople,
    canViewPayroll: dashboard.canViewPayroll,
  });

  const tiles: StatTile[] = [];
  if (summary.headcount) {
    tiles.push({
      key: "headcount",
      label: "Active people",
      value: String(summary.headcount.employees),
      hint:
        summary.headcount.board > 0
          ? `+ ${summary.headcount.board} board members`
          : "Employees",
      href: "/people",
      icon: Users,
    });
  }
  if (summary.latestPayRun) {
    tiles.push({
      key: "payroll",
      label: "Latest pay run",
      value: summary.latestPayRun.periodName,
      hint: `${summary.latestPayRun.runNumber} · ${titleCase(summary.latestPayRun.status)}`,
      href: `/payroll/runs/${summary.latestPayRun.id}`,
      icon: Wallet,
    });
  }
  if (dashboard.canApproveLeave || dashboard.canViewLeave) {
    tiles.push({
      key: "leave",
      label: "Leave awaiting you",
      value: String(dashboard.pendingLeaveCount),
      hint:
        dashboard.currentlyOnLeaveCount > 0
          ? `${dashboard.currentlyOnLeaveCount} on leave today`
          : "Nobody on leave today",
      href: "/people/leave",
      icon: CalendarDays,
      tone: dashboard.pendingLeaveCount > 0 ? "attention" : "neutral",
    });
  }
  if (dashboard.canViewContracts) {
    tiles.push({
      key: "contracts",
      label: "Contracts ending",
      value: String(dashboard.contractsExpiringCount),
      hint:
        dashboard.contractsExpiringUrgentCount > 0
          ? `${dashboard.contractsExpiringUrgentCount} within 30 days`
          : "Next 90 days",
      href: "/contracts",
      icon: FileSignature,
      tone: dashboard.contractsExpiringUrgentCount > 0 ? "attention" : "neutral",
    });
  }

  const quickActions = [
    capabilities?.can("people.manage")
      ? { href: "/people/employees/new", label: "Add a person", icon: UserPlus }
      : null,
    capabilities?.employeeId
      ? { href: "/me/leave/new", label: "Request my leave", icon: CalendarPlus }
      : null,
    capabilities?.can("leave.manage")
      ? { href: "/people/leave/new", label: "Leave for an employee", icon: CalendarPlus }
      : null,
    capabilities?.can("payroll.manage")
      ? { href: "/payroll/runs/new", label: "Start a pay period", icon: Wallet }
      : null,
    capabilities?.can("assets.manage")
      ? { href: "/assets/new", label: "Register an asset", icon: PackagePlus }
      : null,
    dashboard.canViewPayroll || dashboard.canViewPeople
      ? { href: "/reports", label: "Open reports", icon: BarChart3 }
      : null,
  ].filter((action) => action !== null);

  return (
    <PageShell size="lg">
      <header className={cn("flex flex-wrap items-end justify-between gap-4", UI_MOTION.pageEnter)}>
        <div className="min-w-0">
          <p className="text-sm font-medium text-muted-foreground">
            {chrome.organizationName} · {todayLabel}
          </p>
          <h1
            id="dashboard-org"
            className="mt-1 font-heading text-2xl font-semibold tracking-[-0.01em] text-heading sm:text-[1.75rem]"
          >
            {greeting}, {dashboard.firstName}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
          {hasAttention || unreadAlertCount > 0 ? (
            <>
              <span className="inline-flex items-center gap-2 font-semibold text-health-at-risk">
                <span className="nx-attention-dot nx-attention-dot--pulse" aria-hidden />
                Needs attention
              </span>
              {needsYou.categories.map((cat) => (
                <Link
                  key={cat.id}
                  href={cat.href}
                  className="rounded-full border border-border-strong bg-card px-3 py-0.5 text-foreground/85 transition-colors duration-hover hover:border-primary/40 hover:text-primary"
                >
                  {cat.label} <span className="font-semibold tabular-nums">{cat.count}</span>
                </Link>
              ))}
              {unreadAlertCount > 0 ? (
                <Link
                  href={notificationInboxFilterHref({ kind: "unread" })}
                  className="rounded-full border border-border-strong bg-card px-3 py-0.5 text-foreground/85 transition-colors duration-hover hover:border-primary/40 hover:text-primary"
                >
                  Alerts <span className="font-semibold tabular-nums">{unreadAlertCount}</span>
                </Link>
              ) : null}
            </>
          ) : (
            <span className="inline-flex items-center gap-2 font-semibold text-health-on-track">
              <span className="nx-attention-dot nx-attention-dot--clear" aria-hidden />
              All clear
            </span>
          )}
        </div>
      </header>

      {tiles.length > 0 ? (
        <section
          aria-label="Key numbers"
          className={cn(
            "grid grid-cols-2 gap-4",
            tiles.length >= 4 ? "xl:grid-cols-4" : "lg:grid-cols-3",
          )}
        >
          {tiles.map((tile) => {
            const Icon = tile.icon;
            return (
              <Link
                key={tile.key}
                href={tile.href}
                className={cn(
                  "group flex flex-col gap-1 rounded-xl border bg-card px-[1.125rem] py-4 shadow-card transition-[transform,box-shadow] duration-hover ease-motion hover:shadow-lift motion-safe:hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-[var(--focus-ring)]",
                  tile.tone === "attention" && "border-warning/50",
                )}
              >
                <span className="flex items-center justify-between gap-2 text-[0.8125rem] font-medium text-muted-foreground">
                  {tile.label}
                  <span className="nx-icon-badge size-8" data-tone="default">
                    <Icon className="size-4" aria-hidden />
                  </span>
                </span>
                <span className="truncate font-heading text-[1.625rem] leading-tight font-semibold tracking-tight text-heading tabular-nums">
                  {tile.value}
                </span>
                <span className="truncate text-xs text-muted-foreground">{tile.hint}</span>
              </Link>
            );
          })}
        </section>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-3 lg:gap-5">
        <section
          aria-labelledby="dashboard-org"
          className="min-w-0 rounded-xl border bg-card p-4 sm:p-5 lg:col-span-2"
        >
          <NeedsYouStream
            actions={needsYou.actions}
            userId={dashboard.userId}
            initialDismissedIds={initialDismissedIds}
            canSeeOps={canSeeOps}
            hasOperationalAttention={hasAttention}
            inboxHref={NOTIFICATION_INBOX_PATH}
            className="mt-0 sm:mt-0"
          />
        </section>

        <aside className="flex min-w-0 flex-col gap-4 lg:gap-5">
          <section className="rounded-xl border bg-card p-4 sm:p-5" aria-labelledby="quick-actions">
            <h2 id="quick-actions" className="text-[0.9375rem] font-semibold text-heading">
              Quick actions
            </h2>
            <ul className="mt-3 flex flex-col gap-1">
              {quickActions.map((action) => {
                const Icon = action.icon;
                return (
                  <li key={action.href}>
                    <Link
                      href={action.href}
                      className="flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors duration-hover hover:bg-tint hover:text-primary"
                    >
                      <Icon className="size-4 text-primary" aria-hidden />
                      {action.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>

          {monitor.length > 0 ? (
            <section className="rounded-xl border bg-card p-4 sm:p-5" aria-labelledby="glance">
              <h2 id="glance" className="text-[0.9375rem] font-semibold text-heading">
                At a glance
              </h2>
              <ul className="mt-3 flex flex-col divide-y">
                {monitor.map((fact) => (
                  <li key={fact.key}>
                    <Link
                      href={fact.href}
                      className="flex items-center justify-between gap-3 py-2 text-sm hover:text-foreground"
                    >
                      <span className="text-muted-foreground">{fact.label}</span>
                      <span className="font-semibold tabular-nums">{fact.value}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </aside>
      </div>
    </PageShell>
  );
}

type StatTile = {
  key: string;
  label: string;
  value: string;
  hint: string;
  href: string;
  icon: LucideIcon;
  tone?: "neutral" | "attention";
};

function titleCase(value: string): string {
  return value
    .toLowerCase()
    .replace(/_/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());
}
