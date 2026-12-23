"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { dayMonth, weekday, type Plan, type TravelMode } from "@/app/lib/tripPlan";
import { isWeekend, MODE_ICON, SAT } from "./parts";

// What the two grids (Parks, Stays) are made of: the line of dates, the thin lines above the rows
// (where we sleep, the journeys), the sweep with the mouse, and what moves.

export const LINE = "grid items-center gap-x-[2px]";
export const SQ = "flex items-center justify-center rounded-[3px] leading-none tabular-nums outline outline-2 -outline-offset-2 outline-transparent transition-[background-color,outline-color,box-shadow] duration-150";
const NAME = 172, END = 112;
/** The first column holds the longest name whole, on a phone too; the last one the count. */
export const gridCols = (n: number, cell = 27) => `minmax(${NAME}px, 200px) repeat(${n}, minmax(${cell}px, 1fr)) ${END}px`;
export const gridMin = (n: number, cell = 27) => NAME + n * (cell + 2) + END;
/** Where a square stands: every square says so itself, so a label can lie over a run of them. */
export const at = (i: number): React.CSSProperties => ({ gridColumn: i + 2, gridRow: 1 });
export const NONE: ReadonlySet<string> = new Set<string>();

/** What a journey line says on a day. */
export type TravelCell = { modes: TravelMode[]; text: string; title: string };
/** A move between two cities that has no journey yet. */
export type MissingLeg = { from: string; to: string; title: string };

// New squares pop, a changed count slides in; the day and the row under the mouse light up.
export const gridCss = (n: number) => `
@media (prefers-reduced-motion: no-preference) {
  @keyframes pg-pop { 0% { transform: scale(.5); opacity: .3 } 62% { transform: scale(1.12); opacity: 1 } 100% { transform: scale(1) } }
  @keyframes pg-tick { 0% { transform: translateY(8px); opacity: 0 } 100% { transform: none; opacity: 1 } }
  .pg-pop { animation: pg-pop .28s cubic-bezier(.2,.9,.3,1) }
  .pg-tick { animation: pg-tick .24s ease-out }
}
@media (hover: hover) {
  ${Array.from({ length: n }, (_, i) => `[data-grid]:has([data-c="${i}"]:hover) [data-c="${i}"]`).join(",")},
  [data-grid] [data-row]:hover [data-c] { background-image: linear-gradient(rgba(255,255,255,.1), rgba(255,255,255,.1)) }
  ${Array.from({ length: n }, (_, i) => `[data-grid]:has([data-c="${i}"]:hover) [data-head="${i}"] [data-num]`).join(",")} { color: #f8941e !important }
}`;

/** The width of the page a grid has, so a label is only written where it fits. */
export function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T | null>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}
/** How wide one day is, about. */
export const cellWidth = (w: number, n: number, cell = 27) => {
  if (!w || !n) return cell;
  const total = Math.max(w, gridMin(n, cell)), gaps = (n + 1) * 2;
  const name = Math.min(200, Math.max(NAME, total - n * cell - gaps - END));
  return Math.max(cell, (total - name - END - gaps) / n);
};
/** About how wide a few words are in the small bold type of the grid. */
export const textWidth = (s: string, px = 12) => s.length * px * 0.56 + 6;

// ---- the sweep: mouse down on a square, across the row, and up ----

/** A run of squares in one row while the mouse is held down: `on` is what they become. */
export type Sweep = { row: string; on: boolean; from: number; to: number };

export function useSweep(done: (row: string, a: number, b: number, on: boolean) => void) {
  const [sweep, setSweep] = useState<Sweep | null>(null);
  const live = useRef<Sweep | null>(null);
  const mouse = useRef(false);
  const cb = useRef(done); cb.current = done;
  const begin = (row: string, i: number, on: boolean) => {
    const s = { row, on, from: i, to: i };
    live.current = s; setSweep(s);
    const end = (e: PointerEvent) => {
      window.removeEventListener("pointerup", end); window.removeEventListener("pointercancel", end);
      const was = live.current;
      live.current = null; setSweep(null);
      // The click that follows the mouse coming up is ours already.
      window.setTimeout(() => { mouse.current = false; }, 0);
      if (was && e.type !== "pointercancel") cb.current(was.row, Math.min(was.from, was.to), Math.max(was.from, was.to), was.on);
    };
    window.addEventListener("pointerup", end); window.addEventListener("pointercancel", end);
  };
  /** What a square needs to take part: `real` is whether it is filled now. */
  const square = (row: string, i: number, real: boolean) => ({
    onPointerDown: (e: React.PointerEvent) => { if (e.pointerType === "touch" || e.button !== 0) return; mouse.current = true; begin(row, i, !real); },
    onPointerEnter: () => { const s = live.current; if (s && s.to !== i) { const next = { ...s, to: i }; live.current = next; setSweep(next); } },
    // A tap, or the keyboard: one square.
    onClick: () => { if (!mouse.current) cb.current(row, i, i, !real); },
  });
  const within = (i: number) => !!sweep && i >= Math.min(sweep.from, sweep.to) && i <= Math.max(sweep.from, sweep.to);
  return { sweep, square, within };
}

