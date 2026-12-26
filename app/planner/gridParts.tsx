"use client";

import { useLayoutEffect, useRef } from "react";
import { flushSync } from "react-dom";
import { dayMonth, weekday, type Plan, type TravelMode } from "@/app/lib/tripPlan";
import { isWeekend, MODE_ICON, SAT } from "./parts";

// What the grid of parks is made of: the line of dates, painting with the mouse, and what moves.

export const LINE = "grid items-center gap-x-[2px]";
export const SQ = "flex items-center justify-center rounded-[3px] leading-none tabular-nums outline outline-2 -outline-offset-2 outline-transparent transition-[background-color,outline-color,box-shadow] duration-150";
const NAME = 172, END = 112;
/** The first column holds the longest name whole, on a phone too; the last one the count (`end`: its width, 0 for a grid without one). */
export const gridCols = (n: number, cell = 27, end = END) => `minmax(${NAME}px, 200px) repeat(${n}, minmax(${cell}px, 1fr))${end ? ` ${end}px` : ""}`;
export const gridMin = (n: number, cell = 27, end = END) => NAME + n * (cell + 2) + end;
/** Where a square stands: every square says so itself, so a label can lie over a run of them. */
export const at = (i: number): React.CSSProperties => ({ gridColumn: i + 2, gridRow: 1 });
export const NONE: ReadonlySet<string> = new Set<string>();
/** How far the days are scrolled sideways: the lines scroll in a box of their own, under the dates. */
const scrollX = (grid: HTMLElement) => (grid.querySelector<HTMLElement>("[data-scroll]") ?? grid).scrollLeft;

// New squares pop; the day and the row under the mouse light up. A padlock that is open shows only
// on the line under the mouse (where there is no mouse, always).
export const gridCss = (n: number) => `
@media (prefers-reduced-motion: no-preference) {
  @keyframes pg-pop { 0% { transform: scale(.5); opacity: .3 } 62% { transform: scale(1.12); opacity: 1 } 100% { transform: scale(1) } }
  .pg-pop { animation: pg-pop .28s cubic-bezier(.2,.9,.3,1) }
}
@media (hover: hover) {
  ${Array.from({ length: n }, (_, i) => `[data-grid]:has([data-c="${i}"]:hover) [data-c="${i}"]`).join(",")},
  [data-grid] [data-row]:hover [data-c] { background-image: linear-gradient(rgba(255,255,255,.1), rgba(255,255,255,.1)) }
  ${Array.from({ length: n }, (_, i) => `[data-grid]:has([data-c="${i}"]:hover) [data-head="${i}"] [data-num]`).join(",")} { color: #f8941e !important }
}
[data-grid] [data-lock] { transition: opacity .15s, color .15s }
@media (hover: hover) {
  [data-grid] [data-lock][aria-pressed="false"] { opacity: 0 }
  [data-grid] [data-row]:hover [data-lock], [data-grid] [data-lock]:focus-visible { opacity: 1 }
}
[data-grid] [data-pre] { transition: none !important }
[data-grid] [data-pre="on"] { background: var(--row, #F8941E) !important; color: #0b1220 !important }
[data-grid] [data-pre="off"] { background: rgba(255,255,255,.04) !important; color: transparent !important }
[data-grid][data-carrying], [data-grid][data-carrying] * { cursor: grabbing !important }
[data-grid] [data-held] { position: relative; z-index: 6; transform: translateX(var(--carry-x, 0px)); transition: none !important; animation: none !important; pointer-events: none }
[data-grid] [data-held]::after { content: ""; position: absolute; left: 0; right: 0; top: 100%; height: 8px; background: linear-gradient(rgba(0,0,0,.55), transparent); pointer-events: none }
[data-grid][data-carrying="no"], [data-grid][data-carrying="no"] * { cursor: not-allowed !important }
[data-grid][data-carrying="no"] [data-held], [data-grid][data-carrying="off"] [data-held] { opacity: .45 }
[data-grid][data-carrying] [data-c] { pointer-events: none }
[data-grid] [data-head][data-over] [data-num] { color: #f8941e !important }
[data-grid] [data-held="back"] { transition: transform .16s ease-out !important }
[data-grid] [data-row]:has([data-held]) [data-stayname] { visibility: hidden }
[data-grid] [data-land] { display: none; grid-row: 1; height: 34px; z-index: 5; border-radius: 3px; pointer-events: none; background: color-mix(in srgb, var(--land) 22%, transparent); box-shadow: inset 0 0 0 2px var(--land) }
[data-grid] [data-land][data-on] { display: block }
[data-grid] [data-land][data-on="no"] { --land: #F87171 !important }
[data-grid] [data-readout] { display: none }
[data-grid] [data-row][data-reading] [data-readout] { display: block }
[data-grid] [data-row][data-reading] [data-count], [data-grid] [data-row][data-reading] [data-lock] { display: none !important }`;

