"use client";

import {
  useActionState,
  useEffect,
  useRef,
  useState,
  useTransition,
  type KeyboardEvent,
  type PointerEvent,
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
  PROFILE_PHOTO_MIME_TYPES,
  PROFILE_PHOTO_SIZE,
  PROFILE_PHOTO_SOURCE_MAX_BYTES,
} from "@/src/modules/hr/lib/profile-photo-shared";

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
 * a square in the browser (drag or arrow keys to move, slider to zoom) and
 * sent as a 512×512 JPEG.
 */
export function ProfilePhotoEditor({
  employeeId,
  displayName,
  hasPhoto,
}: {
  employeeId: string;
  displayName: string;
  hasPhoto: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [error, setError] = useState<string | null>(null);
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
  }, [loaded, zoom, offset]);

  function reset() {
    setLoaded(null);
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    setError(null);
    if (fileInput.current) fileInput.current.value = "";
  }

  function onFile(file: File | undefined) {
    setError(null);
    if (!file) return;
    if (!PROFILE_PHOTO_MIME_TYPES.has(file.type)) {
      setError("Choose a JPEG, PNG or WebP image.");
      return;
    }
    if (file.size > PROFILE_PHOTO_SOURCE_MAX_BYTES) {
      setError("Choose an image of 15 MB or less.");
      return;
    }
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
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
    drag.current = { x: event.clientX, y: event.clientY, ox: offset.x, oy: offset.y };
  }

  function onPointerMove(event: PointerEvent<HTMLCanvasElement>) {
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
    setZoom(value);
    setOffset((current) => clampOffset(current, value));
  }

  function save() {
    if (!loaded) return;
    const out = document.createElement("canvas");
    out.width = PROFILE_PHOTO_SIZE;
    out.height = PROFILE_PHOTO_SIZE;
    const ctx = out.getContext("2d");
    if (!ctx) return;
    const factor = PROFILE_PHOTO_SIZE / VIEW;
    const scale = loaded.baseScale * zoom * factor;
    const w = loaded.image.width * scale;
    const h = loaded.image.height * scale;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, PROFILE_PHOTO_SIZE, PROFILE_PHOTO_SIZE);
    ctx.drawImage(
      loaded.image,
      PROFILE_PHOTO_SIZE / 2 - w / 2 + offset.x * factor,
      PROFILE_PHOTO_SIZE / 2 - h / 2 + offset.y * factor,
      w,
      h,
    );
    out.toBlob(
      (blob) => {
        if (!blob) {
          setError("The photo couldn't be prepared. Try another image.");
          return;
        }
        const formData = new FormData();
        formData.set("employeeId", employeeId);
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
              Photo for {displayName}. JPEG, PNG or WebP. It is cropped to a
              square.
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
                  onPointerUp={() => {
                    drag.current = null;
                  }}
                  onPointerCancel={() => {
                    drag.current = null;
                  }}
                  onKeyDown={onKeyDown}
                />
                <label className="flex w-64 items-center gap-3 text-sm text-muted-foreground">
                  Zoom
                  <input
                    type="range"
                    min={1}
                    max={3}
                    step={0.01}
                    value={zoom}
                    onChange={(event) => onZoom(Number(event.target.value))}
                    className="flex-1 accent-primary"
                  />
                </label>
              </>
            ) : (
              <label className="flex size-64 cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border-strong bg-canvas text-sm text-muted-foreground hover:border-primary hover:text-primary focus-within:ring-3 focus-within:ring-ring/50">
                <ImageUp className="size-8" aria-hidden />
                <span className="font-medium">Choose an image</span>
                <span className="text-xs">Up to 15 MB</span>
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
