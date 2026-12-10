"use client";

import {
  useActionState,
  useEffect,
  useRef,
  useState,
  useTransition,
  type KeyboardEvent,
  type PointerEvent,
  type WheelEvent,
} from "react";
import { Camera, ImageUp, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  removeProfilePhoto,
  uploadProfilePhoto,
  type ProfilePhotoActionState,
} from "@/src/modules/hr/actions/manage-profile-photo";
import {
  hexToRgb,
  replacePlainBackground,
} from "@/src/modules/hr/lib/photo-background";
import {
  formatPhotoBytes,
  PROFILE_PHOTO_BACKGROUNDS,
  PROFILE_PHOTO_DEFAULT_MAX_UPLOAD_BYTES,
  PROFILE_PHOTO_HARD_MIN,
  PROFILE_PHOTO_MIME_TYPES,
  PROFILE_PHOTO_RECOMMENDED_MIN,
  PROFILE_PHOTO_SIZE,
} from "@/src/modules/hr/lib/profile-photo-shared";

type BackgroundId = (typeof PROFILE_PHOTO_BACKGROUNDS)[number]["id"];

const MAX_ZOOM = 3;

const initialState: ProfilePhotoActionState = { status: "idle", message: "" };

/** Preview box edge, in CSS pixels. */
const VIEW = 256;

type Loaded = {
  image: HTMLImageElement;
  url: string;
  /** Scale at zoom 1 (image covers the square). */
  baseScale: number;
};

/**
 * Upload / replace / remove a profile photo. The chosen image is cropped to
 * a square in the browser (drag, arrow keys, slider, mouse wheel or pinch)
 * and sent as a JPEG of up to 1024×1024 — never enlarged past the photo's
 * own detail. The original never leaves the device. Browsers draw photos
 * upright from their EXIF orientation, and the canvas copy carries no EXIF
 * or GPS data; the server re-checks and re-encodes it anyway.
 *
 * Optional: replace a plain background with a standard colour (see
 * photo-background.ts; previewed, never applied to existing photos).
 */