// ---- painting: mouse down on a square, across the days, and up; nothing is drawn again meanwhile ----
//
// The squares the mouse has covered are only marked (`data-pre`) and show the row's colour (the CSS
// variable --row) at once. The plan changes once, when the mouse comes up. A square that cannot
// change says so itself (`data-no`) and is passed over.

/** `seen`: the mouse did it, so the squares were shown filled (or empty) already. */
export function usePaint(root: React.RefObject<HTMLElement | null>, done: (row: string, a: number, b: number, on: boolean, seen: boolean) => void) {
  const cb = useRef(done); cb.current = done;
  /** True from mouse down until just after the click that follows it: that click is the sweep's own. */
  const mouse = useRef(false);
  /** What a square needs to take part: `real` is whether it is filled now. */
  const square = (row: string, i: number, real: boolean) => ({
    onPointerDown: (e: React.PointerEvent) => {
      if (e.pointerType === "touch" || e.button !== 0) return;
      const grid = root.current, line = e.currentTarget.closest<HTMLElement>("[data-row]");
      if (!grid || !line) return;
      mouse.current = true;
      const on = !real;
      let to = i, x = e.clientX, frame = 0, marked: HTMLElement[] = [];
      let heads: { left: number; right: number }[] = [], scrolled = 0;
      const measure = () => { heads = Array.from(grid.querySelectorAll<HTMLElement>("[data-head]")).map(h => { const r = h.getBoundingClientRect(); return { left: r.left, right: r.right }; }); scrolled = scrollX(grid); };
      /** The day under the mouse, whichever row it is over; beside the grid, the nearest one. */
      const dayAt = (px: number) => {
        let best = i, gap = Infinity;
        heads.forEach((h, n) => { const off = px < h.left ? h.left - px : px > h.right ? px - h.right : 0; if (off < gap) { gap = off; best = n; } });
        return best;
      };
      const mark = () => {
        for (const el of marked) delete el.dataset.pre;
        marked = [];
        for (let n = Math.min(i, to); n <= Math.max(i, to); n++) {
          const el = line.querySelector<HTMLElement>(`[data-c="${n}"]`);
          if (el && !el.dataset.no && (el.getAttribute("aria-pressed") === "true") !== on) { el.dataset.pre = on ? "on" : "off"; marked.push(el); }
        }
      };
      const paint = () => {
        frame = 0;
        if (scrollX(grid) !== scrolled) measure();
        const now = dayAt(x);
        if (now !== to) { to = now; mark(); }
      };
      const move = (ev: PointerEvent) => { x = ev.clientX; if (!frame) frame = requestAnimationFrame(paint); };
      const end = (ev: PointerEvent) => {
        window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", end); window.removeEventListener("pointercancel", end);
        if (frame) cancelAnimationFrame(frame);
        window.setTimeout(() => { mouse.current = false; }, 0);
        if (ev.type !== "pointercancel") {
          if (scrollX(grid) !== scrolled) measure();
          to = dayAt(ev.clientX);
          // The plan is drawn with the new days before the marks come off: nothing blinks in between.
          flushSync(() => cb.current(row, Math.min(i, to), Math.max(i, to), on, true));
        }
        for (const el of marked) delete el.dataset.pre;
        delete grid.dataset.sweeping;
      };
      measure(); mark();
      grid.dataset.sweeping = "1";
      window.addEventListener("pointermove", move); window.addEventListener("pointerup", end); window.addEventListener("pointercancel", end);
    },
    // A tap, or the keyboard: one square.
    onClick: () => { if (!mouse.current) cb.current(row, i, i, !real, false); },
  });
  return { square };
}

