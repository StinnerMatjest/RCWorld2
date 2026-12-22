"use client";

import React, { useRef, useState } from "react";
import type { CropRect } from "./cutPhoto";

const MIN_SIZE = 0.05;
const FULL: CropRect = { x: 0, y: 0, w: 1, h: 1 };

const RATIOS: { label: string; value: number | null }[] = [
  { label: "Free", value: null },
  { label: "1:1", value: 1 },
  { label: "4:3", value: 4 / 3 },
  { label: "3:2", value: 3 / 2 },
  { label: "16:9", value: 16 / 9 },
  { label: "3:4", value: 3 / 4 },
];

type Corner = "nw" | "ne" | "sw" | "se";
const CORNERS: Corner[] = ["nw", "ne", "sw", "se"];
const CORNER_POSITION: Record<Corner, string> = {
  nw: "left-0 top-0 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize",
  ne: "right-0 top-0 translate-x-1/2 -translate-y-1/2 cursor-nesw-resize",
  sw: "left-0 bottom-0 -translate-x-1/2 translate-y-1/2 cursor-nesw-resize",
  se: "right-0 bottom-0 translate-x-1/2 translate-y-1/2 cursor-nwse-resize",
};

type Drag =
  | { kind: "move"; startX: number; startY: number; origin: CropRect }
  | { kind: "resize"; anchorX: number; anchorY: number };

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/**
 * Drag a rectangle over a photo and keep that part. Gives back the rectangle as
 * fractions of the photo; the cutting itself is done by the caller (cutPhoto.ts).
 */
export function PhotoCropper({ src, busy, onCancel, onApply }: {
  src: string;
  busy: boolean;
  onCancel: () => void;
  onApply: (rect: CropRect) => void;
}) {
  const [rect, setRect] = useState<CropRect>(FULL);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [ratio, setRatio] = useState<number | null>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<Drag | null>(null);

  /** Height as a fraction of the photo for a width fraction, at the chosen pixel ratio. */
  const heightFor = (w: number, r: number) => (w * (natural?.w ?? 1)) / ((natural?.h ?? 1) * r);

  const pickRatio = (r: number | null) => {
    setRatio(r);
    if (r === null || !natural) return;
    // The biggest rectangle of this ratio that fits in the current one, around the same centre.
    let w = rect.w;
    let h = heightFor(w, r);
    if (h > rect.h) { h = rect.h; w = (h * natural.h * r) / natural.w; }
    setRect({ x: rect.x + (rect.w - w) / 2, y: rect.y + (rect.h - h) / 2, w, h });
  };

  const pointInPhoto = (e: React.PointerEvent) => {
    const box = frameRef.current!.getBoundingClientRect();
    return { x: clamp((e.clientX - box.left) / box.width, 0, 1), y: clamp((e.clientY - box.top) / box.height, 0, 1) };
  };

  const startMove = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = pointInPhoto(e);
    dragRef.current = { kind: "move", startX: p.x, startY: p.y, origin: rect };
  };

  const startResize = (corner: Corner) => (e: React.PointerEvent) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    // The corner opposite to the one being dragged stays where it is.
    dragRef.current = {
      kind: "resize",
      anchorX: corner.endsWith("w") ? rect.x + rect.w : rect.x,
      anchorY: corner.startsWith("n") ? rect.y + rect.h : rect.y,
    };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag || !natural) return;
    const p = pointInPhoto(e);
    if (drag.kind === "move") {
      const o = drag.origin;
      setRect({ ...o, x: clamp(o.x + p.x - drag.startX, 0, 1 - o.w), y: clamp(o.y + p.y - drag.startY, 0, 1 - o.h) });
      return;
    }
    const goesRight = p.x >= drag.anchorX;
    const goesDown = p.y >= drag.anchorY;
    const maxW = goesRight ? 1 - drag.anchorX : drag.anchorX;
    const maxH = goesDown ? 1 - drag.anchorY : drag.anchorY;
    let w = clamp(Math.abs(p.x - drag.anchorX), MIN_SIZE, maxW);
    let h = clamp(Math.abs(p.y - drag.anchorY), MIN_SIZE, maxH);
    if (ratio !== null) {
      w = Math.min(w, (maxH * natural.h * ratio) / natural.w);
      h = heightFor(w, ratio);
    }
    setRect({ x: goesRight ? drag.anchorX : drag.anchorX - w, y: goesDown ? drag.anchorY : drag.anchorY - h, w, h });
  };

  const endDrag = () => { dragRef.current = null; };

  const pixels = natural ? `${Math.round(rect.w * natural.w)} × ${Math.round(rect.h * natural.h)} px` : "";
  const isWhole = rect.x === 0 && rect.y === 0 && rect.w === 1 && rect.h === 1;

  return (
    <div className="fixed inset-0 z-[1100] bg-black flex flex-col">
      {/* overflow-hidden keeps the rectangle's dimming shadow inside this area, off the toolbar */}
      <div className="flex-1 min-h-0 flex items-center justify-center p-4 sm:p-8 overflow-hidden">
        {/* The frame is exactly as big as the photo, so the rectangle's percentages are fractions of the photo. */}
        <div ref={frameRef} className="relative inline-block max-w-full select-none touch-none">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={src}
            alt=""
            draggable={false}
            onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
            className="block max-w-full max-h-[62vh] sm:max-h-[70vh] w-auto h-auto"
          />
          {natural && (
            <div
              onPointerDown={startMove}
              onPointerMove={onPointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              className="absolute border-2 border-white cursor-move touch-none shadow-[0_0_0_9999px_rgba(0,0,0,0.6)]"
              style={{ left: `${rect.x * 100}%`, top: `${rect.y * 100}%`, width: `${rect.w * 100}%`, height: `${rect.h * 100}%` }}
            >
              {CORNERS.map((corner) => (
                // A big touch target around a small visible dot.
                <div
                  key={corner}
                  onPointerDown={startResize(corner)}
                  onPointerMove={onPointerMove}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                  className={`absolute w-11 h-11 flex items-center justify-center touch-none ${CORNER_POSITION[corner]}`}
                >
                  <div className="w-4 h-4 rounded-full bg-white border-2 border-brand shadow" />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="relative z-10 bg-slate-900 border-t border-slate-700 p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {RATIOS.map((r) => (
            <button
              key={r.label}
              type="button"
              onClick={() => pickRatio(r.value)}
              className={`px-3 py-2 rounded-lg text-sm font-bold cursor-pointer transition-colors ${ratio === r.value ? "bg-brand text-white" : "bg-slate-800 text-slate-300 hover:bg-slate-700"}`}
            >
              {r.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => { setRatio(null); setRect(FULL); }}
            disabled={isWhole}
            className="px-3 py-2 rounded-lg text-sm font-bold bg-slate-800 text-slate-300 hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
          >
            Reset
          </button>
          <span className="ml-auto text-xs text-slate-400 font-semibold">{pixels}</span>
        </div>
        <div className="flex justify-end gap-3">
          <button type="button" onClick={onCancel} disabled={busy} className="px-6 py-2.5 rounded-xl text-slate-300 font-bold hover:bg-slate-800 disabled:opacity-50 cursor-pointer">
            Cancel
          </button>
          <button type="button" onClick={() => onApply(rect)} disabled={busy || !natural || isWhole} className="px-6 py-2.5 rounded-xl bg-brand hover:bg-brand-light text-white font-black disabled:opacity-50 cursor-pointer">
            {busy ? "Cropping..." : "Use this crop"}
          </button>
        </div>
      </div>
    </div>
  );
}
