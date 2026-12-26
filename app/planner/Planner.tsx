"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { CalendarDays, ChevronDown, Columns2, ExternalLink, Map as MapIcon, NotebookText, Plus, Redo2, Undo2, X } from "lucide-react";
import {
  addDays, applyPlanOp, applyPlanOps, asHours, dayMonth, daysBetween, emptyPlan, invertPlanOp, isDate, kmBetween, minutesBetween, newId, planAsText, stayOn,
  tripDays, weekday, TRAVEL_MODES,
  type Plan, type PlanItem, type PlanOp, type PlanPark, type TravelMode,
} from "@/app/lib/tripPlan";
import { planTodos, type Todo } from "@/app/lib/tripTodos";
import { cityPeriods, goes, tripMoves } from "@/app/lib/tripStays";
import type { DayInfo } from "@/app/lib/parkCalendar";
import type { MapLeg, MapPoint } from "./PlanMap";
import Skyline from "./Skyline";
import ParkGrid, { type FreeWord, type GridHours, type GridRow } from "./ParkGrid";
import Route from "./Route";
import { LegEditor } from "./Travels";
import TodoView from "./TodoView";
import Tickets, { ticketsOf } from "./Tickets";
import {
  api, CITY_COLORS, cityKey, Crowd, Field, flash, HAIR, isWeekend, KIND_COLOR, kindOf, Labelled, MODE_ICON, noteIcon, PARK_COLORS, placed, PLACES, Pop, SAT, shortHours, TextButton, todayIso, useAway, useWide, WEEK,
  type DayInfoOf, type Dispatch, type Spot,
} from "./parts";

const PlanMap = dynamic(() => import("./PlanMap"), { ssr: false });

// The trip planner.
//
// The trip is made in steps, in this order. Parks: every park against every day, a click or a
// sweep to give a park its days (two parks a day at the most, a locked park stays put), the rest
// days between them; a filled square is held and carried to other days. Stays & travel: the trip
// as one line of its cities; under a city the hotel or the Airbnb, between two cities the journey,
// each to fill out. Then To do: what the trip still lacks, found by itself. A click on a date
// opens that day's notes.
//
// What is opened (a day's notes, a park, a hotel, a journey) opens as a card at the thing that
// was clicked, and nothing else moves; on a narrow screen it opens in the page under it.
//
// The Plan is what comes out of it: one line per day, the whole trip on one screen, as we used to
// write it in a notepad, each park day in the park's colour. Nothing is decided there; a day folds
// out for its notes and its journeys. Notes keeps the links. The map opens and closes. During the
// trip the plan starts with today and its tickets, and the page opens on it.
//
// The top is one line: the trip's name (a click on it lists the other trips), its dates, and
// Saved, Undo and Redo. It stays on screen while the page scrolls.

type Summary = { id: number; title: string; start: string; end: string };
/** A spot as the city lookup is asked for it: to about a kilometre. */
type Info = Record<string, Record<string, DayInfo>>;
/** What is open: a journey, a stay or a park. */
type Open = { kind: "item" | "stay" | "park"; id: string } | null;
/** `stays`: where we sleep and how we get around, on one line. */
type View = "plan" | "parks" | "stays" | "todo" | "notes";
/** The steps carry their number, the rest an icon. */
const VIEWS: { key: View; label: string; step?: number; icon?: typeof Plus }[] = [
  { key: "parks", label: "Parks", step: 1 }, { key: "stays", label: "Stays & travel", step: 2 }, { key: "todo", label: "To do", step: 3 },
  { key: "plan", label: "Plan", icon: Columns2 }, { key: "notes", label: "Notes", icon: NotebookText },
];
/** What a day without a park is turned into: a rest day, or (null) nothing in particular. */
type Theme = FreeWord | null;
type Drive = { keys: string[]; min: (number | null)[][]; km: (number | null)[][] };

const PRESET = /^(sightseeing( \/ chill)?|rest day)$/i;
/** What a day without a park says it is, if it says so. */
const freeWordOf = (items: PlanItem[]): FreeWord | null => {
  if (items.some(i => i.kind === "park")) return null;
  const word = (items.find(i => i.kind === "note")?.text ?? "").split("\n")[0].trim();
  return PRESET.test(word) ? (/^rest/i.test(word) ? "Rest day" : "Sightseeing") : null;
};
// What opens, eases in.
const MOTION = `
@media (prefers-reduced-motion: no-preference) {
  @keyframes pl-in { from { opacity: 0; transform: translateY(6px) } to { opacity: 1; transform: none } }
  @keyframes pl-line { from { transform: scaleX(.25); opacity: 0 } to { transform: none; opacity: 1 } }
  @keyframes pl-up { from { transform: translateY(100%) } to { transform: none } }
  .pl-in { animation: pl-in .22s ease-out }
  .pl-line { animation: pl-line .22s ease-out }
  .pl-up { animation: pl-up .24s cubic-bezier(.2,.9,.3,1) }
  @keyframes pl-view { from { opacity: 0; transform: translateY(18px) } to { opacity: 1; transform: none } }
  .pl-view { animation: pl-view .2s ease-out }
  [data-sheet] .pl-in { animation: none }
}
[data-sheet] [data-fold], [data-sheet] [data-parkpanel], [data-sheet] [data-stayedit], [data-sheet] [data-legedit], [data-sheet] [data-legpanel] { background: transparent !important }
/* what lies on a sheet has the page's own margin */
[data-sheet] [data-fold], [data-sheet] [data-stayedit], [data-sheet] [data-legedit], [data-sheet] [data-legpanel] > div:first-child { padding-left: 16px !important; padding-right: 16px !important }
/* on a phone the pages stand at the foot of the screen: the rest of the site ends above them */
@media (max-width: 639px) { body { padding-bottom: calc(56px + env(safe-area-inset-bottom)) } }`;

/** A journey, a park's day, a note: found by its id, with the day it stands on. */
const itemIn = (plan: Plan | null, id: string): { date: string; item: PlanItem } | null => {
  for (const [date, list] of Object.entries(plan?.days ?? {})) { const item = list.find(i => i.id === id); if (item) return { date, item }; }
  return null;
};
/**
 * Where a change shows: the page it is made on (`home`), the pages it is seen on, and the thing
 * itself on each of them. A step back uses it to show what it took back.
 */
const whereOf = (op: PlanOp, before: Plan | null, after: Plan | null): { home: View; seen: View[]; at: (v: View) => string } | null => {
  const day = (date: string, it: PlanItem | undefined) => {
    const park = it?.kind === "park" ? it.park : undefined, rest = it?.kind === "note" && PRESET.test((it.text ?? "").split("\n")[0].trim());
    const inParks = park && op.t !== "setItem" ? `[data-cell="${park}:${date}"]` : rest && op.t !== "setItem" ? `[data-free="${date}"]` : `[data-head][data-date="${date}"]`;
    if (it?.kind === "travel") return { home: "stays" as View, seen: ["stays", "plan"] as View[], at: (v: View) => (v === "plan" ? `[data-day="${date}"]` : `[data-leg="${it.id}"], [data-citydays] [data-travelday="${date}"]`) };
    return { home: "parks" as View, seen: ["parks", "plan"] as View[], at: (v: View) => (v === "plan" ? `[data-day="${date}"]` : inParks) };
  };
  switch (op.t) {
    case "addItem": return day(op.date, op.item);
    case "moveItem": return day(op.date, itemIn(after, op.id)?.item ?? itemIn(before, op.id)?.item);
    case "setItem": case "removeItem": { const hit = itemIn(before, op.id) ?? itemIn(after, op.id); return hit ? day(hit.date, hit.item) : null; }
    case "addPark": return { home: "parks", seen: ["parks"], at: () => `[data-gridrow="${op.park.id}"] [data-name]` };
    case "setPark": case "removePark": return { home: "parks", seen: ["parks"], at: () => `[data-gridrow="${op.id}"] [data-name]` };
    case "addTicket": case "removeTicket": return { home: "parks", seen: ["parks"], at: () => `[data-gridrow="${op.park}"] [data-name]` };
    case "addStay": return { home: "stays", seen: ["stays"], at: () => `[data-stay="${op.stay.id}"]` };
    case "setStay": case "removeStay": return { home: "stays", seen: ["stays"], at: () => `[data-stay="${op.id}"]` };
    case "addTodo": return { home: "todo", seen: ["todo"], at: () => `[data-own="${op.todo.id}"]` };
    case "setTodo": case "removeTodo": return { home: "todo", seen: ["todo"], at: () => `[data-own="${op.id}"]` };
    case "setDone": return { home: "todo", seen: ["todo"], at: () => `[data-todo="${op.key}"]` };
    case "addLink": case "setLink": case "removeLink": return { home: "notes", seen: ["notes"], at: () => "[data-notes]" };
    case "setMeta": return "notes" in op.patch ? { home: "notes", seen: ["notes"], at: () => "[data-notes]" } : null;
    default: return null;
  }
};
const spotKey = (s: Spot) => `${s.lat.toFixed(3)},${s.lng.toFixed(3)}`;
/** How many changes the server takes in one save (app/api/planner/[id]/route.ts). */
const MAX_OPS = 200;
/** Two copies that say the same (a value that is not there and one that is undefined are the same). */
const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  const x = a as Record<string, unknown>, y = b as Record<string, unknown>;
  if (Array.isArray(a) && a.length !== (b as unknown[]).length) return false;
  for (const k in x) if (!same(x[k], y[k])) return false;
  for (const k in y) if (!(k in x) && y[k] !== undefined) return false;
  return true;
};

/**
 * The changes that make a day a rest day, or stop it being one. The parks come off the day and the
 * word is written as its first line. A park that loses its day this way keeps it as a day without
 * a place (`spare`), so it cannot go missing unseen.
 */
function themeOps(plan: Plan, date: string, to: Theme): PlanOp[] {
  const items = plan.days[date] ?? [];
  const visits = items.filter(i => i.kind === "park");
  const note = items.find(i => i.kind === "note");
  const lines = (note?.text ?? "").split("\n");
  const ops: PlanOp[] = [];
  const spare: Record<string, number> = {};
  // What was written on the park's day stays on the day.
  const written = visits.map(v => (v.text ?? "").trim()).filter(Boolean);
  for (const v of visits) { ops.push({ t: "removeItem", id: v.id }); if (v.park) spare[v.park] = (spare[v.park] ?? 0) + 1; }
  const head = note && (PRESET.test(lines[0].trim()) || !lines[0].trim());
  if (to) {
    if (note && head) { const text = [to, ...lines.slice(1), ...written].join("\n"); if (text !== note.text) ops.push({ t: "setItem", id: note.id, patch: { text } }); }
    else ops.push({ t: "addItem", date, index: 0, item: { id: newId(), kind: "note", text: [to, ...written].join("\n") } });
  } else if (note && PRESET.test((note.text ?? "").trim()) && !written.length) ops.push({ t: "removeItem", id: note.id });
  else if (note && head && PRESET.test(lines[0].trim())) ops.push({ t: "setItem", id: note.id, patch: { text: [...lines.slice(1), ...written].join("\n") } });
  else if (written.length) {
    if (note) ops.push({ t: "setItem", id: note.id, patch: { text: [...(head ? lines.slice(1) : lines), ...written].join("\n") } });
    else ops.push({ t: "addItem", date, index: 0, item: { id: newId(), kind: "note", text: written.join("\n") } });
  }
  // A day is one thing: a second line that only says "Sightseeing" or "Rest day" goes.
  for (const extra of items.filter(i => i.kind === "note" && i !== note && PRESET.test((i.text ?? "").trim()))) ops.push({ t: "removeItem", id: extra.id });
  for (const [park, by] of Object.entries(spare)) {
    const was = plan.parks.find(p => p.id === park)?.spare ?? 0, now = Math.max(0, was + by);
    if (now !== was) ops.push({ t: "setPark", id: park, patch: { spare: now } });
  }
  return ops;
}

/**
 * The changes that put a park on a day. A day holds two parks at the most, and nothing is taken
 * off for a new one but the words "Rest day" (what was written under them stays). A day of the
 * park that was waiting for a place is used up.
 */
function parkOnOps(plan: Plan, date: string, parkId: string): PlanOp[] {
  const items = plan.days[date] ?? [];
  const visits = items.filter(i => i.kind === "park");
  const park = plan.parks.find(p => p.id === parkId);
  if (!park || visits.length >= 2 || visits.some(v => v.park === parkId)) return [];
  const ops: PlanOp[] = [{ t: "addItem", date, index: visits.length ? items.indexOf(visits[visits.length - 1]) + 1 : 0, item: { id: newId(), kind: "park", park: parkId } }, ...restOffOps(items)];
  if (park.spare) ops.push({ t: "setPark", id: parkId, patch: { spare: park.spare - 1 } });
  return ops;
}

/** The changes that take the words "Rest day" off a day a park comes to; what was written under them stays. */
function restOffOps(items: PlanItem[]): PlanOp[] {
  const ops: PlanOp[] = [];
  for (const n of items.filter(i => i.kind === "note")) {
    const lines = (n.text ?? "").split("\n");
    if (!/^rest day$/i.test(lines[0].trim())) continue;
    if (lines.slice(1).join("\n").trim()) ops.push({ t: "setItem", id: n.id, patch: { text: lines.slice(1).join("\n") } }); else ops.push({ t: "removeItem", id: n.id });
  }
  return ops;
}

/**
 * The changes that carry a park's day to another day. The visit itself moves, so what was written
 * on it comes along, and the park has as many days as before. As for a new park day: two parks a
 * day at the most, and the words "Rest day" go.
 */
function parkMoveOps(plan: Plan, item: PlanItem, date: string): PlanOp[] {
  const items = plan.days[date] ?? [];
  const visits = items.filter(i => i.kind === "park");
  if (visits.length >= 2 || visits.some(v => v.park === item.park)) return [];
  return [{ t: "moveItem", id: item.id, date, index: visits.length ? items.indexOf(visits[visits.length - 1]) + 1 : 0 }, ...restOffOps(items)];
}

// ---- the page ---------------------------------------------------------------------

