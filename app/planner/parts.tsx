"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Bus, Camera, Car, Coffee, Footprints, MapPin, Plane, Ship, StickyNote, TrainFront, TramFront } from "lucide-react";
import { weekday, type PlanItem, type PlanOp, type PlanPark, type PlanStay, type TravelMode } from "@/app/lib/tripPlan";
import type { DayInfo } from "@/app/lib/parkCalendar";

// The small pieces every part of the planner is made of.

export type Dispatch = (op: PlanOp, quiet?: boolean) => void;
export type DayInfoOf = (park: PlanPark | undefined, date: string) => DayInfo | undefined;
export type Spot = { lat: number; lng: number };

export const HAIR = "border-white/[0.09]";
// What a day is, seen at a glance: a park day, a travel day, or a free day (sightseeing, rest).
export type Kind = "park" | "travel" | "free";
export const KIND_COLOR: Record<Kind, string> = { park: "#F8941E", travel: "#A78BFA", free: "#34D399" };
export const kindOf = (items: PlanItem[]): Kind | null => (items.some(i => i.kind === "park") ? "park" : items.some(i => i.kind === "travel") ? "travel" : items.length ? "free" : null);
// Every park has a colour of its own, the same wherever it shows: its days, its squares, its pin.
export const PARK_COLORS = ["#38BDF8", "#F8941E", "#F472B6", "#FDE047", "#A3E635", "#FF6B5E", "#2DD4BF", "#8B9CFF", "#E2E8F0", "#D4A373"];
// The cities we sleep in have the same colours, in this order, without the two pale ones (a city
// is drawn as a tint, and theirs is grey). The ones the trip's parks have not taken come first, so
// a city is not taken for a park.
export const CITY_COLORS = ["#F472B6", "#FDE047", "#A3E635", "#2DD4BF", "#8B9CFF", "#38BDF8", "#F8941E", "#FF6B5E"];
export const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
// Saturday and Sunday stand out: a park is another place on a weekend.
export const SAT = "#91ccff";
export const crowdColor = (n: number) => (n <= 25 ? "#4ADE80" : n <= 50 ? "#BEF264" : n <= 70 ? "#FDE047" : n <= 85 ? "#FB923C" : "#F87171");
export const MODE_ICON: Record<TravelMode, typeof Bus> = { train: TrainFront, flight: Plane, bus: Bus, metro: TramFront, car: Car, ferry: Ship, walk: Footprints };
/** The small picture in front of a note: what kind of day it says it is. */
export const noteIcon = (text?: string) => (/arriv|land/i.test(text ?? "") ? MapPin : /rest|relax/i.test(text ?? "") ? Coffee : /sight|chill|explor/i.test(text ?? "") ? Camera : StickyNote);
export const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
export const shortHours = (o?: string, c?: string) => (o && c ? `${o.replace(/^0/, "")}–${c.replace(/^0/, "")}` : "");
export const cityKey = (s: PlanStay) => (s.city || s.name).trim().toLowerCase();
export const placed = <T extends { lat?: number; lng?: number }>(x: T | null | undefined): x is T & Spot => !!x && typeof x.lat === "number" && typeof x.lng === "number";
export const isWeekend = (date: string) => ["Sat", "Sun"].includes(weekday(date));

export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: "no-store", ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
  if (!res.ok) throw new Error(`${res.status}`);
  return (await res.json()) as T;
}

export function useWide(query: string): boolean {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setWide(m.matches);
    on();
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, [query]);
  return wide;
}

/** The list of the trip's places (its cities, its parks, what its journeys name): the page holds it once, a journey's From and To offer it. */
export const PLACES = "planner-places";

/** A time of day as it is typed ("930", "9.30", "17", "17:05"), on the 24-hour clock: "09:30", "17:00". "" stays ""; null when it is no time. */
export const asTime = (typed: string): string | null => {
  const s = typed.trim();
  if (!s) return "";
  const m = /^(\d{1,2})[:.,\s]?(\d{2})$/.exec(s) ?? /^(\d{1,2})$/.exec(s);
  const h = Number(m?.[1]), min = Number(m?.[2] ?? 0);
  return m && h <= 23 && min <= 59 ? `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}` : null;
};