/** The squares that were filled while the page was open: they pop in. `key` lists the filled ones, joined by "|". */
export function useFresh(key: string): ReadonlySet<string> {
  const [fresh, setFresh] = useState<ReadonlySet<string>>(NONE);
  const seen = useRef<Set<string> | null>(null);
  useLayoutEffect(() => {
    const now = new Set(key ? key.split("|") : []);
    const prev = seen.current;
    seen.current = now;
    if (!prev) return;
    setFresh(old => {
      const next = new Set([...old].filter(k => now.has(k)));
      for (const k of now) if (!prev.has(k)) next.add(k);
      return next.size === old.size && [...next].every(k => old.has(k)) ? old : next;
    });
  }, [key]);
  return fresh;
}

/** How often each row's count has changed: a new number slides in. `key` is "id=label|id=label". */
export function useTicks(key: string): Record<string, number> {
  const [ticks, setTicks] = useState<Record<string, number>>({});
  const counts = useRef<Map<string, string> | null>(null);
  useLayoutEffect(() => {
    const now = new Map(key.split("|").filter(Boolean).map(x => x.split("=") as [string, string]));
    const prev = counts.current;
    counts.current = now;
    if (!prev) return;
    const changed = [...now].filter(([k, v]) => prev.has(k) && prev.get(k) !== v).map(([k]) => k);
    if (changed.length) setTicks(t => { const next = { ...t }; for (const k of changed) next[k] = (next[k] ?? 0) + 1; return next; });
  }, [key]);
  return ticks;
}

/** Rows glide to their new place when their order changes. Returns what each row hands its element to. */
export function useGlide(order: string) {
  const els = useRef(new Map<string, HTMLDivElement>());
  const tops = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const gone = new Set(tops.current.keys());
    for (const [id, el] of els.current) {
      const top = el.offsetTop, was = tops.current.get(id);
      tops.current.set(id, top); gone.delete(id);
      if (!calm && was !== undefined && was !== top) el.animate([{ transform: `translateY(${was - top}px)` }, { transform: "none" }], { duration: 360, easing: "cubic-bezier(.2,.8,.2,1)" });
    }
    for (const id of gone) tops.current.delete(id);
  }, [order]);
  return (id: string) => (el: HTMLDivElement | null) => { if (el) els.current.set(id, el); else els.current.delete(id); };
}

export const Count = ({ tick, children }: { tick?: number; children: React.ReactNode }) => <span key={tick ?? 0} className={`inline-block ${tick ? "pg-tick" : ""}`}>{children}</span>;

// ---- the line of dates: a click on one opens that day's notes ----