/**
 * New squares pop in. It is done on the squares themselves once they are on the page, so the grid
 * is not drawn a second time for it. `key` lists the filled ones ("p:park:date", "f:date"), joined
 * by "|"; `skip` names the ones the mouse has just put there itself, which were seen already.
 */
export function usePop(root: React.RefObject<HTMLElement | null>, key: string, skip: React.MutableRefObject<ReadonlySet<string>>) {
  const seen = useRef<Set<string> | null>(null);
  useLayoutEffect(() => {
    const now = new Set(key ? key.split("|") : []), prev = seen.current;
    seen.current = now;
    const grid = root.current;
    if (!prev || !grid || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    for (const k of now) {
      if (prev.has(k) || skip.current.has(k)) continue;
      const el = grid.querySelector<HTMLElement>(k.startsWith("f:") ? `[data-free="${k.slice(2)}"]` : `[data-cell="${k.slice(2)}"]`);
      el?.animate([{ transform: "scale(.5)", opacity: 0.3 }, { transform: "scale(1.12)", opacity: 1, offset: 0.62 }, { transform: "scale(1)", opacity: 1 }], { duration: 280, easing: "cubic-bezier(.2,.9,.3,1)" });
    }
    skip.current = NONE;
  }, [key, root, skip]);
}

// ---- carrying: mouse down on a filled square, along the days, and up ----
//
// The squares follow the mouse as they are. Nothing is drawn again while they are carried: the page
// only moves them (the CSS variable --carry-x) and shows the place they would land in (the row's
// `data-land` piece). So a carry is as smooth on a full grid as on an empty one.
//
// A carry can be dropped: Esc, or letting go well above or under the line, and the squares slide
// back to where they were.

/** Where carried squares would land (`to`), and whether those days can take them. */
export type Landing = { to: number[]; ok: boolean };

/** How far above or under its line (px) the mouse lets a carry go without moving anything. */
const AWAY = 64;

export function useCarry(root: React.RefObject<HTMLElement | null>, where: (row: string, run: number[], by: number) => Landing, done: (row: string, run: number[], to: number[]) => void) {
  /** True from the first move until just after the mouse comes up: the click that follows is not a click on the square. */
  const carried = useRef(false);
  const fn = useRef({ where, done }); fn.current = { where, done };
  /** What a filled square needs to be carried. `runOf` says which squares come along; with Alt held, the one alone. */
  const take = (row: string, i: number, runOf: (alone: boolean) => number[]) => (e: React.PointerEvent) => {
    if (e.pointerType === "touch" || e.button !== 0) return;
    const grid = root.current, line = e.currentTarget.closest<HTMLElement>("[data-row]");
    if (!grid || !line) return;
    const run = runOf(e.altKey), x0 = e.clientX;
    let on = false, x = x0, y = e.clientY, frame = 0, shown: number | null = null, held: HTMLElement[] = [], mark: HTMLElement | null = null;
    /** `away`: the mouse is well off the line. `dead`: Esc was pressed. */
    let away = false, dead = false;
    const off = () => { const r = line.getBoundingClientRect(); return y < r.top - AWAY || y > r.bottom + AWAY; };
    let heads: { left: number; right: number }[] = [], scrolled = 0, over: HTMLElement[] = [];
    /** Where the days stand on the page; measured again if the grid was scrolled meanwhile. */
    const measure = () => { heads = Array.from(grid.querySelectorAll<HTMLElement>("[data-head]")).map(h => { const r = h.getBoundingClientRect(); return { left: r.left, right: r.right }; }); scrolled = scrollX(grid); };
    /** The day under the mouse; beside the grid, the nearest one. */
    const dayAt = (px: number) => {
      let best = i, gap = Infinity;
      heads.forEach((h, n) => { const off = px < h.left ? h.left - px : px > h.right ? px - h.right : 0; if (off < gap) { gap = off; best = n; } });
      return best;
    };
    /** The place they would land in: ringed in the park's colour, in red where there is no room. Nothing where they came from. */
    const show = (land: Landing | null) => {
      for (const h of over) delete h.dataset.over;
      over = [];
      if (land && land.to[0] === run[0]) land = null;
      // Over days that cannot take them the squares fade, and the red place shows through.
      if (on) grid.dataset.carrying = land && !land.ok ? "no" : "1";
      if (!mark) return;
      if (!land) { delete mark.dataset.on; return; }
      mark.style.gridColumn = `${land.to[0] + 2} / span ${land.to.length}`;
      mark.dataset.on = land.ok ? "yes" : "no";
      // The dates they would land on light up, as a date does under the mouse.
      over = land.to.map(n => grid.querySelector<HTMLElement>(`[data-head="${n}"]`)).filter((h): h is HTMLElement => !!h);
      for (const h of over) h.dataset.over = "1";
    };
    const paint = () => {
      frame = 0;
      if (scrollX(grid) !== scrolled) measure();
      // Whole pixels: squares side by side stay one piece, with no hairline between them.
      grid.style.setProperty("--carry-x", `${Math.round(x - x0)}px`);
      // Well off the line: no place to land is shown, the squares fade. Let go here, they go back.
      if (off()) { if (!away) { away = true; shown = null; show(null); grid.dataset.carrying = "off"; } return; }
      away = false;
      const now = dayAt(x);
      if (now !== shown) { shown = now; show(fn.current.where(row, run, now - i)); }
    };
    const lift = () => {
      on = true; carried.current = true;
      measure();
      held = run.map(n => line.querySelector<HTMLElement>(`[data-c="${n}"]`)).filter((el): el is HTMLElement => !!el);
      for (const el of held) el.dataset.held = "1";
      mark = line.querySelector<HTMLElement>("[data-land]");
      grid.dataset.carrying = "1";
      window.addEventListener("keydown", key, true);
    };
    /** No room, dropped, or let go where they were taken: they slide back. */
    const back = () => {
      show(null);
      delete grid.dataset.carrying;
      for (const el of held) el.dataset.held = "back";
      grid.style.setProperty("--carry-x", "0px");
      window.setTimeout(letGo, 170);
    };
    const key = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape" || dead) return;
      ev.stopPropagation(); ev.preventDefault();
      dead = true;
      if (frame) { cancelAnimationFrame(frame); frame = 0; }
      back();
    };
    const letGo = () => {
      for (const el of held) delete el.dataset.held;
      if (!grid.dataset.carrying) grid.style.removeProperty("--carry-x");
    };
    const move = (ev: PointerEvent) => {
      if (dead) return;
      x = ev.clientX; y = ev.clientY;
      // A few pixels of play: a click with an unsteady hand is still a click.
      if (!on) { if (Math.abs(x - x0) < 4) return; lift(); }
      if (!frame) frame = requestAnimationFrame(paint);
    };
    const end = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", end); window.removeEventListener("pointercancel", end);
      if (frame) cancelAnimationFrame(frame);
      if (!on) return;
      window.removeEventListener("keydown", key, true);
      window.setTimeout(() => { carried.current = false; }, 0);
      if (dead) return;
      x = ev.clientX; y = ev.clientY;
      if (scrollX(grid) !== scrolled) measure();
      const land = ev.type === "pointercancel" || off() ? null : fn.current.where(row, run, dayAt(ev.clientX) - i);
      if (land?.ok && heads[land.to[0]] && heads[run[0]]) {
        show(null);
        delete grid.dataset.carrying;
        // They sit in their new place while the plan is drawn again, and are let go in the same breath.
        grid.style.setProperty("--carry-x", `${heads[land.to[0]].left - heads[run[0]].left}px`);
        flushSync(() => fn.current.done(row, run, land.to));
        letGo();
      } else back();
    };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", end); window.addEventListener("pointercancel", end);
  };
  return { take, carried };
}

