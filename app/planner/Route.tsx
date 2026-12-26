"use client";

import { Fragment, useRef } from "react";
import { BedDouble, Plus } from "lucide-react";
import { dayMonth, newId, weekday, type Plan, type PlanItem, type PlanOp, type PlanStay, type TravelMode } from "@/app/lib/tripPlan";
import { goes, periodName, type Move, type Period, type Span } from "@/app/lib/tripStays";
import { HAIR, KIND_COLOR, MODE_ICON, Pop, useWide, type Dispatch } from "./parts";
import { CityHead, DAY_ROW, HomeDot, lastCol, MUTED, RED, ROUTE, RouteLine, routeStyle, UNDER, underCity, wayTo } from "./routeParts";
import { AddStay, roomOps, StayEditor, type StayPatch } from "./Stays";
import { LegEditor, PURPLE } from "./Travels";

// Where we sleep and how we get around: the second step, after the parks. The trip is one line:
// home, the cities in the order we are in them, home. A city is its name, its nights and its dates.
//
// Under a city, as part of it: the places we sleep there, by name. Nights we have said nothing
// about yet are a city of their own with no name ("No stay yet"): nothing is guessed for them.
// "Add a stay" under it opens them as the stay they will be, to say the place, the city, and from
// which day to which; the first thing that is said makes the stay.
//
// Above the line, between two cities: the journeys from the one to the other, each with its day,
// how long it takes and when. A move between cities that has no journey stands there too, in red.
// No journey is asked for to or from nights without a stay. So what is above the line is moving,
// what is under it is staying.
//
// Under the places, as a list of its own: the days we are in the city, from top to bottom. A day
// in a park says how we get to the park, when we have planned that; nothing says we have to. The
// days between them (a rest day, the day we arrive) stand there too, quiet, so the stay is read
// whole.
//
// A journey says how long it takes and when. One that names another place than the city it takes
// us to (we go by way of another town) says its own two ends.
//
// A click on a place, a journey or a day in a park opens it to be filled out: as a card under the
// thing that was clicked, and nothing else moves. On a narrow screen the line runs from top to
// bottom, and what is opened stands in the page.

/** What stands under a city: a stay, or (`gap`) nights without one. */
type Bed = { stay: PlanStay; gap: Span | null };
/** A move between cities that has no journey yet. `draft`: the journey it will be, not made until something is filled out. */
type Missing = { move: Move; draft: PlanItem };
/**
 * A day we go somewhere. `name`: what the day is when it is not a day in a park. `fresh`: on a day
 * in a city, the journey that is filled out next (the way to the park), not made until something
 * is filled out.
 */
type TravelDay = { date: string; name: string; parks: Move[]; legs: PlanItem[]; missing: Missing[]; fresh: PlanItem | null };
/** A city of the trip: where we sleep, the days of getting to it, the days we go somewhere while we are there, and (`quiet`) its other days. */
type Stop = { period: Period; color: string; beds: Bed[]; arrive: TravelDay[]; days: TravelDay[]; quiet: string[] };
/** A day that says it is a day off. */
const REST = /^(sightseeing( \/ chill)?|rest day)$/i;

const on = (d: string) => `${weekday(d)} ${dayMonth(d)}`;
const short = (d: string) => `${weekday(d).slice(0, 2)} ${Number(d.slice(8))}`;
const times = (i: PlanItem) => (i.dep && i.arr ? `${i.dep} – ${i.arr}` : i.dep || (i.arr ? `arr. ${i.arr}` : ""));
const route = (i: PlanItem) => `${i.from || "…"} → ${i.to || "…"}`;
/** What a day in a city is: its parks, else its first line. */
const what = (day: TravelDay) => day.parks.map(m => m.to).join(" + ") || day.name || "Journey";

