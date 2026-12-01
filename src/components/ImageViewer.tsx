import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Maximize, Minus, Plus, SquareDashed, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { DocImage } from "@/components/Viewer";
import { formatArea, type ImageArea } from "@/lib/annotations";
import { cn } from "@/lib/utils";

// An annotation of the shown image.
export interface ImageNote {
  // The number of the annotation in the list of annotations, starting at 1.
  number: number;
  comment: string;
  // The annotated rectangle, in pixels of the image. Absent for the full image.
  area?: ImageArea;
}

interface Props {
  images: DocImage[];
  index: number;
  onIndex: (index: number) => void;
  // The annotations of the shown image.
  notes: ImageNote[];
  // Adds an annotation to the shown image, or to an area of it. Null if the
  // image cannot get one.
  onComment: ((comment: string, area?: ImageArea) => void) | null;
  onClose: () => void;
}

interface View {
  scale: number;
  x: number;
  y: number;
}

const MIN_SCALE = 0.05;
const MAX_SCALE = 40;
const STEP = 1.25;
// A drawn area needs at least this width and height, in screen pixels.
const MIN_AREA = 6;

function clampScale(s: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, s));
}

// The box to write a comment on the shown image. Ctrl+Enter saves, Escape
// cancels.
function CommentBox({
  placeholder,
  onSave,
  onCancel,
}: {
  placeholder: string;
  onSave: (comment: string) => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const save = () => text.trim() && onSave(text.trim());
  return (
    <div className="flex flex-col gap-1.5">
      <textarea
        ref={ref}
        className="min-h-20 w-full resize-y border border-white/20 bg-neutral-900 p-1.5 text-sm outline-none focus:border-white/50"
        placeholder={placeholder}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) save();
          else if (e.key === "Escape") onCancel();
          else return;
          e.preventDefault();
          e.stopPropagation();
        }}
      />
      <div className="flex justify-end gap-1">
        <Button size="xs" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button size="xs" disabled={!text.trim()} onClick={save} title="Save (Ctrl+Enter)">
          Save
        </Button>
      </div>
    </div>
  );
}