/**
 * Rows glide to their new place when their order changes. Returns what each row hands its element to.
 *
 * Where a row stands is measured from the first line of the grid, and again after every draw: so
 * only a change of order moves rows, and only the rows that changed place. What happens above the
 * grid (the page still loading, a panel opening) or between its lines moves nothing.
 */
export function useGlide(order: string) {
  const els = useRef(new Map<string, HTMLDivElement>());
  const tops = useRef(new Map<string, number>());
  const last = useRef<string | null>(null);
  useLayoutEffect(() => {
    const changed = last.current !== null && last.current !== order;
    last.current = order;
    const calm = !changed || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Rows that only follow along (everything under a row that left moves up by its height) glide too: by that much, no more.
    const gone = new Set(tops.current.keys());
    for (const [id, el] of els.current) {
      const head = el.parentElement?.firstElementChild;
      const top = el.offsetTop - (head instanceof HTMLElement ? head.offsetTop : 0), was = tops.current.get(id);
      tops.current.set(id, top); gone.delete(id);
      if (!calm && was !== undefined && was !== top) el.animate([{ transform: `translateY(${was - top}px)` }, { transform: "none" }], { duration: 360, easing: "cubic-bezier(.2,.8,.2,1)" });
    }
    for (const id of gone) tops.current.delete(id);
  });
  return (id: string) => (el: HTMLDivElement | null) => { if (el) els.current.set(id, el); else els.current.delete(id); };
}

