import Link from "next/link";
import { cookies } from "next/headers";

import { cn } from "@/lib/utils";
import { PageShell } from "@/src/components/layout/page-shell";
import {
  DASHBOARD_DISMISS_COOKIE,
  parseDashboardDismissals,
} from "@/src/core/dashboard/dashboard-dismissals";
import { getNeedsYouActions } from "@/src/core/dashboard/get-needs-you-actions";
import { getOperationalHomeDashboard } from "@/src/core/dashboard/get-operational-home";
import { NeedsYouStream } from "@/src/core/dashboard/needs-you-stream";
import { UI_MOTION, UI_TYPOGRAPHY } from "@/src/config/ui-typography";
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

  return (
    <PageShell size="lg" className="gap-5 sm:gap-7">
      <section
        className={cn("nx-dashboard-hero", UI_MOTION.pageEnter)}
        aria-labelledby="dashboard-org"
      >
        <div className="nx-dashboard-hero-sheen" aria-hidden />
        <div className="relative z-[1] flex flex-col">
          <div>
            <p className="font-mono text-xs font-semibold tracking-tight text-muted-foreground sm:text-[0.8125rem]">
              {chrome.organizationCode}
            </p>
            <h1 id="dashboard-org" className="nx-dashboard-brand mt-1.5">
              {chrome.organizationName}
            </h1>
            <p className="nx-dashboard-greeting mt-2.5">
              {greeting}, {dashboard.firstName}
              <span className="text-muted-foreground/45" aria-hidden>
                {" "}
                ·{" "}
              </span>
              <span className="text-muted-foreground/90">{todayLabel}</span>
            </p>
          </div>

          <div className="nx-dashboard-pulse mt-5 sm:mt-6">
            {hasAttention || unreadAlertCount > 0 ? (
              <>
                <span
                  className="nx-attention-dot nx-attention-dot--pulse"
                  aria-hidden
                />
                <span className="text-sm font-semibold tracking-tight text-health-at-risk">
                  Needs attention
                </span>
                {needsYou.categories.map((cat) => (
                  <span
                    key={cat.id}
                    className="inline-flex items-center gap-x-3 text-sm"
                  >
                    <span className="text-muted-foreground/35" aria-hidden>
                      ·
                    </span>
                    <Link
                      href={cat.href}
                      className={cn(
                        "tabular-nums text-foreground/85 underline-offset-2 hover:text-foreground hover:underline",
                        UI_MOTION.interactive,
                      )}
                    >
                      {cat.label}{" "}
                      <span className="font-semibold tabular-nums">
                        {cat.count}
                      </span>
                    </Link>
                  </span>
                ))}
                {unreadAlertCount > 0 ? (
                  <span className="inline-flex items-center gap-x-3 text-sm">
                    <span className="text-muted-foreground/35" aria-hidden>
                      ·
                    </span>
                    <Link
                      href={notificationInboxFilterHref({ kind: "unread" })}
                      className={cn(
                        "tabular-nums text-foreground/85 underline-offset-2 hover:text-foreground hover:underline",
                        UI_MOTION.interactive,
                      )}
                    >
                      Alerts{" "}
                      <span className="font-semibold tabular-nums">
                        {unreadAlertCount}
                      </span>
                    </Link>
                  </span>
                ) : null}
              </>
            ) : (
              <>
                <span
                  className="nx-attention-dot nx-attention-dot--clear"
                  aria-hidden
                />
                <span className="text-sm font-semibold tracking-tight text-health-on-track">
                  All clear
                </span>
              </>
            )}
          </div>

          <NeedsYouStream
            actions={needsYou.actions}
            userId={dashboard.userId}
            initialDismissedIds={initialDismissedIds}
            canSeeOps={canSeeOps}
            hasOperationalAttention={hasAttention}
            inboxHref={NOTIFICATION_INBOX_PATH}
          />
        </div>
      </section>

      {monitor.length > 0 ? (
        <nav
          aria-label="Operational glance"
          className={cn(
            "nx-dashboard-monitor nx-dashboard-enter-delay-2 flex flex-wrap items-baseline gap-x-5 gap-y-2",
            UI_MOTION.pageEnter,
          )}
        >
          <span className={cn(UI_TYPOGRAPHY.metaLabel, "shrink-0")}>
            Glance
          </span>
          {monitor.map((fact, i) => (
            <span key={fact.key} className="inline-flex items-baseline gap-x-5">
              {i > 0 ? (
                <span className="text-muted-foreground/35" aria-hidden>
                  ·
                </span>
              ) : null}
              <Link
                href={fact.href}
                className={cn(
                  "inline-flex items-baseline gap-2 text-sm",
                  UI_MOTION.interactive,
                  "hover:text-foreground",
                )}
              >
                <span className="text-muted-foreground">{fact.label}</span>
                <span className="font-semibold tabular-nums tracking-tight text-foreground">
                  {fact.value}
                </span>
              </Link>
            </span>
          ))}
        </nav>
      ) : null}
    </PageShell>
  );
}
