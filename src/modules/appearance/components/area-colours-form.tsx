"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { RotateCcwIcon, SaveIcon } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { normalizeHex } from "@/src/lib/color/hsv";
import {
  APP_AREAS,
  AREA_DESCRIPTIONS,
  AREA_LABELS,
  DEFAULT_AREA_COLOURS,
  areaTokens,
  closeAreaHues,
  matchAreaColour,
  type AppArea,
  type AreaColours,
} from "@/src/lib/theme/area-colours";
import {
  saveAreaColours,
  type SaveAreaColoursState,
} from "@/src/modules/appearance/actions/save-area-colours";

import "./area-colours.css";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const initialState: SaveAreaColoursState = { status: "idle" };

/** Token overrides for one preview card, the same ones the app applies. */
function previewStyle(hex: string, enabled: boolean): CSSProperties {
  if (!enabled) {
    // Off: show the organisation theme (this page itself sits in an area).
    return {
      "--primary": "var(--palette-primary)",
      "--primary-hover": "var(--palette-primary-hover)",
      // The theme's own action colour (Terracotta, Rosewood), if it has one.
      "--action": "var(--palette-action)",
      "--action-hover": "var(--palette-action-hover)",
      "--tint": "var(--palette-tint)",
      "--ring": "var(--palette-primary)",
    } as CSSProperties;
  }
  const tokens = areaTokens(hex);
  return {
    "--primary": tokens.accent,
    "--primary-hover": tokens.hover,
    "--primary-foreground": tokens.foreground,
    "--tint": tokens.tint,
    "--ring": tokens.accent,
  } as CSSProperties;
}

function AreaPreview({
  area,
  hex,
  enabled,
}: {
  area: AppArea;
  hex: string;
  enabled: boolean;
}) {
  return (
    <div
      className="nx-area-preview"
      style={previewStyle(hex, enabled)}
      data-testid={`area-preview-${area}`}
      aria-hidden
    >
      <div className="nx-area-preview-band">
        <span className="nx-area-preview-title">{AREA_LABELS[area]}</span>
        <span className="nx-area-preview-tabs">
          <span data-active="true">Overview</span>
          <span>History</span>
        </span>
      </div>
      <div className="nx-area-preview-body">
        <span className="rounded-full bg-tint px-2 py-0.5 text-xs font-semibold text-primary">
          Chip
        </span>
        <span className="text-sm font-medium text-primary underline-offset-2">Link</span>
        <span className="ml-auto rounded-lg bg-primary px-2.5 py-1 text-xs font-semibold text-primary-foreground">
          Save
        </span>
      </div>
    </div>
  );
}

