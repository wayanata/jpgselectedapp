"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

export type ViewerItem = {
  id: string;
  name: string;
  thumbnailLink?: string | null;
};

const MAX_SCALE = 5;
const DOUBLE_TAP_SCALE = 2.5;
const HI_RES_SIZE = 4000;
/** Grid thumbnail size; the viewer reuses it (already cached) while the big one loads. */
export const GRID_THUMB_SIZE = 480;

/**
 * Drive thumbnailLinks end in "=s220". Google serves the same image at any
 * longest-side size up to the original, so swap the suffix for a bigger one.
 */
export function driveImageAtSize(link: string, size: number) {
  const suffix = /=s\d+(-[a-z0-9-]*)?$/i;
  return suffix.test(link) ? link.replace(suffix, `=s${size}`) : link;
}

type Point = { x: number; y: number };
type View = { s: number; x: number; y: number };
type Gesture =
  | { mode: "none" }
  | { mode: "single"; start: Point; startView: View; moved: boolean }
  | { mode: "pinch"; startDist: number; startMid: Point; startView: View };
type StageApi = {
  toggleZoom: () => void;
  zoomBy: (factor: number) => void;
  reset: () => void;
};

const clamp = (v: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, v));
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a: Point, b: Point) => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
});

function Icon({ d, extra }: { d: string; extra?: React.ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-5 w-5"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {extra}
      <path d={d} />
    </svg>
  );
}