export default function Planner() {
  const [plans, setPlans] = useState<Summary[] | null>(null);
  const [id, setId] = useState<number | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [info, setInfo] = useState<Info>({});
  const [open, setOpen] = useState<Open>(null);
  /** The city a park is in, by where the park is: looked up for the parts of the trip that have no bed yet. */
  const [hotDay, setHotDay] = useState<string | null>(null);
  const [focusPark, setFocusPark] = useState<string | null>(null);
  const [pinHover, setPinHover] = useState<string | null>(null);
  const [view, setView] = useState<View>("parks");
  /** The plan as a month grid instead of a list; the map open beside (or above) it. Remembered on this device. */
  const [calendarOn, setCalendarOn] = useState(false);
  const [mapOn, setMapOn] = useState(false);
  /** The day that is folded out. */
  const [openDay, setOpenDay] = useState<string | null>(null);
  /** The day whose opening hours are being typed. */
  const [timing, setTiming] = useState<string | null>(null);
  const [placing, setPlacing] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [steps, setSteps] = useState({ undo: 0, redo: 0 });
  const [saving, setSaving] = useState(false);
  const [trouble, setTrouble] = useState(false);
  const [copied, setCopied] = useState(false);
  const [starting, setStarting] = useState(false);
  /** The trip's two dates are a line of text until it is clicked. */
  const [dating, setDating] = useState(false);
  const [drive, setDrive] = useState<Drive | null>(null);
  /** Today; `?today=2027-03-18` shows the page as it will be on that day of the trip. */
  const [today, setToday] = useState(todayIso);
  const wide = useWide("(min-width: 1180px)");
  /** Room for a card beside what was clicked: a narrower screen opens things in the page instead. */
  const roomy = useWide("(min-width: 900px)");
  /** The trip's dates stand on the top line; on a phone on a line of their own under it. */
  const sm = useWide("(min-width: 640px)");
  /** The list of trips is open; the trip's name is being typed. */
  const [trips, setTrips] = useState(false);
  const [naming, setNaming] = useState(false);
  const tripsBox = useRef<HTMLDivElement | null>(null);
  /** The line of the grid a park was opened from: a park we come back to has more than one. */
  const [parkRow, setParkRow] = useState<{ id: string; part: number } | null>(null);
  useEffect(() => {
    try {
      // "travels" was a page of its own: it is on the page of the stays now.
      const v = window.localStorage.getItem("planner-view")?.replace("travels", "stays");
      if (VIEWS.some(x => x.key === v)) setView(v as View);
      setCalendarOn(window.localStorage.getItem("planner-calendar") === "1");
      setMapOn(window.localStorage.getItem("planner-mapopen") === "1");
    } catch { /* private mode */ }
    const asked = new URLSearchParams(window.location.search).get("today");
    if (isDate(asked)) setToday(asked);
  }, []);
  // A day that is folded out comes on screen whole, as far as it fits.
  useEffect(() => {
    if (!openDay) return;
    const t = window.setTimeout(() => {
      const el = document.querySelector(`[data-fold="${openDay}"]`)?.parentElement;
      // A day on a card or a sheet lies over the page: the page stays where it is.
      if (!el || el.closest("[data-pop], [data-sheet]")) return;
      const r = el.getBoundingClientRect();
      const by = Math.min(r.bottom - window.innerHeight + 16, r.top - 64);
      if (by > 0) window.scrollBy({ top: by, behavior: "smooth" });
    }, 60);
    return () => window.clearTimeout(t);
  }, [openDay, calendarOn]);
  // The list of trips closes at a click beside it, and that click does nothing else.
  useAway(trips, t => !!tripsBox.current?.contains(t), () => setTrips(false));
  const keep = (key: string, value: string) => { try { window.localStorage.setItem(key, value); } catch { /* private mode */ } };
  const pickView = (v: View) => { setView(v); setOpen(null); setOpenDay(null); keep("planner-view", v); };
  const showCalendar = (on: boolean) => { setCalendarOn(on); keep("planner-calendar", on ? "1" : "0"); };
  const showMap = (on: boolean) => { setMapOn(on); keep("planner-mapopen", on ? "1" : "0"); if (!on) setPlacing(null); };

  const rev = useRef(0);
  /** This page, among the ones that have the trip open: what it saves is not news to itself. */
  const me = useRef("");
  if (!me.current) me.current = newId();
  /** The stream of the others' changes is open. */
  const live = useRef(false);
  /** A change of theirs came while ours were on their way out: look when ours are saved. */
  const behind = useRef(false);
  /** Shows what the other one changed (set further down, where the pages are known). */
  const theirs = useRef((ops: PlanOp[], before: Plan | null, after: Plan | null) => { void ops; void before; void after; });
  const queue = useRef<PlanOp[]>([]);
  const sending = useRef(false);
  const idRef = useRef<number | null>(null);
  idRef.current = id;
  const planRef = useRef<Plan | null>(null);
  planRef.current = plan;
  const undone = useRef<PlanOp[][]>([]);
  const history = useRef<PlanOp[][]>([]);
  const looked = useRef(new Set<string>());
  /** How many lookups of places are on their way. */
  const lookups = useRef(0);

  /**
   * The changes still waiting to go out, sent as the trip is left (another trip opens, the page
   * closes): what was typed a moment ago is not lost. The server takes 200 at a time.
   */
  const sendLast = useCallback(() => {
    const planId = idRef.current, ops = queue.current;
    queue.current = [];
    if (!planId) return;
    for (let n = 0; n < ops.length; n += MAX_OPS) {
      fetch(`/api/planner/${planId}`, { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ops: ops.slice(n, n + MAX_OPS), from: me.current }) }).catch(() => undefined);
    }
  }, []);

  // ---- loading ----
  const load = useCallback(async (next: number) => {
    sendLast();
    setId(next); setPlan(null); setOpen(null); setOpenDay(null); setFocusPark(null); setPlacing(null); setStarting(false); setSaving(false); setTrouble(false);
    history.current = []; undone.current = []; setSteps({ undo: 0, redo: 0 });
    window.history.replaceState(null, "", `${window.location.pathname}?trip=${next}`);
    try {
      const data = await api<{ rev: number; plan: Plan }>(`/api/planner/${next}`);
      if (idRef.current !== next) return;
      rev.current = data.rev; setPlan(data.plan); setTrouble(false);
    } catch { setTrouble(true); }
  }, [sendLast]);

  useEffect(() => {
    (async () => {
      try {
        const { plans: list } = await api<{ plans: Summary[] }>("/api/planner");
        setPlans(list);
        const asked = Number(new URLSearchParams(window.location.search).get("trip"));
        const now = todayIso();
        const pick = list.find(p => p.id === asked) ?? list.find(p => p.end >= now) ?? list[list.length - 1];
        if (pick) load(pick.id); else setStarting(true);
      } catch { setTrouble(true); setPlans([]); }
    })();
  }, [load]);

  // On a day of the trip the page opens on the plan, where today and its tickets stand first:
  // at the gate nothing has to be looked for. Once for each trip that is opened.
  const opened = useRef<number | null>(null);
  useEffect(() => {
    if (!plan || !id || opened.current === id) return;
    opened.current = id;
    if (today >= plan.start && today <= plan.end) setView("plan");
  }, [plan, id, today]);

  /** The trip as it is saved now, when that is newer than what the page has. Not while changes of ours are on their way: what they bring back is newer still. */
  const catchUp = useCallback(async (planId: number) => {
    if (sending.current || queue.current.length) { behind.current = true; return; }
    try {
      const data = await api<{ rev: number; plan: Plan }>(`/api/planner/${planId}`);
      // A save of our own that went out meanwhile brings a newer copy back by itself.
      if (idRef.current !== planId || sending.current || data.rev <= rev.current) return;
      rev.current = data.rev; setPlan(applyPlanOps(data.plan, queue.current));
    } catch { /* the next look */ }
  }, []);

  // ---- saving: changes go out in order, a few at a time ----
  const flush = useCallback(async () => {
    const planId = idRef.current;
    if (sending.current || !queue.current.length || !planId) return;
    sending.current = true;
    // The server takes 200 changes at a time: the rest goes out in the next round.
    const ops = queue.current.slice(0, MAX_OPS);
    queue.current = queue.current.slice(MAX_OPS);
    let again = 0;
    try {
      const data = await api<{ rev: number; plan: Plan }>(`/api/planner/${planId}`, { method: "POST", body: JSON.stringify({ ops, from: me.current }) });
      // The copy that comes back mostly says what the page shows already: then the page keeps its own, and nothing is drawn again.
      if (idRef.current === planId) { rev.current = data.rev; const next = applyPlanOps(data.plan, queue.current); setPlan(p => (p && same(p, next) ? p : next)); setTrouble(false); }
    } catch {
      // Not saved: put the changes back in front and try again shortly (sending one twice does no harm).
      if (idRef.current === planId) { queue.current = [...ops, ...queue.current]; setTrouble(true); again = 3000; }
    }
    sending.current = false;
    if (queue.current.length) window.setTimeout(() => flushRef.current(), again);
    else { setSaving(false); if (behind.current) { behind.current = false; void catchUp(planId); } }
  }, [catchUp]);
  const flushRef = useRef(flush);
  flushRef.current = flush;

  const send = useCallback((op: PlanOp) => {
    const cur = planRef.current;
    if (cur) planRef.current = applyPlanOp(cur, op);
    setPlan(p => (p ? applyPlanOp(p, op) : p));
    queue.current.push(op);
    setSaving(true);
    window.setTimeout(() => flushRef.current(), 150);
  }, []);

  // `quiet`: a change the page makes by itself (a place found for the map) is not a step to undo.
  const dispatch = useCallback<Dispatch>((op, quiet = false) => {
    const cur = planRef.current;
    if (cur && !quiet) {
      const back = invertPlanOp(cur, op);
      if (back.length) {
        history.current.push(back); if (history.current.length > 100) history.current.shift();
        undone.current = [];
        setSteps({ undo: history.current.length, redo: 0 });
      }
    }
    send(op);
  }, [send]);

  /**
   * A step back (or forward again) shows what it changed: the page it is seen on comes up, when it
   * is not the one that is open, and the thing lights up once.
   */
  const viewRef = useRef(view);
  viewRef.current = view;
  const shownStep = useRef((ops: PlanOp[], before: Plan | null, after: Plan | null) => { void ops; void before; void after; });
  shownStep.current = (ops, before, after) => {
    const spots = ops.map(op => whereOf(op, before, after)).filter((w): w is NonNullable<typeof w> => !!w);
    if (!spots.length) return;
    const v = spots[0].seen.includes(viewRef.current) ? viewRef.current : spots[0].home;
    if (v !== viewRef.current) pickView(v);
    flash(spots.filter(w => w.seen.includes(v)).map(w => w.at(v)).slice(0, 24));
  };
  /** What the other one changed lights up once, where it is on the page we are on. Our page stays where it is. */
  theirs.current = (ops, before, after) => {
    const v = viewRef.current;
    const sels = ops.map(op => whereOf(op, before, after)).filter((w): w is NonNullable<typeof w> => !!w && w.seen.includes(v)).map(w => w.at(v));
    if (sels.length) flash(sels.slice(0, 24), false);
  };
  /** Takes the last step from one pile, does it, and puts what undoes *that* on the other pile. */
  const step = useCallback((from: PlanOp[][], to: PlanOp[][]) => {
    const ops = from.pop();
    if (ops) {
      const back: PlanOp[] = [], before = planRef.current;
      for (const op of ops) { if (planRef.current) back.unshift(...invertPlanOp(planRef.current, op)); send(op); }
      if (back.length) to.push(back);
      shownStep.current(ops, before, planRef.current);
    }
    setSteps({ undo: history.current.length, redo: undone.current.length });
  }, [send]);
  /** Several changes that are one step: one Undo takes all of them back. */
  const dispatchAll = useCallback((ops: PlanOp[]) => {
    const back: PlanOp[] = [];
    for (const op of ops) { if (planRef.current) back.unshift(...invertPlanOp(planRef.current, op)); send(op); }
    if (!back.length) return;
    history.current.push(back); if (history.current.length > 100) history.current.shift();
    undone.current = [];
    setSteps({ undo: history.current.length, redo: 0 });
  }, [send]);

  const undo = useCallback(() => step(history.current, undone.current), [step]);
  const redo = useCallback(() => step(undone.current, history.current), [step]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
      // Esc always gets out: what is being typed is saved as the field is left, and what is open closes. (A list that is open closes itself.)
      if (e.key === "Escape") {
        if (el?.tagName === "SELECT") return;
        if (typing) el?.blur();
        setOpen(null); setOpenDay(null); setPlacing(null); setTrips(false); setDating(false);
        return;
      }
      if (!(e.ctrlKey || e.metaKey) || typing) return;
      const k = e.key.toLowerCase();
      if (k === "z" && !e.shiftKey) { e.preventDefault(); undo(); }
      else if (k === "y" || (k === "z" && e.shiftKey)) { e.preventDefault(); redo(); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [undo, redo]);

  // Leaving the page with a change still on its way: send it as the page goes.
  useEffect(() => {
    window.addEventListener("pagehide", sendLast);
    return () => window.removeEventListener("pagehide", sendLast);
  }, [sendLast]);

  // ---- the others who have the trip open: their changes come as they are saved ----
  useEffect(() => {
    if (!id || typeof EventSource === "undefined") return;
    const es = new EventSource(`/api/planner/${id}/live`);
    es.onopen = () => { live.current = true; };
    // It opens again by itself, and then says how far the trip has come.
    es.onerror = () => { live.current = false; };
    es.addEventListener("rev", e => {
      try { const r = (JSON.parse((e as MessageEvent).data) as { rev: number }).rev; if (planRef.current && idRef.current === id && r > rev.current) void catchUp(id); } catch { /* not for us */ }
    });
    es.addEventListener("change", e => {
      let note: { rev: number; plan: Plan; ops: PlanOp[]; from: string };
      try { note = JSON.parse((e as MessageEvent).data); } catch { return; }
      if (idRef.current !== id || !planRef.current || note.from === me.current || !(note.rev > rev.current)) return;
      // Ours are on their way: the copy they bring back has theirs in it, or we look once ours are saved.
      if (sending.current || queue.current.length) { behind.current = true; return; }
      const before = planRef.current;
      rev.current = note.rev; setPlan(note.plan);
      theirs.current(Array.isArray(note.ops) ? note.ops : [], before, note.plan);
    });
    // Back on the page (the phone was in the pocket): what happened meanwhile, at once.
    const back = () => { if (!document.hidden) void catchUp(id); };
    document.addEventListener("visibilitychange", back);
    return () => { live.current = false; es.close(); document.removeEventListener("visibilitychange", back); };
  }, [id, catchUp]);

  // ---- and a look by ourselves: often while that stream is not open, seldom while it is ----
  useEffect(() => {
    if (!id) return;
    let round = 0;
    const t = window.setInterval(async () => {
      round++;
      if (document.hidden || sending.current || queue.current.length || (live.current && round % 5)) return;
      try {
        const r = await api<{ rev: number }>(`/api/planner/${id}?rev=1`);
        if (r.rev === rev.current || idRef.current !== id || queue.current.length) return;
        await catchUp(id);
      } catch { /* next round */ }
    }, 4000);
    return () => window.clearInterval(t);
  }, [id, catchUp]);

  // ---- opening hours and crowd level, per park, for the whole trip ----
  const feedsKey = plan ? [plan.start, plan.end, ...[...new Set(plan.parks.map(p => p.feed).filter(Boolean))].sort()].join(" ") : "";
  useEffect(() => {
    if (!feedsKey) return;
    const [start, end, ...feeds] = feedsKey.split(" ");
    let dead = false;
    for (const feed of feeds) {
      const key = `${feed}@${start}@${end}`;
      api<{ days: Record<string, DayInfo> }>(`/api/planner/days?feed=${encodeURIComponent(feed)}&from=${start}&to=${end}`)
        .then(d => { if (!dead) setInfo(cur => ({ ...cur, [key]: d.days })); })
        .catch(() => undefined);
    }
    return () => { dead = true; };
  }, [feedsKey]);
  const dayInfo = useCallback<DayInfoOf>((park, date) => (park?.feed && plan ? info[`${park.feed}@${plan.start}@${plan.end}`]?.[date] : undefined), [info, plan]);

  // ---- the map: every park and every city we sleep in is looked up once, and kept in the plan ----
  const placesKey = plan && id ? `${id}|${plan.parks.map(p => `${p.id}:${p.name}:${p.feed}:${placed(p) ? 1 : 0}`).join(",")}|${plan.stays.map(s => `${s.id}:${cityKey(s)}:${placed(s) ? 1 : 0}`).join(",")}` : "";
  useEffect(() => {
    const start = planRef.current, tripId = idRef.current;
    if (!placesKey || !start || !tripId) return;
    const centre = (): string => {
      const now = planRef.current;
      const pts = now ? [...now.parks, ...now.stays].filter(placed) : [];
      return pts.length ? `&near=${(pts.reduce((a, b) => a + b.lat, 0) / pts.length).toFixed(2)},${(pts.reduce((a, b) => a + b.lng, 0) / pts.length).toFixed(2)}` : "";
    };
    // A stay in a city another stay has on the map already (we come back to it, a second hotel) stands where that one does.
    const sited = new Map<string, Spot>();
    for (const s of start.stays.filter(placed)) if (!sited.has(cityKey(s))) sited.set(cityKey(s), { lat: s.lat, lng: s.lng });
    const lost = start.stays.filter(s => !placed(s) && s.city.trim());
    for (const s of lost) { const at = sited.get(cityKey(s)); if (at) dispatch({ t: "setStay", id: s.id, patch: at }, true); }
    const cities = [...new Set(lost.map(cityKey))].filter(c => !sited.has(c) && !looked.current.has(`${tripId}:c:${c}`));
    const parks = start.parks.filter(p => !placed(p) && !looked.current.has(`${tripId}:p:${p.id}:${p.name}:${p.feed}`));
    if (!cities.length && !parks.length) return;
    cities.forEach(c => looked.current.add(`${tripId}:c:${c}`));
    parks.forEach(p => looked.current.add(`${tripId}:p:${p.id}:${p.name}:${p.feed}`));
    lookups.current++;
    setLocating(true);
    (async () => {
      try {
        // Cities first: they tell the park search which part of the world this is.
        await Promise.all(cities.map(async c => {
          const hit = await api<Partial<Spot>>(`/api/planner/geo?kind=city&q=${encodeURIComponent(c)}`).catch(() => ({} as Partial<Spot>));
          if (typeof hit.lat !== "number" || typeof hit.lng !== "number") return;
          // Found: a stay that is given this city later (and no other has it any more) is looked up again. One that was not found is not asked for twice.
          looked.current.delete(`${tripId}:c:${c}`);
          if (idRef.current !== tripId) return;
          for (const s of planRef.current?.stays ?? []) if (cityKey(s) === c && !placed(s)) dispatch({ t: "setStay", id: s.id, patch: { lat: hit.lat, lng: hit.lng } }, true);
        }));
        await Promise.all(parks.map(async p => {
          const hit = await api<Partial<Spot>>(`/api/planner/geo?kind=park&q=${encodeURIComponent(p.name)}&feed=${encodeURIComponent(p.feed)}${centre()}`).catch(() => ({} as Partial<Spot>));
          if (idRef.current !== tripId || typeof hit.lat !== "number" || typeof hit.lng !== "number") return;
          dispatch({ t: "setPark", id: p.id, patch: { lat: hit.lat, lng: hit.lng } }, true);
        }));
      } finally {
        // Every lookup that began has ended (also one for a trip we have left since): only then is nothing being looked for.
        if (--lookups.current === 0) setLocating(false);
      }
    })();
  }, [placesKey, dispatch]);

  // ---- derived ----
  const days = useMemo(() => (plan ? tripDays(plan) : []), [plan]);
  const where = useMemo(() => {
    const out: Record<string, { date: string; index: number }> = {};
    for (const [date, items] of Object.entries(plan?.days ?? {})) items.forEach((i, index) => { out[i.id] = { date, index }; });
    return out;
  }, [plan?.days]);
  /** The days each park is on. */
  const parkDays = useMemo(() => {
    const out: Record<string, string[]> = {};
    for (const date of Object.keys(plan?.days ?? {}).sort()) for (const i of plan!.days[date]) if (i.kind === "park" && i.park) (out[i.park] ??= []).push(date);
    return out;
  }, [plan]);
  /** The days without a park that say what they are: sightseeing, rest. */
  const freeDays = useMemo(() => {
    const out: Record<FreeWord, string[]> = { Sightseeing: [], "Rest day": [] };
    for (const [date, items] of Object.entries(plan?.days ?? {})) { const word = freeWordOf(items); if (word) out[word].push(date); }
    return out;
  }, [plan]);
  /** The days that have something written on them: they carry a dot in the grids. */
  const noted = useMemo(() => new Set(Object.entries(plan?.days ?? {}).filter(([, items]) => items.some(i => (i.kind === "note" && !!(i.text ?? "").trim() && !PRESET.test((i.text ?? "").trim())) || (i.kind === "park" && !!(i.text ?? "").trim()))).map(([date]) => date)), [plan]);
  /** The trip as a row of cities: where we are each night, as the stays say. Nights without a stay have no city: nothing is guessed. */
  const periods = useMemo(() => (plan ? cityPeriods(plan) : []), [plan]);
  /** The days we have to move from one place to another. */
  const moves = useMemo(() => (plan ? tripMoves(plan, periods) : []), [plan, periods]);
  /** The days we go from one city to the next, or fly, and how: the line of dates in the grid shows them. */
  const travelDays = useMemo(() => {
    const out: Record<string, TravelMode> = {};
    if (!plan) return out;
    const legs = (d: string) => (plan.days[d] ?? []).filter(i => i.kind === "travel");
    for (const m of moves) {
      if (m.kind === "trip" || !m.done) continue;
      // The journey of the day that is not the way to one of its parks.
      const parks = moves.filter(x => x.kind === "trip" && x.date === m.date).map(x => x.to);
      const leg = legs(m.date).find(i => !(i.to?.trim() && parks.some(name => goes(i.to, name)))) ?? legs(m.date)[0];
      if (leg) out[m.date] = leg.mode ?? "train";
    }
    for (const d of Object.keys(plan.days)) if (legs(d).some(i => i.mode === "flight")) out[d] = "flight";
    return out;
  }, [plan, moves]);
  /**
   * The places a journey can go between, offered in its From and To: the cities of the trip in the
   * order we come to them, what other journeys name (home, a town we only pass), then the parks.
   * A place that is picked is spelled as the trip spells it, so the journey is known for what it is.
   */
  const places = useMemo(() => {
    const out: string[] = [], seen = new Set<string>();
    const add = (name?: string) => { const n = (name ?? "").trim(), k = n.toLowerCase(); if (n && !seen.has(k)) { seen.add(k); out.push(n); } };
    for (const p of periods) add(p.city);
    for (const s of plan?.stays ?? []) add(s.city);
    for (const date of Object.keys(plan?.days ?? {}).sort()) for (const i of plan!.days[date]) if (i.kind === "travel") { add(i.from); add(i.to); }
    for (const p of plan?.parks ?? []) add(p.name);
    return out;
  }, [plan, periods]);
  /** A city's colour: every stay in it has it. The colours the parks have not taken come first. */
  const parkCount = plan?.parks.length ?? 0;
  const cityHue = useMemo(() => {
    const keys = [...new Set([...periods.filter(p => !p.empty).map(p => p.cityKey), ...(plan?.stays ?? []).map(s => cityKey(s) || `stay:${s.id}`)])];
    const taken = new Set(PARK_COLORS.slice(0, parkCount));
    const colors = [...CITY_COLORS.filter(c => !taken.has(c)), ...CITY_COLORS.filter(c => taken.has(c))];
    return (key: string) => colors[Math.max(0, keys.indexOf(key)) % colors.length];
  }, [periods, plan?.stays, parkCount]);
  /** Each park's number in the trip: 1 is the first park we visit. The pins on the map carry it too. */
  const parkNo = useMemo(() => {
    const out: Record<string, number> = {};
    let n = 0;
    for (const date of Object.keys(plan?.days ?? {}).sort()) for (const i of plan!.days[date]) if (i.kind === "park" && i.park && !out[i.park]) out[i.park] = ++n;
    return out;
  }, [plan]);
  /** A park's colour: its own, and it keeps it when its days move. */
  const parkIds = (plan?.parks ?? []).map(p => p.id).join(",");
  const parkColor = useMemo(() => {
    const ids = parkIds.split(",");
    return (park: string | undefined) => { const i = park ? ids.indexOf(park) : -1; return i < 0 ? "#F8941E" : PARK_COLORS[i % PARK_COLORS.length]; };
  }, [parkIds]);
  const stray = useMemo(() => (plan ? Object.keys(plan.days).filter(d => d < plan.start || d > plan.end).sort() : []), [plan]);

  // A dot per park, a ring per city, and each day's way: from where we woke up, by the parks, to where we sleep.
  const points = useMemo<MapPoint[]>(() => {
    if (!plan) return [];
    const out: MapPoint[] = [];
    const seen = new Set<string>();
    for (const s of plan.stays) {
      if (!placed(s) || seen.has(cityKey(s))) continue;
      seen.add(cityKey(s));
      out.push({ key: `c:${cityKey(s)}`, kind: "city", id: s.id, name: s.city || s.name, lat: s.lat, lng: s.lng, color: "#FFFFFF" });
    }
    for (const p of plan.parks) if (placed(p)) out.push({ key: `p:${p.id}`, kind: "park", id: p.id, name: p.name, lat: p.lat, lng: p.lng, color: parkColor(p.id), no: parkNo[p.id] });
    return out;
  }, [plan, parkNo, parkColor]);
  /** From city to city, in the order we sleep in them. */
  const route = useMemo<[number, number][]>(() => {
    if (!plan) return [];
    const out: [number, number][] = [];
    let last = "";
    for (const s of [...plan.stays].sort((a, b) => a.from.localeCompare(b.from))) {
      if (!placed(s) || cityKey(s) === last) continue;
      last = cityKey(s);
      out.push([s.lat, s.lng]);
    }
    return out;
  }, [plan]);
  const dayStops = useCallback((date: string): Spot[] => {
    if (!plan) return [];
    return [stayOn(plan, addDays(date, -1)), ...(plan.days[date] ?? []).map(i => (i.kind === "park" ? plan.parks.find(p => p.id === i.park) : null)), stayOn(plan, date)].filter(placed);
  }, [plan]);
  const legs = useMemo<MapLeg[]>(() => {
    const out: MapLeg[] = [];
    for (const date of days) {
      const line = dayStops(date).map(x => [x.lat, x.lng] as [number, number]).filter((pt, i, all) => !i || pt[0] !== all[i - 1][0] || pt[1] !== all[i - 1][1]);
      if (line.length > 1) out.push({ date, line });
    }
    return out;
  }, [days, dayStops]);

  const openItem = open?.kind === "item" ? where[open.id] : undefined;
  const litDay = openItem?.date ?? hotDay ?? openDay;
  const litPark = focusPark ?? (open?.kind === "park" ? open.id : null);
  const hot = useMemo<string[]>(() => {
    if (!plan) return [];
    if (pinHover) return [pinHover];
    if (litPark) return [`p:${litPark}`];
    if (open?.kind === "stay") { const s = plan.stays.find(x => x.id === open.id); return s ? [`c:${cityKey(s)}`] : []; }
    if (!litDay) return [];
    const keys = (plan.days[litDay] ?? []).filter(i => i.kind === "park").map(i => `p:${i.park}`);
    for (const s of [stayOn(plan, addDays(litDay, -1)), stayOn(plan, litDay)]) if (s) keys.push(`c:${cityKey(s)}`);
    return [...new Set(keys)];
  }, [plan, pinHover, litPark, litDay, open]);
  // Only the pin of the place that is open can be dragged; no pin moves by accident.
  const movable = useMemo<string[]>(() => {
    if (open?.kind === "park") return [`p:${open.id}`];
    const s = open?.kind === "stay" ? plan?.stays.find(x => x.id === open.id) : undefined;
    return s ? [`c:${cityKey(s)}`] : [];
  }, [plan, open]);

  // What the map shows: the places the trip really goes to (a park that is only on the list,
  // far away, must not shrink the trip to a dot). The day that is open is drawn in on top.
  const { frame, frameKey } = useMemo(() => {
    if (!plan) return { frame: [] as [number, number][], frameKey: "" };
    const going = points.filter(p => p.kind === "city" || parkDays[p.id]?.length);
    const use = going.length ? going : points;
    return { frame: use.map(p => [p.lat, p.lng] as [number, number]), frameKey: `${id}:trip:${use.map(p => p.key).sort().join(",")}` };
  }, [plan, id, points, parkDays]);

  // ---- actions ----
  /** A park that was searched for and picked comes on the trip: under its real name, with its feed or its place when the search gave one. */
  const addPark = (hit: ParkHit) => {
    const park: PlanPark = { id: newId(), name: hit.name.trim(), feed: hit.feed ?? "", ...(typeof hit.lat === "number" && typeof hit.lng === "number" ? { lat: hit.lat, lng: hit.lng } : null) };
    dispatch({ t: "addPark", park });
    // One that was not picked from the feeds may still be in them, spelled another way.
    if (!park.feed) api<{ guess: string | null }>(`/api/live-parks?name=${encodeURIComponent(park.name)}`)
      .then(r => { if (r.guess) dispatch({ t: "setPark", id: park.id, patch: { feed: r.guess } }, true); })
      .catch(() => undefined);
  };
  /** The middle of the trip, for a search to start from: "&near=lat,lng", or "" when nothing is placed yet. */
  const tripCentre = () => {
    const pts = plan ? [...plan.parks, ...plan.stays].filter(placed) : [];
    return pts.length ? `&near=${(pts.reduce((a, b) => a + b.lat, 0) / pts.length).toFixed(2)},${(pts.reduce((a, b) => a + b.lng, 0) / pts.length).toFixed(2)}` : "";
  };
  const movePin = (pt: MapPoint, lat: number, lng: number) => {
    if (!plan) return;
    if (pt.kind === "park") dispatch({ t: "setPark", id: pt.id, patch: { lat, lng } });
    else for (const s of plan.stays) if (`c:${cityKey(s)}` === pt.key) dispatch({ t: "setStay", id: s.id, patch: { lat, lng } });
  };
  /** Shows a day in the plan: folds it out and brings it on screen. */
  const goDay = (date: string) => {
    pickView("plan");
    setOpenDay(date); setTiming(null);
    window.setTimeout(() => document.querySelector(`[data-day="${date}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 80);
  };
  const pickPin = (pt: MapPoint) => {
    if (!plan) return;
    // A click on a pin shows the place in the plan: its first day folds out.
    if (pt.kind === "city") { const s = plan.stays.find(x => x.id === pt.id); if (s) goDay(s.from); return; }
    const date = parkDays[pt.id]?.[0];
    if (date) { goDay(date); return; }
    pickView("parks");
    setOpen({ kind: "park", id: pt.id });
  };
  const create = async (draft: Plan) => {
    const made = await api<{ id: number }>("/api/planner", { method: "POST", body: JSON.stringify({ plan: draft }) });
    setPlans(cur => [...(cur ?? []), { id: made.id, title: draft.title, start: draft.start, end: draft.end }].sort((a, b) => a.start.localeCompare(b.start)));
    await load(made.id);
  };
  const remove = async () => {
    if (!id || !plan || !window.confirm(`Delete ${plan.title}? This cannot be undone.`)) return;
    await api(`/api/planner/${id}`, { method: "DELETE" });
    // Nothing is sent to a trip that is gone.
    queue.current = [];
    const left = (plans ?? []).filter(p => p.id !== id);
    setPlans(left); setPlan(null); setId(null);
    if (left.length) load(left[0].id); else { window.history.replaceState(null, "", window.location.pathname); setStarting(true); }
  };
  useEffect(() => { if (plan && id) setPlans(cur => cur?.map(p => (p.id === id ? { ...p, title: plan.title, start: plan.start, end: plan.end } : p)) ?? cur); }, [plan?.title, plan?.start, plan?.end, id]); // eslint-disable-line react-hooks/exhaustive-deps


  // ---- how long it takes by car between the places of the trip (one question for all of them) ----
  const spotsKey = plan ? [...new Set([...plan.parks, ...plan.stays].filter(placed).map(spotKey))].sort().join(";") : "";
  useEffect(() => {
    if (spotsKey.split(";").length < 2) return;
    let dead = false;
    api<{ min: (number | null)[][]; km: (number | null)[][] }>(`/api/planner/drive?pts=${spotsKey}`)
      .then(d => { if (!dead && d.min.length) setDrive({ keys: spotsKey.split(";"), min: d.min, km: d.km }); })
      .catch(() => undefined);
    return () => { dead = true; };
  }, [spotsKey]);
  const driveBetween = useCallback((a: Spot, b: Spot): { min: number; km: number | null } | null => {
    if (!drive) return null;
    const i = drive.keys.indexOf(spotKey(a)), j = drive.keys.indexOf(spotKey(b));
    const min = i >= 0 && j >= 0 ? drive.min[i]?.[j] : null;
    return typeof min === "number" && i !== j ? { min, km: drive.km[i]?.[j] ?? null } : null;
  }, [drive]);

  if (!plans) return <div className="px-4 py-24 text-center text-slate-400">Loading…</div>;

  /** What the top line is called: the trip that is open, or the one on its way. None when there is no trip, or it did not come. */
  const titleNow = plan?.title ?? (trouble ? undefined : plans.find(p => p.id === id)?.title);
  const toGo = plan ? daysBetween(today, plan.start) : 0;
  const dayNo = plan ? daysBetween(plan.start, today) + 1 : 0;
  const left = toGo > 0 ? `${toGo} ${toGo === 1 ? "day" : "days"} to go` : dayNo >= 1 && dayNo <= days.length ? `Day ${dayNo}` : "";
  const onTrip = !!plan && today >= plan.start && today <= plan.end;
  const dot = <i className="h-[3px] w-[3px] shrink-0 rounded-full bg-[#687b98]" />;
  /** The trip's dates (a click changes them), how long it is and how far off. */
  const datesLine = plan ? (
    <div className="flex min-w-0 items-center gap-3 whitespace-nowrap text-[13px] text-[#cbd5e1] sm:text-sm">
      {dating ? (
        <span className="flex items-center gap-2">
          <span className="w-[8.75rem]"><Field type="date" value={plan.start} onCommit={v => isDate(v) && v <= plan.end && dispatch({ t: "setMeta", patch: { start: v } })} label="First day" className="!py-0.5" /></span>
          <span className="text-[#9aabc2]">–</span>
          <span className="w-[8.75rem]"><Field type="date" value={plan.end} onCommit={v => isDate(v) && v >= plan.start && dispatch({ t: "setMeta", patch: { end: v } })} label="Last day" className="!py-0.5" /></span>
          <button type="button" onClick={() => setDating(false)} className="font-semibold text-brand hover:text-brand-light cursor-pointer">Done</button>
        </span>
      ) : (
        <>
          <button type="button" data-dates onClick={() => setDating(true)} className="inline-flex items-center gap-2 transition-colors hover:text-white cursor-pointer">
            <CalendarDays size={16} className="hidden text-[#9aabc2] sm:block" />{dayMonth(plan.start)} – {dayMonth(plan.end)} {plan.end.slice(0, 4)}
          </button>
          <span className="hidden items-center gap-3 xl:flex">{dot}{days.length} days</span>
          {left && dot}
          {left && <b data-togo className="text-brand-light">{left}</b>}
        </>
      )}
    </div>
  ) : null;
  // The park whose busy-ness every day shows instead of the day's own: the one under the mouse.
  const shown = plan?.parks.find(p => p.id === focusPark);
  const itemsOn = (date: string): PlanItem[] => plan?.days[date] ?? [];
  const parkOf = (i?: PlanItem) => (i?.kind === "park" ? plan?.parks.find(p => p.id === i.park) : undefined);
  const crowdOn = (date: string, items: PlanItem[]) => dayInfo(shown ?? parkOf(items.find(i => i.kind === "park")), date);
  const placingPark = placing ? plan?.parks.find(p => p.id === placing) : undefined;
  const unplaced = plan ? plan.parks.filter(p => !placed(p)) : [];
  /** The cities we sleep in that the lookup did not find, each once: put on the map by hand, like a park. */
  const lostCities = plan ? [...new Map(plan.stays.filter(s => s.city.trim() && !placed(s) && !plan.stays.some(o => placed(o) && cityKey(o) === cityKey(s))).map(s => [cityKey(s), s.city.trim()]))] : [];
  const placingCity = placing?.startsWith("c:") ? lostCities.find(([k]) => `c:${k}` === placing) : undefined;
  const placingName = placingPark?.name ?? placingCity?.[1] ?? null;
  /** Days in a park that have no place: a park without any day counts as one. */
  const need = (p: PlanPark) => Math.max(p.spare ?? 0, parkDays[p.id]?.length ? 0 : 1);
  const loose = plan ? plan.parks.filter(x => need(x) > 0) : [];
  const says = (i: PlanItem) => (i.kind === "park" ? parkOf(i)?.name ?? "Park" : i.kind === "travel" ? (i.from || i.to ? `${i.from || "…"} → ${i.to || "…"}` : TRAVEL_MODES.find(m => m.key === i.mode)?.label ?? "Travel") : (i.text || "…").split("\n")[0]);
  const on = (d: string) => `${weekday(d)} ${dayMonth(d)}`;
  /** A place named in a journey, if we know where it is: a city we sleep in, or a park. */
  const spotOf = (name?: string): Spot | null => {
    const n = (name ?? "").trim().toLowerCase();
    if (!n || !plan) return null;
    return [...plan.stays.filter(s => cityKey(s) === n), ...plan.parks.filter(p => p.name.trim().toLowerCase() === n)].find(placed) ?? null;
  };
  /** How long a journey takes: from its two times; a drive or a bus ride without them says what the road says. Nothing is guessed for a train. */
  const legTime = (i: PlanItem): string => {
    // A flight leaves and lands in two time zones: its two times do not say how long it takes, so it says that itself.
    const typed = i.mode === "flight" ? (i.dur && i.dur !== "00:00" ? minutesBetween("00:00", i.dur) : null) : minutesBetween(i.dep, i.arr);
    if (typed) return asHours(typed);
    if (i.mode !== "car" && i.mode !== "bus") return "";
    const a = spotOf(i.from), b = spotOf(i.to);
    const d = a && b ? driveBetween(a, b) : null;
    return d ? `≈ ${asHours(d.min)} by ${i.mode === "car" ? "car" : "road"}` : "";
  };
  /** A park day's hours (typed ones before fetched ones) and how long that is. */
  const hoursOf = (i: PlanItem | undefined, di?: DayInfo) => {
    const o = i?.open || di?.open || "", c = i?.close || di?.close || "";
    const m = di?.closed && !i?.open ? null : minutesBetween(o, c);
    return { text: m ? shortHours(o, c) : "", long: m ? asHours(m) : "", guess: !!m && !i?.open && di?.hours === "lastyear" };
  };
  const todos = plan ? planTodos(plan, periods, moves, (pid, d) => { const di = dayInfo(plan.parks.find(p => p.id === pid), d); return !!di?.closed && di.closedFrom !== "lastyear"; }) : [];
  const openTodos = plan ? todos.filter(t => !t.auto && !plan.done.includes(t.key)).length + plan.todos.filter(t => !t.done).length : 0;
  /** The city we are in on a night, when something names it. */
  const cityOn = (d: string) => periods.find(x => x.from <= d && d < x.to)?.city ?? "";

  // ---- what a click does ----
  const toggleDay = (date: string) => { setOpenDay(d => (d === date ? null : date)); setTiming(null); setOpen(null); };
  /** In the grid of parks and days: the squares of one row that were clicked or swept, as one step. A locked park is left alone. */
  const gridPaint = (row: GridRow, dates: string[], on: boolean) => {
    let cur = planRef.current;
    if (!cur) return;
    const all: PlanOp[] = [];
    for (const date of dates) {
      const now: Plan = cur;
      const items = now.days[date] ?? [];
      let ops: PlanOp[] = [];
      if (typeof row === "object") {
        if (now.parks.find(p => p.id === row.park)?.locked) break;
        const there = items.find(i => i.kind === "park" && i.park === row.park);
        if (on && !there) ops = parkOnOps(now, date, row.park); else if (!on && there) ops = [{ t: "removeItem", id: there.id }];
      } else if ((freeWordOf(items) === "Rest day") !== on) {
        if (on && items.some(i => i.kind === "park" && now.parks.find(p => p.id === i.park)?.locked)) continue;
        ops = themeOps(now, date, on ? "Rest day" : null);
      }
      for (const op of ops) cur = applyPlanOp(cur, op);
      all.push(...ops);
    }
    if (all.length) dispatchAll(all);
  };
  /** In the grid of parks and days: days of a park carried to other days (`from[n]` to `to[n]`), as one step. A locked park is left alone. */
  const gridMove = (parkId: string, from: string[], to: string[]) => {
    let cur = planRef.current;
    if (!cur || cur.parks.find(p => p.id === parkId)?.locked) return;
    // The day that goes furthest ahead moves first, so no day holds the park twice on the way.
    const order = from.map((_, n) => n);
    if (to[0] > from[0]) order.reverse();
    const all: PlanOp[] = [];
    for (const n of order) {
      const now: Plan = cur;
      const item = (now.days[from[n]] ?? []).find(i => i.kind === "park" && i.park === parkId);
      const ops = item && to[n] ? parkMoveOps(now, item, to[n]) : [];
      for (const op of ops) cur = applyPlanOp(cur, op);
      all.push(...ops);
    }
    if (all.length) dispatchAll(all);
  };
  /** The parks that can be judged (we know how busy they are) and are not locked, each on its quietest open days. One step. */
  const autoParks = plan ? plan.parks.filter(p => !p.locked && days.some(d => { const di = dayInfo(p, d); return di?.crowd !== undefined && !di.closed; })) : [];
  const autoPlace = () => {
    const cur = planRef.current;
    if (!cur) return;
    // Only days on which we wake up or go to bed within reach of the park.
    // Not the day we arrive, nor a day after the last bed: with stays in the plan, a park gets a day we wake up there.
    const firstBed = cur.stays.map(s => s.from).sort()[0], lastBed = cur.stays.map(s => s.to).sort().pop();
    const awake = (d: string) => !firstBed || !lastBed || (d > firstBed && d <= lastBed);
    const near = (p: PlanPark, d: string) => { if (!awake(d)) return false; if (!placed(p)) return true; const beds = [stayOn(cur, addDays(d, -1)), stayOn(cur, d)].filter(placed); return !beds.length || beds.some(st => kmBetween(st, p) <= 120); };
    const open = (p: PlanPark) => days.filter(d => { const di = dayInfo(p, d); return di?.crowd !== undefined && !di.closed && near(p, d); });
    // The park with the fewest days to choose from goes first.
    const order = [...autoParks].sort((a, b) => open(a).length - open(b).length);
    // A park that finds no room for all its days stays where it is. Its days are then spoken for
    // from the start, so the days are laid out again without it: no other park lands on its day.
    const fixed = new Set<string>();
    for (;;) {
      const moving = new Set(order.filter(p => !fixed.has(p.id)).map(p => p.id));
      // Days that are spoken for: a park that stays where it is, a rest or sightseeing day, a flight.
      const taken = new Set(days.filter(d => { const items = cur.days[d] ?? []; return freeWordOf(items) !== null || items.some(i => (i.kind === "park" && !moving.has(i.park ?? "")) || (i.kind === "travel" && i.mode === "flight")); }));
      const ops: PlanOp[] = [];
      let stuck = false;
      for (const p of order) {
        if (!moving.has(p.id)) continue;
        const had = days.flatMap(d => (cur.days[d] ?? []).filter(i => i.kind === "park" && i.park === p.id).map(i => ({ d, i })));
        const need = Math.max(1, had.length + (p.spare ?? 0));
        const picked = open(p).filter(d => !taken.has(d)).sort((a, b) => (dayInfo(p, a)?.crowd ?? 0) - (dayInfo(p, b)?.crowd ?? 0) || a.localeCompare(b)).slice(0, need);
        if (picked.length < need) { fixed.add(p.id); stuck = true; break; }
        picked.forEach(d => taken.add(d));
        const go = had.filter(v => !picked.includes(v.d)), fresh = picked.filter(d => !had.some(v => v.d === d)).sort();
        go.forEach((v, n) => ops.push(fresh[n] ? { t: "moveItem", id: v.i.id, date: fresh[n], index: 0 } : { t: "removeItem", id: v.i.id }));
        fresh.slice(go.length).forEach(d => ops.push({ t: "addItem", date: d, index: 0, item: { id: newId(), kind: "park", park: p.id } }));
        if (p.spare) ops.push({ t: "setPark", id: p.id, patch: { spare: 0 } });
      }
      if (stuck) continue;
      if (ops.length) dispatchAll(ops);
      return;
    }
  };
  /** A park's hours on a day: typed ones before fetched ones. */
  const gridHours = (p: PlanPark, date: string): GridHours => {
    const di = dayInfo(p, date);
    const visit = itemsOn(date).find(i => i.kind === "park" && i.park === p.id);
    const o = visit?.open || di?.open || "", c = visit?.close || di?.close || "";
    const min = di?.closed && !visit?.open ? null : minutesBetween(o, c);
    return min ? { min, open: o, close: c, guess: !visit?.open && di?.hours === "lastyear" } : null;
  };
  const addLeg = (date: string, from = "", to = "", mode: TravelMode = "train") => {
    const item: PlanItem = { id: newId(), kind: "travel", mode, from, to };
    dispatch({ t: "addItem", date, item });
    setOpen({ kind: "item", id: item.id });
  };
  /**
   * Journeys are filled out on the line of the trip: the day comes on screen there. `id`: the journey
   * to open; without one, the journey that day lacks opens, to be filled out.
   */
  const goLeg = (date: string, id?: string) => {
    pickView("stays");
    if (id) setOpen({ kind: "item", id });
    window.setTimeout(() => {
      const el = id ? document.querySelector<HTMLElement>(`[data-legedit="${id}"]`) : null;
      (el ?? document.querySelector<HTMLElement>(`[data-travelday="${date}"]`))?.scrollIntoView({ behavior: "smooth", block: "center" });
      if (!id) document.querySelector<HTMLElement>(`[data-missing][data-travelday="${date}"]:not([aria-expanded="true"])`)?.click();
    }, 80);
  };
  const goTodo = (t: Todo) => {
    if (t.stay) { pickView("stays"); setOpen({ kind: "stay", id: t.stay }); }
    else if (t.key.startsWith("leg:") && t.date) goLeg(t.date);
    else if (t.key.startsWith("book:") && t.date) goLeg(t.date, t.key.slice(5));
    // Nights without a stay are filled out on the line of the trip: they come on screen, open as the stay they will be.
    else if (t.key.startsWith("bed:")) {
      pickView("stays");
      window.setTimeout(() => {
        const el = document.querySelector<HTMLElement>(`[data-period="${t.date}"]`);
        el?.scrollIntoView({ behavior: "smooth", block: "center" });
        el?.querySelector<HTMLElement>("button[data-draft]")?.click();
      }, 80);
    }
    else if (t.park && t.key.startsWith("ticket:")) { pickView("parks"); setOpen({ kind: "park", id: t.park }); }
    // A day that lost its place: the park opens, where the day is given up if it is not needed.
    else if (t.park && t.key.startsWith("spare:")) { pickView("parks"); setOpenDay(null); setOpen({ kind: "park", id: t.park }); }
    else if (t.park && t.key.startsWith("day:")) pickView("parks");
    else if (t.date) goDay(t.date);
    else if (t.park) { pickView("parks"); setOpen({ kind: "park", id: t.park }); }
  };

  /** A park's number, in the park's colour: the same on its pin on the map. */
  const badge = (park: string | undefined, small = false) => (park && parkNo[park] ? (
    <span data-no className={`inline-flex shrink-0 items-center justify-center rounded-full font-extrabold leading-none text-[#0b1220] tabular-nums ${small ? "h-[17px] w-[17px] text-[11px]" : "h-[22px] w-[22px] text-[12.5px]"}`} style={{ background: parkColor(park) }}>{parkNo[park]}</span>
  ) : null);
  const looseMark = <span className="inline-flex h-[19px] w-[19px] shrink-0 items-center justify-center rounded-full border-[1.5px] border-dashed border-[#F87171] text-[#F87171]"><Plus size={11} strokeWidth={3} /></span>;

  // ---- one line inside a folded-out day: a journey, a second note, a second park. A click opens it. ----
  const line = (item: PlanItem, date: string) => {
    const isOpen = open?.kind === "item" && open.id === item.id;
    const park = parkOf(item);
    const Icon = MODE_ICON[item.mode ?? "train"];
    const Note = noteIcon(item.text);
    const took = item.kind === "travel" ? legTime(item) : "";
    const flat = `rounded-[4px] py-1.5 pl-1 pr-2 transition-colors cursor-pointer ${isOpen ? "bg-white/[0.08]" : "hover:bg-white/[0.06]"}`;
    const head = {
      onClick: () => setOpen(o => (o?.kind === "item" && o.id === item.id ? null : { kind: "item", id: item.id })),
      role: "button", tabIndex: 0, "aria-expanded": isOpen,
      onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "Enter" && e.target === e.currentTarget) setOpen({ kind: "item", id: item.id }); },
    };
    return (
      <div key={item.id} data-item={item.id}>
        {item.kind === "travel" ? (
          <div {...head} className={`flex flex-wrap items-center gap-x-2.5 gap-y-0.5 ${flat}`}>
            <Icon size={18} className="shrink-0 text-[#b298fc]" strokeWidth={2.25} />
            <span className="min-w-0 text-sm font-bold leading-snug text-white">{says(item)}</span>
            <span className="ml-auto flex shrink-0 items-baseline gap-2.5 text-[13px] tabular-nums text-[#cbd5e1]">
              {(item.dep || item.arr) && <span>{item.dep && item.arr ? `${item.dep}–${item.arr}` : item.dep || `arr. ${item.arr}`}</span>}
              {took && <span data-took className="font-bold text-white">{took}</span>}
            </span>
          </div>
        ) : item.kind === "park" ? (
          <div {...head} className={`flex items-center gap-2.5 ${flat}`}>
            <span className="flex w-[20px] shrink-0 justify-center">{badge(park?.id, true)}</span>
            <span className="min-w-0 text-sm font-bold leading-snug text-white">{park?.name ?? "Park"}</span>
            <span className="ml-auto shrink-0"><Crowd info={dayInfo(park, date)} className="text-[13px]" /></span>
          </div>
        ) : (
          <div {...head} className={`flex gap-2.5 text-sm leading-snug ${flat}`}>
            <Note size={17} className="mt-px shrink-0 text-[#43d6a5]" strokeWidth={2.25} />
            <span className="min-w-0 whitespace-pre-line text-[#d7e1ef]">{item.text || "…"}</span>
          </div>
        )}
        {isOpen && (item.kind === "travel"
          ? <div className="pb-2 pt-1"><LegEditor item={item} draft={false} took={took} onSet={patch => dispatch({ t: "setItem", id: item.id, patch })} onRemove={() => { dispatch({ t: "removeItem", id: item.id }); setOpen(null); }} onClose={() => setOpen(null)} /></div>
          : <ItemEditor item={item} dispatch={dispatch} onClose={() => setOpen(null)} />)}
      </div>
    );
  };

  // ---- a day, folded out where it stands: its notes and its journeys. What the day is, is set under Parks. ----
  const fold = (date: string, titled = false) => {
    const p = plan!;
    const items = itemsOn(date);
    const visits = items.filter(i => i.kind === "park");
    const visit = visits[0];
    const park = parkOf(visit);
    const di = dayInfo(park, date);
    const note = items.find(i => i.kind === "note");
    const lines = (note?.text ?? "").split("\n");
    // The word that says what a day without a park is: "Sightseeing", "Rest day".
    const word = !visit && PRESET.test(lines[0].trim()) ? lines[0].trim() : "";
    const own = visit ? undefined : note;
    const legsToday = items.filter(i => i.kind === "travel");
    const more = items.filter(i => i.kind === "note" && i !== own && !(word && PRESET.test((i.text ?? "").trim())));
    const wake = stayOn(p, addDays(date, -1)) ?? stayOn(p, date);
    const h = hoursOf(visit, di);
    const road = placed(park) && placed(wake) ? driveBetween(wake, park) : null;
    // A day we have to move, with no journey yet: a new journey is that one. The cities say so, bed or no bed.
    const due = moves.find(m => m.date === date && !m.done && m.kind !== "trip");
    // The day's own words: kept on the park's day, else in the day's note under its word.
    const written = visit ? visit.text ?? "" : word ? lines.slice(1).join("\n") : note?.text ?? "";
    const write = (v: string) => {
      if (visit) dispatch({ t: "setItem", id: visit.id, patch: { text: v } });
      else if (!note) { if (v.trim()) dispatch({ t: "addItem", date, item: { id: newId(), kind: "note", text: v } }); }
      else if (word) dispatch({ t: "setItem", id: note.id, patch: { text: v.trim() ? `${word}\n${v}` : word } });
      else if (!v.trim()) dispatch({ t: "removeItem", id: note.id });
      else dispatch({ t: "setItem", id: note.id, patch: { text: v } });
    };
    return (
      <div data-fold={date} className="pl-in bg-[#131f35] px-3 pb-3.5 pt-3 sm:px-4">
        {titled && (
          <div className="flex items-baseline justify-between gap-4 pb-2.5">
            <div className="text-base font-black text-white">{on(date)}</div>
            <button type="button" data-dayclose onClick={() => setOpenDay(null)} className="text-sm font-semibold text-white hover:text-brand-light cursor-pointer">Done</button>
          </div>
        )}
        {visit && park && (
          <div className="flex min-h-[26px] flex-wrap items-center gap-x-4 gap-y-1 pb-1 text-sm text-[#cbd5e1]">
            {timing === date ? (
              <span className="flex items-center gap-2">
                <span className="w-[5.4rem]"><Field type="time" value={visit.open || di?.open || ""} onCommit={v => dispatch({ t: "setItem", id: visit.id, patch: { open: v } })} label="Opens" className="!py-0.5 tabular-nums" /></span>
                <span>to</span>
                <span className="w-[5.4rem]"><Field type="time" value={visit.close || di?.close || ""} onCommit={v => dispatch({ t: "setItem", id: visit.id, patch: { close: v } })} label="Closes" className="!py-0.5 tabular-nums" /></span>
                <button type="button" onClick={() => setTiming(null)} className="font-semibold text-brand hover:text-brand-light cursor-pointer">Done</button>
              </span>
            ) : h.text ? (
              <button type="button" data-openfor onClick={() => setTiming(date)} title="Change the hours" className="text-left transition-colors hover:text-white cursor-pointer">
                Open {h.text} · <b className="text-white">{h.guess ? "~" : ""}{h.long}</b>
              </button>
            ) : di?.closed ? <b className="text-[#F87171]">{di.closedFrom === "lastyear" ? "Closed on this day last year" : "Closed this day"}</b>
            : <TextButton onClick={() => setTiming(date)}><Plus size={15} strokeWidth={3} />Opening hours</TextButton>}
            {road && wake && <span data-road><b className="text-white">{asHours(road.min)}</b> by car from {wake.city || wake.name}</span>}
          </div>
        )}
        {/* the tickets of the day's park, one press away: at the gate, on the phone */}
        {visits.map(v => {
          const at = parkOf(v);
          return at && ticketsOf(at).length > 0 ? (
            <div key={v.id} data-daytickets={at.id} className="max-w-md pb-2 pt-1.5">
              {visits.length > 1 && <div className="pb-1 text-[13px] font-bold text-white">{at.name}</div>}
              <Tickets planId={id!} park={at} dispatch={dispatch} big />
            </div>
          ) : null;
        })}
        <div>
          <Field key={`${date}:${visit?.id ?? note?.id ?? "new"}`} multiline value={written} placeholder="Notes" label={`Notes for ${on(date)}`} className="!py-1.5 text-[15px] leading-snug" onCommit={write} />
        </div>
        <div className="mt-2 flex flex-col gap-0.5">
          {/* a park on a day outside the trip's dates is in no grid: here it can be taken off */}
          {[...(days.includes(date) ? [] : visits), ...legsToday, ...more].map(i => line(i, date))}
          <div className="pt-1"><TextButton onClick={() => (due ? addLeg(date, due.fromPlace, due.toPlace, due.kind === "move" ? "train" : "flight") : addLeg(date, cityOn(date) || cityOn(addDays(date, -1))))}><Plus size={15} strokeWidth={3} />Journey</TextButton></div>
        </div>
      </div>
    );
  };

  // ---- one day of the plan: a line; a click folds the day out under it ----
  const row = (date: string) => {
    const items = itemsOn(date);
    const kind = kindOf(items);
    const isOpen = openDay === date;
    const we = isWeekend(date);
    // What the day is called after: its park, else its journey, else its first line.
    const main = items.find(i => i.kind === "park") ?? items.find(i => i.kind === "travel") ?? items[0];
    const word = (i?: PlanItem) => i?.kind === "note" && PRESET.test((i.text ?? "").trim());
    const rest = [...items.filter(i => i !== main && i.kind === "park"), ...items.filter(i => i !== main && i.kind !== "park" && !(word(main) && word(i)))];
    const tint = main?.kind === "park" ? parkColor(main.park) : null;
    const h = main?.kind === "park" ? hoursOf(main, dayInfo(parkOf(main), date)) : null;
    const Mode = MODE_ICON[main?.mode ?? "train"];
    const Note = noteIcon(main?.text);
    const when = main?.kind === "travel" ? [main.dep, main.arr].filter(Boolean).join("–") : "";
    return (
      <div key={date} data-day={date} className={`border-b ${HAIR}`}>
        <div role="button" tabIndex={0} data-ovday={date} data-kind={kind ?? ""} aria-expanded={isOpen}
          onClick={() => toggleDay(date)} onKeyDown={e => { if ((e.key === "Enter" || e.key === " ") && e.target === e.currentTarget) { e.preventDefault(); toggleDay(date); } }}
          onMouseEnter={() => setHotDay(date)} onMouseLeave={() => setHotDay(d => (d === date ? null : d))}
          style={tint ? ({ "--tint": tint } as React.CSSProperties) : undefined}
          className={`flex h-[44px] items-center gap-[9px] pr-1.5 text-[15px] outline-none transition-colors cursor-pointer sm:h-[var(--row)] ${tint ? (isOpen ? "bg-[color-mix(in_srgb,var(--tint)_30%,#0f172a)]" : "bg-[color-mix(in_srgb,var(--tint)_17%,#0f172a)] hover:bg-[color-mix(in_srgb,var(--tint)_27%,#0f172a)]") : isOpen ? "bg-[#22344f]" : we ? "bg-[#192b45] hover:bg-[#233a59]" : "hover:bg-[#18263c]"} focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-white`}>
          <span className="w-[4px] shrink-0 self-stretch" style={{ background: tint ?? (kind ? KIND_COLOR[kind] : "rgba(255,255,255,0.16)") }} />
          <span className="grid shrink-0 grid-cols-[29px_25px_24px] items-baseline gap-[4px] text-[13px] text-[#9aabc2]" style={we ? { color: SAT } : undefined}>
            <span className={date === today ? "text-[11px] font-black uppercase text-brand-light" : we ? "text-[11px] font-black uppercase tracking-[0.25px]" : ""}>{date === today ? "Now" : weekday(date)}</span>
            <strong className={`text-right text-[17px] font-black tabular-nums ${we ? "" : "text-white"}`}>{Number(date.slice(8))}</strong>
            <span className="text-xs">{dayMonth(date).split(" ")[1]}</span>
          </span>
          <span className="flex w-[23px] shrink-0 items-center justify-center">
            {!main ? null : main.kind === "park" ? badge(main.park) : main.kind === "travel" ? <Mode size={19} strokeWidth={2.25} className="text-[#b298fc]" /> : <Note size={18} strokeWidth={2.25} className="text-[#43d6a5]" />}
          </span>
          <span className="flex min-w-0 flex-1 items-center gap-x-2.5 overflow-hidden whitespace-nowrap">
            {main && <span className={`max-w-full shrink-0 truncate ${main.kind === "note" ? "text-[#d7e1ef]" : `font-bold ${isOpen ? "text-brand-light" : "text-white"}`}`}>{says(main)}</span>}
            {rest.length > 0 && (
              <span className="flex min-w-0 items-center gap-x-2.5 overflow-hidden">
                {rest.map(i => {
                  const M = MODE_ICON[i.mode ?? "train"];
                  return i.kind === "park" ? <span key={i.id} className="inline-flex shrink-0 items-center gap-1.5 font-bold text-white">{badge(i.park, true)}{says(i)}</span>
                    : i.kind === "travel" ? <span key={i.id} className="inline-flex shrink-0 items-center gap-1 text-[12.5px] text-[#b298fc]"><M size={15} strokeWidth={2.25} />{main?.kind === "park" ? i.to || i.from || "Travel" : says(i)}</span>
                    : <span key={i.id} className="hidden min-w-0 truncate text-[12.5px] text-[#9aabc2] sm:inline">· {says(i)}</span>;
                })}
              </span>
            )}
          </span>
          <span className="flex shrink-0 items-center gap-[9px]">
            {when && <time className="hidden text-[13px] tabular-nums text-[#cbd5e1] sm:inline">{when}</time>}
            {h?.long && <span data-hours className="hidden text-[13px] tabular-nums text-[#cbd5e1] sm:inline">{h.guess ? "~" : ""}{h.long}</span>}
            <Crowd info={crowdOn(date, items)} className="text-sm" />
            {<ChevronDown size={15} strokeWidth={2.5} className={`transition-transform duration-200 ${isOpen ? "rotate-180 text-brand-light" : "text-[#64779a]"}`} />}
          </span>
        </div>
        {isOpen && fold(date)}
      </div>
    );
  };

  // ---- how long we have in each park: the hours of all its days together ----
  const parkTime = () => {
    const rows = plan!.parks.filter(p => parkDays[p.id]?.length).sort((a, b) => (parkNo[a.id] ?? 0) - (parkNo[b.id] ?? 0)).map(p => {
      const hours = parkDays[p.id].map(d => gridHours(p, d));
      const known = hours.filter((h): h is NonNullable<GridHours> => !!h);
      return { p, days: hours.length, min: known.reduce((a, h) => a + h.min, 0), guess: known.some(h => h.guess), unknown: hours.length - known.length };
    });
    if (!rows.length) return null;
    // Two columns like the plan above, read down the first and then the second.
    const half = Math.ceil(rows.length / 2);
    const cols = rows.length > 3 ? [rows.slice(0, half), rows.slice(half)] : [rows];
    return (
      <section data-parktime className="mt-10">
        <h2 className="text-xl font-black tracking-[-0.4px] text-white">Time in the parks</h2>
        <div className="@container">
          <div className={`mt-3 grid items-start gap-x-10 ${cols.length > 1 ? "@min-[1040px]:grid-cols-2" : ""}`}>
            {cols.map((c, n) => (
              <div key={n} className={`min-w-0 ${n ? "@min-[1040px]:border-t" : "border-t"} ${HAIR}`}>
                {c.map(({ p, days, min, guess, unknown }) => (
                  <div key={p.id} data-park={p.id} title={guess ? "~ some of the hours are last year's" : undefined} className={`flex min-h-[44px] items-center gap-3 border-b ${HAIR}`}>
                    {badge(p.id)}
                    <b className="min-w-0 flex-1 truncate text-[15px] text-white">{p.name}</b>
                    <span className="shrink-0 whitespace-nowrap text-[13px] tabular-nums text-[#9aabc2]">{days} {days === 1 ? "day" : "days"}{min > 0 && unknown > 0 ? `, ${unknown} without hours` : ""}</span>
                    <b data-total className={`w-[96px] shrink-0 whitespace-nowrap text-right text-sm tabular-nums ${min ? "text-white" : "font-semibold text-[#64779a]"}`}>{min ? `${guess ? "~" : ""}${asHours(min)}` : "no hours yet"}</b>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      </section>
    );
  };

  // ---- the plan: one line per day, the whole trip on a screen ----
  const planList = () => {
    const half = Math.ceil(days.length / 2);
    const cols = days.length > 8 ? [days.slice(0, half), days.slice(half)] : [days];
    // On a wide screen the lines are as tall as lets the whole trip stand on the screen at once.
    const rowHeight = { "--row": `clamp(30px, calc((100dvh - 396px) / ${Math.max(1, half)}), 46px)` } as React.CSSProperties;
    return (
      <div className="@container">
        <div data-overview className={`mt-1.5 grid items-start gap-x-10 ${cols.length > 1 ? "@min-[1040px]:grid-cols-2" : ""}`} style={rowHeight}>
          {cols.map((c, n) => <div key={n} className="min-w-0">{c.map(row)}</div>)}
        </div>
      </div>
    );
  };

  // ---- the plan as a month: each day coloured by what it is; the day that is clicked folds out under its week ----
  const calendar = () => {
    const p = plan!;
    const lead = (new Date(`${p.start}T00:00:00Z`).getUTCDay() + 6) % 7;
    const weeks: string[][] = [];
    for (let d = addDays(p.start, -lead); d <= p.end; d = addDays(d, 7)) weeks.push(Array.from({ length: 7 }, (_, i) => addDays(d, i)));
    return (
      <div className="mt-3" data-cal>
        <div className="grid grid-cols-7 gap-1 pb-1.5 text-center text-xs">
          {WEEK.map((w, i) => <div key={w} className={`rounded-[2px] py-1 ${i > 4 ? "bg-[#192b45] text-[11px] font-black uppercase tracking-[0.4px]" : "text-[#9aabc2]"}`} style={i > 4 ? { color: SAT } : undefined}>{w}</div>)}
        </div>
        {weeks.map(week => (
          <Fragment key={week[0]}>
            <div className="mb-1 grid grid-cols-7 gap-1">
              {week.map(date => {
                if (date < p.start || date > p.end) return <div key={date} />;
                const all = itemsOn(date);
                const kind = kindOf(all);
                const word = (i: PlanItem) => i.kind === "note" && PRESET.test((i.text ?? "").trim());
                // The park first; a second line that only repeats what the day is, is left out.
                const items = [...all.filter(i => i.kind === "park"), ...all.filter(i => i.kind !== "park")].filter((i, n, list) => !word(i) || list.findIndex(word) === n);
                const tint = items[0]?.kind === "park" ? parkColor(items[0].park) : null;
                const edge = tint ?? (kind ? KIND_COLOR[kind] : null);
                return (
                  <div key={date} role="button" tabIndex={0} data-calday={date} data-day={date} data-kind={kind ?? ""} aria-expanded={openDay === date}
                    onClick={() => toggleDay(date)} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleDay(date); } }}
                    onMouseEnter={() => setHotDay(date)} onMouseLeave={() => setHotDay(d => (d === date ? null : d))}
                    className={`flex min-h-[46px] min-w-0 flex-col gap-1 rounded-[3px] border-t-2 p-1.5 text-left outline-none transition-shadow cursor-pointer sm:min-h-[92px] sm:gap-1.5 sm:p-2 ${openDay === date ? "ring-2 ring-inset ring-white" : "hover:ring-1 hover:ring-inset hover:ring-white/40 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-white"}`}
                    style={{ background: tint ? `color-mix(in srgb, ${tint} 17%, #0f172a)` : isWeekend(date) ? "#1b304c" : edge ? `${edge}17` : "rgba(255,255,255,0.03)", borderColor: edge ?? "rgba(255,255,255,0.10)" }}>
                    <div className="flex items-baseline justify-between gap-1">
                      <span className="text-sm font-black leading-none tabular-nums sm:text-[17px]" style={{ color: isWeekend(date) ? SAT : edge ?? "#FFFFFF" }}>
                        {Number(date.slice(8))}{(date === p.start || date.endsWith("-01")) && <span className="ml-1 hidden text-[11px] font-normal text-[#9aabc2] sm:inline">{dayMonth(date).split(" ")[1]}</span>}
                      </span>
                      <span className="hidden leading-none sm:inline"><Crowd info={crowdOn(date, items)} className="text-xs leading-none" /></span>
                    </div>
                    <div className="hidden min-w-0 flex-col gap-0.5 sm:flex">
                      {items.slice(0, 3).map(i => {
                        const Mode = MODE_ICON[i.mode ?? "train"];
                        const Note = noteIcon(i.text);
                        return (
                          <div key={i.id} className={`line-clamp-2 break-words text-[12.5px] leading-[1.25] ${i.kind === "note" ? "text-[#d7e1ef]" : "font-bold text-white"}`}>
                            {i.kind === "park" ? <><span className="mr-1 inline-block align-[-3px]">{badge(i.park, true)}</span>{says(i)}</>
                              : i.kind === "travel" ? <><Mode size={13} strokeWidth={2.25} className="mr-1 inline -translate-y-px text-[#b298fc]" />{says(i)}</>
                              : <><Note size={13} strokeWidth={2.25} className="mr-1 inline -translate-y-px text-[#43d6a5]" />{says(i)}</>}
                          </div>
                        );
                      })}
                      {items.length > 3 && <div className="text-[12.5px] leading-none text-slate-300">…</div>}
                    </div>
                  </div>
                );
              })}
            </div>
            {openDay && week.includes(openDay) && openDay >= p.start && openDay <= p.end && <div className="mb-2 overflow-hidden rounded-[3px]">{fold(openDay, true)}</div>}
          </Fragment>
        ))}
      </div>
    );
  };

  // ---- during the trip: today first, with the tickets one press away ----
  const todayCard = () => {
    const p = plan!;
    const items = itemsOn(today);
    const visit = items.find(i => i.kind === "park");
    const park = parkOf(visit);
    const di = dayInfo(park, today);
    const h = hoursOf(visit, di);
    const wake = stayOn(p, addDays(today, -1)) ?? stayOn(p, today);
    const sleep = stayOn(p, today);
    const road = placed(park) && placed(wake) ? driveBetween(wake, park) : null;
    const main = visit ?? items.find(i => i.kind === "travel") ?? items[0];
    // The journey the day is named after is not said a second time: its times stand under its name.
    const legsToday = items.filter(i => i.kind === "travel" && i !== main);
    const mainWhen = main?.kind === "travel" ? [main.dep && main.arr ? `${main.dep}–${main.arr}` : main.dep || (main.arr ? `arr. ${main.arr}` : ""), legTime(main)].filter(Boolean) : [];
    return (
      <div data-today className="mt-4 rounded-md bg-[#16253f] px-4 py-4 sm:px-5">
        <div className="text-[13px] font-black uppercase tracking-[0.6px] text-brand-light">Today · {on(today)}</div>
        <div className="mt-1 text-[26px] font-black leading-tight tracking-[-0.6px] text-white">{main ? says(main) : "Nothing planned"}</div>
        {mainWhen.length > 0 && <div data-todaywhen className="mt-1.5 text-[15px] tabular-nums text-[#cbd5e1]">{mainWhen.join(" · ")}</div>}
        {park && (
          <div className="mt-1.5 flex flex-wrap items-baseline gap-x-4 gap-y-0.5 text-[15px] text-[#cbd5e1]">
            {h.text && <span data-todayhours>Open <b className="text-white">{h.text}</b> · {h.long}</span>}
            <Crowd info={di} />
            {road && wake && <span>{asHours(road.min)} by car from {wake.city || wake.name}</span>}
          </div>
        )}
        {park && ticketsOf(park).length > 0 && <div className="mt-3.5 max-w-md"><Tickets planId={id!} park={park} dispatch={dispatch} big /></div>}
        {(legsToday.length > 0 || sleep) && (
          <div className="mt-3 flex flex-col gap-1 text-sm text-[#cbd5e1]">
            {legsToday.map(i => <span key={i.id}><b className="text-white">{says(i)}</b>{i.dep ? ` · ${i.dep}${i.arr ? `–${i.arr}` : ""}` : ""}</span>)}
            {sleep && <span>Tonight: <b className="text-white">{[sleep.city, sleep.name].filter(Boolean).join(" · ")}</b></span>}
          </div>
        )}
        <div className="mt-3"><TextButton onClick={() => goDay(today)}>The whole day</TextButton></div>
      </div>
    );
  };

  const notesView = () => (
    <div data-notes className="max-w-[900px]">
      <section className="mt-7">
        <h2 className="text-xl font-black tracking-[-0.4px] text-white">Links</h2>
        <div className={`mt-3 border-t ${HAIR}`}>
          {plan!.links.map(l => (
            <div key={l.id} className={`flex items-center gap-3 border-b ${HAIR} py-1.5`}>
              <div className="w-2/5"><Field value={l.label} placeholder="What" onCommit={v => dispatch({ t: "setLink", id: l.id, patch: { label: v } })} className="!border-transparent font-semibold" /></div>
              <div className="min-w-0 flex-1"><Field value={l.url} placeholder="https://" onCommit={v => dispatch({ t: "setLink", id: l.id, patch: { url: v } })} className="!border-transparent text-sm text-slate-300" /></div>
              {l.url && <a href={l.url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${l.label || "link"}`} className="text-brand hover:text-brand-light"><ExternalLink size={16} strokeWidth={2.5} /></a>}
              <button type="button" aria-label="Remove link" onClick={() => dispatch({ t: "removeLink", id: l.id })} className="text-slate-400 hover:text-white cursor-pointer"><X size={16} /></button>
            </div>
          ))}
        </div>
        <TextButton className="mt-3" onClick={() => dispatch({ t: "addLink", link: { id: newId(), label: "", url: "" } })}><Plus size={15} strokeWidth={3} />Add a link</TextButton>
      </section>
      <section className="mt-10">
        <h2 className="text-xl font-black tracking-[-0.4px] text-white">Notes</h2>
        <div className="mt-3"><Field multiline value={plan!.notes} placeholder="Anything worth remembering" onCommit={v => dispatch({ t: "setMeta", patch: { notes: v } })} className="min-h-[4.5rem] leading-relaxed text-slate-100" /></div>
      </section>
    </div>
  );

  const map = plan && mapOn ? (
    <div className="relative h-full w-full">
      <PlanMap points={points} legs={legs} route={route} hotDate={litPark || pinHover ? null : litDay} hot={hot} movable={movable} placing={placingName} frame={frame} frameKey={frameKey}
        onPick={pickPin} onMove={movePin} onHover={setPinHover}
        onPlace={(lat, lng) => {
          if (placingPark) dispatch({ t: "setPark", id: placingPark.id, patch: { lat, lng } });
          // Every stay in the city stands there: the city is one place on the map.
          else if (placingCity) dispatchAll(plan.stays.filter(s => cityKey(s) === placingCity[0] && !placed(s)).map((s): PlanOp => ({ t: "setStay", id: s.id, patch: { lat, lng } })));
          setPlacing(null);
        }} />
      <button type="button" data-mapclose onClick={() => showMap(false)} aria-label="Close the map" title="Close the map"
        className="absolute right-2.5 top-2.5 z-[500] flex h-[30px] w-[30px] items-center justify-center rounded-sm border border-white/[0.12] bg-[#0f172a] text-white transition-colors hover:bg-[#1e293b] hover:text-brand-light cursor-pointer"><X size={16} strokeWidth={2.5} /></button>
      {placingName ? (
        <div className="absolute left-1/2 top-3 z-[500] flex -translate-x-1/2 items-baseline gap-4 whitespace-nowrap rounded-md bg-[#0f172a] px-4 py-2.5 text-sm font-bold text-white">
          Click where {placingName} is
          <button type="button" onClick={() => setPlacing(null)} className="font-semibold text-brand hover:text-brand-light cursor-pointer">Cancel</button>
        </div>
      ) : !locating && (unplaced.length > 0 || lostCities.length > 0) ? (
        <div className="absolute bottom-6 left-3 z-[500] flex flex-col items-start gap-1 rounded-md bg-[#0f172a] px-3 py-2" data-unplaced>
          {lostCities.map(([k, name]) => <TextButton key={`c:${k}`} onClick={() => setPlacing(`c:${k}`)}><Plus size={15} strokeWidth={3} />Put {name} on the map</TextButton>)}
          {unplaced.map(p => <TextButton key={p.id} onClick={() => setPlacing(p.id)}><Plus size={15} strokeWidth={3} />Put {p.name} on the map</TextButton>)}
        </div>
      ) : null}
    </div>
  ) : null;
  const beside = wide && mapOn;
  const openPark = open?.kind === "park" ? plan?.parks.find(p => p.id === open.id) : undefined;
  /** A day, opened from its date in the grid: its notes and journeys. On a narrow screen they stand under the grid. */
  const dayOpen = plan && openDay && days.includes(openDay) ? openDay : null;
  /** The line of the grid a park was opened from (its first one, when it was opened from elsewhere). */
  const parkLine = (pid: string) => `[data-gridrow="${pid}"]${parkRow?.id === pid && parkRow.part > 1 ? `[data-part="${parkRow.part}"]` : ":not([data-part])"}`;

  return (
    <div className={`mx-auto max-w-[1600px] ${beside ? "grid grid-cols-[minmax(0,1fr)_minmax(380px,34%)]" : ""}`}>
      <style>{MOTION}</style>
      <datalist id={PLACES}>{places.map(p => <option key={p} value={p} />)}</datalist>
      <div className="min-w-0 px-4 pb-32 md:px-8">
        {/* the top: the trip (a click lists the others), its dates, saved and undo. Without a trip to show: the trips by name. */}
        {titleNow === undefined ? (
          <div className="sticky top-0 z-40 -mx-4 flex flex-wrap items-center gap-x-5 gap-y-1 bg-[#0f172a] px-4 py-3 text-sm font-semibold md:-mx-8 md:px-8">
            {plans.map(p => (
              <button key={p.id} type="button" onClick={() => load(p.id)} className="cursor-pointer text-slate-400 transition-colors hover:text-white">{p.title}</button>
            ))}
            <TextButton onClick={() => setStarting(s => !s)}><Plus size={15} strokeWidth={3} />New trip</TextButton>
          </div>
        ) : (
          <>
            <div data-mast className={`sticky top-0 z-40 isolate -mx-4 flex h-[52px] items-center gap-x-4 border-b ${HAIR} bg-[#0f172a] px-4 sm:h-[66px] sm:gap-x-6 md:-mx-8 md:px-8`}>
              <Skyline korea={/korea|seoul|busan/i.test(titleNow)} className="pointer-events-none absolute bottom-0 right-[290px] -z-10 hidden h-full w-[30%] lg:block" />
              <div ref={tripsBox} className="relative min-w-0">
                {naming && plan ? (
                  <span className="block w-[min(62vw,24rem)]" onBlur={() => setNaming(false)}>
                    <Field autoFocus value={plan.title} onCommit={v => v.trim() && dispatch({ t: "setMeta", patch: { title: v.trim() } })} label="Trip name"
                      className="!py-0 text-[22px] font-black leading-[1.15] tracking-[-0.6px] sm:text-[30px] sm:tracking-[-0.8px]" />
                  </span>
                ) : (
                  <button type="button" data-trips aria-expanded={trips} aria-label={`${titleNow}: the trips`} onClick={() => setTrips(t => !t)}
                    className="flex max-w-full items-center gap-2 text-left text-[22px] font-black leading-[1.15] tracking-[-0.6px] text-white transition-colors hover:text-brand-light cursor-pointer sm:text-[30px] sm:tracking-[-0.8px]">
                    <span className="min-w-0 truncate">{titleNow}</span>
                    <ChevronDown size={20} strokeWidth={3} className={`shrink-0 text-[#9aabc2] transition-transform duration-200 ${trips ? "rotate-180" : ""}`} />
                  </button>
                )}
                {trips && (
                  <div data-tripmenu className="pl-in absolute left-0 top-full z-50 mt-2 flex min-w-[220px] flex-col rounded-[6px] bg-[#16253f] py-1.5 text-[15px] font-semibold shadow-[0_18px_44px_rgba(0,0,0,0.6)]">
                    {plans.map(p => (
                      <button key={p.id} type="button" data-trip={p.id} aria-current={p.id === id && !starting ? "true" : undefined} onClick={() => { setTrips(false); if (p.id !== id || starting) load(p.id); }}
                        className={`whitespace-nowrap px-4 py-2 text-left transition-colors cursor-pointer hover:bg-white/[0.07] ${p.id === id && !starting ? "text-white" : "text-[#9aabc2] hover:text-white"}`}>{p.title}</button>
                    ))}
                    <i className={`my-1.5 border-t ${HAIR}`} />
                    <button type="button" data-newtrip onClick={() => { setTrips(false); setStarting(true); }} className="inline-flex items-center gap-1.5 whitespace-nowrap px-4 py-2 text-left text-brand transition-colors cursor-pointer hover:bg-white/[0.07] hover:text-brand-light"><Plus size={15} strokeWidth={3} />New trip</button>
                    {plan && !starting && <button type="button" data-rename onClick={() => { setTrips(false); setNaming(true); }} className="whitespace-nowrap px-4 py-2 text-left text-brand transition-colors cursor-pointer hover:bg-white/[0.07] hover:text-brand-light">Rename this trip</button>}
                  </div>
                )}
              </div>
              {sm && !starting && datesLine}
              {plan && (
                <span className="ml-auto flex shrink-0 items-center gap-4 text-sm font-semibold sm:gap-5">
                  <span data-saved className={trouble ? "text-[#F87171]" : "text-slate-400"}>{trouble ? "Not saved. Trying again…" : saving ? "Saving…" : "Saved"}</span>
                  <button type="button" onClick={undo} disabled={!steps.undo} data-undo aria-label="Undo" className="-m-2 inline-flex items-center gap-1 p-2 text-white hover:text-brand-light disabled:opacity-30 cursor-pointer disabled:cursor-default"><Undo2 size={17} strokeWidth={2.5} /><span className="hidden sm:inline">Undo</span></button>
                  <button type="button" onClick={redo} disabled={!steps.redo} data-redo aria-label="Redo" className="-m-2 inline-flex items-center gap-1 p-2 text-white hover:text-brand-light disabled:opacity-30 cursor-pointer disabled:cursor-default"><Redo2 size={17} strokeWidth={2.5} /><span className="hidden sm:inline">Redo</span></button>
                </span>
              )}
            </div>
            {!sm && !starting && datesLine && <div className="pb-1 pt-2.5">{datesLine}</div>}
          </>
        )}

        {starting && <div className={`mb-6 border-b ${HAIR} pb-8`}><NewTrip onCreate={create} onClose={plan ? () => setStarting(false) : undefined} /></div>}

        {/* the trips, or the trip, did not come: said, so an empty page is not taken for no trips */}
        {trouble && !plan && !starting && (
          <p data-loadfail className="py-10 text-[#cbd5e1]">
            Could not load {plans.length ? "the trip" : "the trips"}. <button type="button" onClick={() => window.location.reload()} className="font-semibold text-brand transition-colors hover:text-brand-light cursor-pointer">Try again</button>
          </p>
        )}

        {plan && !starting && (
          <>
            {/* the plan, and what belongs to it; the map opens and closes */}
            <div data-view={view} className={`flex items-stretch border-[#334056] max-sm:fixed max-sm:inset-x-0 max-sm:bottom-0 max-sm:z-[60] max-sm:h-[calc(56px+env(safe-area-inset-bottom))] max-sm:border-t max-sm:bg-[#0f172a] max-sm:px-4 max-sm:pb-[env(safe-area-inset-bottom)] max-sm:shadow-[0_-10px_24px_rgba(0,0,0,0.45)] sm:h-[58px] sm:gap-x-7 sm:border-b ${view === "plan" ? "gap-x-[8px]" : "gap-x-[11px]"}`}>
              {VIEWS.map(v => (
                <Fragment key={v.key}>
                  {v.key === "plan" && <i className="hidden w-px self-center bg-[#334056] sm:block sm:h-6" />}
                  <button type="button" aria-pressed={view === v.key} data-viewpick={v.key} onClick={() => pickView(v.key)}
                    className={`relative inline-flex items-center gap-[7px] whitespace-nowrap text-[14.5px] font-bold transition-colors cursor-pointer sm:text-base ${view === v.key ? "text-white" : "text-[#9aabc2] hover:text-white"}`}>
                    {v.step ? <span data-step className={`hidden text-[15px] font-black tabular-nums sm:block ${view === v.key ? "text-brand-light" : "text-[#64779a]"}`}>{v.step}</span>
                      : v.icon ? <v.icon size={17} strokeWidth={2.25} className={`hidden sm:block ${view === v.key ? "text-brand-light" : ""}`} /> : null}
                    {v.label}
                    {v.key === "todo" && openTodos > 0 && <span data-todocount className="tabular-nums text-brand-light">{openTodos}</span>}
                    {view === v.key && <span className="pl-line absolute inset-x-0 h-[3px] bg-brand max-sm:-top-px sm:-bottom-px" />}
                  </button>
                </Fragment>
              ))}
              <span className={`ml-auto flex shrink-0 items-stretch sm:gap-x-6 sm:pl-1 ${view === "plan" ? "gap-x-[8px]" : "gap-x-[11px] pl-1"}`}>
                {view === "plan" && (
                  <button type="button" data-caltoggle aria-pressed={calendarOn} aria-label="Calendar" title="Show the plan as a calendar" onClick={() => showCalendar(!calendarOn)}
                    className={`inline-flex items-center gap-[7px] text-sm font-bold transition-colors cursor-pointer ${calendarOn ? "text-brand-light" : "text-[#cbd5e1] hover:text-white"}`}><CalendarDays size={17} strokeWidth={2.25} /><span className="hidden sm:inline">Calendar</span></button>
                )}
                <button type="button" data-maptoggle aria-pressed={mapOn} aria-label="Map" title={mapOn ? "Close the map" : "Open the map"} onClick={() => showMap(!mapOn)}
                  className={`inline-flex items-center gap-[7px] text-sm font-bold transition-colors cursor-pointer ${mapOn ? "text-brand-light" : "text-[#cbd5e1] hover:text-white"}`}><MapIcon size={17} strokeWidth={2.25} /><span className="hidden sm:inline">Map</span></button>
              </span>
            </div>

            {!wide && mapOn && <div data-mapband className="mt-3 h-[270px] overflow-hidden rounded-md md:h-[360px]">{map}</div>}

            {view === "plan" && (
              <div className="pl-in">
                {onTrip && todayCard()}
                {/* park days without a place: said out loud, above the plan. They get their day under Parks. */}
                {loose.length > 0 && (
                  <div data-loose className={`flex min-h-[46px] flex-wrap items-center gap-x-5 gap-y-1 border-b ${HAIR} py-2.5`}>
                    <span className="text-[13px] font-bold text-[#F87171]">Not placed</span>
                    {loose.map(x => (
                      <button key={x.id} type="button" data-park={x.id} onClick={() => { pickView("parks"); if (x.spare) { setOpenDay(null); setOpen({ kind: "park", id: x.id }); } }}
                        onMouseEnter={() => setFocusPark(x.id)} onMouseLeave={() => setFocusPark(null)}
                        className="inline-flex min-h-[26px] items-center gap-2 text-sm font-bold text-white transition-colors cursor-pointer hover:text-brand-light">{looseMark}{x.name}{need(x) > 1 ? ` · ${need(x)} days` : ""}</button>
                    ))}
                  </div>
                )}
                {calendarOn ? calendar() : planList()}
                {stray.length > 0 && (
                  <section className="mt-10">
                    <h2 className="text-xl font-black tracking-[-0.4px] text-white">Outside the dates</h2>
                    <div className={`mt-3 border-t ${HAIR}`}>{stray.map(row)}</div>
                  </section>
                )}
                {parkTime()}
              </div>
            )}

            {view === "parks" && (
              <div data-parks className="pl-in relative">
                <ParkGrid plan={plan} days={days} parkDays={parkDays} parkNo={parkNo} parkColor={parkColor} dayInfo={dayInfo} hoursAt={gridHours} openPark={openPark?.id ?? null}
                  restDays={freeDays["Rest day"]} noted={noted} openDay={openDay} travel={travelDays}
                  onPaint={gridPaint} onMove={gridMove} onLock={(pid, locked) => dispatch({ t: "setPark", id: pid, patch: { locked } })}
                  onOpen={(pid, part) => { setOpenDay(null); setParkRow({ id: pid, part }); setOpen(o => (o?.kind === "park" && o.id === pid && parkRow?.part === part ? null : { kind: "park", id: pid })); }}
                  onDay={toggleDay} />
                {/* a park, opened: under its name, on the line it was opened from */}
                {openPark && (
                  <Pop name="park" sheet={!roomy} width={540} align="start" at={`${parkLine(openPark.id)} [data-name]`} or={`[data-gridrow="${openPark.id}"] [data-name]`} onAway={() => setOpen(null)}>
                    <ParkPanel key={openPark.id} card planId={id!} park={openPark} has={parkDays[openPark.id]?.length ?? 0} dispatch={dispatch} onClose={() => setOpen(null)} />
                  </Pop>
                )}
                {/* a day, opened from its date: beside the day, the cursor in its notes; on a phone it comes up from the foot of the screen */}
                {dayOpen && <Pop name="day" sheet={!roomy} focus width={440} side="beside" at={`[data-head][data-date="${dayOpen}"]`} onAway={() => setOpenDay(null)}><div data-daypanel>{fold(dayOpen, true)}</div></Pop>}
                <div className={`mt-4 flex flex-wrap items-center gap-x-8 gap-y-2 border-t ${HAIR} py-3.5`}>
                  <AddPark near={tripCentre()} has={feed => plan.parks.some(p => p.feed === feed)} onAdd={addPark} />
                  {autoParks.length > 0 && <button type="button" data-auto onClick={autoPlace} title="Puts every park that is not locked, and whose crowds we know, on its quietest open days" className="text-sm font-semibold text-brand transition-colors hover:text-brand-light cursor-pointer">Place on the quietest days</button>}
                </div>
              </div>
            )}

            {view === "stays" && (
              <div data-stays className="pl-in">
                <Route plan={plan} days={days} periods={periods} moves={moves} hue={cityHue} badge={badge} took={legTime} dispatch={dispatch} dispatchAll={dispatchAll}
                  openStay={open?.kind === "stay" ? open.id : null} onStay={sid => setOpen(o => (o?.kind === "stay" && o.id === sid ? null : { kind: "stay", id: sid }))}
                  openLeg={open?.kind === "item" ? open.id : null} onLeg={lid => setOpen(o => (o?.kind === "item" && o.id === lid ? null : { kind: "item", id: lid }))} />
              </div>
            )}

            {view === "todo" && <TodoView key={id} plan={plan} todos={todos} periods={periods} hue={cityHue} badge={badge} dispatch={dispatch} onGo={goTodo} />}

            {view === "notes" && notesView()}

            <div className="mt-14 flex flex-wrap gap-x-6 gap-y-2">
              <TextButton onClick={async () => { await navigator.clipboard.writeText(planAsText(plan)); setCopied(true); window.setTimeout(() => setCopied(false), 1600); }}>{copied ? "Copied" : "Copy as text"}</TextButton>
              <button type="button" onClick={remove} className="text-sm font-semibold text-slate-400 hover:text-[#F87171] transition-colors cursor-pointer">Delete this trip</button>
              {plan.parks.some(p => p.feed.includes("qt:")) && <a href="https://queue-times.com" target="_blank" rel="noopener noreferrer" className="ml-auto text-sm text-slate-400 hover:text-white">Crowd levels powered by Queue-Times.com</a>}
            </div>
          </>
        )}
      </div>

      {/* the map, when it is open: beside the plan on a wide screen, where it stays while the plan scrolls */}
      {beside && <aside className="sticky top-4 mr-8 mt-4 h-[min(760px,calc(100dvh-2rem))] min-w-0 self-start overflow-hidden rounded-lg">{map}</aside>}
    </div>
  );
}

// ---- adding ---------------------------------------------------------------------------

/** What the search for a park finds: a park the feeds know (`feed`: its hours and crowds come with it), or a place found by its name. */
type ParkHit = { name: string; where: string; feed?: string; lat?: number; lng?: number };
/** Lower case, no accents, words a space apart: how a search is compared with a name. */
const plain = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * A park is searched for and picked from what is found, so it is on the trip under its real name
 * and in the right place: first among the parks whose hours and crowds we can read; when it is
 * not there, everywhere (asked for, by name). One that is found nowhere can be added as typed.
 * The box stays open for the next park.
 */
function AddPark({ near, has, onAdd }: { near: string; has: (feed: string) => boolean; onAdd: (hit: ParkHit) => void }) {
  const [on, setOn] = useState(false);
  const [q, setQ] = useState("");
  const [feeds, setFeeds] = useState<{ key: string; name: string; where: string }[] | null>(null);
  /** The search everywhere: what was asked for, and what came back (null while it looks). */
  const [wide, setWide] = useState<{ q: string; hits: ParkHit[] | null } | null>(null);
  const [at, setAt] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (on && !feeds) api<{ parks: { key: string; name: string; where: string }[] }>("/api/live-parks").then(r => setFeeds(r.parks)).catch(() => setFeeds([]));
  }, [on, feeds]);
  if (!on) return <TextButton className="ml-1" onClick={() => setOn(true)}><Plus size={15} strokeWidth={3} />Add a park</TextButton>;

  const typed = q.trim(), words = plain(typed).split(" ").filter(Boolean);
  const listed: ParkHit[] = typed.length < 2 || !words.length ? [] : (feeds ?? [])
    .filter(f => !has(f.key) && words.every(w => { const t = plain(`${f.name} ${f.where}`); return t.includes(w) || t.replace(/ /g, "").includes(w); }))
    .sort((a, b) => Number(!plain(a.name).startsWith(words[0])) - Number(!plain(b.name).startsWith(words[0])) || a.name.length - b.name.length || a.name.localeCompare(b.name))
    .slice(0, 8).map(f => ({ name: f.name, where: f.where, feed: f.key }));
  const asked = wide && wide.q === typed ? wide : null;
  const rows = [...listed, ...(asked?.hits ?? [])];
  const close = () => { setQ(""); setWide(null); setAt(0); setOn(false); };
  const pick = (hit: ParkHit) => { onAdd(hit); setQ(""); setWide(null); setAt(0); input.current?.focus(); };
  const search = async () => {
    if (typed.length < 3) return;
    setWide({ q: typed, hits: null });
    const r = await api<{ hits?: ParkHit[] }>(`/api/planner/geo?kind=find&q=${encodeURIComponent(typed)}${near}`).catch(() => ({ hits: [] as ParkHit[] }));
    setWide(cur => (cur?.q === typed ? { q: typed, hits: r.hits ?? [] } : cur));
  };
  const quiet = "rounded-[4px] px-2 py-1.5 text-left font-semibold text-brand transition-colors hover:text-brand-light cursor-pointer";
  return (
    <form data-addpark onSubmit={e => { e.preventDefault(); if (rows[at]) pick(rows[at]); else search(); }} className="ml-1 basis-full">
      <div className="flex max-w-md items-center gap-4">
        <input ref={input} autoFocus value={q} onChange={e => { setQ(e.target.value); setAt(0); }} placeholder="Search for a park" aria-label="Search for a park"
          onKeyDown={e => {
            if (e.key === "Escape") close();
            else if (e.key === "ArrowDown") { e.preventDefault(); setAt(a => Math.min(a + 1, Math.max(0, rows.length - 1))); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setAt(a => Math.max(a - 1, 0)); }
          }}
          className="min-w-0 flex-1 border-b border-brand bg-transparent py-1.5 text-sm font-semibold text-white outline-none placeholder:text-slate-400" />
        <button type="button" onClick={close} className="shrink-0 text-sm font-semibold text-white transition-colors hover:text-brand-light cursor-pointer">Done</button>
      </div>
      {typed.length >= 2 && (
        <div data-hits className="mt-1.5 flex max-w-md flex-col text-sm">
          {!feeds && <span className="px-2 py-1.5 text-slate-400">Looking…</span>}
          {rows.map((h, n) => (
            <button key={`${h.feed ?? ""}:${h.name}:${h.where}:${n}`} type="button" data-hit={h.name} onClick={() => pick(h)} onMouseEnter={() => setAt(n)}
              className={`flex w-full items-baseline justify-between gap-4 rounded-[4px] px-2 py-1.5 text-left transition-colors cursor-pointer ${n === at ? "bg-white/[0.08]" : ""}`}>
              <b className="min-w-0 truncate text-white">{h.name}</b>
              <span className="shrink-0 text-[13px] text-[#9aabc2]">{h.where}</span>
            </button>
          ))}
          {feeds && !asked && typed.length >= 3 && (
            <button type="button" data-wide onClick={search} className={quiet}>{listed.length ? "Not here? " : "Not on the list. "}Search for “{typed}” everywhere</button>
          )}
          {asked && !asked.hits && <span className="px-2 py-1.5 text-slate-400">Searching…</span>}
          {asked?.hits && !asked.hits.length && <span className="px-2 py-1.5 text-[#cbd5e1]">Nothing found for “{typed}”.</span>}
          {asked?.hits && <button type="button" data-astyped onClick={() => pick({ name: typed, where: "" })} className={quiet}>Add “{typed}” as typed</button>}
        </div>
      )}
    </form>
  );
}

// ---- a line of a day, opened: a second park, a second note (a journey has its own: LegEditor) ----

function ItemEditor({ item, dispatch, onClose }: { item: PlanItem; dispatch: Dispatch; onClose: () => void }) {
  const set = (patch: Partial<PlanItem>) => dispatch({ t: "setItem", id: item.id, patch });
  return (
    <div data-edit={item.id} className="flex flex-col gap-3 pb-4 pl-1 pr-2 pt-2.5">
      {item.kind === "park" && (
        <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
          <Labelled label="Opens"><Field type="time" value={item.open ?? ""} onCommit={v => set({ open: v })} label="Opens" /></Labelled>
          <Labelled label="Closes"><Field type="time" value={item.close ?? ""} onCommit={v => set({ close: v })} label="Closes" /></Labelled>
        </div>
      )}
      <Field multiline autoFocus={item.kind === "note" && !item.text} value={item.text ?? ""} placeholder={item.kind === "note" ? "What happens" : "Note"} onCommit={v => set({ text: v })} className="text-[15px] leading-snug" />
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1"><Field value={item.url ?? ""} placeholder="Link" onCommit={v => set({ url: v })} className="text-sm" /></div>
        {item.url && <a href={item.url} target="_blank" rel="noopener noreferrer" aria-label="Open link" className="text-brand hover:text-brand-light"><ExternalLink size={16} strokeWidth={2.5} /></a>}
      </div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <button type="button" onClick={() => { dispatch({ t: "removeItem", id: item.id }); onClose(); }} className="text-sm font-semibold text-[#cbd5e1] hover:text-[#F87171] cursor-pointer">Remove</button>
        <button type="button" onClick={onClose} className="ml-auto text-sm font-semibold text-white hover:text-brand-light cursor-pointer">Done</button>
      </div>
    </div>
  );
}

/** A park, opened under the grid: its tickets, its name, where its hours come from. */
function ParkPanel({ planId, park, has, card = false, dispatch, onClose }: { planId: number; park: PlanPark; /** How many days the park has in the plan. */ has: number; /** It lies on a card over the page. */ card?: boolean; dispatch: Dispatch; onClose: () => void }) {
  const [feeds, setFeeds] = useState<{ key: string; name: string; where: string }[] | null>(null);
  useEffect(() => { api<{ parks: { key: string; name: string; where: string }[] }>("/api/live-parks").then(r => setFeeds(r.parks)).catch(() => setFeeds([])); }, []);
  const id = park.id;
  return (
    <div data-parkpanel={id} className={card ? "pl-in bg-[#131f35] px-4 pb-3.5 pt-3.5" : `mt-5 border-t ${HAIR} pb-2 pt-4`}>
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="min-w-0 truncate text-xl font-black tracking-[-0.4px] text-white">{park.name}</h2>
        <button type="button" onClick={onClose} className="shrink-0 text-sm font-semibold text-white hover:text-brand-light cursor-pointer">Done</button>
      </div>
      <div className="mt-3 flex max-w-xl flex-col gap-3">
        {/* a day that lost its place (the day became a rest day): it gets a new day in the grid, or it is not needed */}
        {park.spare ? (
          <div data-spare className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-baseline gap-3">
            <span className="text-sm text-slate-400">Days</span>
            <span className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm">
              <b className="text-[#F87171]">{park.spare === 1 ? "A day is" : `${park.spare} days are`} not placed</b>
              {has > 0 && <TextButton onClick={() => dispatch({ t: "setPark", id, patch: { spare: 0 } })}>{has} {has === 1 ? "day is" : "days are"} enough</TextButton>}
            </span>
          </div>
        ) : null}
        <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-start gap-3"><span className="text-sm text-slate-400">Tickets</span><Tickets planId={planId} park={park} dispatch={dispatch} /></div>
        <Labelled label="Name"><Field value={park.name} onCommit={v => v.trim() && dispatch({ t: "setPark", id, patch: { name: v } })} label="Name" /></Labelled>
        <Labelled label="Hours from">
          <select aria-label="Hours and crowds from" value={park.feed} onChange={e => dispatch({ t: "setPark", id, patch: { feed: e.target.value } })}
            className={`w-full border-b ${HAIR} bg-transparent py-1.5 text-white outline-none focus:border-brand cursor-pointer`} style={{ colorScheme: "dark" }}>
            <option value="">Nowhere (we type them in)</option>
            {park.feed && !feeds?.some(f => f.key === park.feed) && <option value={park.feed}>{park.name}</option>}
            {(feeds ?? []).map(f => <option key={f.key} value={f.key}>{f.name}{f.where ? `, ${f.where}` : ""}</option>)}
          </select>
        </Labelled>
      </div>
      <div className="mt-5">
        <button type="button" onClick={() => { dispatch({ t: "removePark", id }); onClose(); }} className="text-sm font-semibold text-[#cbd5e1] hover:text-[#F87171] cursor-pointer">Take off the trip</button>
      </div>
    </div>
  );
}

function NewTrip({ onCreate, onClose }: { onCreate: (p: Plan) => Promise<void>; onClose?: () => void }) {
  const [title, setTitle] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [busy, setBusy] = useState(false);
  const [booked, setBooked] = useState<{ id: number; country: string[]; parks: string[]; startDate: string; endDate: string }[]>([]);
  useEffect(() => {
    api<{ trips: { id: number; country: string[]; parks: string[]; startDate: string; endDate: string }[] }>("/api/trips")
      .then(r => setBooked(r.trips.filter(t => isDate(t.endDate) && isDate(t.startDate) && t.endDate >= todayIso()))).catch(() => undefined);
  }, []);
  const go = async (draft: Plan) => { setBusy(true); try { await onCreate(draft); } finally { setBusy(false); } };
  const ok = title.trim() && isDate(start) && isDate(end) && end >= start;
  return (
    <div data-new className="max-w-xl pt-4">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-3xl font-black text-white">New trip</h2>
        {onClose && <button type="button" onClick={onClose} className="text-sm font-semibold text-white hover:text-brand-light cursor-pointer">Cancel</button>}
      </div>
      {booked.length > 0 && (
        <div className={`mt-5 border-t ${HAIR}`}>
          {booked.map(t => (
            <button key={t.id} type="button" disabled={busy} onClick={() => { const p = emptyPlan(`${t.country.join(" & ")} ${t.startDate.slice(0, 4)}`, t.startDate, t.endDate); p.parks = t.parks.map(name => ({ id: newId(), name, feed: "" })); go(p); }}
              className={`flex w-full items-baseline justify-between gap-3 border-b ${HAIR} py-3 text-left cursor-pointer hover:bg-white/[0.04]`}>
              <span className="min-w-0"><span className="font-bold text-white">{t.country.join(" & ")}</span><span className="ml-2 text-sm text-slate-300">{t.parks.join(", ")}</span></span>
              <span className="shrink-0 text-sm text-slate-300 tabular-nums">{dayMonth(t.startDate)} – {dayMonth(t.endDate)}</span>
            </button>
          ))}
        </div>
      )}
      <form className="mt-6 flex flex-col gap-3" onSubmit={e => { e.preventDefault(); if (ok) go(emptyPlan(title.trim(), start, end)); }}>
        <input value={title} onChange={e => setTitle(e.target.value)} placeholder="Name of the trip" aria-label="Name of the trip" className={`w-full border-b ${HAIR} bg-transparent py-2 text-xl font-bold text-white outline-none placeholder:text-slate-400 focus:border-brand`} />
        <div className="grid grid-cols-2 gap-4">
          <Field type="date" value={start} onCommit={setStart} label="First day" placeholder="First day, DD-MM-YYYY" className="!py-2" />
          <Field type="date" value={end} onCommit={setEnd} label="Last day" placeholder="Last day, DD-MM-YYYY" className="!py-2" />
        </div>
        <button type="submit" disabled={!ok || busy} className="mt-3 rounded-xl bg-brand px-6 py-3 font-bold text-white transition-colors hover:bg-brand-light disabled:opacity-40 cursor-pointer disabled:cursor-default">Start planning</button>
      </form>
    </div>
  );
}