/** A date as it is typed, the day first ("17-05-2027", "17 5 27", "17.05.2027", "17052027"): "2027-05-17". "" stays ""; null when it is no date. */
export const asDate = (typed: string): string | null => {
  const s = typed.trim();
  if (!s) return "";
  const m = /^(\d{1,2})[\s.\-/]+(\d{1,2})[\s.\-/]+(\d{2}|\d{4})$/.exec(s) ?? /^(\d{2})(\d{2})(\d{2}|\d{4})$/.exec(s);
  if (!m) return null;
  const d = Number(m[1]), mo = Number(m[2]), y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d ? `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}` : null;
};
/** A date as a field shows it: day, month, year. */
export const dateSay = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso.slice(8)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}` : iso);
/**
 * A date typed with both digits of its day and its month and all of its year: it is whole as it
 * stands. (With one digit it may be half typed: "15-1-2027" on the way to "15-12-2027". That one
 * waits until the field is left.)
 */
const WHOLE_DATE = /^\d{2}[\s.\-/]+\d{2}[\s.\-/]+\d{4}$|^\d{8}$/;

/**
 * A text field that keeps what is being typed while the plan refreshes underneath, and saves when left.
 * `list`: the id of a list of suggestions; one that is picked from it is saved at once.
 * A time (`type="time"`) is typed on the 24-hour clock, whatever clock the browser keeps: "1730" or
 * "17:30", and it is set right when the field is left. What is no time is not kept.
 * A date (`type="date"`) is typed and shown day first, DD-MM-YYYY, whatever order the browser keeps;
 * its value is still "2027-05-17". What is no date is not kept.
 */
export function Field({ value, onCommit, placeholder, className = "", type = "text", multiline = false, label, autoFocus = false, list }: {
  value: string; onCommit: (v: string) => void; placeholder?: string; className?: string; type?: string; multiline?: boolean; label?: string; autoFocus?: boolean; list?: string;
}) {
  /** What stands in the field for a value: a date is shown day first. */
  const show = (v: string) => (type === "date" ? dateSay(v) : v);
  const [local, setLocal] = useState(show(value));
  const focused = useRef(false);
  const latest = useRef(value);
  latest.current = value;
  const area = useRef<HTMLTextAreaElement | null>(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (!focused.current) setLocal(show(value)); }, [value]);
  useEffect(() => { const el = area.current; if (el) { el.style.height = "auto"; el.style.height = `${el.scrollHeight}px`; } }, [local]);
  // What stands in the field itself is what is saved: a suggestion picked a moment ago is in it already.
  // The field then shows what holds: text that was not taken (a name left empty) gives way to it.
  const commit = (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    focused.current = false;
    const v = e.currentTarget.value;
    if (v === value) return;
    onCommit(v);
    window.setTimeout(() => { if (!focused.current) setLocal(show(latest.current)); }, 0);
  };
  const shared = {
    value: local,
    placeholder,
    autoFocus,
    "aria-label": label ?? placeholder,
    onFocus: () => { focused.current = true; },
    onBlur: commit,
    className: `w-full bg-transparent text-white placeholder:text-slate-400 outline-none border-b ${HAIR} focus:border-brand transition-colors py-1.5 ${className}`,
  };
  if (multiline) return <textarea ref={area} rows={1} {...shared} onChange={e => setLocal(e.target.value)} style={{ resize: "none", overflow: "hidden" }} />;
  if (type === "time") return <input type="text" inputMode="numeric" maxLength={5} {...shared} placeholder={placeholder ?? "--:--"} className={`${shared.className} tabular-nums`}
    onChange={e => setLocal(e.target.value)}
    onBlur={e => {
      focused.current = false;
      const t = asTime(e.currentTarget.value);
      setLocal(t ?? value);
      if (t !== null && t !== value) onCommit(t);
    }}
    onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }} />;
  if (type === "date") return <input type="text" inputMode="numeric" maxLength={10} {...shared} placeholder={placeholder ?? "DD-MM-YYYY"} className={`${shared.className} tabular-nums`}
    onChange={e => {
      const v = e.target.value;
      setLocal(v);
      // A date with all of its year is whole as it stands: it is saved at once.
      const iso = WHOLE_DATE.test(v.trim()) ? asDate(v) : null;
      if (iso && iso !== value) onCommit(iso);
    }}
    onBlur={e => {
      focused.current = false;
      const iso = asDate(e.currentTarget.value);
      if (iso && iso !== value) onCommit(iso);
      // The field then shows the date that holds: one that was not taken gives way to it.
      window.setTimeout(() => { if (!focused.current) setLocal(dateSay(latest.current)); }, 0);
    }}
    onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }} />;
  return <input type={type} list={list} {...shared} style={list ? { colorScheme: "dark" } : undefined}
    onChange={e => {
      const v = e.target.value;
      setLocal(v);
      // A place picked from the suggestions is whole as it stands.
      if (v !== value && !!list && (e.nativeEvent as InputEvent).inputType === "insertReplacementText") onCommit(v);
    }}
    onKeyDown={e => {
      if (e.key !== "Enter") return;
      const el = e.currentTarget;
      // With suggestions, Enter may be choosing one: the field is left a moment later, when it is in.
      if (list) window.setTimeout(() => el.blur(), 0); else el.blur();
    }} />;
}

/**
 * What is open closes at a click beside it, and that click does nothing else: the square behind
 * it is not painted, nothing else opens. `inside`: what may be clicked while it is open (the thing
 * itself, and what opens another of its kind). What is being typed is saved first.
 *
 * A mouse closes it as the button goes down, so nothing under it sees the press; a finger closes it
 * with its tap, so the page can still be scrolled with the thing open.
 */
export function useAway(on: boolean, inside: (t: Element) => boolean, close: () => void) {
  const fn = useRef({ inside, close });
  fn.current = { inside, close };
  useEffect(() => {
    if (!on) return;
    const beside = (t: EventTarget | null) => t instanceof Element && t !== document.documentElement && !fn.current.inside(t);
    const eat = (e: Event) => { e.stopPropagation(); e.preventDefault(); };
    const shut = () => { (document.activeElement as HTMLElement | null)?.blur?.(); fn.current.close(); };
    const down = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || e.button !== 0 || !beside(e.target)) return;
      eat(e);
      // The click that follows belongs to this press: it is not a click on what lies there.
      const drop = () => { window.removeEventListener("click", click, true); window.removeEventListener("pointerdown", drop, true); };
      const click = (c: Event) => { eat(c); drop(); };
      window.addEventListener("click", click, true);
      window.setTimeout(() => window.addEventListener("pointerdown", drop, true), 0);
      shut();
    };
    const click = (e: MouseEvent) => { if (beside(e.target)) { eat(e); shut(); } };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("click", click, true);
    return () => { document.removeEventListener("pointerdown", down, true); document.removeEventListener("click", click, true); };
  }, [on]);
}
/** While a card or a sheet is open these still take a click: the card itself, what opens another one, the top line, the pages, and a ticket shown over it all. */
const STAYS_OPEN = "[data-pop], [data-sheet], [data-opens], [data-mast], [data-view], [data-ticketview]";

/**
 * What a step back (or forward again) changed comes on screen and lights up once. So does what the
 * other one changed, where it is on the page already: `bring` false, their change never moves our page.
 */
export const flash = (sels: string[], bring = true) => window.setTimeout(() => {
  // A park that is visited more than once has a line for each visit, and a day stands in every one of them: the filled one is meant.
  const pick = (s: string) => { const all = [...document.querySelectorAll<HTMLElement>(s)]; return all.find(el => el.getAttribute("aria-pressed") === "true") ?? all[0]; };
  const els = [...new Set(sels.map(pick).filter((el): el is HTMLElement => !!el))];
  const r = els[0]?.getBoundingClientRect();
  if (bring && r && (r.top < 150 || r.bottom > window.innerHeight - 90 || r.left < 0 || r.right > window.innerWidth)) els[0].scrollIntoView({ block: "center", inline: "center", behavior: "smooth" });
  const lit = { outline: "2px solid #F8941E", outlineOffset: "2px" };
  for (const el of els) el.animate([lit, { ...lit, offset: 0.55 }, { outline: "2px solid rgba(248,148,30,0)", outlineOffset: "2px" }], { duration: 1400, easing: "ease-out" });
}, 110);

/**
 * What opens, opens where it was clicked: a card at the thing itself (`at`, looked for in the box
 * the card stands in, the nearest one that is `relative`), lying over the page. Nothing moves to
 * make room for it. `or`: where it stands when that thing is not there. `side`: "below", under the thing, on its middle or (`align`) from its left
 * edge; "beside", to the right of it from its foot down, or to the left where the right has no
 * room. The card stays inside its box, follows the thing when the page is laid out again, and
 * comes on screen when it opens.
 */
export function Pop({ sheet = false, ...card }: {
  at: string; or?: string; side?: "below" | "beside"; align?: "center" | "start"; width: number; name?: string; children: React.ReactNode;
  /** On a phone: it comes up from the foot of the screen instead, and the page stays where it is. */
  sheet?: boolean;
  /** The first field in it takes the cursor as it opens: what is typed lands there. */
  focus?: boolean;
  /** A click beside it. */
  onAway?: () => void;
}) {
  return sheet ? <Sheet name={card.name} onAway={card.onAway}>{card.children}</Sheet> : <Card {...card} />;
}

function Card({ at, or, side = "below", align = "center", width, name, focus = false, onAway, children }: {
  at: string; or?: string; side?: "below" | "beside"; align?: "center" | "start"; width: number; name?: string; focus?: boolean; onAway?: () => void; children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useAway(!!onAway, t => !!t.closest(STAYS_OPEN), () => onAway?.());
  const place = useRef(() => {});
  place.current = () => {
    const el = ref.current, host = el?.offsetParent as HTMLElement | null;
    const thing = host?.querySelector<HTMLElement>(at) ?? (or ? host?.querySelector<HTMLElement>(or) : null);
    if (!el || !host || !thing) return;
    const h = host.getBoundingClientRect(), r = thing.getBoundingClientRect(), w = el.offsetWidth;
    let left = side === "beside" ? (r.right + 6 + w <= h.right ? r.right + 6 : r.left - 6 - w) : align === "start" ? r.left : r.left + r.width / 2 - w / 2;
    left = Math.max(h.left, Math.min(left, h.right - w));
    const next = { left: Math.round(left - h.left), top: Math.round(r.bottom + 6 - h.top) };
    setPos(p => (p && p.left === next.left && p.top === next.top ? p : next));
  };
  // Where the thing stands is read again whenever the page is drawn, and once more when what moves has come to rest.
  useLayoutEffect(() => {
    place.current();
    const t = window.setTimeout(() => place.current(), 400);
    return () => window.clearTimeout(t);
  });
  useEffect(() => {
    const host = ref.current?.offsetParent;
    const run = () => place.current();
    const seen = host ? new ResizeObserver(run) : null;
    if (host) { seen?.observe(host); host.addEventListener("scroll", run, true); }
    window.addEventListener("resize", run);
    return () => { seen?.disconnect(); host?.removeEventListener("scroll", run, true); window.removeEventListener("resize", run); };
  }, []);
  useEffect(() => {
    const t = window.setTimeout(() => ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 90);
    return () => window.clearTimeout(t);
  }, [at]);
  // The cursor stands in its first field once it is in place (a thing that is not shown yet takes no cursor).
  const shown = !!pos;
  useEffect(() => {
    if (focus && shown) ref.current?.querySelector<HTMLElement>("textarea, input:not([type=file])")?.focus({ preventScroll: true });
  }, [focus, shown, at]);
  return (
    <div ref={ref} data-pop={name} className="absolute z-30 max-w-full overflow-hidden rounded-[6px] shadow-[0_18px_44px_rgba(0,0,0,0.6)]"
      style={{ width, left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? "visible" : "hidden", scrollMarginTop: 150, scrollMarginBottom: 16 }}>
      {children}
    </div>
  );
}

/**
 * On a phone: what is opened comes up from the foot of the screen, over the page, which stays
 * where it is. A tap beside it closes it. It stands on top of the keyboard when that is up.
 */
function Sheet({ name, onAway, children }: { name?: string; onAway?: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useAway(!!onAway, t => !!t.closest(STAYS_OPEN), () => onAway?.());
  useEffect(() => {
    const vv = window.visualViewport, el = ref.current;
    if (!vv || !el) return;
    const fit = () => {
      el.style.bottom = `${Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop))}px`;
      el.style.maxHeight = `${Math.round(vv.height * 0.86)}px`;
    };
    fit();
    vv.addEventListener("resize", fit); vv.addEventListener("scroll", fit);
    return () => { vv.removeEventListener("resize", fit); vv.removeEventListener("scroll", fit); };
  }, []);
  return createPortal(
    <div ref={ref} data-sheet={name} className="pl-up fixed inset-x-0 bottom-0 z-[70] mx-auto max-h-[86dvh] max-w-[560px] overflow-y-auto overscroll-contain rounded-t-[14px] bg-[#16253f] pb-[max(8px,env(safe-area-inset-bottom))] pt-1 shadow-[0_-14px_40px_rgba(0,0,0,0.6)]">
      {children}
    </div>,
    document.body,
  );
}

export const TextButton = ({ onClick, children, className = "" }: { onClick: () => void; children: React.ReactNode; className?: string }) => (
  <button type="button" onClick={onClick} className={`inline-flex items-center gap-1 text-sm font-semibold text-brand hover:text-brand-light transition-colors cursor-pointer ${className}`}>{children}</button>
);

export const Labelled = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <label className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-3"><span className="text-sm text-slate-400">{label}</span><span className="min-w-0">{children}</span></label>
);

export function Crowd({ info, className = "" }: { info?: DayInfo; className?: string }) {
  if (info?.closed) return <span className={`font-bold ${className}`} style={{ color: "#F87171" }}>{info.closedFrom === "lastyear" ? "~" : ""}Closed</span>;
  if (info?.crowd === undefined) return null;
  return <span className={`font-bold tabular-nums ${className}`} style={{ color: crowdColor(info.crowd) }}>{info.crowdFrom === "lastyear" ? "~" : ""}{info.crowd}%</span>;
}

