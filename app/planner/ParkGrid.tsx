"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Lock, LockOpen, Plus } from "lucide-react";
import { dayMonth, weekday, type Plan, type PlanPark } from "@/app/lib/tripPlan";
import { crowdColor, isWeekend, KIND_COLOR, type DayInfoOf } from "./parts";
import { at, gridCols, gridCss, GridHead, gridMin, LINE, NONE, SQ, useCarry, useGlide, usePaint, usePop } from "./gridParts";

// Every park against every day of the trip: this is where the trip is laid out. A filled square is
// a day in that park, so how many days each park has, and when, is seen at a glance. A click on a
// square puts the park on that day, a click on a filled one takes it off; holding the mouse down
// on an empty square and sweeping fills a run of days in one move. A filled square is moved by
// holding it and carrying it to another day: the days of the park right beside it come along (with
// Alt held, it goes alone). A day holds two parks at the most. A park that is locked keeps its days
// whatever else is clicked.
//
// Days of a park that stand side by side are drawn as one piece, with no line between them.
//
// The lines read from top to bottom in the order of the trip. A park we come back to, with a rest
// day or another park in between, has a line for each visit; the rest days stand between them as
// thinner lines. A click on a date opens that day's notes. Where we sleep and how we get around is
// the next step, on a page of its own.
//
// The squares can say how busy the park is and when it is open; "Best days" rings each park's
// quietest days.
//
// The grid is quick to the hand: while the mouse is held (a sweep, a carry) nothing is drawn again,
// and the grid is drawn again only when what it shows has changed, not whenever the page is.

export type FreeWord = "Sightseeing" | "Rest day";
export type GridRow = { park: string } | "Rest day";
export type GridHours = { min: number; open: string; close: string; guess: boolean } | null;

/** One line: a visit to a park (`part` counts the visits to it) or a stretch of rest days. */
type Row = { kind: "park"; id: string; park: PlanPark; part: number; run: string[]; first: string } | { kind: "rest"; id: string; run: string[]; first: string };
/** The park a row's key stands for. */
const parkIn = (rk: string) => rk.slice(2).split("#")[0];
const NO_PARKS: PlanPark[] = [];
/** The colour a rest day is filled with. */
const REST = `color-mix(in srgb, ${KIND_COLOR.free} 42%, #0f172a)`;

type Props = {
  plan: Plan; days: string[]; parkDays: Record<string, string[]>; parkNo: Record<string, number>; parkColor: (park: string | undefined) => string;
  dayInfo: DayInfoOf; hoursAt: (park: PlanPark, date: string) => GridHours; openPark: string | null;
  restDays: string[]; noted: ReadonlySet<string>; openDay: string | null;
  /** The days of one row are set (`on`) or cleared, as one step. */
  onPaint: (row: GridRow, dates: string[], on: boolean) => void;
  /** Days of a park are carried to other days, as one step: `from[n]` goes to `to[n]`. */
  onMove: (park: string, from: string[], to: string[]) => void;
  onLock: (park: string, locked: boolean) => void; onOpen: (park: string) => void;
  onDay: (date: string) => void;
};

/**
 * The page is drawn again for many things the grid does not show (a save that went through, the
 * mouse over the map). What the page hands over is made anew each time; here it is given to the
 * grid in a form that only changes when it says something else, so the grid is left alone.
 */
export default function ParkGrid(props: Props) {
  const live = useRef(props);
  live.current = props;
  const acts = useMemo(() => ({
    onPaint: (row: GridRow, dates: string[], on: boolean) => live.current.onPaint(row, dates, on),
    onMove: (park: string, from: string[], to: string[]) => live.current.onMove(park, from, to),
    onLock: (park: string, locked: boolean) => live.current.onLock(park, locked),
    onOpen: (park: string) => live.current.onOpen(park),
    onDay: (date: string) => live.current.onDay(date),
  }), []);
  // The hours come from the plan and from what we know of the parks' days: new ones when either is.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const hoursAt = useMemo<Props["hoursAt"]>(() => (park, date) => live.current.hoursAt(park, date), [props.plan, props.dayInfo]);
  return <Grid {...props} {...acts} hoursAt={hoursAt} />;
}