export function AreaColoursForm({
  settings,
  canEdit,
  brandHex,
}: {
  settings: AreaColours;
  canEdit: boolean;
  /** The organisation colour: areas are toned to match it. */
  brandHex: string;
}) {
  const [enabled, setEnabled] = useState(settings.enabled);
  const [colours, setColours] = useState<Record<AppArea, string>>(settings.colours);
  const [drafts, setDrafts] = useState<Record<AppArea, string>>(settings.colours);
  const [state, formAction, isPending] = useKeepValuesFormAction(saveAreaColours, initialState);

  const dirty =
    enabled !== settings.enabled ||
    APP_AREAS.some((area) => colours[area] !== settings.colours[area]);

  useEffect(() => {
    if (state.status === "success" && state.message) toast.success(state.message);
    if (state.status === "error" && state.message) toast.error(state.message);
  }, [state]);

  const matched = Object.fromEntries(
    APP_AREAS.map((area) => [area, matchAreaColour(colours[area], area, brandHex)]),
  ) as Record<AppArea, string>;
  const tooClose = closeAreaHues(colours);

  function setColour(area: AppArea, value: string) {
    setDrafts((current) => ({ ...current, [area]: value }));
    const hex = normalizeHex(value);
    if (hex) setColours((current) => ({ ...current, [area]: hex }));
  }

  return (
    <form onSubmit={formAction} className="space-y-6" data-testid="area-colours-form">
      <section
        aria-labelledby="area-colours-heading"
        className="space-y-4 rounded-xl border border-border bg-card p-5 shadow-card"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 max-w-2xl space-y-1">
            <h2 id="area-colours-heading" className="text-base font-semibold text-heading">
              Area colours
            </h2>
            <p className="text-sm text-muted-foreground">
              Give HR, Payroll &amp; Finance and Assets &amp; Settings their own
              colour so people can tell at a glance where they are. You choose
              the hue; the app tones each one to the same lightness and strength
              as the organisation colour, so they always match. The sidebar and
              top bar stay neutral grey.
            </p>
          </div>
          <label className="nx-area-toggle">
            <input
              type="checkbox"
              name="enabled"
              checked={enabled}
              disabled={!canEdit || isPending}
              onChange={(event) => setEnabled(event.target.checked)}
              data-testid="area-colours-enabled"
            />
            <span>{enabled ? "On" : "Off"}</span>
          </label>
        </div>

        {enabled ? (
          <div className="flex flex-wrap items-center gap-3 rounded-lg bg-muted/60 px-3 py-2.5" data-testid="area-colours-together">
            <span className="text-xs font-medium text-muted-foreground">Together</span>
            {[
              { key: "brand", label: "Organisation", hex: brandHex },
              ...APP_AREAS.map((area) => ({ key: area, label: AREA_LABELS[area], hex: matched[area] })),
            ].map((swatch) => (
              <span key={swatch.key} className="inline-flex items-center gap-1.5 text-xs">
                <span className="h-4 w-7 rounded" style={{ background: swatch.hex }} aria-hidden />
                {swatch.label}
              </span>
            ))}
          </div>
        ) : null}
        {enabled && tooClose.length ? (
          <p role="status" className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning-ink">
            {tooClose.map(([a, b]) => `${AREA_LABELS[a]} and ${AREA_LABELS[b]}`).join("; ")}{" "}
            {tooClose.length === 1 ? "are" : "are each"} nearly the same colour, so the areas will be hard to tell apart.
            Pick hues further apart.
          </p>
        ) : null}

        <fieldset disabled={!canEdit || isPending} className="grid gap-4 lg:grid-cols-3">
          <legend className="sr-only">Area colours</legend>
          {APP_AREAS.map((area) => {
            const shown = matched[area];
            const inputId = `area-colour-${area}`;
            return (
              <div key={area} className="flex min-w-0 flex-col gap-3">
                <div className="space-y-0.5">
                  <label htmlFor={inputId} className="block text-sm font-semibold text-heading">
                    {AREA_LABELS[area]}
                  </label>
                  <p className="text-xs text-muted-foreground lg:min-h-8">{AREA_DESCRIPTIONS[area]}</p>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label={`${AREA_LABELS[area]} colour picker`}
                    value={colours[area]}
                    onChange={(event) => setColour(area, event.target.value)}
                    className="nx-area-swatch"
                    disabled={!enabled}
                  />
                  <Input
                    id={inputId}
                    name={area}
                    value={drafts[area]}
                    onChange={(event) => setColour(area, event.target.value)}
                    onBlur={() => setDrafts((current) => ({ ...current, [area]: colours[area] }))}
                    spellCheck={false}
                    autoComplete="off"
                    className="w-28 font-mono"
                    aria-describedby={`${inputId}-note`}
                    readOnly={!enabled}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Reset ${AREA_LABELS[area]} to the default`}
                    title="Reset to the default"
                    disabled={!enabled || colours[area] === DEFAULT_AREA_COLOURS[area]}
                    onClick={() => setColour(area, DEFAULT_AREA_COLOURS[area])}
                  >
                    <RotateCcwIcon />
                  </Button>
                </div>
                <p id={`${inputId}-note`} className="min-h-4 text-xs text-muted-foreground">
                  {enabled && shown.toLowerCase() !== colours[area].toLowerCase()
                    ? `Shown as ${shown} to match the set.`
                    : ""}
                </p>
                <AreaPreview area={area} hex={shown} enabled={enabled} />
              </div>
            );
          })}
        </fieldset>
        {!enabled ? (
          <p className="text-sm text-muted-foreground">
            Off: every page uses the organisation theme colour.
          </p>
        ) : null}
      </section>

      {canEdit ? (
        <div className="flex items-center justify-end gap-3">
          {dirty ? <span className="text-sm text-muted-foreground">Unsaved changes</span> : null}
          <Button type="submit" disabled={isPending || !dirty} data-testid="area-colours-save">
            <SaveIcon />
            {isPending ? "Saving…" : "Save area colours"}
          </Button>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          Only administrators who can edit the company profile can change the
          area colours.
        </p>
      )}
    </form>
  );
}
