"use client";

import { useEffect, useRef, useState } from "react";
import { Bus, Camera, Car, Coffee, ExternalLink, Footprints, MapPin, Plane, Ship, StickyNote, TrainFront, TramFront } from "lucide-react";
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
// The cities we sleep in have calmer colours of their own, so a city is never taken for a park.
export const CITY_COLORS = ["#C7D7F0", "#F0C9A0", "#B5E3C9", "#E6BFE0", "#E3DC9A", "#A9D3E8", "#F2B8B0", "#CFC4F2"];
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

/** A text field that keeps what is being typed while the plan refreshes underneath, and saves when left. */
export function Field({ value, onCommit, placeholder, className = "", type = "text", multiline = false, label, autoFocus = false }: {
  value: string; onCommit: (v: string) => void; placeholder?: string; className?: string; type?: string; multiline?: boolean; label?: string; autoFocus?: boolean;
}) {
  const [local, setLocal] = useState(value);
  const focused = useRef(false);
  const area = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => { if (!focused.current) setLocal(value); }, [value]);
  useEffect(() => { const el = area.current; if (el) { el.style.height = "auto"; el.style.height = `${el.scrollHeight}px`; } }, [local]);
  const commit = () => { focused.current = false; if (local !== value) onCommit(local); };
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
  return <input type={type} {...shared} style={type === "time" || type === "date" ? { colorScheme: "dark" } : undefined}
    onChange={e => { setLocal(e.target.value); if ((type === "time" || type === "date") && e.target.value !== value) onCommit(e.target.value); }}
    onKeyDown={e => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />;
}

export const TextButton = ({ onClick, children, className = "" }: { onClick: () => void; children: React.ReactNode; className?: string }) => (
  <button type="button" onClick={onClick} className={`inline-flex items-center gap-1 text-sm font-semibold text-brand hover:text-brand-light transition-colors cursor-pointer ${className}`}>{children}</button>
);

export const Out = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()} className="inline-flex items-center gap-1 text-sm font-semibold text-brand hover:text-brand-light transition-colors">
    {children}<ExternalLink size={13} strokeWidth={2.5} />
  </a>
);

export const Labelled = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <label className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-3"><span className="text-sm text-slate-400">{label}</span><span className="min-w-0">{children}</span></label>
);

export function Crowd({ info, className = "" }: { info?: DayInfo; className?: string }) {
  if (info?.closed) return <span className={`font-bold ${className}`} style={{ color: "#F87171" }}>Closed</span>;
  if (info?.crowd === undefined) return null;
  return <span className={`font-bold tabular-nums ${className}`} style={{ color: crowdColor(info.crowd) }}>{info.crowdFrom === "lastyear" ? "~" : ""}{info.crowd}%</span>;
}
