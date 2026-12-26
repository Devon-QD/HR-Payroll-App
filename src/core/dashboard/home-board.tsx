"use client";

import { useOptimistic, useState, useTransition, type ReactNode } from "react";
import { EllipsisVertical } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { saveAlertRotation } from "@/src/core/dashboard/actions/save-alert-rotation";
import { saveHomeCards } from "@/src/core/dashboard/actions/save-home-cards";
import type { AlertRotation } from "@/src/core/dashboard/alert-rotation";
import { CustomizeHomeSheet, type HomeCardOption } from "@/src/core/dashboard/customize-home-sheet";
import { ClearLinks, HomeBand, HomeNumbers } from "@/src/core/dashboard/dashboard-spotlight";
import {
  applyHomeCardChange,
  arrangeHomeCards,
  HOME_CARDS,
  homeLayout,
  type ClearItem,
  type HomeCardChange,
  type HomeCardId,
  type HomeSlotId,
} from "@/src/core/dashboard/home-cards";
import { HomeFold } from "@/src/core/dashboard/home-fold";
import { NeedsYouFocus, type NeedsYouFocusProps } from "@/src/core/dashboard/needs-you-focus";
import type { SpotlightMetric } from "@/src/core/dashboard/spotlight-model";
import { SetupCard, type HomeSetup } from "@/src/core/dashboard/setup-card";
import { toast } from "@/src/core/toast";
import type { BackdropFocus } from "@/src/modules/appearance/lib/login-backdrop";

type PlacedCard = Exclude<HomeSlotId, "needs-you">;

/** Folded down to a heading on a phone. */
const FOLDS: ReadonlySet<HomeSlotId> = new Set(["coming-up", "quick-actions", "for-you", "announcements", "help"]);

type HomeBoardProps = {
  intro: ReactNode;
  backdrop: { imageVersion: number; focus: BackdropFocus } | null;
  /** Only the numbers this person may see. */
  metrics: SpotlightMetric[];
  needsYou: Omit<NeedsYouFocusProps, "showFocus" | "showQueue" | "slimWhenClear" | "clearLinks">;
  /**
   * Only the cards this person may see. Null means allowed but with nothing
   * to show right now, so it can still be switched on or off.
   */
  cards: Partial<Record<PlacedCard, ReactNode | null>>;
  /** Cards with nothing to report today: each shows as this link on the All clear line instead. */
  clearCards?: Partial<Record<PlacedCard, Omit<ClearItem, "id">>>;
  /** A few words beside each folded card on a phone. */
  summaries?: Partial<Record<PlacedCard, string>>;
  /** Only on a new organisation, for whoever sets it up. */
  setup: HomeSetup | null;
  /** What this person has chosen to hide. */
  hiddenCards: HomeCardId[];
};

/**
 * Home's cards, laid out around what each person chose to see. The server
 * has already left out anything they have no access to. Work waiting puts the
 * decisions on top; a clear day puts the numbers there.
 */