export default function Route({ plan, days, periods, moves, hue, badge, openStay, openLeg, dispatch, dispatchAll, took, onStay, onLeg, footer }: {
  plan: Plan; days: string[]; periods: Period[]; moves: Move[];
  /** A city's colour, by the key of its period. */
  hue: (cityKey: string) => string;
  /** A park's number in the park's colour, as the other pages show it. */
  badge: (park: string | undefined, small?: boolean) => React.ReactNode;
  openStay: string | null; openLeg: string | null;
  dispatch: Dispatch; dispatchAll: (ops: PlanOp[]) => void;
  /** How long a journey takes, in words. */
  took: (item: PlanItem) => string;
  /** A stay, or a journey, opens to be filled out, or closes. */
  onStay: (id: string) => void; onLeg: (id: string) => void;
  /** What else stands under the line, after "Add a stay" and "Add a journey". */
  footer?: React.ReactNode;
}) {
  /** The line runs from left to right: what is opened lies on a card under what was clicked. */
  const wide = useWide("(min-width: 1280px)");
  /** On a phone what is opened comes up from the foot of the screen. Between the two it stands in the page, under what was clicked. */
  const phone = useWide("(max-width: 639px)");
  const lifted = wide || phone;
  const show = (sel: string, focus = false, block: ScrollLogicalPosition = "center") => window.setTimeout(() => {
    const el = document.querySelector<HTMLElement>(sel);
    el?.scrollIntoView({ behavior: "smooth", block });
    if (focus) el?.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true });
  }, 60);

  // ---- where we sleep ----
  // Nights without a stay have the id the stay will have, so what is open stays open when the
  // stay is made.
  const bedIds = useRef(new Map<string, string>());
  const bedId = (from: string) => {
    let id = bedIds.current.get(from);
    if (!id || plan.stays.some(s => s.id === id)) { id = newId(); bedIds.current.set(from, id); }
    return id;
  };
  const bedsOf = (p: Period): Bed[] => [
    ...p.stays.map(stay => ({ stay, gap: null })),
    ...p.gaps.map(g => ({ stay: { id: bedId(g.from), city: "", name: "", from: g.from, to: g.to }, gap: g })),
  ].sort((a, b) => a.stay.from.localeCompare(b.stay.from));
  const beds = new Map(periods.map(p => [p.key, bedsOf(p)]));
  /** Nights without a stay, as the stays they will be. */
  const drafts = [...beds.values()].flat().filter(b => b.gap).map(b => b.stay);
  /** Stays on no night of the trip: outside its dates. */
  const strays = plan.stays.filter(s => !periods.some(p => p.stays.includes(s)));
  /** The stay that is open, made or not. */
  const stayOpen = plan.stays.find(s => s.id === openStay) ?? drafts.find(s => s.id === openStay) ?? null;
  /** Other nights for a stay: it gets them, and the stays it now lies over make room. One step. */
  const dates = (s: PlanStay, from: string, to: string) => {
    if (!(from < to) || (from === s.from && to === s.to)) return;
    dispatchAll(roomOps(plan.stays, s, from, to, false));
  };
  /** Something is said of nights without a stay (the place, the city, from which day to which): that makes the stay, on those nights. */
  const make = (s: PlanStay, patch: StayPatch) => {
    if (plan.stays.some(x => x.id === s.id)) { dispatch({ t: "setStay", id: s.id, patch }); return; }
    const stay: PlanStay = { ...s, ...patch, lat: undefined, lng: undefined };
    if (stay.from < stay.to) dispatchAll(roomOps(plan.stays, stay, stay.from, stay.to, true));
  };
  /** A place we sleep, by name: a click opens it to be changed. `when`: its days, where the city has more than one place. */
  const place = (s: PlanStay, color: string, when: string) => {
    const hotel = s.name.trim(), isOpen = openStay === s.id;
    return (
      <button key={s.id} type="button" data-stay={s.id} data-from={s.from} data-opens="stay" aria-expanded={isOpen} title="Change it" onClick={() => { onStay(s.id); if (!isOpen) show(`[data-stayedit="${s.id}"]`, !hotel && !phone, "nearest"); }}
        className={`inline-flex max-w-full items-center gap-1.5 rounded-[5px] px-2 py-[4px] text-left text-[14px] transition-colors cursor-pointer ${isOpen ? "bg-[#22344f]" : "hover:bg-white/[0.08]"}`}>
        <BedDouble size={15} strokeWidth={2.4} className="shrink-0" style={{ color: hotel ? color : "#64779a" }} />
        <b className={`min-w-0 [overflow-wrap:anywhere] ${hotel ? (isOpen ? "text-brand-light" : "text-white") : "text-[#7d90ac]"}`}>{hotel || "Hotel or Airbnb"}</b>
        {when && <span className="shrink-0 text-[12.5px] tabular-nums" style={{ color: MUTED }}>{when}</span>}
      </button>
    );
  };
  const stayEditor = (s: PlanStay) => {
    const draft = drafts.includes(s);
    return (
      <StayEditor stay={s} days={days} draft={draft} onSet={patch => (draft ? make(s, patch) : dispatch({ t: "setStay", id: s.id, patch }))} onDates={(from, to) => (draft ? make(s, { from, to }) : dates(s, from, to))}
        onRemove={() => { dispatch({ t: "removeStay", id: s.id }); onStay(s.id); }} onClose={() => onStay(s.id)} />
    );
  };

  // ---- how we get around ----
  const legsOn = (d: string) => (plan.days[d] ?? []).filter(i => i.kind === "travel");
  // A journey that is not made yet (a move that has none, the way to a park) has the id the journey
  // will have, so what is open stays open when it is made. Once it is made, the next one gets a new id.
  const legIds = useRef(new Map<string, string>()), sent = useRef(new Set<string>());
  const draft = (key: string, mode: TravelMode, from: string, to: string): PlanItem => {
    let id = legIds.current.get(key);
    if (!id || sent.current.has(id) || Object.values(plan.days).some(list => list.some(i => i.id === id))) { id = newId(); legIds.current.set(key, id); }
    return { id, kind: "travel", mode, from, to };
  };
  /** A journey opens to be filled out, and comes on screen; a second click closes it. */
  const open = (id: string) => { onLeg(id); if (id !== openLeg) show(`[data-legedit="${id}"]`, false, "nearest"); };
  const add = (date: string) => {
    const item: PlanItem = { id: newId(), kind: "travel", mode: "train", from: "", to: "" };
    dispatch({ t: "addItem", date, item });
    onLeg(item.id);
    show(`[data-legedit="${item.id}"]`, true);
  };
  /** Something of a journey is filled out. One that is not made yet is made by it (an empty `patch`: as it stands). */
  const set = (day: TravelDay, item: PlanItem, patch: Partial<PlanItem>) => {
    if (day.legs.some(i => i.id === item.id) || sent.current.has(item.id)) { if (Object.keys(patch).length) dispatch({ t: "setItem", id: item.id, patch }); return; }
    sent.current.add(item.id);
    dispatch({ t: "addItem", date: day.date, item: { ...item, ...patch } });
  };

  const mine = moves.filter(m => days.includes(m.date));
  const mustOn = (d: string) => mine.filter(m => m.date === d && m.kind !== "trip"), parksOn = (d: string) => mine.filter(m => m.date === d && m.kind === "trip");
  const moveDates = new Set(mine.filter(m => m.kind !== "trip").map(m => m.date)), parkDates = new Set(mine.filter(m => m.kind === "trip").map(m => m.date));
  /** What a day is, when it is not a day in a park: its first line. */
  const dayName = (d: string) => ((plan.days[d] ?? []).find(i => i.kind === "note")?.text ?? "").split("\n")[0];
  /**
   * On the day of a move between cities that is a day in a park too: the journey is the way to the park, not the move
   * (unless the park carries the name of the city we move to). One to a park is never the way home.
   */
  const toPark = (d: string, i: PlanItem) => !!i.to?.trim() && parksOn(d).some(m => goes(i.to, m.to))
    && !mustOn(d).some(m => m.kind !== "leave" && !!m.toPlace && goes(i.to, m.toPlace));
  /** A day between cities: its journeys, and the moves that have none. */
  const between = (d: string): TravelDay => ({
    date: d, name: dayName(d), parks: [], legs: legsOn(d).filter(i => !toPark(d, i)), fresh: null,
    missing: mustOn(d).filter(m => !m.done).map(move => ({ move, draft: draft(move.key, move.kind === "move" ? "train" : "flight", move.fromPlace, move.toPlace) })),
  });
  /** A day in a city: its parks, and its journeys. */
  const inCity = (d: string): TravelDay => {
    const parks = parksOn(d), way = parks.find(m => !m.done);
    return { date: d, name: dayName(d), parks, legs: legsOn(d).filter(i => !moveDates.has(d) || toPark(d, i)), missing: [], fresh: draft(`way:${d}`, "train", way?.fromPlace ?? "", way?.toPlace ?? "") };
  };
  /** Days with a journey that is neither a move between cities nor on a day in a park. */
  const loose = days.filter(d => legsOn(d).length > 0 && !moveDates.has(d) && !parkDates.has(d));
  /** The first city we have entered: getting there is the journey to it. */
  const firstCity = periods.find(p => !p.empty);
  const stops: Stop[] = periods.map((p, n) => {
    const move = p.empty ? undefined : mine.find(m => m.key === (p === firstCity ? "arrive" : `move:${p.from}`)), prev = periods[n - 1];
    // On the way here: the day of the move, and the journeys on days after the last city and before this one.
    const way = [...(move ? [move.date] : []), ...loose.filter(d => d < p.from && (!prev || d >= prev.to))];
    const here = [...p.parks.flatMap(v => v.days).filter(d => days.includes(d)), ...loose.filter(d => p.from <= d && d < p.to)];
    // Its other days: every day we wake up to a night here that is neither a day in a park nor a day with a journey of its own.
    const quiet = days.filter(d => p.from <= d && d < p.to && !parkDates.has(d) && !loose.includes(d));
    return { period: p, color: p.empty ? RED : hue(p.cityKey), beds: beds.get(p.key) ?? [], arrive: [...new Set(way)].sort().map(between), days: [...new Set(here)].sort().map(inCity), quiet };
  });
  const last = periods[periods.length - 1], home = mine.find(m => m.kind === "leave");
  /** The days of getting home. */
  const leave = [...new Set([...(home ? [home.date] : []), ...loose.filter(d => !last || d >= last.to)])].sort().map(between);

  /** The journey of a day that is open, made or not. */
  const openIn = (day: TravelDay) => day.legs.find(i => i.id === openLeg) ?? day.missing.find(x => x.draft.id === openLeg)?.draft ?? (day.fresh?.id === openLeg ? day.fresh : null);
  /** A click on a day in a city: its journey opens (without one: the way there, to fill out); a second click closes it. */
  const toggle = (day: TravelDay) => { const id = openIn(day)?.id ?? day.legs[0]?.id ?? day.fresh?.id; if (id) open(id); };
  /** Whether something on the line is open: it stands under the places, and the days in the parks a row further down. */
  const anyOpen = (!!stayOpen && !strays.includes(stayOpen)) || [...stops.flatMap(s => [...s.arrive, ...s.days]), ...leave].some(openIn);
  const OPEN_ROW: React.CSSProperties = { gridColumn: "1 / -1", gridRow: 4 };
  /** What is open, as a card under the thing that was clicked (wide screen): set while the line is put together. */
  let card: React.ReactNode = null;

  /**
   * The day that is open: what it is, and its journey to fill out. A day with more journeys than
   * one says which; a day in a city can get another (`more`). `at`: the thing it was opened from.
   */
  const panel = (day: TravelDay, title: string, more: boolean, at: (item: PlanItem) => string) => {
    const item = openIn(day);
    if (!item) return null;
    const pick = "inline-flex items-center gap-1.5 rounded-[5px] px-2 py-[3px] text-[13px] font-semibold transition-colors cursor-pointer";
    const body = (
      <div data-legpanel className="rounded-[6px] bg-[#16253f]">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 px-3.5 pt-3 text-sm sm:px-4">
          <span className="mr-1 tabular-nums" style={{ color: MUTED }}>{on(day.date)} · <b className="text-white">{title}</b></span>
          {day.legs.length > 1 && day.legs.map(i => {
            const Icon = MODE_ICON[i.mode ?? "train"];
            return <button key={i.id} type="button" aria-pressed={openLeg === i.id} onClick={() => { if (openLeg !== i.id) onLeg(i.id); }} className={`${pick} ${openLeg === i.id ? "bg-[#22344f] text-white" : "text-[#cbd5e1] hover:bg-white/[0.08] hover:text-white"}`}><Icon size={13} strokeWidth={2.4} style={{ color: PURPLE }} />{route(i)}</button>;
          })}
          {more && day.legs.length > 0 && day.fresh && openLeg !== day.fresh.id && (
            <button type="button" data-another onClick={() => onLeg(day.fresh!.id)} className={`${pick} text-brand hover:text-brand-light`}><Plus size={13} strokeWidth={3} />Journey</button>
          )}
        </div>
        <LegEditor key={item.id} item={item} draft={!day.legs.includes(item)} took={took(item)} onSet={patch => set(day, item, patch)} onRemove={() => dispatch({ t: "removeItem", id: item.id })} onClose={() => onLeg(item.id)} />
      </div>
    );
    if (!lifted) return <div style={OPEN_ROW}>{body}</div>;
    card = <Pop name="leg" sheet={phone} width={540} at={at(item)} onAway={() => onLeg(item.id)}>{body}</Pop>;
    return null;
  };
  /** Where a journey between two cities stands on the line: its own mark, or the mark of the move it will be the journey of. */
  const onLine = (day: TravelDay) => (item: PlanItem) => { const m = day.missing.find(x => x.draft.id === item.id); return m && !day.legs.includes(item) ? `[data-missing="${m.move.key}"]` : `[data-leg="${item.id}"]`; };

  // ---- between two cities: the journeys from the one to the other; each stands on the line, and is written above it ----
  const mark = "group flex items-center gap-2.5 text-left cursor-pointer xl:flex-col-reverse xl:gap-1.5 xl:text-center";
  const disc = "flex h-[28px] w-[28px] shrink-0 items-center justify-center rounded-full ring-4 ring-[#0f172a] transition-colors";
  const says = "flex min-w-0 flex-wrap items-baseline gap-x-2 leading-snug xl:flex-col xl:flex-nowrap xl:items-center xl:gap-0";
  const hop = (list: TravelDay[], n: number, from: string, to: string, fromCity: string, toCity: string) => (
    <Fragment key={`hop${n}`}>
      <div data-hop className="relative z-[1] flex flex-wrap items-start gap-x-5 gap-y-2 xl:flex-nowrap xl:items-end xl:justify-center xl:gap-x-3 xl:self-end" style={{ gridColumn: wayTo(n), gridRow: 1 }}>
        {list.flatMap(day => [
          ...day.legs.map(item => {
            const Icon = MODE_ICON[item.mode ?? "train"], isOpen = openLeg === item.id, long = took(item), when = times(item);
            // It names another place than the two cities it stands between: it says its own two ends.
            const other = !goes(item.from, fromCity) || !goes(item.to, toCity);
            return (
              <button key={item.id} type="button" data-leg={item.id} data-travelday={day.date} data-opens="leg" aria-expanded={isOpen} title={route(item)} onClick={() => open(item.id)} className={mark}>
                <span className={`${disc} ${isOpen ? "bg-[#4a3d8f]" : "bg-[#2b2350] group-hover:bg-[#382d68]"}`}><Icon size={15} strokeWidth={2.4} style={{ color: PURPLE }} /></span>
                <span className={says}>
                  <b className="text-[13.5px] tabular-nums text-white">{dayMonth(day.date)}</b>
                  {other && <span data-ends className="whitespace-nowrap text-[13px] font-semibold text-white">{route(item)}</span>}
                  {long && <span className="whitespace-nowrap text-[13px] font-bold tabular-nums" style={{ color: PURPLE }}>{long}</span>}
                  {when && <span className="whitespace-nowrap text-[12.5px] tabular-nums" style={{ color: MUTED }}>{when}</span>}
                </span>
              </button>
            );
          }),
          ...day.missing.map(x => {
            const isOpen = openLeg === x.draft.id;
            return (
              <button key={x.move.key} type="button" data-missing={x.move.key} data-travelday={day.date} data-opens="leg" aria-expanded={isOpen} title="No journey yet: click to fill it out" onClick={() => open(x.draft.id)} className={mark} style={{ color: RED }}>
                <span className={`${disc} border border-dashed border-current ${isOpen ? "bg-[#22344f]" : "bg-[#0f172a] group-hover:bg-[#1e293b]"}`}><Plus size={14} strokeWidth={3} /></span>
                <span className={says}>
                  <b className="text-[13.5px] tabular-nums">{dayMonth(day.date)}</b>
                  <span className="whitespace-nowrap text-[13px] font-bold">No journey</span>
                </span>
              </button>
            );
          }),
        ])}
      </div>
      {list.map(day => <Fragment key={day.date}>{panel(day, `${from} → ${to}`, false, onLine(day))}</Fragment>)}
    </Fragment>
  );

  const line = periods.length > 0 ? (
        <div className="xl:overflow-x-auto xl:pb-2">
          <div className={ROUTE} style={routeStyle(stops.length)}>
            <RouteLine />
            <HomeDot col={1} />
            {stops.map((s, n) => {
              const p = s.period, opened = stayOpen && s.beds.some(b => b.stay === stayOpen) ? stayOpen : null;
              return (
                <Fragment key={p.key}>
                  {hop(s.arrive, n, n ? periodName(stops[n - 1].period) : "Home", periodName(p), n ? stops[n - 1].period.city : "", p.city)}
                  <CityHead period={p} n={n} color={s.color} />
                  {/* where we sleep there: part of the city, not of its parks */}
                  <div data-period={p.key} className="flex flex-col items-start gap-[2px] xl:items-center" style={{ gridColumn: underCity(n), gridRow: 3 }}>
                    {s.beds.map(({ stay, gap }) => (gap ? (
                      // nights without a stay: they open as the stay they will be, its place ready to be typed in
                      <button key={stay.id} type="button" data-stay={stay.id} data-draft="1" data-opens="stay" aria-expanded={openStay === stay.id} onClick={() => { onStay(stay.id); if (openStay !== stay.id) show(`[data-stayedit="${stay.id}"]`, true, "nearest"); }}
                        className={`inline-flex items-center gap-1.5 rounded-[5px] border border-dashed border-current px-2.5 py-[3px] text-[13.5px] font-bold transition-colors cursor-pointer ${openStay === stay.id ? "bg-[#22344f]" : "hover:bg-white/[0.06]"}`} style={{ color: RED }}>
                        <Plus size={13} strokeWidth={3} />Add a stay
                      </button>
                    ) : place(stay, s.color, s.beds.length > 1 ? `${short(stay.from)} – ${short(stay.to)}` : "")))}
                  </div>
                  {opened && !lifted && <div style={OPEN_ROW}>{stayEditor(opened)}</div>}
                  {/* the days in its parks, a list of its own: each opens the way there */}
                  <div data-citydays className={`${UNDER} ${s.days.length + s.quiet.length ? `xl:mx-1.5 xl:border-t ${HAIR} xl:px-0 xl:pt-2.5` : ""}`} style={{ gridColumn: underCity(n), gridRow: anyOpen && !lifted ? 5 : 4 }}>
                    {[...s.days.map(day => ({ date: day.date, day })), ...s.quiet.map(date => ({ date, day: null }))].sort((a, b) => a.date.localeCompare(b.date)).map(({ date, day }) => {
                      // a day that is not a day in a park: what it says it is, quietly. A day off is green, as in the grid of parks.
                      if (!day) {
                        const name = dayName(date);
                        return (
                          <div key={date} data-quietday={date} className="flex w-full items-center gap-2 px-2 py-[2px] text-[13px]">
                            <span className="w-[2.6rem] shrink-0 text-[12.5px] tabular-nums" style={{ color: MUTED }}>{short(date)}</span>
                            <span className="ml-[25px] min-w-0 flex-1 font-semibold [overflow-wrap:anywhere]" style={{ color: REST.test(name.trim()) ? `${KIND_COLOR.free}D0` : MUTED }}>{name}</span>
                          </div>
                        );
                      }
                      const leg = day.legs[0], Icon = leg ? MODE_ICON[leg.mode ?? "train"] : null, isOpen = !!openIn(day);
                      return (
                        <button key={day.date} type="button" data-travelday={day.date} data-opens="leg" aria-expanded={isOpen} onClick={() => toggle(day)}
                          title={leg ? day.legs.map(i => [route(i), times(i)].filter(Boolean).join(" · ")).join("\n") : "Plan the way there"}
                          className={`${DAY_ROW} transition-colors cursor-pointer ${isOpen ? "bg-[#22344f]" : "hover:bg-white/[0.08]"}`}>
                          <span className="w-[2.6rem] shrink-0 text-[12.5px] tabular-nums" style={{ color: MUTED }}>{short(day.date)}</span>
                          {p.parks.filter(v => v.days.includes(day.date)).map(v => <Fragment key={v.park.id}>{badge(v.park.id, true)}</Fragment>)}
                          <span className="min-w-0 flex-1 truncate text-[#e2e8f0]">{what(day)}</span>
                          {leg?.dep && <span className="shrink-0 text-[12.5px] tabular-nums" style={{ color: PURPLE }}>{leg.dep}</span>}
                          {Icon && <Icon size={14} strokeWidth={2.4} className="shrink-0" style={{ color: PURPLE }} />}
                        </button>
                      );
                    })}
                  </div>
                  {s.days.map(day => <Fragment key={day.date}>{panel(day, what(day), true, () => `[data-citydays] [data-travelday="${day.date}"]`)}</Fragment>)}
                </Fragment>
              );
            })}
            {hop(leave, stops.length, last ? periodName(last) : "Home", "Home", last?.city ?? "", "")}
            <HomeDot col={lastCol(stops.length)} />
          </div>
        </div>
  ) : null;
  // A hotel that is open lies on a card under its name.
  if (lifted && stayOpen && !strays.includes(stayOpen)) { const open = stayOpen; card = <Pop name="stay" sheet={phone} width={520} at={`[data-stay="${open.id}"]`} onAway={() => onStay(open.id)}>{stayEditor(open)}</Pop>; }

  return (
    <div data-route className="relative mt-8">
      {!periods.length && <p className={`border-t ${HAIR} py-5 text-sm text-[#cbd5e1]`}>The trip has no nights yet.</p>}
      {line}
      {card}
      {strays.length > 0 && (
        <section data-period="loose" className={`mt-8 border-t ${HAIR} pt-4`}>
          <h3 className="text-[15px] font-black text-white">Outside the dates</h3>
          <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">{strays.map(s => place(s, MUTED, `${s.city ? `${s.city} · ` : ""}${dayMonth(s.from)} – ${dayMonth(s.to)}`))}</div>
          {stayOpen && strays.includes(stayOpen) && <div className="mt-2">{stayEditor(stayOpen)}</div>}
        </section>
      )}
      <div className={`mt-7 flex flex-wrap items-center gap-x-8 gap-y-2 border-t ${HAIR} py-3.5`}>
        <AddStay plan={plan} days={days} dispatchAll={dispatchAll} onAdded={from => show(`[data-stay][data-from="${from}"]`, false, "nearest")} />
        <span className="inline-flex items-center gap-1 text-brand">
          <Plus size={15} strokeWidth={3} />
          <select data-newleg aria-label="Add a journey" value="" onChange={e => { if (e.target.value) add(e.target.value); }} className="bg-transparent text-sm font-semibold text-brand outline-none cursor-pointer" style={{ colorScheme: "dark" }}>
            <option value="">Add a journey</option>
            {days.map(d => <option key={d} value={d}>{on(d)}</option>)}
          </select>
        </span>
        {footer}
      </div>
    </div>
  );
}
