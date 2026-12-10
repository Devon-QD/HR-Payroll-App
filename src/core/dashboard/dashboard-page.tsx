import Link from "next/link";
import { cookies } from "next/headers";

import {
  BarChart3,
  CalendarPlus,
  PackagePlus,
  UserPlus,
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
import { getDashboardSpotlight } from "@/src/core/dashboard/get-dashboard-spotlight";
import { DashboardSpotlight } from "@/src/core/dashboard/dashboard-spotlight";
import { ComingUpCard } from "@/src/core/dashboard/coming-up-card";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getOperationalHomeDashboard } from "@/src/core/dashboard/get-operational-home";
import { AnnouncementsDashboardPanel } from "@/src/modules/communication/announcements/components/announcements-dashboard-panel";
import { ContactHelpCard } from "@/src/modules/communication/helpdesk/components/contact-help-card";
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

  const spotlight = await getDashboardSpotlight(dashboard, summary);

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

  /** Mock-up header: one secondary + one primary action at most. */
  const headerActions = [
    capabilities?.employeeId
      ? { href: "/me/leave/new", label: "Request leave", icon: CalendarPlus }
      : null,
    capabilities?.can("payroll.manage")
      ? { href: "/payroll/runs/new", label: "Start pay run", icon: Wallet }
      : capabilities?.can("people.manage")
        ? { href: "/people/employees/new", label: "Add a person", icon: UserPlus }
        : null,
  ].filter((action) => action !== null);

  const intro = (
    <header data-slot="page-header" className={cn("flex flex-col gap-4", UI_MOTION.pageEnter)}>
      <div className="min-w-0">
        <h1
          id="dashboard-org"
          className="font-heading text-[1.625rem] leading-tight font-semibold tracking-[-0.015em] text-primary-foreground sm:text-[2rem]"
        >
          {greeting}, {dashboard.firstName}
        </h1>
        <p className="mt-1.5 text-[0.9375rem] text-primary-foreground/85">
          {todayLabel} · {chrome.organizationName}
          {needsYou.attentionTotal > 0 ? (
            <>
              {" · "}
              <span className="font-semibold text-primary-foreground">
                {needsYou.attentionTotal === 1
                  ? "1 thing needs you today"
                  : `${needsYou.attentionTotal} things need you today`}
              </span>
            </>
          ) : null}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {hasAttention || unreadAlertCount > 0 ? (
          <>
            <span className="inline-flex items-center gap-2 rounded-full bg-card px-3 py-1 font-semibold text-health-at-risk">
              <span className="nx-attention-dot nx-attention-dot--pulse" aria-hidden />
              Needs attention
            </span>
            {needsYou.categories.map((cat) => (
              <Link
                key={cat.id}
                href={cat.href}
                className="rounded-full bg-primary-foreground/15 px-3 py-1 text-primary-foreground transition-colors duration-hover hover:bg-primary-foreground/25"
              >
                {cat.label} <span className="font-semibold tabular-nums">{cat.count}</span>
              </Link>
            ))}
            {unreadAlertCount > 0 ? (
              <Link
                href={notificationInboxFilterHref({ kind: "unread" })}
                className="rounded-full bg-primary-foreground/15 px-3 py-1 text-primary-foreground transition-colors duration-hover hover:bg-primary-foreground/25"
              >
                Alerts <span className="font-semibold tabular-nums">{unreadAlertCount}</span>
              </Link>
            ) : null}
          </>
        ) : (
          <span className="inline-flex items-center gap-2 rounded-full bg-card px-3 py-1 font-semibold text-success">
            <span className="nx-attention-dot nx-attention-dot--clear" aria-hidden />
            All clear
          </span>
        )}
      </div>
      {headerActions.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          {headerActions.map((action, index) => {
            const Icon = action.icon;
            const primary = index === headerActions.length - 1;
            return (
              <Link
                key={action.href}
                href={action.href}
                className={cn(
                  "inline-flex min-h-10 items-center gap-2 rounded-[var(--radius-control)] px-4 text-sm font-semibold transition-colors duration-hover",
                  primary
                    ? "bg-primary-foreground text-primary hover:bg-primary-foreground/90"
                    : "border border-primary-foreground/60 text-primary-foreground hover:bg-primary-foreground/10",
                )}
              >
                <Icon className="size-4" aria-hidden />
                {action.label}
              </Link>
            );
          })}
        </div>
      ) : null}
    </header>
  );

  return (
    <PageShell
      size="lg"
      template="dashboard"
      className="max-w-none gap-0 p-0 sm:gap-0 md:p-0 lg:px-0 lg:pt-0 lg:pb-0 min-[1920px]:max-w-none"
    >
      <DashboardSpotlight metrics={spotlight.metrics} intro={intro} />

      <div
        className={cn(
          "flex w-full max-w-[96rem] flex-col gap-5 px-4 pb-10 md:px-6 lg:px-8 min-[1920px]:max-w-none",
          spotlight.metrics.length > 0 ? "pt-5" : "-mt-16",
        )}
      >
      <div className="nx-dashboard-grid grid gap-4 lg:grid-cols-3 lg:gap-5">
        <section
          aria-labelledby="dashboard-org"
          className="min-w-0 rounded-xl border bg-card p-4 shadow-card sm:p-6 lg:col-span-2"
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

        <aside className="nx-dashboard-aside flex min-w-0 flex-col gap-4 lg:gap-5">
          <ComingUpCard items={spotlight.comingUp} />
          <AnnouncementsDashboardPanel />
          <ContactHelpCard />
          <section className="rounded-xl border bg-card p-4 shadow-card sm:p-6" aria-labelledby="quick-actions">
            <h2 id="quick-actions" className="text-base font-semibold text-heading">
              Quick actions
            </h2>
            <ul className="mt-3 flex flex-col gap-1">
              {quickActions.map((action) => {
                const Icon = action.icon;
                return (
                  <li key={action.href}>
                    <Link
                      href={action.href}
                      className="flex items-center gap-3 rounded-lg px-2 py-2 text-sm font-medium transition-colors duration-hover hover:bg-tint hover:text-primary"
                    >
                      <span className="nx-icon-badge size-8" data-tone="default">
                        <Icon className="size-4" aria-hidden />
                      </span>
                      {action.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>

          {monitor.length > 0 ? (
            <section className="rounded-xl border bg-card p-4 shadow-card sm:p-6" aria-labelledby="glance">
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
      </div>
    </PageShell>
  );
}