export function HomeBoard({ intro, backdrop, metrics, needsYou, cards, clearCards = {}, summaries = {}, setup, hiddenCards }: HomeBoardProps) {
  const [open, setOpen] = useState(false);
  const [, startTransition] = useTransition();
  // Settled when Home opens: finishing the last decision must not move the page
  // under anyone. The next visit takes the new order.
  const [waitingAtOpen] = useState(needsYou.actions.length);
  const [hidden, changeHidden] = useOptimistic(hiddenCards, applyHomeCardChange);
  const [rotation, changeRotation] = useOptimistic(
    needsYou.rotation,
    (_saved: AlertRotation, next: AlertRotation) => next,
  );

  const changeTurns = (next: AlertRotation) => {
    startTransition(async () => {
      changeRotation(next);
      const result = await saveAlertRotation(next).catch(() => null);
      if (!result?.ok) {
        toast.error(result?.message ?? "Your change was not saved. Check your connection and try again.");
      }
    });
  };

  const change = (next: HomeCardChange) => {
    startTransition(async () => {
      changeHidden(next);
      const result = await saveHomeCards(next).catch(() => null);
      if (!result?.ok) {
        toast.error(result?.message ?? "Your change was not saved. Check your connection and try again.");
      }
    });
  };

  const shows = (id: HomeCardId) => !hidden.includes(id);
  const showFocus = shows("needs-you-focus");
  const showQueue = shows("needs-you-queue");
  const layout = homeLayout({ needsYouShown: showFocus || showQueue, waiting: waitingAtOpen });

  const shownMetrics = metrics.filter((metric) => shows(`number-${metric.key}`));
  const numbers = shownMetrics.filter((metric) => !metric.clear);
  const allowed = (Object.keys(cards) as PlacedCard[]).filter((id) => cards[id] != null && shows(id));
  const visible: HomeSlotId[] = allowed.filter((id) => !clearCards[id]);
  if (layout !== "numbers-first") visible.unshift("needs-you");
  const { lead, team, more } = arrangeHomeCards(visible, layout === "clear");

  const clearItems: ClearItem[] = [
    ...shownMetrics.flatMap((metric) =>
      metric.clear ? [{ id: `number-${metric.key}`, label: metric.clear, href: metric.href }] : [],
    ),
    ...allowed.flatMap((id) => {
      const clear = clearCards[id];
      return clear ? [{ id, ...clear }] : [];
    }),
  ];
  // The slim All clear card carries the links itself.
  const slim = layout === "clear" && needsYou.actions.length === 0;

  const showSetup = setup !== null && shows("get-set-up");
  const options: HomeCardOption[] = [
    ...(setup ? [{ id: "get-set-up" as const, empty: false }] : []),
    ...metrics.map((metric) => ({ id: `number-${metric.key}` as const, empty: false })),
    { id: "needs-you-focus", empty: false },
    { id: "needs-you-queue", empty: false },
    ...(Object.keys(cards) as PlacedCard[]).map((id) => ({ id, empty: cards[id] == null })),
  ];
  const place = (id: HomeSlotId) => (
    <div key={id} className="nx-home-slot" data-home-card={id}>
      {id === "needs-you" ? (
        <NeedsYouFocus
          {...needsYou}
          rotation={rotation}
          showFocus={showFocus}
          showQueue={showQueue}
          slimWhenClear={layout === "clear"}
          clearLinks={clearItems.length > 0 ? <ClearLinks items={clearItems} /> : null}
        />
      ) : FOLDS.has(id) ? (
        <HomeFold title={HOME_CARDS[id].label} summary={summaries[id]}>
          {cards[id]}
        </HomeFold>
      ) : (
        cards[id]
      )}
    </div>
  );

  const leadRow =
    lead.length > 0 ? (
      <div key="lead" className="nx-home-lead" data-slim={slim || undefined}>
        {lead.map(place)}
      </div>
    ) : null;
  const numbersRow = <HomeNumbers key="numbers" metrics={numbers} />;
  const nothingShown = shownMetrics.length === 0 && allowed.length === 0 && lead.length === 0 && !showSetup;

  return (
    <div className="nx-home-board">
      <HomeBand
        intro={intro}
        backdrop={backdrop}
        action={
          options.length > 0 ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="nx-home-customize"
              aria-label="Customise Home"
              title="Customise Home"
              aria-haspopup="dialog"
              aria-expanded={open}
              data-testid="customize-home"
              onClick={() => setOpen(true)}
            >
              <EllipsisVertical aria-hidden />
            </Button>
          ) : null
        }
      />

      <div
        className={cn(
          "nx-home-column flex w-full max-w-[96rem] flex-col gap-4 px-4 pb-10 sm:gap-5 md:px-6 lg:px-8 min-[1920px]:max-w-none",
          // The top card overlaps the band.
          showSetup || lead.length > 0 || numbers.length > 0 ? "relative -mt-7" : "pt-5",
        )}
        data-layout={layout}
      >
        {showSetup ? <SetupCard setup={setup} onHide={() => change({ card: "get-set-up", shown: false })} /> : null}
        {layout === "work-first" ? [leadRow, numbersRow] : [numbersRow, leadRow]}
        {clearItems.length > 0 && !slim ? (
          <section aria-label="Nothing to do here" className="nx-home-clear-line rounded-xl border bg-card shadow-card">
            <ClearLinks items={clearItems} lead />
          </section>
        ) : null}
        {team.length > 0 ? (
          <div className="nx-home-team">
            <div className="nx-home-team-grid">{team.map(place)}</div>
          </div>
        ) : null}
        {visible.includes("quick-actions") ? place("quick-actions") : null}
        {more.length > 0 ? (
          <div className="nx-home-more" data-count={more.length} data-beside={(layout === "clear" && more.length > 1 && more.includes("coming-up")) || undefined}>
            {more.map(place)}
          </div>
        ) : null}
        {options.length > 0 && nothingShown ? (
          <section
            className="flex flex-col items-center gap-3 rounded-xl border bg-card px-6 py-14 text-center shadow-card"
            data-testid="home-empty"
          >
            <h2 className="text-base font-semibold text-heading">Nothing on your Home</h2>
            <p className="max-w-md text-sm text-muted-foreground">
              Choose the cards you want to see here. You can change them at any time.
            </p>
            <Button type="button" onClick={() => setOpen(true)}>
              Choose cards
            </Button>
          </section>
        ) : null}
      </div>

      <CustomizeHomeSheet
        open={open}
        onOpenChange={setOpen}
        options={options}
        hidden={hidden}
        onChange={change}
        rotation={rotation}
        onRotationChange={changeTurns}
      />
    </div>
  );
}