// A full-window overlay for the images of a document. Wheel zooms around the
// cursor, drag pans, double click toggles between fit and 100 %. The arrow
// keys, "n" and "N" go to the next and the previous image. Escape and "q"
// close. "c" or Ctrl+M opens a box to comment on the image. Ctrl and a drag,
// or a drag in the area mode ("a"), draw an area of the image to comment on.
// In the area mode, Escape leaves the area mode.
export function ImageViewer({ images, index, onIndex, notes, onComment, onClose }: Props) {
  const { src, alt } = images[index];
  const stageRef = useRef<HTMLDivElement>(null);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [view, setView] = useState<View>({ scale: 1, x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);
  const [writing, setWriting] = useState(false);
  // The area of a new annotation, in pixels of the image.
  const [area, setArea] = useState<ImageArea | null>(null);
  // In the area mode, a drag draws an area instead of a pan.
  const [areaMode, setAreaMode] = useState(false);
  // The start of an area in draw, in pixels of the image.
  const drawing = useRef<{ x: number; y: number } | null>(null);
  // The number of the annotation whose comment the pointer is on.
  const [hovered, setHovered] = useState<number | null>(null);

  // Each image starts in the fit view, with the comment box closed.
  useEffect(() => {
    setNatural(null);
    setWriting(false);
    setArea(null);
    drawing.current = null;
  }, [index, src]);

  const closeComment = useCallback(() => {
    setWriting(false);
    setArea(null);
  }, []);

  // The point of the image below a point of the viewport, in pixels of the
  // image, inside the image.
  const imagePoint = (clientX: number, clientY: number) => {
    const rect = stageRef.current!.getBoundingClientRect();
    const w = natural?.w ?? 0;
    const h = natural?.h ?? 0;
    return {
      x: Math.min(w, Math.max(0, (clientX - rect.left - view.x) / view.scale)),
      y: Math.min(h, Math.max(0, (clientY - rect.top - view.y) / view.scale)),
    };
  };

  // The rectangle of an area on the stage, in screen pixels.
  const stageBox = (a: ImageArea) => ({
    left: view.x + a.x * view.scale,
    top: view.y + a.y * view.scale,
    width: a.width * view.scale,
    height: a.height * view.scale,
  });

  const step = useCallback(
    (delta: number) => {
      const next = index + delta;
      if (next >= 0 && next < images.length) onIndex(next);
    },
    [index, images.length, onIndex]
  );

  // The view that fits the image into the stage, centered. Small images keep 100 %.
  const fitView = useCallback((): View => {
    const stage = stageRef.current;
    if (!stage || !natural) return { scale: 1, x: 0, y: 0 };
    const pad = 48;
    const scale = Math.min(1, (stage.clientWidth - pad) / natural.w, (stage.clientHeight - pad) / natural.h);
    return {
      scale,
      x: (stage.clientWidth - natural.w * scale) / 2,
      y: (stage.clientHeight - natural.h * scale) / 2,
    };
  }, [natural]);

  useEffect(() => {
    if (natural) setView(fitView());
  }, [natural, fitView]);

  // Zooms by `factor` around the stage point (px, py).
  const zoomAt = useCallback((factor: number, px?: number, py?: number) => {
    const stage = stageRef.current;
    if (!stage) return;
    const cx = px ?? stage.clientWidth / 2;
    const cy = py ?? stage.clientHeight / 2;
    setView((v) => {
      const scale = clampScale(v.scale * factor);
      const f = scale / v.scale;
      return { scale, x: cx - (cx - v.x) * f, y: cy - (cy - v.y) * f };
    });
  }, []);

  const actualSize = useCallback(() => {
    const stage = stageRef.current;
    if (!stage || !natural) return;
    setView({ scale: 1, x: (stage.clientWidth - natural.w) / 2, y: (stage.clientHeight - natural.h) / 2 });
  }, [natural]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // The comment box handles its own keys.
      if (e.target instanceof HTMLTextAreaElement) return;
      const meta = e.metaKey || e.ctrlKey;
      // Letter keys without Ctrl, Alt or Meta.
      const letter = (k: string) => !meta && !e.altKey && e.key === k;
      if (meta && e.key.toLowerCase() === "m") {
        if (onComment) setWriting(true);
      } else if (e.key === "Escape" && areaMode) setAreaMode(false);
      else if (e.key === "Escape" || letter("q")) onClose();
      else if (e.key === "ArrowRight" || e.key === "ArrowDown" || letter("n")) step(1);
      else if (e.key === "ArrowLeft" || e.key === "ArrowUp" || letter("N")) step(-1);
      else if (letter("c")) {
        if (onComment) setWriting(true);
      } else if (letter("a")) {
        if (onComment) setAreaMode((m) => !m);
      } else if (e.key === "+" || e.key === "=") zoomAt(STEP);
      else if (e.key === "-") zoomAt(1 / STEP);
      else if (e.key === "0") setView(fitView());
      else if (e.key === "1") actualSize();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose, zoomAt, fitView, actualSize, step, onComment, areaMode]);

  // A non-passive listener, so that the wheel does not scroll the page.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = stage.getBoundingClientRect();
      zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - rect.left, e.clientY - rect.top);
    };
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, [zoomAt]);

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-neutral-950 text-white" role="dialog" aria-label={alt || "Image"}>
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 px-3">
        <span className="truncate text-xs text-white/70">{alt}</span>
        <div className="flex items-center gap-1">
          {images.length > 1 && (
            <>
              <Button
                variant="ghost"
                size="icon-sm"
                title="Previous image (Left, N)"
                disabled={index === 0}
                onClick={() => step(-1)}
              >
                <ChevronLeft />
              </Button>
              <span className="min-w-12 text-center text-xs text-white/70">
                {index + 1} / {images.length}
              </span>
              <Button
                variant="ghost"
                size="icon-sm"
                title="Next image (Right, n)"
                disabled={index === images.length - 1}
                onClick={() => step(1)}
              >
                <ChevronRight />
              </Button>
              <span className="mx-1 h-4 w-px bg-white/20" />
            </>
          )}
          <Button
            variant="ghost"
            size="icon-sm"
            title="Comment on an area: drag a rectangle (a, or Ctrl and a drag)"
            disabled={!onComment}
            className={cn(areaMode && "bg-white/15")}
            aria-pressed={areaMode}
            onClick={() => setAreaMode((m) => !m)}
          >
            <SquareDashed />
          </Button>
          <Button variant="ghost" size="icon-sm" title="Zoom out (-)" onClick={() => zoomAt(1 / STEP)}>
            <Minus />
          </Button>
          <button
            className="min-w-14 px-1 text-center text-xs hover:bg-white/10"
            title="Actual size (1)"
            onClick={actualSize}
          >
            {Math.round(view.scale * 100)}%
          </button>
          <Button variant="ghost" size="icon-sm" title="Zoom in (+)" onClick={() => zoomAt(STEP)}>
            <Plus />
          </Button>
          <Button variant="ghost" size="icon-sm" title="Fit (0)" onClick={() => setView(fitView())}>
            <Maximize />
          </Button>
          <Button variant="ghost" size="icon-sm" title="Close (Esc, q)" onClick={onClose}>
            <X />
          </Button>
        </div>
      </div>
      <div className="flex min-h-0 flex-1">
        <div
          ref={stageRef}
          className={cn(
            "relative min-h-0 flex-1 overflow-hidden select-none",
            areaMode ? "cursor-crosshair" : "cursor-grab active:cursor-grabbing"
          )}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            if ((areaMode || e.ctrlKey || e.metaKey) && onComment && natural) {
              const p = imagePoint(e.clientX, e.clientY);
              drawing.current = p;
              setArea({ ...p, width: 0, height: 0 });
              setWriting(false);
              return;
            }
            drag.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y };
          }}
          onPointerMove={(e) => {
            const start = drawing.current;
            if (start) {
              const p = imagePoint(e.clientX, e.clientY);
              setArea({
                x: Math.min(start.x, p.x),
                y: Math.min(start.y, p.y),
                width: Math.abs(p.x - start.x),
                height: Math.abs(p.y - start.y),
              });
              return;
            }
            const d = drag.current;
            if (!d) return;
            setView((v) => ({ ...v, x: d.vx + e.clientX - d.x, y: d.vy + e.clientY - d.y }));
          }}
          onPointerUp={() => {
            drag.current = null;
            if (!drawing.current) return;
            drawing.current = null;
            if (area && area.width * view.scale >= MIN_AREA && area.height * view.scale >= MIN_AREA) {
              const x = Math.round(area.x);
              const y = Math.round(area.y);
              setArea({ x, y, width: Math.round(area.x + area.width) - x, height: Math.round(area.y + area.height) - y });
              setWriting(true);
            } else {
              setArea(null);
            }
          }}
          onDoubleClick={(e) => {
            if (areaMode || e.ctrlKey || e.metaKey) return;
            if (Math.abs(view.scale - fitView().scale) < 0.001) {
              const rect = e.currentTarget.getBoundingClientRect();
              zoomAt(1 / view.scale, e.clientX - rect.left, e.clientY - rect.top);
            } else {
              setView(fitView());
            }
          }}
        >
          <img
            key={index}
            src={src}
            alt={alt}
            draggable={false}
            onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth || 800, h: e.currentTarget.naturalHeight || 600 })}
            className="absolute top-0 left-0 max-w-none origin-top-left"
            style={{
              transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
              imageRendering: view.scale > 2 ? "pixelated" : "auto",
              visibility: natural ? "visible" : "hidden",
            }}
          />
          {natural &&
            notes.map(
              (n) =>
                n.area && (
                  <div
                    key={n.number}
                    className={cn(
                      "pointer-events-none absolute border-2 border-primary outline outline-1 outline-black/50",
                      hovered === n.number ? "bg-primary/25" : "bg-primary/10"
                    )}
                    style={stageBox(n.area)}
                  >
                    <span className="absolute -top-0.5 -left-0.5 bg-primary px-1 text-[10px] leading-4 font-semibold text-primary-foreground">
                      {n.number}
                    </span>
                  </div>
                )
            )}
          {natural && area && (
            <div
              className="pointer-events-none absolute border-2 border-dashed border-primary bg-primary/15 outline outline-1 outline-black/50"
              style={stageBox(area)}
            />
          )}
        </div>
        {(onComment || notes.length > 0) && (
          <aside className="flex w-80 shrink-0 flex-col border-l border-white/10">
            <div className="flex h-9 shrink-0 items-center justify-between border-b border-white/10 px-3">
              <span className="text-xs font-semibold tracking-wide uppercase">Annotations</span>
              <Button
                variant="ghost"
                size="icon-xs"
                title="Comment on this image (c)"
                disabled={!onComment}
                onClick={() => {
                  setArea(null);
                  setWriting(true);
                }}
              >
                <Plus />
              </Button>
            </div>
            <div className="min-h-0 flex-1 space-y-2 overflow-auto p-2">
              {notes.length === 0 && !writing && (
                <p className="p-1 text-xs text-white/60">
                  Comment on the image with "c". Comment on an area of the image with Ctrl and a drag, or with a drag
                  in the area mode ("a").
                </p>
              )}
              {notes.map((n) => (
                <div
                  key={n.number}
                  className={cn("border p-1.5 text-sm", hovered === n.number ? "border-primary" : "border-white/10")}
                  onPointerEnter={() => setHovered(n.number)}
                  onPointerLeave={() => setHovered(null)}
                >
                  <p className="mb-0.5 text-xs text-white/60">
                    <span className="font-semibold text-primary">{n.number}</span>{" "}
                    {n.area ? `Area ${formatArea(n.area)}` : "Full image"}
                  </p>
                  <p className="whitespace-pre-wrap">{n.comment}</p>
                </div>
              ))}
              {writing && onComment && (
                <CommentBox
                  key={area ? formatArea(area) : "image"}
                  placeholder={area ? "Comment on this area" : "Comment on this image"}
                  onSave={(c) => {
                    onComment(c, area ?? undefined);
                    closeComment();
                  }}
                  onCancel={closeComment}
                />
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