export function GridHead({ plan, days, cols, corner, noted, openDay, onDay }: {
  plan: Plan; days: string[]; cols: string; corner?: React.ReactNode; noted: ReadonlySet<string>; openDay: string | null; onDay: (date: string) => void;
}) {
  return (
    <div className={LINE} style={{ gridTemplateColumns: cols }}>
      <div className="sticky left-0 z-10 flex flex-wrap content-end items-end gap-x-3 self-stretch bg-[#0f172a] pb-[7px] text-[12.5px] font-bold leading-[1.35]" style={{ gridColumn: 1, gridRow: 1 }}>{corner}</div>
      {days.map((d, i) => {
        const we = isWeekend(d);
        return (
          <button key={d} type="button" data-head={i} data-c={i} data-date={d} aria-expanded={openDay === d} onClick={() => onDay(d)} title={`Notes for ${weekday(d)} ${dayMonth(d)}`} style={at(i)}
            className={`flex flex-col items-center rounded-[3px] pb-[3px] pt-1 leading-none cursor-pointer ${openDay === d ? "bg-[#2a3f5f]" : we ? "bg-[#192b45]" : ""}`}>
            <span className="h-[11px] text-[9.5px] text-[#9aabc2]">{d === plan.start || d.endsWith("-01") ? dayMonth(d).split(" ")[1] : ""}</span>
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

const LABEL = "sticky left-0 z-10 flex items-center self-stretch bg-[#0f172a] pl-[28px] pr-2 text-left text-[13px] font-semibold";

// ---- the journeys, day by day: a picture of how we travel, and for how long ----

export function TravelLine({ days, cols, tall = false, travel, missing, onDay, onLeg }: {
  days: string[]; cols: string; tall?: boolean; travel: Record<string, TravelCell>; missing: Record<string, MissingLeg>;
  onDay: (date: string) => void; onLeg: (date: string, from: string, to: string) => void;
}) {
  const h = tall ? "h-[34px]" : "h-[22px]";
  return (
    <div data-travelrow data-row className={`${LINE} mt-[3px]`} style={{ gridTemplateColumns: cols }}>
      <div className={`${LABEL} ${h}`} style={{ color: "#b298fc", gridColumn: 1, gridRow: 1 }}>Travel</div>
      {days.map((d, i) => {
        const t = travel[d], m = missing[d];
        if (!t && m) return (
          <button key={d} type="button" data-c={i} data-leg={d} title={m.title} onClick={() => onLeg(d, m.from, m.to)} style={at(i)}
            className={`${SQ} ${h} border border-dashed border-[#F87171] text-[#F87171] hover:outline-white/60 cursor-pointer`}><Plus size={13} strokeWidth={3} /></button>
        );
        return (
          <button key={d} type="button" data-c={i} data-travel={t ? d : undefined} title={t?.title ?? `${weekday(d)} ${dayMonth(d)}`} onClick={() => onDay(d)}
            className={`${SQ} ${h} flex-col gap-[3px] hover:outline-white/60 cursor-pointer`} style={{ ...at(i), background: t ? "color-mix(in srgb, #A78BFA 26%, #0f172a)" : "rgba(255,255,255,0.025)", color: "#d6c8ff" }}>
            {t && <span className="flex items-center gap-[3px]">{t.modes.slice(0, 2).map((mode, n) => { const Icon = MODE_ICON[mode]; return <Icon key={n} size={tall ? 14 : 13} strokeWidth={2.25} />; })}</span>}
            {t && tall && t.text && <span className="text-[9.5px] font-bold leading-none text-white">{t.text}</span>}
          </button>
        );
      })}
    </div>
  );
}

// ---- where we sleep, as a thin strip: nights in the same city read as one piece ----

export type Night = { city: string; color: string } | null;

export function CityBand({ days, cols, nights, cell, onClick }: { days: string[]; cols: string; nights: Night[]; cell: number; onClick: () => void }) {
  const runs: { from: number; to: number; night: Night }[] = [];
  nights.forEach((n, i) => { const last = runs[runs.length - 1]; if (last && last.night?.city === n?.city && (last.night === null) === (n === null)) last.to = i; else runs.push({ from: i, to: i, night: n }); });
  return (
    <div data-cityband className={`${LINE} mt-[2px]`} style={{ gridTemplateColumns: cols }}>
      <button type="button" onClick={onClick} className={`${LABEL} h-[18px] text-[#9aabc2] transition-colors hover:text-white cursor-pointer`} style={{ gridColumn: 1, gridRow: 1 }}>Stays</button>
      {runs.map(r => {
        const span = r.to - r.from + 1, place: React.CSSProperties = { gridColumn: `${r.from + 2} / span ${span}`, gridRow: 1 };
        if (!r.night) return <div key={r.from} style={place} />;
        const fits = textWidth(r.night.city, 11) <= span * (cell + 2) - 2;
        return (
          <button key={r.from} type="button" data-city={r.night.city} title={`${r.night.city} · ${span} ${span === 1 ? "night" : "nights"} from ${weekday(days[r.from])} ${dayMonth(days[r.from])}`} onClick={onClick}
            className="flex h-[18px] items-center justify-center whitespace-nowrap rounded-[3px] text-[11px] font-bold leading-none cursor-pointer"
            style={{ ...place, background: `color-mix(in srgb, ${r.night.color} 24%, #0f172a)`, color: r.night.color }}>{fits ? r.night.city : ""}</button>
        );
      })}
    </div>
  );
}
