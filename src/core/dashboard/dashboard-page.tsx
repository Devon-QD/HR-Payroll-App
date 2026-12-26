import type { CSSProperties } from "react";
import Link from "next/link";

import {
  BarChart3,
  CalendarPlus,
  PackagePlus,
  ScanBarcode,
  UserPlus,
  Wallet,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { PageShell } from "@/src/components/layout/page-shell";
import { attachPersonPhotos } from "@/src/core/dashboard/attach-person-photos";
import { getHomeSignals } from "@/src/core/dashboard/get-home-signals";
import { getNeedsYouActions } from "@/src/core/dashboard/get-needs-you-actions";
import { getDashboardSummary } from "@/src/core/dashboard/get-dashboard-summary";
import { getDashboardSpotlight } from "@/src/core/dashboard/get-dashboard-spotlight";
import { getHiddenHomeCards } from "@/src/core/dashboard/get-hidden-home-cards";
import { HomeBoard } from "@/src/core/dashboard/home-board";
import { getHomeViewer } from "@/src/core/dashboard/home-lists";
import { HomeLiveRefresh } from "@/src/core/dashboard/home-live-refresh";
import { quietTeamCards } from "@/src/core/dashboard/team-cards-model";
import { getTeamCards } from "@/src/core/dashboard/get-team-cards";
import { ApprovalsAuthorityCard, TeamAvailabilityCard } from "@/src/core/dashboard/team-cards";
import { ComingUpCard } from "@/src/core/dashboard/coming-up-card";
import { localDateLabel, localGreeting } from "@/src/core/dashboard/greeting";
import { HOME_STATUS_LABEL, homeStatusTone } from "@/src/core/dashboard/home-status";
import { quietMorningLine } from "@/src/core/dashboard/spotlight-model";
import { getOperationalHomeDashboard } from "@/src/core/dashboard/get-operational-home";
import { AnnouncementsDashboardPanel } from "@/src/modules/communication/announcements/components/announcements-dashboard-panel";
import { ContactHelpCard } from "@/src/modules/communication/helpdesk/components/contact-help-card";
import { SETUP_MANAGE } from "@/src/config/settings-nav.config";
import { UI_MOTION } from "@/src/config/ui-typography";
import { todayIsoDate } from "@/src/lib/today";
import { getHomeSetup } from "@/src/modules/admin/data/get-setup-checklist";
import { getApplicationChrome } from "@/src/modules/admin/data/get-application-chrome";
import { getAlertRotation } from "@/src/core/dashboard/get-alert-rotation";
import { loadLoginBackdropSetting } from "@/src/modules/appearance/data/get-login-backdrop";
import { getUnreadNotificationCount } from "@/src/modules/notifications/data/get-user-notifications";
import { notificationInboxFilterHref } from "@/src/modules/notifications/lib/notification-inbox-filters";

export async function DashboardPage() {
  const [viewer, chrome] = await Promise.all([getHomeViewer(), getApplicationChrome()]);

  if (!viewer) {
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

  const { capabilities } = viewer;
  // Everything starts at once; only what needs another part's answer waits for it.
  const dashboardLoad = getOperationalHomeDashboard().then((loaded) => {
    if (!loaded) throw new Error("Home could not be loaded for this person.");
    return loaded;
  });
  const summaryLoad = getDashboardSummary({
    canViewPeople: viewer.canViewPeople,
    canViewPayroll: viewer.canViewPayroll,
  });
  const signalsLoad = getHomeSignals();
  const needsYouLoad = Promise.all([dashboardLoad, signalsLoad]).then(async ([loaded, found]) => {
    const result = await getNeedsYouActions({ ...loaded, ...found });
    return { ...result, actions: await attachPersonPhotos(result.actions, capabilities) };
  });
  const spotlightLoad = Promise.all([dashboardLoad, summaryLoad]).then(async ([loaded, summary]) => {
    const result = await getDashboardSpotlight(loaded, summary);
    return { ...result, comingUp: await attachPersonPhotos(result.comingUp, capabilities) };
  });
  // Cards are awaited here, not rendered in place, so the layout knows which have something to show.
  const [dashboard, signals, needsYou, spotlight, unreadAlertCount, backdropSetting, rotation, hiddenCards, announcements, help, teamCards, setup] =
    await Promise.all([
      dashboardLoad,
      signalsLoad,
      needsYouLoad,
      spotlightLoad,
      getUnreadNotificationCount(),
      viewer.user.organizationId ? loadLoginBackdropSetting(viewer.user.organizationId) : Promise.resolve(null),
      getAlertRotation(viewer.user.id, viewer.user.organizationId),
      getHiddenHomeCards(viewer.user.id),
      AnnouncementsDashboardPanel(),
      ContactHelpCard(),
      getTeamCards(),
      viewer.user.organizationId && capabilities.canAny(...SETUP_MANAGE)
        ? getHomeSetup(viewer.user.organizationId, viewer.user.id)
        : null,
    ]);
  const { actions } = needsYou;
  const { comingUp } = spotlight;

  const now = new Date();
  const greeting = localGreeting(now);
  const todayLabel = localDateLabel(now);

  const canSeeOps =
    dashboard.canApproveLeave ||
    dashboard.canViewLeave ||
    dashboard.canViewContracts ||
    dashboard.canViewAssets;

  const statusTone = homeStatusTone({
    dueInDays: needsYou.actions.map((action) => action.dueInDays),
    attentionTotal: needsYou.attentionTotal,
    unreadAlertCount,
  });
  // The inbox has every waiting decision; with none, it opens on the unread alerts.
  const statusHref = notificationInboxFilterHref({
    kind: needsYou.attentionTotal > 0 ? "needs-you" : "unread",
  });

  const overdueCount = needsYou.actions.filter((action) => action.dueInDays !== undefined && action.dueInDays < 0).length;
  const quietLine =
    needsYou.attentionTotal === 0 ? quietMorningLine(comingUp, todayIsoDate()) : null;
  const backdrop = backdropSetting?.image && backdropSetting.showOnHome
    ? { imageVersion: backdropSetting.version, focus: backdropSetting.focus }
    : null;

  // Same rule as the calendar page itself.
  const canOpenCalendar =
    capabilities.canAny(
      "leave.manage",
      "people.manage",
      "leave.approve",
      "people.directory.view",
      "leave.request",
    );

  const quickActions = [
    capabilities.can("people.manage")
      ? { href: "/people/employees/new", label: "Add a person", icon: UserPlus }
      : null,
    capabilities.employeeId
      ? { href: "/me/leave/new", label: "Request my leave", icon: CalendarPlus }
      : null,
    capabilities.can("leave.manage")
      ? { href: "/people/leave/new", label: "Leave for an employee", icon: CalendarPlus }
      : null,
    capabilities.can("payroll.manage")
      ? { href: "/payroll/runs/new", label: "Start a pay period", icon: Wallet }
      : null,
    capabilities.can("assets.manage")
      ? { href: "/assets/new", label: "Register an asset", icon: PackagePlus }
      : null,
    capabilities.can("inventory.issue") || capabilities.can("inventory.receive")
      ? { href: "/assets/inventory/quick", label: "Quick issue and receive", icon: ScanBarcode }
      : null,
    dashboard.canViewPayroll || dashboard.canViewPeople
      ? { href: "/reports", label: "Open reports", icon: BarChart3 }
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
        <p className="mt-1.5 text-[0.9375rem] text-primary-foreground/95">
          {/* One dot says how things stand; the Needs you card below has the detail. */}
          {statusTone === "clear" ? (
            <span
              role="img"
              className="nx-home-status"
              data-tone={statusTone}
              aria-label={HOME_STATUS_LABEL[statusTone]}
              title={HOME_STATUS_LABEL[statusTone]}
              data-testid="home-status-dot"
            />
          ) : (
            <Link
              href={statusHref}
              className="nx-home-status"
              data-tone={statusTone}
              aria-label={HOME_STATUS_LABEL[statusTone]}
              title={HOME_STATUS_LABEL[statusTone]}
              data-testid="home-status-dot"
            />
          )}
          {todayLabel} · {chrome.organizationName}
          {needsYou.attentionTotal > 0 ? (
            <>
              {" · "}
              <span className="font-semibold text-primary-foreground">
                {needsYou.attentionTotal === 1
                  ? "1 thing needs you"
                  : `${needsYou.attentionTotal} things need you`}
                {overdueCount > 0 ? `, ${overdueCount} overdue` : ""}
              </span>
            </>
          ) : quietLine ? (
            <>
              {" · "}
              <span className="font-semibold text-primary-foreground">{quietLine}</span>
            </>
          ) : null}
        </p>
      </div>
    </header>
  );

  const quickActionsStrip = (
    <section aria-labelledby="quick-actions">
      <h2 id="quick-actions" className="text-base font-semibold text-heading">
        Quick actions
      </h2>
      <ul className="nx-home-actions mt-3">
        {quickActions.map((action) => {
          const Icon = action.icon;
          return (
            <li key={action.href}>
              <Link href={action.href} className="bg-card shadow-card">
                <span className="nx-icon-badge size-8 shrink-0" data-tone="default">
                  <Icon className="size-4" aria-hidden />
                </span>
                {action.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );

  const forYou = signals.forYou;
  const forYouCard = forYou.length > 0 ? (
    <section className="rounded-xl border bg-card p-4 shadow-card sm:p-6" aria-labelledby="for-you">
      <h2 id="for-you" className="text-base font-semibold text-heading">
        For you
      </h2>
      <ul className="mt-2 flex flex-col">
        {forYou.map((item) => (
          <li key={item.id}>
            <Link
              href={item.href}
              className="flex flex-col rounded-lg px-2 py-2 transition-colors duration-hover hover:bg-tint"
            >
              <span className="text-sm font-medium text-heading">
                {item.leaveColour ? (
                  <span className="nx-leave-mark" style={{ "--leave": item.leaveColour } as CSSProperties} aria-hidden />
                ) : null}
                {item.title}
              </span>
              <span className="text-xs text-muted-foreground">{item.detail}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  ) : null;

  const nextUp = comingUp[0];
  const summaries = {
    ...(nextUp ? { "coming-up": nextUp.date === todayIsoDate() ? `${nextUp.title} today` : nextUp.title } : {}),
    "quick-actions": String(quickActions.length),
    ...(forYou[0] ? { "for-you": forYou[0].title } : {}),
  };

  return (
    <PageShell
      size="lg"
      template="dashboard"
      className="max-w-none gap-0 p-0 sm:gap-0 md:p-0 lg:px-0 lg:pt-0 lg:pb-0 min-[1920px]:max-w-none"
    >
      <HomeLiveRefresh />
      <HomeBoard
        intro={intro}
        backdrop={backdrop}
        metrics={spotlight.metrics}
        setup={setup}
        hiddenCards={hiddenCards}
        clearCards={teamCards ? quietTeamCards(teamCards) : undefined}
        summaries={summaries}
        needsYou={{
          actions,
          rotation,
          userId: dashboard.userId,
          today: todayIsoDate(),
          canSeeOps,
          allHref: notificationInboxFilterHref({ kind: "needs-you" }),
        }}
        cards={{
          "coming-up": comingUp.length > 0 ? (
            <ComingUpCard
              items={comingUp}
              today={todayIsoDate()}
              calendarHref={canOpenCalendar ? "/people/leave/calendar" : undefined}
            />
          ) : null,
          // Only for people someone reports straight to.
          ...(teamCards
            ? {
                approvals: <ApprovalsAuthorityCard data={teamCards} />,
                team: <TeamAvailabilityCard data={teamCards} />,
              }
            : {}),
          ...(quickActions.length > 0 ? { "quick-actions": quickActionsStrip } : {}),
          ...(capabilities.employeeId || forYou.length > 0 ? { "for-you": forYouCard } : {}),
          announcements,
          // Board members have no help desk.
          ...(help ? { help } : {}),
        }}
      />
    </PageShell>
  );
}