// ---- the line of dates: a click on one opens that day's notes; a day we travel carries how ----

export function GridHead({ plan, days, cols, corner, noted, travel, openDay, onDay }: {
  plan: Plan; days: string[]; cols: string; corner?: React.ReactNode; noted: ReadonlySet<string>; travel?: Readonly<Record<string, TravelMode>>; openDay: string | null; onDay: (date: string) => void;
}) {
  return (
    <div className={LINE} style={{ gridTemplateColumns: cols }}>
      <div className="sticky left-0 z-10 flex flex-wrap content-end items-end gap-x-3 self-stretch bg-[#0f172a] pb-[7px] text-[12.5px] font-bold leading-[1.35]" style={{ gridColumn: 1, gridRow: 1 }}>{corner}</div>
      {days.map((d, i) => {
        const we = isWeekend(d);
        const Mode = travel?.[d] ? MODE_ICON[travel[d]] : null;
        return (
          <button key={d} type="button" data-head={i} data-c={i} data-date={d} data-opens="day" aria-expanded={openDay === d} onClick={() => onDay(d)} title={`Notes for ${weekday(d)} ${dayMonth(d)}`} style={at(i)}
            className={`flex flex-col items-center rounded-[3px] pb-[3px] pt-1 leading-none cursor-pointer ${openDay === d ? "bg-[#2a3f5f]" : we ? "bg-[#192b45]" : ""}`}>
            <span className="flex h-[12px] items-center gap-[3px] text-[9.5px] text-[#9aabc2]">
              {d === plan.start || d.endsWith("-01") ? dayMonth(d).split(" ")[1] : ""}
              {Mode && <Mode data-travel={travel?.[d]} size={12} strokeWidth={2.4} className="shrink-0 text-[#b298fc]" />}
            </span>
            <span className={`text-[10px] ${we ? "font-black uppercase" : "text-[#9aabc2]"}`} style={we ? { color: SAT } : undefined}>{weekday(d).slice(0, 2)}</span>
            <span data-num className="mt-[3px] text-[13px] font-black tabular-nums transition-colors" style={openDay === d ? { color: "#f8941e" } : { color: we ? SAT : "#FFFFFF" }}>{Number(d.slice(8))}</span>
            {/* a day with notes carries a dot */}
            <i data-noted={noted.has(d) ? "1" : undefined} className={`mt-[3px] h-[4px] w-[4px] rounded-full ${noted.has(d) ? "bg-brand" : ""}`} />
          </button>
        );
      })}
    </div>
  );
}
