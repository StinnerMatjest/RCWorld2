"use client";

import { useEffect, useRef, useState } from "react";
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