const Grid = memo(function Grid({ plan, days, parkDays, parkNo, parkColor, dayInfo, hoursAt, openPark, restDays, noted, openDay, onPaint, onMove, onLock, onOpen, onDay }: Props) {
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
  const box = useRef<HTMLDivElement>(null);

  const restSet = new Set(restDays);
  /** The parks of each day. */
  const byDay = new Map<string, PlanPark[]>();
  for (const p of plan.parks) for (const d of parkDays[p.id] ?? []) { const list = byDay.get(d); if (list) list.push(p); else byDay.set(d, [p]); }
  const parksOn = (d: string) => byDay.get(d) ?? NO_PARKS;
  const lockedDay = (d: string) => parksOn(d).some(p => p.locked);

  // ---- the rows, in the order of the trip: a line for each visit to a park, the rest days between ----
  // A park's days are one line until something else (a rest day, another park) lies between two of them.
  const inTrip = days.filter(d => restSet.has(d));
  const taken = (d: string, but?: string) => restSet.has(d) || parksOn(d).some(p => p.id !== but);
  const pieces = (dates: string[], but?: string) => {
    const out: string[][] = [];
    dates.forEach((d, n) => {
      if (n && !days.slice(days.indexOf(dates[n - 1]) + 1, days.indexOf(d)).some(x => (but ? taken(x, but) : parksOn(x).length > 0))) out[out.length - 1].push(d);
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

  /** The squares the mouse has just put where they are (a sweep, a carry): they were seen already, they do not pop in. */
  const put = useRef<ReadonlySet<string>>(NONE);
  // ---- a click, or the mouse held down and swept along a row ----
  const { square } = usePaint(box, (row, a, b, on, seen) => {
    const park = row.startsWith("p:") ? parkIn(row) : null, dates = days.slice(a, b + 1);
    put.current = seen ? new Set(dates.map(d => (park ? `p:${park}:${d}` : `f:${d}`))) : NONE;
    onPaint(park ? { park } : "Rest day", dates, on);
  });

  // ---- a filled square is held and carried to another day ----
  /** The days of a park that stand side by side with day `i`: they are carried together. */
  const blockAt = (park: string, i: number): number[] => {
    // A day of the park outside the trip's dates is not in the grid: it is no neighbour of the first day.
    const mine = new Set((parkDays[park] ?? []).map(d => days.indexOf(d)).filter(n => n >= 0));
    let a = i, b = i;
    while (mine.has(a - 1)) a--;
    while (mine.has(b + 1)) b++;
    return Array.from({ length: b - a + 1 }, (_, n) => a + n);
  };
  /** Where squares land when carried `by` days: never outside the trip. `ok`: every day they land on can take the park. */
  const landing = (row: string, run: number[], by: number) => {
    const park = parkIn(row), mine = parkDays[park] ?? [];
    const step = Math.max(-run[0], Math.min(days.length - 1 - run[run.length - 1], by));
    const to = run.map(i => i + step);
    // A day holds two parks at the most, and a park only once.
    const ok = step !== 0 && to.every(i => (run.includes(i) || !mine.includes(days[i])) && parksOn(days[i]).filter(p => p.id !== park).length < 2);
    return { step, to, ok };
  };
  const { take, carried } = useCarry(box, landing, (row, run, to) => {
    put.current = new Set(to.map(i => `p:${parkIn(row)}:${days[i]}`));
    onMove(parkIn(row), run.map(i => days[i]), to.map(i => days[i]));
  });

  const labelOf = (p: PlanPark) => {
    const has = parkDays[p.id]?.length ?? 0, want = has + (p.spare ?? 0);
    return !has ? "no day" : want > has ? `${has} of ${want} days` : `${has} ${has === 1 ? "day" : "days"}`;
  };
  const filled: string[] = [];
  for (const r of rows) for (const d of r.run) filled.push(r.kind === "park" ? `p:${r.park.id}:${d}` : `f:${d}`);
  usePop(box, filled.join("|"), put);

  /** A park's quietest open days: as many as it needs, three at the least. */
  const bestOf = (p: PlanPark): ReadonlySet<string> => {
    if (!best || p.locked) return NONE;
    const open = days.map(d => ({ d, crowd: dayInfo(p, d)?.closed ? undefined : dayInfo(p, d)?.crowd })).filter((x): x is { d: string; crowd: number } => x.crowd !== undefined).sort((a, b) => a.crowd - b.crowd);
    const n = Math.max(3, (parkDays[p.id]?.length ?? 0) + (p.spare ?? 0));
    if (open.length <= n) return NONE;
    return new Set(open.filter(x => x.crowd <= open[n - 1].crowd).slice(0, n + 2).map(x => x.d));
  };
  const anyCrowd = plan.parks.some(p => days.some(d => dayInfo(p, d)?.crowd !== undefined));

  // The hours need a wider square: two times, one over the other. The days run to the edge: no column after them.
  const min = hours ? 38 : 27;
  const cols = gridCols(days.length, min, 0);
  const pick = (on: boolean) => `transition-colors cursor-pointer ${on ? "text-brand-light" : "text-[#9aabc2] hover:text-white"}`;
  return (
    <div ref={box} data-grid data-cap={cap ? "1" : "0"} data-hours={hours ? "1" : "0"} className="-mx-4 select-none overflow-x-auto px-4 pb-1 md:mx-0 md:px-0">
      <style>{gridCss(days.length)}</style>
      <div className="pt-3" style={{ minWidth: gridMin(days.length, min, 0) }}>
        <GridHead plan={plan} days={days} cols={cols} noted={noted} openDay={openDay} onDay={onDay} corner={
          <>
            {anyCrowd && <button type="button" data-cap-pick aria-pressed={cap} title="How busy the park is" onClick={() => { setCap(!cap); keep("planner-grid-cap", !cap); }} className={pick(cap)}>Capacity</button>}
            <button type="button" data-hours-pick aria-pressed={hours} title="When the park is open" onClick={() => { setHours(!hours); keep("planner-grid-hours", !hours); }} className={pick(hours)}>Hours</button>
            {anyCrowd && <button type="button" data-best-pick aria-pressed={best} title="Ring each park's quietest days" onClick={() => { setBest(!best); keep("planner-grid-best", !best); }} className={pick(best)}>Best days</button>}
          </>
        } />
        <div className="h-[6px]" />
        {rows.map(r => {
          if (r.kind === "rest") {
            const rk = `f:${r.id}`;
            return (
              <div key={r.id} data-row data-restrow={r.id} ref={glide(r.id)} className={`${LINE} relative mt-[3px]`} style={{ gridTemplateColumns: cols, "--row": REST } as React.CSSProperties}>
                <div className="sticky left-0 z-10 flex h-[22px] items-center bg-[#0f172a] pl-[28px] pr-2 text-[13px] font-semibold" style={{ color: `${KIND_COLOR.free}D0`, gridColumn: 1, gridRow: 1 }}>Rest day</div>
                {days.map((d, i) => {
                  const here = r.run.includes(d);
                  return (
                    // A day with a locked park does not become a rest day: the sweep passes it over.
                    <button key={d} type="button" data-c={i} data-free={d} data-no={!here && lockedDay(d) ? "1" : undefined} aria-pressed={here} {...square(rk, i, here)} title={`Rest day · ${weekday(d)} ${dayMonth(d)}`}
                      className={`${SQ} h-[22px] hover:outline-white/60 cursor-pointer`}
                      style={{ ...at(i), background: here ? REST : "rgba(255,255,255,0.025)" }} />
                  );
                })}
              </div>
            );
          }
          const p = r.park;
          const on = parkDays[p.id] ?? [];
          const color = parkColor(p.id);
          const label = labelOf(p);
          const short = !on.length || !!p.spare;
          const rings = bestOf(p);
          const rk = `p:${r.id}`;
          /** The squares of the line that are filled. */
          const shown = days.map(d => r.run.includes(d));
          return (
            <div key={r.id} data-row data-gridrow={p.id} data-part={r.part > 1 ? r.part : undefined} data-locked={p.locked ? "1" : undefined} ref={glide(r.id)} className={`${LINE} relative mt-[3px]`} style={{ gridTemplateColumns: cols, "--row": color } as React.CSSProperties}>
              <div className="sticky left-0 z-10 flex h-[34px] min-w-0 items-center bg-[#0f172a]" style={{ gridColumn: 1, gridRow: 1 }}>
                <button type="button" onClick={() => onOpen(p.id)} aria-expanded={openPark === p.id} title={p.name}
                  className={`flex h-full min-w-0 flex-1 items-center gap-2 text-left text-[13px] font-bold transition-colors cursor-pointer hover:text-brand-light sm:text-[14px] ${openPark === p.id ? "text-brand-light" : "text-white"}`}>
                  {parkNo[p.id]
                    ? <span className="inline-flex h-[20px] w-[20px] shrink-0 items-center justify-center rounded-full text-[11.5px] font-extrabold leading-none text-[#0b1220] tabular-nums" style={{ background: color }}>{parkNo[p.id]}</span>
                    : <span className="inline-flex h-[20px] w-[20px] shrink-0 items-center justify-center rounded-full border-[1.5px] border-dashed border-[#F87171] text-[#F87171]"><Plus size={11} strokeWidth={3} /></span>}
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate leading-tight">{p.name}</span>
                    {/* on a phone the days do not all fit the screen: how many the park has is said here */}
                    {r.part === 1 && <span className="text-[11px] font-black leading-tight sm:hidden" style={{ color: short ? "#F87171" : color }}>{label}</span>}
                  </span>
                </button>
                <button type="button" data-lock={p.id} aria-pressed={!!p.locked} aria-label={p.locked ? `Unlock ${p.name}` : `Lock ${p.name}`} title={p.locked ? "Locked: its days stay where they are. Click to unlock." : "Lock its days"}
                  onClick={() => onLock(p.id, !p.locked)} className={`flex h-full w-[22px] shrink-0 items-center justify-center transition-colors cursor-pointer sm:w-[26px] ${p.locked ? "text-white hover:text-brand-light" : "text-[#4f6282] hover:text-white"}`}>
                  {p.locked ? <Lock size={14} strokeWidth={2.75} /> : <LockOpen size={14} strokeWidth={2.25} />}
                </button>
              </div>
              {days.map((d, i) => {
                // A day of another visit to this park: it is filled in that visit's line. Here it is a square
                // like the empty ones beside it, but it takes no click: the park has the day already.
                const here = shown[i];
                const gap = !here && on.includes(d);
                const di = dayInfo(p, d);
                // Days side by side are one piece: no line between them, no rounding where they meet.
                const joined: React.CSSProperties = here ? { ...(shown[i + 1] ? { marginRight: -2, borderTopRightRadius: 0, borderBottomRightRadius: 0 } : null), ...(shown[i - 1] ? { borderTopLeftRadius: 0, borderBottomLeftRadius: 0 } : null) } : {};
                const h = hoursAt(p, d);
                const closed = !!di?.closed && !h;
                // Closed a year back, and the park's calendar does not reach this far yet: a guess, drawn fainter.
                const maybe = closed && di?.closedFrom === "lastyear";
                const crowd = di?.closed ? undefined : di?.crowd;
                const ring = rings.has(d);
                const busy = cap && crowd !== undefined;
                const title = `${p.name} · ${weekday(d)} ${dayMonth(d)}${maybe ? " · closed on this day last year" : closed ? " · closed" : h ? ` · ${h.guess ? "~" : ""}${h.open}–${h.close}` : ""}${crowd !== undefined ? ` · ${di?.crowdFrom === "lastyear" ? "~" : ""}${crowd}%` : ""}${p.locked ? " · locked" : ""}`;
                // A locked park is settled: its line is quiet, only its days show.
                const quiet = p.locked && !here;
                const bg = here ? color : quiet || closed ? "transparent" : busy ? `${crowdColor(crowd)}24` : isWeekend(d) ? "rgba(145,204,255,0.09)" : "rgba(255,255,255,0.045)";
                const fg = here ? "#0b1220" : maybe ? "#F8717188" : closed ? "#F87171" : busy ? `${crowdColor(crowd)}${hours && h ? "F0" : "C8"}` : "#c9d5e4";
                const says = quiet ? null : closed ? "×" : hours && h ? <span className={`flex flex-col items-center gap-[2px] leading-none ${here ? "text-[10px]" : "text-[9.5px]"}`}><span>{h.open}</span><span>{h.close}</span></span> : busy ? crowd : null;
                if (gap) return (
                  <div key={d} data-c={i} data-gap={`${p.id}:${d}`} data-no="1" title={`${title} · already a day in this park`} className={`${SQ} h-[34px] cursor-default text-[10.5px] font-bold`}
                    style={{ ...at(i), background: bg, color: fg, boxShadow: ring ? `inset 0 0 0 2px ${color}` : undefined }}>
                    {says}
                  </div>
                );
                const sq = square(rk, i, here);
                // A filled square is held and carried; let go where it was taken, it is a click and comes off.
                const act = p.locked ? {} : here ? { onPointerDown: take(rk, i, alone => (alone ? [i] : blockAt(p.id, i))), onClick: () => { if (!carried.current) sq.onClick(); } } : sq;
                return (
                  // A day that holds two parks already takes no third: the sweep passes it over.
                  <button key={d} type="button" data-c={i} data-cell={`${p.id}:${d}`} data-no={!here && parksOn(d).length >= 2 ? "1" : undefined} data-best={ring ? "1" : undefined} aria-pressed={here} aria-disabled={p.locked || undefined} {...act} title={`${title}${here && !p.locked ? " · drag to move" : ""}`}
                    className={`${SQ} h-[34px] ${p.locked ? "cursor-default" : `${here ? "cursor-grab" : "cursor-pointer"} ${here ? "hover:outline-white" : "hover:outline-white/60"}`} ${here ? "text-[12px] font-black" : "text-[10.5px] font-bold"}`}
                    style={{ ...at(i), ...joined, background: bg, color: fg, boxShadow: ring ? (here ? `inset 0 0 0 2px ${color}, inset 0 0 0 4px #0b1220` : `inset 0 0 0 2px ${color}`) : undefined }}>
                    {says}
                  </button>
                );
              })}
              {/* where squares that are carried would land: shown by the carry itself, see useCarry */}
              {!p.locked && <div data-land style={{ "--land": color } as React.CSSProperties} />}
            </div>
          );
        })}
      </div>
    </div>
  );
});
