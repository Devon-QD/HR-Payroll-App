"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  type WheelEvent,
} from "react";
import { ImageOff, Loader2, Minus, Plus, RotateCcw } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { profilePhotoSizedSrc } from "@/src/modules/hr/lib/profile-photo-shared";

const MIN_ZOOM = 1;
const MAX_ZOOM = 4;
const STEP = 1.25;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

/**
 * Wraps an existing photo avatar so a click (or Enter / Space) opens the
 * shared photo viewer. Keeps whatever markup it wraps: the button only
 * fills the avatar's box. Pass `src: null` (initials only) and the
 * children render unchanged with no button and no viewer.
 *
 * Clicks never reach the surrounding row or link (no navigation, no row
 * selection).
 */
export function PhotoViewerTrigger({
  src,
  name,
  subtitle,
  className,
  style,
  children,
}: {
  /** The photo URL already shown (any size); the viewer loads the 1024 copy. */
  src: string | null | undefined;
  /** Shown as the viewer title; the page already shows it to this viewer. */
  name: string;
  /** Job title (or similar) shown under the name, when the page shows it. */
  subtitle?: string | null;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);

  if (!src) return <>{children}</>;

  const stop = (event: MouseEvent | KeyboardEvent) => {
    event.stopPropagation();
  };

  return (
    <>
      <button
        type="button"
        className={cn("nx-photo-trigger", className)}
        style={style}
        aria-label={`View larger photo of ${name}`}
        aria-haspopup="dialog"
        data-slot="photo-viewer-trigger"
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setMounted(true);
          setOpen(true);
        }}
        onKeyDown={(event) => {
          // Enter / Space open the viewer, not the row underneath.
          if (event.key === "Enter" || event.key === " ") event.stopPropagation();
        }}
      >
        {children}
      </button>
      {mounted ? (
        // React events bubble through portals: keep clicks and Enter/Space
        // inside the viewer from reaching a clickable row around the photo.
        <span
          style={{ display: "contents" }}
          onClick={stop}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") stop(event);
          }}
        >
          <PhotoLightbox
            src={profilePhotoSizedSrc(src, 1024)}
            name={name}
            subtitle={subtitle}
            open={open}
            onOpenChange={setOpen}
            onClosed={() => setMounted(false)}
          />
        </span>
      ) : null}
    </>
  );
}

type View = { zoom: number; x: number; y: number };
const RESET: View = { zoom: 1, x: 0, y: 0 };

/**
 * The enlarged photo: fits the screen without enlarging past the photo's
 * own size or changing its proportions; zoom with the buttons, + / - / 0,
 * the mouse wheel, a double-click or a pinch; drag (or arrow keys) to look
 * around when zoomed. Esc, the close button or a click outside closes it.
 */