export function ProfilePhotoEditor({
  employeeId,
  displayName,
  hasPhoto,
  maxUploadBytes = PROFILE_PHOTO_DEFAULT_MAX_UPLOAD_BYTES,
}: {
  employeeId: string;
  displayName: string;
  hasPhoto: boolean;
  /** Largest image the person may choose (server setting). */
  maxUploadBytes?: number;
}) {
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [error, setError] = useState<string | null>(null);
  const [background, setBackground] = useState<BackgroundId>("original");
  const [tolerance, setTolerance] = useState(40);
  const [uploadState, uploadAction, uploading] = useActionState(
    uploadProfilePhoto,
    initialState,
  );
  const [removeState, removeAction, removing] = useActionState(
    removeProfilePhoto,
    initialState,
  );
  const [, startTransition] = useTransition();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const previewLarge = useRef<HTMLCanvasElement>(null);
  const previewSmall = useRef<HTMLCanvasElement>(null);
  const pinch = useRef(new Map<number, { x: number; y: number }>());
  const pinchStart = useRef<{ distance: number; zoom: number } | null>(null);
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(
    null,
  );
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    for (const state of [uploadState, removeState]) {
      if (state.status === "success") {
        toast.success(state.message);
      } else if (state.status === "error") {
        toast.error(state.message);
      }
    }
    if (uploadState.status === "success" || removeState.status === "success") {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- close after the server confirms
      setOpen(false);
    }
  }, [uploadState, removeState]);

  useEffect(() => {
    return () => {
      if (loaded) URL.revokeObjectURL(loaded.url);
    };
  }, [loaded]);

  // Keep the image covering the square whatever the zoom / offset.
  function clampOffset(next: { x: number; y: number }, z = zoom, l = loaded) {
    if (!l) return next;
    const scale = l.baseScale * z;
    const maxX = Math.max(0, (l.image.width * scale - VIEW) / 2);
    const maxY = Math.max(0, (l.image.height * scale - VIEW) / 2);
    return {
      x: Math.min(maxX, Math.max(-maxX, next.x)),
      y: Math.min(maxY, Math.max(-maxY, next.y)),
    };
  }

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !loaded) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = VIEW * ratio;
    canvas.height = VIEW * ratio;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, VIEW, VIEW);
    const scale = loaded.baseScale * zoom;
    const w = loaded.image.width * scale;
    const h = loaded.image.height * scale;
    ctx.drawImage(
      loaded.image,
      VIEW / 2 - w / 2 + offset.x,
      VIEW / 2 - h / 2 + offset.y,
      w,
      h,
    );
    applyBackground(canvas, background, tolerance);
    // Small previews: how it will look as an avatar.
    for (const preview of [previewLarge.current, previewSmall.current]) {
      if (!preview) continue;
      const pctx = preview.getContext("2d");
      if (!pctx) continue;
      preview.width = preview.clientWidth * ratio;
      preview.height = preview.clientHeight * ratio;
      pctx.imageSmoothingQuality = "high";
      pctx.drawImage(canvas, 0, 0, preview.width, preview.height);
    }
  }, [loaded, zoom, offset, background, tolerance]);

  function reset() {
    setLoaded(null);
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    setError(null);
    setBackground("original");
    setTolerance(40);
    if (fileInput.current) fileInput.current.value = "";
  }

  function onFile(file: File | undefined) {
    setError(null);
    if (!file) return;
    if (!PROFILE_PHOTO_MIME_TYPES.has(file.type)) {
      setError("Choose a JPEG, PNG or WebP image.");
      return;
    }
    if (file.size > maxUploadBytes) {
      setError(`Choose an image of ${formatPhotoBytes(maxUploadBytes)} or less.`);
      return;
    }
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      if (Math.min(image.width, image.height) < PROFILE_PHOTO_HARD_MIN) {
        URL.revokeObjectURL(url);
        setError(
          `That image is too small. Use at least ${PROFILE_PHOTO_RECOMMENDED_MIN} × ${PROFILE_PHOTO_RECOMMENDED_MIN} pixels.`,
        );
        return;
      }
      const baseScale = VIEW / Math.min(image.width, image.height);
      setLoaded({ image, url, baseScale });
      setZoom(1);
      setOffset({ x: 0, y: 0 });
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      setError("That file couldn't be read as an image.");
    };
    image.src = url;
  }

  function onPointerDown(event: PointerEvent<HTMLCanvasElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    pinch.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pinch.current.size >= 2) {
      const [a, b] = [...pinch.current.values()];
      pinchStart.current = { distance: Math.hypot(a.x - b.x, a.y - b.y), zoom };
      drag.current = null;
      return;
    }
    drag.current = { x: event.clientX, y: event.clientY, ox: offset.x, oy: offset.y };
  }

  function endPointer(event: PointerEvent<HTMLCanvasElement>) {
    pinch.current.delete(event.pointerId);
    if (pinch.current.size < 2) pinchStart.current = null;
    drag.current = null;
  }

  function onPointerMove(event: PointerEvent<HTMLCanvasElement>) {
    if (pinch.current.has(event.pointerId)) {
      pinch.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    }
    if (pinchStart.current && pinch.current.size >= 2) {
      const [a, b] = [...pinch.current.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchStart.current.distance > 0) {
        onZoom(pinchStart.current.zoom * (distance / pinchStart.current.distance));
      }
      return;
    }
    if (!drag.current) return;
    setOffset(
      clampOffset({
        x: drag.current.ox + event.clientX - drag.current.x,
        y: drag.current.oy + event.clientY - drag.current.y,
      }),
    );
  }

  function onKeyDown(event: KeyboardEvent<HTMLCanvasElement>) {
    const step = event.shiftKey ? 24 : 6;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [step, 0],
      ArrowRight: [-step, 0],
      ArrowUp: [0, step],
      ArrowDown: [0, -step],
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    setOffset((current) =>
      clampOffset({ x: current.x + move[0], y: current.y + move[1] }),
    );
  }

  function onZoom(value: number) {
    const next = Math.min(MAX_ZOOM, Math.max(1, value));
    setZoom(next);
    setOffset((current) => clampOffset(current, next));
  }

  function onWheel(event: WheelEvent<HTMLCanvasElement>) {
    onZoom(zoom * (event.deltaY < 0 ? 1.05 : 1 / 1.05));
  }

  /**
   * Output edge: the crop's real detail, capped at 1024 — a small photo is
   * saved small rather than blown up.
   */
  const cropSourcePixels = loaded
    ? Math.floor(VIEW / (loaded.baseScale * zoom))
    : 0;
  const outputSize = Math.min(PROFILE_PHOTO_SIZE, cropSourcePixels);
  const lowResolution =
    loaded !== null && outputSize < PROFILE_PHOTO_RECOMMENDED_MIN;

  function save() {
    if (!loaded || outputSize < 1) return;
    const out = document.createElement("canvas");
    out.width = outputSize;
    out.height = outputSize;
    const ctx = out.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingQuality = "high";
    const factor = outputSize / VIEW;
    const scale = loaded.baseScale * zoom * factor;
    const w = loaded.image.width * scale;
    const h = loaded.image.height * scale;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, outputSize, outputSize);
    ctx.drawImage(
      loaded.image,
      outputSize / 2 - w / 2 + offset.x * factor,
      outputSize / 2 - h / 2 + offset.y * factor,
      w,
      h,
    );
    applyBackground(out, background, tolerance);
    out.toBlob(
      (blob) => {
        if (!blob) {
          setError("The photo couldn't be prepared. Try another image.");
          return;
        }
        const formData = new FormData();
        formData.set("employeeId", employeeId);
        formData.set("background", background);
        formData.set(
          "photo",
          new File([blob], "photo.jpg", { type: "image/jpeg" }),
        );
        startTransition(() => uploadAction(formData));
      },
      "image/jpeg",
      0.9,
    );
  }

  function remove() {
    const formData = new FormData();
    formData.set("employeeId", employeeId);
    startTransition(() => removeAction(formData));
  }

  const busy = uploading || removing;

  return (
    <>
      <button
        type="button"
        className="nx-record-photo-edit"
        aria-label={hasPhoto ? "Change photo" : "Add photo"}
        title={hasPhoto ? "Change photo" : "Add photo"}
        onClick={() => {
          reset();
          setOpen(true);
        }}
      >
        <Camera className="size-4" aria-hidden />
      </button>

      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!busy) setOpen(next);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{hasPhoto ? "Change photo" : "Add a photo"}</DialogTitle>
            <DialogDescription>
              Photo for {displayName}. JPEG, PNG or WebP up to{" "}
              {formatPhotoBytes(maxUploadBytes)}; best at 1024 × 1024 pixels
              (at least 400 × 400). It is cropped to a square.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col items-center gap-4">
            {loaded ? (
              <>
                <canvas
                  ref={canvasRef}
                  tabIndex={0}
                  role="img"
                  aria-label="Crop preview. Drag, or use the arrow keys, to move the photo."
                  className="size-64 cursor-grab touch-none rounded-2xl border border-border bg-tint shadow-card focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none active:cursor-grabbing"
                  onPointerDown={onPointerDown}
                  onPointerMove={onPointerMove}
                  onPointerUp={endPointer}
                  onPointerCancel={endPointer}
                  onWheel={onWheel}
                  onKeyDown={onKeyDown}
                />
                <label className="flex w-64 items-center gap-3 text-sm text-muted-foreground">
                  Zoom
                  <input
                    type="range"
                    min={1}
                    max={MAX_ZOOM}
                    step={0.01}
                    value={zoom}
                    onChange={(event) => onZoom(Number(event.target.value))}
                    className="flex-1 accent-primary"
                  />
                </label>
                <div className="flex w-64 items-center gap-3 text-xs text-muted-foreground">
                  <span>Preview</span>
                  <canvas
                    ref={previewLarge}
                    aria-hidden
                    className="size-12 rounded-[0.75rem] border border-border"
                  />
                  <canvas
                    ref={previewSmall}
                    aria-hidden
                    className="size-9 rounded-full border border-border"
                  />
                  <span className="ml-auto tabular-nums" data-testid="photo-output-size">
                    {outputSize} × {outputSize}
                  </span>
                </div>
                {lowResolution ? (
                  <p className="w-64 text-xs text-warning-ink" role="status">
                    This crop is {outputSize} × {outputSize} pixels, so it may look
                    soft. A photo of at least 400 × 400 is best — zoom out or
                    choose a larger image.
                  </p>
                ) : null}
                <fieldset className="w-64 space-y-2">
                  <legend className="text-sm text-muted-foreground">
                    Background (optional)
                  </legend>
                  <div className="flex flex-wrap gap-1.5">
                    {PROFILE_PHOTO_BACKGROUNDS.map((option) => (
                      <label
                        key={option.id}
                        className="flex cursor-pointer items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-xs has-checked:border-primary has-checked:text-primary has-focus-visible:ring-2 has-focus-visible:ring-[var(--focus-ring)]"
                      >
                        <input
                          type="radio"
                          name="photo-background"
                          value={option.id}
                          checked={background === option.id}
                          onChange={() => setBackground(option.id)}
                          className="sr-only"
                        />
                        {option.color ? (
                          <span
                            aria-hidden
                            className="size-3 rounded-full border border-border-strong"
                            style={{ background: option.color }}
                          />
                        ) : null}
                        {option.label}
                      </label>
                    ))}
                  </div>
                  {background !== "original" ? (
                    <>
                      <label className="flex items-center gap-3 text-xs text-muted-foreground">
                        Strength
                        <input
                          type="range"
                          min={10}
                          max={90}
                          step={1}
                          value={tolerance}
                          onChange={(event) => setTolerance(Number(event.target.value))}
                          className="flex-1 accent-primary"
                        />
                      </label>
                      <p className="text-xs text-muted-foreground">
                        Recolours only a plain backdrop around the edges. The
                        person is never changed; check the preview, and keep
                        Original if it doesn&apos;t look right.
                      </p>
                    </>
                  ) : null}
                </fieldset>
              </>
            ) : (
              <label className="flex size-64 cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border-strong bg-canvas text-sm text-muted-foreground hover:border-primary hover:text-primary focus-within:ring-3 focus-within:ring-ring/50">
                <ImageUp className="size-8" aria-hidden />
                <span className="font-medium">Choose an image</span>
                <span className="text-xs">
                  Up to {formatPhotoBytes(maxUploadBytes)} · best 1024 × 1024
                </span>
                <input
                  ref={fileInput}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  onChange={(event) => onFile(event.target.files?.[0])}
                />
              </label>
            )}
            {error ? (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : null}
          </div>

          <DialogFooter className="gap-2 sm:justify-between">
            {hasPhoto ? (
              <Button
                type="button"
                variant="outline"
                onClick={remove}
                disabled={busy}
                className="text-destructive"
              >
                <Trash2 aria-hidden />
                {removing ? "Removing…" : "Remove photo"}
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              {loaded ? (
                <Button type="button" variant="ghost" onClick={reset} disabled={busy}>
                  Choose another
                </Button>
              ) : null}
              <Button type="button" onClick={save} disabled={!loaded || busy}>
                {uploading ? "Saving…" : "Save photo"}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Recolours a plain background on a canvas (no-op for "original"). */
function applyBackground(
  canvas: HTMLCanvasElement,
  background: BackgroundId,
  tolerance: number,
) {
  const option = PROFILE_PHOTO_BACKGROUNDS.find((item) => item.id === background);
  if (!option?.color) return;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return;
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  replacePlainBackground(image, hexToRgb(option.color), tolerance);
  ctx.putImageData(image, 0, 0);
}
