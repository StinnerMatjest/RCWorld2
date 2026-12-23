"use client";

import { useEffect, useState } from "react";
import { Lock, LockOpen, Plus } from "lucide-react";
import { dayMonth, weekday, type Plan, type PlanPark } from "@/app/lib/tripPlan";
import { crowdColor, isWeekend, KIND_COLOR, type DayInfoOf } from "./parts";
import {
  at, cellWidth, CityBand, Count, gridCols, gridCss, GridHead, gridMin, LINE, NONE, SQ, TravelLine, useFresh, useGlide, useSweep, useTicks, useWidth,
  type MissingLeg, type Night, type TravelCell,
} from "./gridParts";

// Every park against every day of the trip: this is where the trip is laid out. A filled square is
// a day in that park, so how many days each park has, and when, is seen at a glance. A click on a
// square puts the park on that day, a click on a filled one takes it off; holding the mouse down
// and sweeping does a run of days in one move. A day holds two parks at the most. A park that is
// locked keeps its days whatever else is clicked.
//
// The lines read from top to bottom in the order of the trip. A park we come back to, with a rest
// day or another park in between, has a line for each visit; the rest days stand between them as
// thinner lines. Above the parks: where we sleep, and the journeys. A click on a date opens that
// day's notes.
//
// The squares can say how busy the park is and when it is open; "Best days" rings each park's
// quietest days.

export type FreeWord = "Sightseeing" | "Rest day";
export type GridRow = { park: string } | "Rest day";
export type GridHours = { min: number; open: string; close: string; guess: boolean } | null;

/** One line: a visit to a park (`part` counts the visits to it) or a stretch of rest days. */
type Row = { kind: "park"; id: string; park: PlanPark; part: number; run: string[]; first: string } | { kind: "rest"; id: string; run: string[]; first: string };
/** The park a row's key stands for. */
const parkIn = (rk: string) => rk.slice(2).split("#")[0];

