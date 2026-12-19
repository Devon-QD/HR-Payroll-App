"use client";

import { useOptimistic, useRef, useTransition } from "react";
import { CalendarHeart } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { CalmCard } from "@/src/components/record/detail";
import { useToastAction } from "@/src/lib/use-toast-action";
import {
  removeCalendarArt,
  saveCalendarArtShown,
  uploadCalendarArt,
  type CalendarArtState,
} from "@/src/modules/appearance/actions/calendar-art";
import { CalendarArt } from "@/src/modules/appearance/components/calendar-art-scene";
import {
  calendarArtSlotLabel,
  HOLIDAY_SLOTS,
  MONTH_SLOTS,
  QUIET_SLOT,
  type CalendarArtIndex,
  type CalendarArtSlot,
} from "@/src/modules/appearance/lib/calendar-art";

const idle: CalendarArtState = { status: "idle", message: "" };

/** Saves as soon as it is changed. */
function ShowSwitch({ on, disabled }: { on: boolean; disabled: boolean }) {
  const [pending, startTransition] = useTransition();
  const [shown, setShown] = useOptimistic(on);
  const change = (next: boolean) => {
    const formData = new FormData();
    formData.set("show", next ? "on" : "off");
    startTransition(async () => {
      setShown(next);
      const result = await saveCalendarArtShown(idle, formData);
      if (result.status === "success") toast.success(result.message);
      else toast.error(result.message);
    });
  };
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3 text-sm has-[:checked]:border-primary has-[:checked]:bg-tint has-[:disabled]:cursor-default">
      <input
        type="checkbox"
        role="switch"
        checked={shown}
        onChange={(event) => change(event.target.checked)}
        disabled={disabled || pending}
        className="mt-0.5 size-4 shrink-0 accent-[var(--primary)]"
        aria-describedby="calendar-art-hint"
        data-testid="calendar-art-show"
      />
      <span className="min-w-0">
        <span className="block font-medium text-heading">Pictures on the Who’s Out calendar</span>
        <span id="calendar-art-hint" className="block text-xs text-muted-foreground">
          A picture for each month above the calendar, one on each public holiday’s card, and one when nobody is
          away. Off keeps the calendar plain; your uploads are kept.
        </span>
      </span>
    </label>
  );
}

function SlotTile({ index, slot, canEdit }: { index: CalendarArtIndex; slot: CalendarArtSlot; canEdit: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [upload, uploading] = useToastAction(uploadCalendarArt, idle, () => {
    if (input.current) input.current.value = "";
  });
  const [remove, removing] = useToastAction(removeCalendarArt, idle);
  const label = calendarArtSlotLabel(slot);
  const uploaded = typeof index.uploads[slot] === "number";

  return (
    <li className="grid gap-2 rounded-xl border border-border bg-card p-2" data-testid={`calendar-art-slot-${slot}`}>
      <CalendarArt index={index} slot={slot} className="h-16 rounded-lg" />
      <div className="flex items-center justify-between gap-2 px-0.5">
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium" title={label}>
            {label}
          </span>
          <span className="block text-xs text-muted-foreground">{uploaded ? "Your picture" : "Drawn picture"}</span>
        </span>
        {canEdit ? (
          <span className="flex shrink-0 items-center gap-1">
            <input
              ref={input}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              tabIndex={-1}
              aria-label={`Picture for ${label}`}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (!file) return;
                const formData = new FormData();
                formData.set("slot", slot);
                formData.set("picture", file);
                upload(formData);
              }}
            />
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={uploading || removing}
              onClick={() => input.current?.click()}
              aria-label={`${uploaded ? "Replace" : "Upload"} the picture for ${label}`}
            >
              {uploading ? "Saving…" : uploaded ? "Replace" : "Upload"}
            </Button>
            {uploaded ? (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                disabled={uploading || removing}
                onClick={() => {
                  const formData = new FormData();
                  formData.set("slot", slot);
                  remove(formData);
                }}
                aria-label={`Remove your picture for ${label}`}
              >
                {removing ? "Removing…" : "Remove"}
              </Button>
            ) : null}
          </span>
        ) : null}
      </div>
    </li>
  );
}

function SlotGroup({
  title,
  slots,
  index,
  canEdit,
}: {
  title: string;
  slots: readonly CalendarArtSlot[];
  index: CalendarArtIndex;
  canEdit: boolean;
}) {
  return (
    <section className="grid gap-2">
      <h3 className="text-sm font-semibold text-heading">{title}</h3>
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {slots.map((slot) => (
          <SlotTile key={slot} index={index} slot={slot} canEdit={canEdit} />
        ))}
      </ul>
    </section>
  );
}

/** Settings → Branding & sign-in page → the pictures on the Who's Out calendar. */
export function CalendarArtForm({ index, canEdit }: { index: CalendarArtIndex; canEdit: boolean }) {
  return (
    <CalmCard icon={CalendarHeart} title="Calendar pictures">
      <div className="space-y-5" data-testid="calendar-art-form">
        <ShowSwitch on={index.show} disabled={!canEdit} />
        <p className="text-sm text-muted-foreground">
          Every picture starts as a drawing. Upload your own over any of them, for example one made in Higgsfield:
          JPEG, PNG or WebP, wide (about 1600 × 300 px), up to 1 MB. Remove it to bring the drawing back.
        </p>
        <SlotGroup title="Months" slots={MONTH_SLOTS} index={index} canEdit={canEdit} />
        <SlotGroup title="Public holidays" slots={HOLIDAY_SLOTS} index={index} canEdit={canEdit} />
        <SlotGroup title="Other" slots={[QUIET_SLOT]} index={index} canEdit={canEdit} />
        {canEdit ? null : <p className="text-sm text-muted-foreground">Only administrators can change the calendar pictures.</p>}
      </div>
    </CalmCard>
  );
}