export function PhotoLightbox({
  src,
  name,
  subtitle,
  open,
  onOpenChange,
  onClosed,
}: {
  src: string;
  name: string;
  subtitle?: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onClosed?: () => void;
}) {
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [view, setView] = useState<View>(RESET);
  const imageRef = useRef<HTMLImageElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{
    distance: number;
    zoom: number;
    x: number;
    y: number;
    px: number;
    py: number;
  } | null>(null);

  // Keep the zoomed photo from being dragged out of the frame.
  const clampView = useCallback((next: View): View => {
    const image = imageRef.current;
    const zoom = clamp(next.zoom, MIN_ZOOM, MAX_ZOOM);
    if (!image || zoom === 1) return { zoom, x: 0, y: 0 };
    const maxX = ((image.clientWidth * zoom) - image.clientWidth) / 2;
    const maxY = ((image.clientHeight * zoom) - image.clientHeight) / 2;
    return {
      zoom,
      x: clamp(next.x, -maxX, maxX),
      y: clamp(next.y, -maxY, maxY),
    };
  }, []);

  const zoomBy = useCallback(
    (factor: number) =>
      setView((current) => clampView({ ...current, zoom: current.zoom * factor })),
    [clampView],
  );

  // A cached image may already be complete before onLoad is attached.
  useEffect(() => {
    const image = imageRef.current;
    if (open && image?.complete) {
      setStatus(image.naturalWidth > 0 ? "ready" : "error");
    }
  }, [open, src]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const pan = 40;
    switch (event.key) {
      case "+":
      case "=":
        event.preventDefault();
        zoomBy(STEP);
        break;
      case "-":
      case "_":
        event.preventDefault();
        zoomBy(1 / STEP);
        break;
      case "0":
        event.preventDefault();
        setView(RESET);
        break;
      case "ArrowLeft":
      case "ArrowRight":
      case "ArrowUp":
      case "ArrowDown": {
        if (view.zoom === 1) return;
        event.preventDefault();
        const dx = event.key === "ArrowLeft" ? pan : event.key === "ArrowRight" ? -pan : 0;
        const dy = event.key === "ArrowUp" ? pan : event.key === "ArrowDown" ? -pan : 0;
        setView((current) => clampView({ ...current, x: current.x + dx, y: current.y + dy }));
        break;
      }
    }
  }

  function onWheel(event: WheelEvent<HTMLDivElement>) {
    if (status !== "ready") return;
    zoomBy(event.deltaY < 0 ? 1.1 : 1 / 1.1);
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (status !== "ready") return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const points = [...pointers.current.values()];
    const distance =
      points.length >= 2
        ? Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y)
        : 0;
    gesture.current = {
      distance,
      zoom: view.zoom,
      x: view.x,
      y: view.y,
      px: event.clientX,
      py: event.clientY,
    };
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!pointers.current.has(event.pointerId) || !gesture.current) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const points = [...pointers.current.values()];
    const start = gesture.current;
    if (points.length >= 2 && start.distance > 0) {
      const distance = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
      setView((current) =>
        clampView({ ...current, zoom: start.zoom * (distance / start.distance) }),
      );
    } else if (points.length === 1 && view.zoom > 1) {
      setView((current) =>
        clampView({
          ...current,
          x: start.x + event.clientX - start.px,
          y: start.y + event.clientY - start.py,
        }),
      );
    }
  }

  function onPointerEnd(event: PointerEvent<HTMLDivElement>) {
    pointers.current.delete(event.pointerId);
    const remaining = [...pointers.current.values()][0];
    gesture.current = remaining
      ? { distance: 0, zoom: view.zoom, x: view.x, y: view.y, px: remaining.x, py: remaining.y }
      : null;
  }

  const zoomed = view.zoom > 1;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => onOpenChange(next)}
      onOpenChangeComplete={(next) => {
        if (!next) {
          setView(RESET);
          onClosed?.();
        }
      }}
    >
      <DialogContent
        data-testid="photo-viewer"
        className="w-auto max-w-[calc(100vw-2rem)] gap-3 overflow-hidden p-3 sm:max-w-[min(calc(100vw-4rem),1072px)] sm:p-4"
        onKeyDown={onKeyDown}
      >
        <div className="min-w-0 pr-10">
          <DialogTitle className="truncate text-base">{name}</DialogTitle>
          {subtitle ? (
            <DialogDescription className="mt-1 truncate">{subtitle}</DialogDescription>
          ) : (
            <DialogDescription className="sr-only">Enlarged profile photo</DialogDescription>
          )}
        </div>

        <div
          className={cn(
            "relative grid min-h-48 min-w-48 touch-none place-items-center overflow-hidden rounded-[calc(var(--radius-overlay)-0.25rem)] bg-[var(--layer)] select-none",
            zoomed ? "cursor-grab active:cursor-grabbing" : status === "ready" && "cursor-zoom-in",
          )}
          onWheel={onWheel}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          onDoubleClick={() => (zoomed ? setView(RESET) : zoomBy(2))}
          data-testid="photo-viewer-stage"
        >
          {status === "error" ? (
            <div
              role="alert"
              className="flex flex-col items-center gap-2 p-8 text-center text-sm text-muted-foreground"
            >
              <ImageOff className="size-8" aria-hidden />
              The photo couldn&apos;t be loaded.
            </div>
          ) : (
            // eslint-disable-next-line @next/next/no-img-element -- private, auth-checked image route
            <img
              ref={imageRef}
              src={src}
              alt={`Photo of ${name}`}
              draggable={false}
              decoding="async"
              onLoad={() => setStatus("ready")}
              onError={() => setStatus("error")}
              className={cn(
                // Fit the screen; never stretched, never enlarged past its own size.
                "block h-auto max-h-[calc(100dvh-10rem)] w-auto max-w-full object-contain transition-[opacity,transform] duration-150 ease-out motion-reduce:transition-none",
                status === "ready" ? "opacity-100" : "opacity-0",
              )}
              style={{
                transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.zoom})`,
              }}
            />
          )}
          {status === "loading" ? (
            <div className="absolute inset-0 grid place-items-center" role="status">
              <Loader2 className="size-6 animate-spin text-muted-foreground" aria-hidden />
              <span className="sr-only">Loading photo</span>
            </div>
          ) : null}
        </div>

        <div className="flex items-center justify-center gap-1" role="group" aria-label="Zoom">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => zoomBy(1 / STEP)}
            disabled={status !== "ready" || view.zoom <= MIN_ZOOM}
            aria-label="Zoom out"
            title="Zoom out (−)"
          >
            <Minus aria-hidden />
          </Button>
          <span className="w-12 text-center text-xs tabular-nums text-muted-foreground" aria-live="polite">
            {Math.round(view.zoom * 100)}%
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => zoomBy(STEP)}
            disabled={status !== "ready" || view.zoom >= MAX_ZOOM}
            aria-label="Zoom in"
            title="Zoom in (+)"
          >
            <Plus aria-hidden />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => setView(RESET)}
            disabled={!zoomed}
            aria-label="Reset zoom"
            title="Reset zoom (0)"
          >
            <RotateCcw aria-hidden />
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