export default function ParkGrid({ plan, days, parkDays, parkNo, parkColor, dayInfo, hoursAt, openPark, restDays, noted, openDay, nights, travel, missing, onPaint, onEnough, onLock, onOpen, onDay, onLeg, onStays }: {
  plan: Plan; days: string[]; parkDays: Record<string, string[]>; parkNo: Record<string, number>; parkColor: (park: string | undefined) => string;
  dayInfo: DayInfoOf; hoursAt: (park: PlanPark, date: string) => GridHours; openPark: string | null;
  restDays: string[]; noted: ReadonlySet<string>; openDay: string | null; nights: Night[]; travel: Record<string, TravelCell>; missing: Record<string, MissingLeg>;
  /** The days of one row are set (`on`) or cleared, as one step. */
  onPaint: (row: GridRow, dates: string[], on: boolean) => void;
  /** The days a park has are enough: the one that lost its place is not needed. */
  onEnough: (park: string) => void; onLock: (park: string, locked: boolean) => void; onOpen: (park: string) => void;
  onDay: (date: string) => void; onLeg: (date: string, from: string, to: string) => void; onStays: () => void;
}) {
  /** What the squares say: how busy, the hours, both or neither. */
  const [cap, setCap] = useState(true);
  const [hours, setHours] = useState(false);
  const [best, setBest] = useState(false);
  useEffect(() => {
    try {
      setCap(window.localStorage.getItem("planner-grid-cap") !== "0");
      setHours(window.localStorage.getItem("planner-grid-hours") === "1");
      setBest(window.localStorage.getItem("planner-grid-best") === "1");
    } catch { /* private mode */ }
  }, []);
  const keep = (key: string, on: boolean) => { try { window.localStorage.setItem(key, on ? "1" : "0"); } catch { /* private mode */ } };
  const [box, width] = useWidth<HTMLDivElement>();

  const restSet = new Set(restDays);
  const parksOn = (d: string) => plan.parks.filter(p => (parkDays[p.id] ?? []).includes(d));
  const lockedDay = (d: string) => parksOn(d).some(p => p.locked);

  // ---- the rows, in the order of the trip: a line for each visit to a park, the rest days between ----
  // A park's days are one line until something else (a rest day, another park) lies between two of them.
  const inTrip = days.filter(d => restSet.has(d));
  const taken = (d: string, but?: string) => restSet.has(d) || plan.parks.some(p => p.id !== but && (parkDays[p.id] ?? []).includes(d));
  const pieces = (dates: string[], but?: string) => {
    const out: string[][] = [];
    dates.forEach((d, n) => {
      if (n && !days.slice(days.indexOf(dates[n - 1]) + 1, days.indexOf(d)).some(x => (but ? taken(x, but) : plan.parks.some(p => (parkDays[p.id] ?? []).includes(x))))) out[out.length - 1].push(d);
      else out.push([d]);
    });
    return out;
  };
  const rows: Row[] = [];
  plan.parks.forEach((p, n) => {
    const on = (parkDays[p.id] ?? []).filter(d => days.includes(d));
    const runs = pieces(on, p.id);
    if (!runs.length) rows.push({ kind: "park", id: p.id, park: p, part: 1, run: [], first: `9999-${String(n).padStart(3, "0")}` });
    // Two parks that begin on the same day: the one we came to first stands first.
    runs.forEach((run, k) => rows.push({ kind: "park", id: k ? `${p.id}#${k + 1}` : p.id, park: p, part: k + 1, run, first: `${run[0]} ${on[0]} ${String(n).padStart(3, "0")}` }));
  });
  for (const run of pieces(inTrip)) rows.push({ kind: "rest", id: `rest:${run[0]}`, run, first: run[0] });
  // No rest day yet: an empty line to make the first one in.
  if (!inTrip.length) rows.push({ kind: "rest", id: "rest:new", run: [], first: "9999-999" });
  rows.sort((a, b) => a.first.localeCompare(b.first));
  const glide = useGlide(rows.map(r => r.id).join(","));

  const { sweep, square, within } = useSweep((row, a, b, on) => onPaint(row.startsWith("p:") ? { park: parkIn(row) } : "Rest day", days.slice(a, b + 1), on));
  /** What a square shows: while a run is swept, already what it will be. */
  const lit = (row: string, i: number, real: boolean) => {
    if (!sweep || !within(i)) return real;
    const d = days[i], rest = !sweep.row.startsWith("p:");
    if (sweep.row === row) return sweep.on ? real || (rest ? !lockedDay(d) : parksOn(d).length < 2) : false;
    // Another visit to the park that is swept: new days show in the line they are swept in.
    if (!rest && row.startsWith("p:") && parkIn(row) === parkIn(sweep.row)) return sweep.on ? real : false;
    if (!sweep.on) return real;
    // A rest day takes the parks off the day (not a locked one); a park takes the rest day off.
    if (rest) return row.startsWith("p:") ? real && lockedDay(d) : real;
    return row.startsWith("p:") ? real : real && parksOn(d).length >= 2 && !parksOn(d).some(p => p.id === parkIn(sweep.row));
  };

  const labelOf = (p: PlanPark) => {
    const has = parkDays[p.id]?.length ?? 0, want = has + (p.spare ?? 0);
    return !has ? "no day" : want > has ? `${has} of ${want} days` : `${has} ${has === 1 ? "day" : "days"}`;
  };
  const litKeys: string[] = [];
  for (const r of rows) days.forEach((d, i) => {
    if (r.kind === "park" ? lit(`p:${r.id}`, i, r.run.includes(d)) : lit(`f:${r.id}`, i, r.run.includes(d))) litKeys.push(r.kind === "park" ? `p:${r.park.id}:${d}` : `f:${d}`);
  });
  const fresh = useFresh(litKeys.join("|"));
  const ticks = useTicks(plan.parks.map(p => `${p.id}=${labelOf(p)}`).join("|"));

  /** A park's quietest open days: as many as it needs, three at the least. */
  const bestOf = (p: PlanPark): ReadonlySet<string> => {
    if (!best || p.locked) return NONE;
    const open = days.map(d => ({ d, crowd: dayInfo(p, d)?.closed ? undefined : dayInfo(p, d)?.crowd })).filter((x): x is { d: string; crowd: number } => x.crowd !== undefined).sort((a, b) => a.crowd - b.crowd);
    const n = Math.max(3, (parkDays[p.id]?.length ?? 0) + (p.spare ?? 0));
    if (open.length <= n) return NONE;
    return new Set(open.filter(x => x.crowd <= open[n - 1].crowd).slice(0, n + 2).map(x => x.d));
  };
  const anyCrowd = plan.parks.some(p => days.some(d => dayInfo(p, d)?.crowd !== undefined));

  // The hours need a wider square: two times, one over the other.
  const min = hours ? 38 : 27;
  const cols = gridCols(days.length, min);
  const pick = (on: boolean) => `transition-colors cursor-pointer ${on ? "text-brand-light" : "text-[#9aabc2] hover:text-white"}`;
  return (
    <div ref={box} data-grid data-cap={cap ? "1" : "0"} data-hours={hours ? "1" : "0"} data-sweeping={sweep ? "1" : undefined} className="-mx-4 select-none overflow-x-auto px-4 pb-1 md:mx-0 md:px-0">
      <style>{gridCss(days.length)}</style>
      <div className="pt-3" style={{ minWidth: gridMin(days.length, min) }}>
        <GridHead plan={plan} days={days} cols={cols} noted={noted} openDay={openDay} onDay={onDay} corner={
          <>
            {anyCrowd && <button type="button" data-cap-pick aria-pressed={cap} title="How busy the park is" onClick={() => { setCap(!cap); keep("planner-grid-cap", !cap); }} className={pick(cap)}>Capacity</button>}
            <button type="button" data-hours-pick aria-pressed={hours} title="When the park is open" onClick={() => { setHours(!hours); keep("planner-grid-hours", !hours); }} className={pick(hours)}>Hours</button>
            {anyCrowd && <button type="button" data-best-pick aria-pressed={best} title="Ring each park's quietest days" onClick={() => { setBest(!best); keep("planner-grid-best", !best); }} className={pick(best)}>Best days</button>}
          </>
        } />
        {nights.some(Boolean) && <CityBand days={days} cols={cols} nights={nights} cell={cellWidth(width, days.length, min)} onClick={onStays} />}
        {(Object.keys(travel).length > 0 || Object.keys(missing).length > 0) && <TravelLine days={days} cols={cols} travel={travel} missing={missing} onDay={onDay} onLeg={onLeg} />}
        <div className="h-[6px]" />
        {rows.map(r => {
          if (r.kind === "rest") {
            const rk = `f:${r.id}`;
            return (
              <div key={r.id} data-row data-restrow={r.id} ref={glide(r.id)} className={`${LINE} relative mt-[3px]`} style={{ gridTemplateColumns: cols }}>
                <div className="sticky left-0 z-10 flex h-[22px] items-center bg-[#0f172a] pl-[28px] pr-2 text-[13px] font-semibold" style={{ color: `${KIND_COLOR.free}D0`, gridColumn: 1, gridRow: 1 }}>Rest day</div>
                {days.map((d, i) => {
                  const real = r.run.includes(d);
                  const here = lit(rk, i, real);
                  return (
                    <button key={d} type="button" data-c={i} data-free={d} aria-pressed={here} {...square(rk, i, real)} title={`Rest day · ${weekday(d)} ${dayMonth(d)}`}
                      className={`${SQ} h-[22px] hover:outline-white/60 cursor-pointer ${here && fresh.has(`f:${d}`) ? "pg-pop" : ""}`}
                      style={{ ...at(i), background: here ? `color-mix(in srgb, ${KIND_COLOR.free} 42%, #0f172a)` : "rgba(255,255,255,0.025)" }} />
                  );
                })}
              </div>
            );
          }
          const p = r.park;
          const on = parkDays[p.id] ?? [];
          const color = parkColor(p.id);
          // Days it should have: the ones it has, and the ones that lost their place.
          const want = on.length + (p.spare ?? 0);
          const label = labelOf(p);
          const short = !on.length || want > on.length;
          const rings = bestOf(p);
          const rk = `p:${r.id}`;
          return (
            <div key={r.id} data-row data-gridrow={p.id} data-part={r.part > 1 ? r.part : undefined} data-locked={p.locked ? "1" : undefined} ref={glide(r.id)} className={`${LINE} relative mt-[3px]`} style={{ gridTemplateColumns: cols }}>
              <div className="sticky left-0 z-10 flex h-[34px] min-w-0 items-center bg-[#0f172a]" style={{ gridColumn: 1, gridRow: 1 }}>
                <button type="button" onClick={() => onOpen(p.id)} aria-expanded={openPark === p.id} title={p.name}
                  className={`flex h-full min-w-0 flex-1 items-center gap-2 text-left text-[13px] font-bold transition-colors cursor-pointer hover:text-brand-light sm:text-[14px] ${openPark === p.id ? "text-brand-light" : "text-white"}`}>
                  {parkNo[p.id]
                    ? <span className="inline-flex h-[20px] w-[20px] shrink-0 items-center justify-center rounded-full text-[11.5px] font-extrabold leading-none text-[#0b1220] tabular-nums" style={{ background: color }}>{parkNo[p.id]}</span>
                    : <span className="inline-flex h-[20px] w-[20px] shrink-0 items-center justify-center rounded-full border-[1.5px] border-dashed border-[#F87171] text-[#F87171]"><Plus size={11} strokeWidth={3} /></span>}
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate leading-tight">{p.name}</span>
                    {/* on a phone the count at the end of the row is off the screen: it is said here as well */}
                    {r.part === 1 && <span className="text-[11px] font-black leading-tight sm:hidden" style={{ color: short ? "#F87171" : color }}>{label}</span>}
                  </span>
                </button>
                <button type="button" data-lock={p.id} aria-pressed={!!p.locked} aria-label={p.locked ? `Unlock ${p.name}` : `Lock ${p.name}`} title={p.locked ? "Locked: its days stay where they are. Click to unlock." : "Lock its days"}
                  onClick={() => onLock(p.id, !p.locked)} className={`flex h-full w-[22px] shrink-0 items-center justify-center transition-colors cursor-pointer sm:w-[26px] ${p.locked ? "text-white hover:text-brand-light" : "text-[#4f6282] hover:text-white"}`}>
                  {p.locked ? <Lock size={14} strokeWidth={2.75} /> : <LockOpen size={14} strokeWidth={2.25} />}
                </button>
              </div>
              {days.map((d, i) => {
                // A day of another visit to this park: it stands in that visit's line, here is a gap.
                if (on.includes(d) && !r.run.includes(d)) return <div key={d} data-c={i} data-gap={`${p.id}:${d}`} className="h-[34px] rounded-[3px]" style={at(i)} />;
                const di = dayInfo(p, d);
                const real = r.run.includes(d);
                const here = lit(rk, i, real);
                const h = hoursAt(p, d);
                const closed = !!di?.closed && !h;
                const crowd = di?.closed ? undefined : di?.crowd;
                const ring = rings.has(d);
                const busy = cap && crowd !== undefined;
                const title = `${p.name} · ${weekday(d)} ${dayMonth(d)}${closed ? " · closed" : h ? ` · ${h.guess ? "~" : ""}${h.open}–${h.close}` : ""}${crowd !== undefined ? ` · ${di?.crowdFrom === "lastyear" ? "~" : ""}${crowd}%` : ""}${p.locked ? " · locked" : ""}`;
                // A locked park is settled: its line is quiet, only its days show.
                const quiet = p.locked && !here;
                const bg = here ? color : quiet || closed ? "transparent" : busy ? `${crowdColor(crowd)}24` : isWeekend(d) ? "rgba(145,204,255,0.09)" : "rgba(255,255,255,0.045)";
                const fg = here ? "#0b1220" : closed ? "#F87171" : busy ? `${crowdColor(crowd)}${hours && h ? "F0" : "C8"}` : "#c9d5e4";
                const says = quiet ? null : closed ? "×" : hours && h ? <span className={`flex flex-col items-center gap-[2px] leading-none ${here ? "text-[10px]" : "text-[9.5px]"}`}><span>{h.open}</span><span>{h.close}</span></span> : busy ? crowd : null;
                return (
                  <button key={d} type="button" data-c={i} data-cell={`${p.id}:${d}`} data-best={ring ? "1" : undefined} aria-pressed={here} aria-disabled={p.locked || undefined} {...(p.locked ? {} : square(rk, i, real))} title={title}
                    className={`${SQ} h-[34px] ${p.locked ? "cursor-default" : `cursor-pointer ${here ? "hover:outline-white" : "hover:outline-white/60"}`} ${here ? "text-[12px] font-black" : "text-[10.5px] font-bold"} ${here && fresh.has(`p:${p.id}:${d}`) ? "pg-pop" : ""}`}
                    style={{ ...at(i), background: bg, color: fg, boxShadow: ring ? (here ? `inset 0 0 0 2px ${color}, inset 0 0 0 4px #0b1220` : `inset 0 0 0 2px ${color}`) : undefined }}>
                    {says}
                  </button>
                );
              })}
              {/* how many days the park has, in all: said once, on its first line */}
              {r.part > 1 ? null : short && on.length && !p.locked ? (
                <button type="button" data-count={p.id} title={`${on.length} ${on.length === 1 ? "day is" : "days are"} enough`} onClick={() => onEnough(p.id)} style={{ gridColumn: days.length + 2, gridRow: 1 }}
                  className="whitespace-nowrap pl-2 text-left text-[13px] font-black tabular-nums text-[#F87171] transition-colors hover:text-white cursor-pointer"><Count tick={ticks[p.id]}>{label}</Count></button>
              ) : (
                <div data-count={p.id} className="whitespace-nowrap pl-2 text-[13px] font-black tabular-nums" style={{ color: short ? "#F87171" : color, gridColumn: days.length + 2, gridRow: 1 }}><Count tick={ticks[p.id]}>{label}</Count></div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
