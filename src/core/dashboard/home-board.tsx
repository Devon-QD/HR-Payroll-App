"use client";

import { useOptimistic, useState, useTransition, type ReactNode } from "react";
import { EllipsisVertical } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { saveAlertRotation } from "@/src/core/dashboard/actions/save-alert-rotation";
import { saveHomeCards } from "@/src/core/dashboard/actions/save-home-cards";
import type { AlertRotation } from "@/src/core/dashboard/alert-rotation";
import { CustomizeHomeSheet, type HomeCardOption } from "@/src/core/dashboard/customize-home-sheet";
import { DashboardSpotlight } from "@/src/core/dashboard/dashboard-spotlight";
import {
  applyHomeCardChange,
  arrangeHomeCards,
  type HomeCardChange,
  type HomeCardId,
  type HomeSlotId,
} from "@/src/core/dashboard/home-cards";
import { NeedsYouFocus, type NeedsYouFocusProps } from "@/src/core/dashboard/needs-you-focus";
import type { SpotlightMetric } from "@/src/core/dashboard/spotlight-model";
import { toast } from "@/src/core/toast";
import type { BackdropFocus } from "@/src/modules/appearance/lib/login-backdrop";

type PlacedCard = Exclude<HomeSlotId, "needs-you">;

type HomeBoardProps = {
  intro: ReactNode;
  backdrop: { imageVersion: number; focus: BackdropFocus } | null;
  /** Only the numbers this person may see. */
  metrics: SpotlightMetric[];
  needsYou: Omit<NeedsYouFocusProps, "showFocus" | "showQueue">;
  /**
   * Only the cards this person may see. Null means allowed but with nothing
   * to show right now, so it can still be switched on or off.
   */
  cards: Partial<Record<PlacedCard, ReactNode | null>>;
  /** What this person has chosen to hide. */
  hiddenCards: HomeCardId[];
};

/**
 * Home's cards, laid out around what each person chose to see. The server
 * has already left out anything they have no access to.
 */
export function HomeBoard({ intro, backdrop, metrics, needsYou, cards, hiddenCards }: HomeBoardProps) {
  const [open, setOpen] = useState(false);
  const [, startTransition] = useTransition();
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
  const shownMetrics = metrics.filter((metric) => shows(`number-${metric.key}`));
  const showFocus = shows("needs-you-focus");
  const showQueue = shows("needs-you-queue");
  const visible: HomeSlotId[] = (Object.keys(cards) as PlacedCard[]).filter((id) => cards[id] != null && shows(id));
  if (showFocus || showQueue) visible.unshift("needs-you");
  const { lead, team, more } = arrangeHomeCards(visible);
  const quickActions = visible.includes("quick-actions") ? cards["quick-actions"] : null;

  const options: HomeCardOption[] = [
    ...metrics.map((metric) => ({ id: `number-${metric.key}` as const, empty: false })),
    { id: "needs-you-focus", empty: false },
    { id: "needs-you-queue", empty: false },
    ...(Object.keys(cards) as PlacedCard[]).map((id) => ({ id, empty: cards[id] == null })),
  ];
  const place = (id: HomeSlotId) => (
    <div key={id} className="nx-home-slot" data-home-card={id}>
      {id === "needs-you" ? (
        <NeedsYouFocus {...needsYou} rotation={rotation} showFocus={showFocus} showQueue={showQueue} />
      ) : (
        cards[id]
      )}
    </div>
  );

  return (
    <div className="nx-home-board">
      <DashboardSpotlight
        metrics={shownMetrics}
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
          "flex w-full max-w-[96rem] flex-col gap-5 px-4 pb-10 md:px-6 lg:px-8 min-[1920px]:max-w-none",
          // With no numbers, the top card overlaps the band in their place.
          shownMetrics.length === 0 && lead.length > 0 ? "relative -mt-7" : "pt-5",
        )}
      >
        {lead.length > 0 ? <div className="nx-home-lead">{lead.map(place)}</div> : null}
        {team.length > 0 ? (
          <div className="nx-home-team">
            <div className="nx-home-team-grid">{team.map(place)}</div>
          </div>
        ) : null}
        {quickActions}
        {more.length > 0 ? (
          <div className="nx-home-more" data-count={more.length}>
            {more.map(place)}
          </div>
        ) : null}
        {options.length > 0 && shownMetrics.length === 0 && visible.length === 0 ? (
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