/** Full-screen photo view: pinch / double-tap / wheel zoom, drag to pan, swipe to browse. */
export function PhotoViewer({
  items,
  index,
  onIndexChange,
  onClose,
  isSelected,
  onToggleSelect,
  selectedCount,
}: {
  items: ViewerItem[];
  index: number;
  onIndexChange: (next: number) => void;
  onClose: () => void;
  isSelected: (id: string) => boolean;
  onToggleSelect: (item: ViewerItem) => void;
  selectedCount: number;
}) {
  const item = items[index];
  const picked = item ? isSelected(item.id) : false;
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const stageApi = useRef<StageApi | null>(null);
  const [zoomed, setZoomed] = useState(false);

  // Big enough for a sharp full-screen view, small enough for mobile data.
  const baseSize = useMemo(() => {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const px = Math.max(window.innerWidth, window.innerHeight) * dpr;
    return px <= 1600 ? 1600 : 2000;
  }, []);

  const touchFirst = useMemo(
    () => window.matchMedia("(pointer: coarse)").matches,
    [],
  );

  const go = useCallback(
    (dir: 1 | -1) => {
      const next = index + dir;
      if (next >= 0 && next < items.length) {
        setZoomed(false);
        onIndexChange(next);
      } else {
        stageApi.current?.reset();
      }
    },
    [index, items.length, onIndexChange],
  );

  // Close through history so the phone's back button / gesture closes the
  // viewer instead of leaving the page (and losing unsaved picks).
  const requestClose = useCallback(() => {
    if (window.history.state?.photoViewer) window.history.back();
    else onClose();
  }, [onClose]);

  const pushedRef = useRef(false);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!pushedRef.current) {
      pushedRef.current = true;
      window.history.pushState({ photoViewer: true }, "");
    }
    const onPop = () => onCloseRef.current();
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // Lock page scroll and move focus into the dialog while it is open.
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    const prevFocus = document.activeElement as HTMLElement | null;
    document.body.style.overflow = "hidden";
    closeBtnRef.current?.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = prevOverflow;
      prevFocus?.focus?.({ preventScroll: true });
    };
  }, []);

  // Preload the neighbours so swiping feels instant.
  useEffect(() => {
    for (const d of [1, -1]) {
      const link = items[index + d]?.thumbnailLink;
      if (link) {
        const img = new Image();
        img.referrerPolicy = "no-referrer";
        img.src = driveImageAtSize(link, baseSize);
      }
    }
  }, [index, items, baseSize]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") requestClose();
      else if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
      else if (e.key === "+" || e.key === "=") stageApi.current?.zoomBy(1.5);
      else if (e.key === "-") stageApi.current?.zoomBy(1 / 1.5);
      else if (e.key === "0") stageApi.current?.reset();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, requestClose]);

  if (!item) return null;

  const roundBtn =
    "flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-zinc-100 hover:bg-white/20";
  const arrowBtn =
    "absolute top-1/2 hidden h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full bg-black/50 text-zinc-100 hover:bg-black/70 md:flex";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Photo ${index + 1} of ${items.length}: ${item.name}`}
      className="fixed inset-0 z-50 flex select-none flex-col bg-black text-zinc-100"
    >
      <div className="flex items-center justify-between gap-3 px-3 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
        <p className="pl-1 text-sm tabular-nums text-zinc-400">
          {index + 1} / {items.length}
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => stageApi.current?.toggleZoom()}
            aria-label={zoomed ? "Zoom out" : "Zoom in"}
            className={roundBtn}
          >
            <Icon
              d={
                zoomed
                  ? "M16 16l4.5 4.5M8 11h6"
                  : "M16 16l4.5 4.5M8 11h6M11 8v6"
              }
              extra={<circle cx="11" cy="11" r="6.5" />}
            />
          </button>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={requestClose}
            aria-label="Close"
            className={roundBtn}
          >
            <Icon d="M6 6l12 12M18 6L6 18" />
          </button>
        </div>
      </div>

      <div className="relative min-h-0 flex-1">
        <ZoomStage
          key={item.id}
          item={item}
          baseSize={baseSize}
          canPrev={index > 0}
          canNext={index < items.length - 1}
          onSwipe={go}
          onZoomChange={setZoomed}
          apiRef={stageApi}
        />
        {index > 0 && (
          <button
            type="button"
            onClick={() => go(-1)}
            aria-label="Previous photo"
            className={`${arrowBtn} left-3`}
          >
            <Icon d="M15 5l-7 7 7 7" />
          </button>
        )}
        {index < items.length - 1 && (
          <button
            type="button"
            onClick={() => go(1)}
            aria-label="Next photo"
            className={`${arrowBtn} right-3`}
          >
            <Icon d="M9 5l7 7-7 7" />
          </button>
        )}
      </div>

      <div className="mx-auto w-full max-w-md px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
        <p className="truncate text-center text-xs text-zinc-500">
          {item.name}
        </p>
        <button
          type="button"
          onClick={() => onToggleSelect(item)}
          aria-pressed={picked}
          className={`mt-2 h-12 w-full rounded-xl text-sm font-medium transition ${
            picked
              ? "bg-amber-500 text-zinc-950 hover:bg-amber-400"
              : "border border-zinc-600 text-zinc-100 hover:bg-zinc-900"
          }`}
        >
          {picked ? "✓ Selected" : "Select this photo"}
        </button>
        <p className="mt-2 text-center text-[11px] text-zinc-500">
          {touchFirst
            ? "Pinch or double-tap to zoom · swipe for next"
            : "Scroll or double-click to zoom · ← → for next"}
          {selectedCount > 0 && ` · ${selectedCount} selected`}
        </p>
      </div>
    </div>
  );
}

/** One photo. Keyed by photo id, so zoom and loading state start fresh per photo. */
function ZoomStage({
  item,
  baseSize,
  canPrev,
  canNext,
  onSwipe,
  onZoomChange,
  apiRef,
}: {
  item: ViewerItem;
  baseSize: number;
  canPrev: boolean;
  canNext: boolean;
  onSwipe: (dir: 1 | -1) => void;
  onZoomChange: (zoomed: boolean) => void;
  apiRef: React.RefObject<StageApi | null>;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);

  const [stage, setStage] = useState({ w: 0, h: 0 });
  const [aspect, setAspect] = useState<number | null>(null);
  const [largeLoaded, setLargeLoaded] = useState(false);
  const [thumbFailed, setThumbFailed] = useState(false);
  const [largeFailed, setLargeFailed] = useState(false);
  const [wantHiRes, setWantHiRes] = useState(false);
  const [hiLoaded, setHiLoaded] = useState(false);
  const [zoomed, setZoomed] = useState(false);

  const view = useRef<View>({ s: 1, x: 0, y: 0 });
  const gesture = useRef<Gesture>({ mode: "none" });
  const pointers = useRef(new Map<number, Point>());
  const lastTap = useRef<{ time: number; p: Point } | null>(null);

  const fit = useMemo(() => {
    if (!stage.w || !stage.h) return null;
    const a = aspect ?? stage.w / stage.h;
    let w = stage.w;
    let h = w / a;
    if (h > stage.h) {
      h = stage.h;
      w = h * a;
    }
    return { w, h };
  }, [stage, aspect]);

  const fitRef = useRef(fit);
  const stageSizeRef = useRef(stage);

  const clampView = useCallback((v: View): View => {
    const f = fitRef.current;
    const st = stageSizeRef.current;
    if (!f) return v;
    const mx = Math.max(0, (f.w * v.s - st.w) / 2);
    const my = Math.max(0, (f.h * v.s - st.h) / 2);
    return { s: v.s, x: clamp(v.x, -mx, mx), y: clamp(v.y, -my, my) };
  }, []);

  const paint = useCallback((animate: boolean) => {
    const el = layerRef.current;
    if (!el) return;
    const { s, x, y } = view.current;
    el.style.transition = animate
      ? "transform 220ms cubic-bezier(0.2, 0.8, 0.2, 1)"
      : "none";
    el.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${s})`;
  }, []);

  const apply = useCallback(
    (animate = false) => {
      paint(animate);
      const s = view.current.s;
      const isZoomed = s > 1.01;
      setZoomed(isZoomed);
      onZoomChange(isZoomed);
      if (s > 1.3) setWantHiRes(true);
    },
    [paint, onZoomChange],
  );

  // p is measured from the stage centre; keep the image point under p fixed.
  const zoomTo = useCallback(
    (nextScale: number, p: Point, animate: boolean) => {
      const cur = view.current;
      const s = clamp(nextScale, 1, MAX_SCALE);
      const k = s / cur.s;
      view.current = clampView({
        s,
        x: p.x - (p.x - cur.x) * k,
        y: p.y - (p.y - cur.y) * k,
      });
      apply(animate);
    },
    [apply, clampView],
  );

  const resetView = useCallback(
    (animate: boolean) => {
      view.current = { s: 1, x: 0, y: 0 };
      apply(animate);
    },
    [apply],
  );

  useEffect(() => {
    apiRef.current = {
      toggleZoom: () =>
        view.current.s > 1.01
          ? resetView(true)
          : zoomTo(DOUBLE_TAP_SCALE, { x: 0, y: 0 }, true),
      zoomBy: (f) => zoomTo(view.current.s * f, { x: 0, y: 0 }, true),
      reset: () => resetView(true),
    };
  }, [apiRef, resetView, zoomTo]);

  // Keep the view inside the photo when the screen rotates or the size is learned.
  useEffect(() => {
    fitRef.current = fit;
    stageSizeRef.current = stage;
    view.current = clampView(view.current);
    paint(false);
  }, [fit, stage, clampView, paint]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setStage({ w: width, h: height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const toLocal = useCallback((clientX: number, clientY: number): Point => {
    const r = stageRef.current!.getBoundingClientRect();
    return {
      x: clientX - r.left - r.width / 2,
      y: clientY - r.top - r.height / 2,
    };
  }, []);

  // Mouse wheel / trackpad pinch (Chrome, Firefox, Edge send ctrl+wheel).
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const dy = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY;
      const factor = Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0015));
      zoomTo(view.current.s * factor, toLocal(e.clientX, e.clientY), false);
    };
    // Safari: block its own page zoom; on a Mac trackpad, zoom the photo instead.
    type SafariGesture = Event & {
      scale: number;
      clientX: number;
      clientY: number;
    };
    let gestureStartScale = 1;
    const desktopSafari = navigator.maxTouchPoints === 0;
    const onGestureStart = (e: Event) => {
      e.preventDefault();
      gestureStartScale = view.current.s;
    };
    const onGestureChange = (e: Event) => {
      e.preventDefault();
      if (!desktopSafari) return;
      const g = e as SafariGesture;
      zoomTo(gestureStartScale * g.scale, toLocal(g.clientX, g.clientY), false);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("gesturestart", onGestureStart);
    el.addEventListener("gesturechange", onGestureChange);
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("gesturestart", onGestureStart);
      el.removeEventListener("gesturechange", onGestureChange);
    };
  }, [zoomTo, toLocal]);

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Pointer already gone (e.g. lifted mid-event); tracking still works.
    }
    pointers.current.set(e.pointerId, toLocal(e.clientX, e.clientY));
    const pts = [...pointers.current.values()];
    if (pts.length === 1) {
      gesture.current = {
        mode: "single",
        start: pts[0],
        startView: { ...view.current },
        moved: false,
      };
    } else if (pts.length === 2) {
      gesture.current = {
        mode: "pinch",
        startDist: Math.max(1, dist(pts[0], pts[1])),
        startMid: mid(pts[0], pts[1]),
        startView: { ...view.current },
      };
    }
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!pointers.current.has(e.pointerId)) return;
    const p = toLocal(e.clientX, e.clientY);
    pointers.current.set(e.pointerId, p);
    const g = gesture.current;

    if (g.mode === "pinch") {
      const [a, b] = [...pointers.current.values()];
      if (!b) return;
      const s0 = g.startView;
      const s = clamp((s0.s * dist(a, b)) / g.startDist, 1, MAX_SCALE);
      const k = s / s0.s;
      const m = mid(a, b);
      view.current = clampView({
        s,
        x: m.x - (g.startMid.x - s0.x) * k,
        y: m.y - (g.startMid.y - s0.y) * k,
      });
      apply(false);
      return;
    }

    if (g.mode === "single") {
      const dx = p.x - g.start.x;
      const dy = p.y - g.start.y;
      if (!g.moved && Math.hypot(dx, dy) > 8) g.moved = true;
      if (!g.moved) return;
      if (g.startView.s > 1.01) {
        view.current = clampView({
          s: g.startView.s,
          x: g.startView.x + dx,
          y: g.startView.y + dy,
        });
      } else {
        // Not zoomed: the photo follows the finger sideways (swipe to browse).
        const atEdge = (dx > 0 && !canPrev) || (dx < 0 && !canNext);
        view.current = { s: 1, x: atEdge ? dx * 0.3 : dx, y: 0 };
      }
      paint(false);
    }
  }

  function onPointerEnd(e: React.PointerEvent<HTMLDivElement>) {
    if (!pointers.current.has(e.pointerId)) return;
    const p = toLocal(e.clientX, e.clientY);
    pointers.current.delete(e.pointerId);
    const g = gesture.current;

    if (g.mode === "pinch") {
      const rest = [...pointers.current.values()];
      if (rest.length === 1) {
        // One finger lifted: keep panning with the other without a jump.
        gesture.current = {
          mode: "single",
          start: rest[0],
          startView: { ...view.current },
          moved: true,
        };
      } else if (rest.length === 0) {
        gesture.current = { mode: "none" };
        if (view.current.s < 1.05) resetView(true);
      }
      return;
    }

    if (g.mode !== "single" || pointers.current.size > 0) return;
    gesture.current = { mode: "none" };
    const dx = p.x - g.start.x;
    const dy = p.y - g.start.y;

    if (e.type === "pointercancel") {
      if (g.startView.s <= 1.01) resetView(true);
      return;
    }

    if (!g.moved) {
      const now = performance.now();
      const last = lastTap.current;
      if (last && now - last.time < 320 && dist(last.p, p) < 40) {
        lastTap.current = null;
        if (view.current.s > 1.01) resetView(true);
        else zoomTo(DOUBLE_TAP_SCALE, p, true);
      } else {
        lastTap.current = { time: now, p };
      }
      return;
    }

    if (g.startView.s <= 1.01) {
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) {
        const dir = dx < 0 ? 1 : -1;
        if ((dir === 1 && canNext) || (dir === -1 && canPrev)) onSwipe(dir);
        else resetView(true);
      } else {
        resetView(true);
      }
    }
  }

  const link = item.thumbnailLink ?? "";
  const thumb = link ? driveImageAtSize(link, GRID_THUMB_SIZE) : "";
  const large = link ? driveImageAtSize(link, baseSize) : "";
  const hiRes = link ? driveImageAtSize(link, HI_RES_SIZE) : "";
  const expired = thumbFailed && largeFailed;

  return (
    <div
      ref={stageRef}
      className={`absolute inset-0 touch-none overflow-hidden ${
        zoomed ? "cursor-grab active:cursor-grabbing" : "cursor-zoom-in"
      }`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
    >
      {fit && (
        <div
          ref={layerRef}
          className="absolute origin-center will-change-transform"
          style={{
            left: (stage.w - fit.w) / 2,
            top: (stage.h - fit.h) / 2,
            width: fit.w,
            height: fit.h,
          }}
        >
          {thumb && !thumbFailed && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={thumb}
              alt=""
              draggable={false}
              referrerPolicy="no-referrer"
              onLoad={(e) => {
                const im = e.currentTarget;
                if (im.naturalWidth)
                  setAspect((a) => a ?? im.naturalWidth / im.naturalHeight);
              }}
              onError={() => setThumbFailed(true)}
              className="absolute inset-0 h-full w-full object-contain"
            />
          )}
          {large && !largeFailed && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={large}
              alt={item.name}
              draggable={false}
              referrerPolicy="no-referrer"
              onLoad={(e) => {
                const im = e.currentTarget;
                if (im.naturalWidth)
                  setAspect(im.naturalWidth / im.naturalHeight);
                setLargeLoaded(true);
              }}
              onError={() => setLargeFailed(true)}
              className={`absolute inset-0 h-full w-full object-contain transition-opacity duration-200 ${
                largeLoaded ? "opacity-100" : "opacity-0"
              }`}
            />
          )}
          {wantHiRes && hiRes && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={hiRes}
              alt=""
              draggable={false}
              referrerPolicy="no-referrer"
              onLoad={() => setHiLoaded(true)}
              className={`absolute inset-0 h-full w-full object-contain transition-opacity duration-200 ${
                hiLoaded ? "opacity-100" : "opacity-0"
              }`}
            />
          )}
        </div>
      )}

      {!largeLoaded && !largeFailed && !expired && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="h-8 w-8 animate-spin rounded-full border-2 border-white/25 border-t-white/80" />
        </div>
      )}
      {zoomed && wantHiRes && !hiLoaded && (
        <p className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 rounded-full bg-black/70 px-3 py-1 text-xs text-zinc-300">
          Loading detail…
        </p>
      )}
      {expired && (
        <p className="absolute inset-x-6 top-1/2 -translate-y-1/2 text-center text-sm text-zinc-400">
          This preview has expired. Close the viewer and reload the page.
        </p>
      )}
    </div>
  );
}
