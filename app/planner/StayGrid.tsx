"use client";

import { BedDouble } from "lucide-react";
import { addDays, dayMonth, daysBetween, weekday, type Plan, type PlanStay } from "@/app/lib/tripPlan";
import { isWeekend } from "./parts";
import {
  at, cellWidth, Count, gridCols, gridCss, GridHead, gridMin, LINE, SQ, textWidth, TravelLine, useFresh, useGlide, useSweep, useTicks, useWidth,
  type MissingLeg, type TravelCell,
} from "./gridParts";

// Where we sleep, laid out like the parks: every stay against every night of the trip. A filled
// square is a night there; a click or a sweep makes a stay longer or shorter, and the stay next to
// it gives way. Under each stay stand the parks we visit from it, by name, on their days. Above
// the stays, the journeys, with how long they take. The name of the place stands beside its nights.

type Span = { from: string; to: string };
/** A park we visit from a stay, and on which days. */
export type StayPark = { id: string; color: string; name: string; days: string[] };

/**
 * The nights of a stay after a run of squares (`a` to `b`, both nights) is set or cleared.
 * A stay is one piece: setting nights stretches it to reach them, and the stay it runs into gives
 * way but keeps a night. Clearing from its first night makes it start later; clearing anywhere
 * else makes it end there. Its last night cannot be cleared (the stay is removed where it is edited).
 */
export function stayPaint(stays: PlanStay[], id: string, a: string, b: string, on: boolean): Record<string, Span> {
  const me = stays.find(s => s.id === id);
  if (!me) return {};
  const out: Record<string, Span> = {};
  if (!on) {
    const first = a > me.from ? a : me.from, last = b < addDays(me.to, -1) ? b : addDays(me.to, -1);
    if (first > last) return {};
    if (first === me.from) { if (addDays(last, 1) < me.to) out[id] = { from: addDays(last, 1), to: me.to }; }
    else out[id] = { from: me.from, to: first };
    return out;
  }
  let from = a < me.from ? a : me.from, to = addDays(b, 1) > me.to ? addDays(b, 1) : me.to;
  const others = stays.filter(s => s.id !== id);
  const left = others.filter(s => s.from < me.from).sort((x, y) => y.from.localeCompare(x.from))[0];
  const right = others.filter(s => s.from >= me.from).sort((x, y) => x.from.localeCompare(y.from))[0];
  if (left && from < addDays(left.from, 1)) from = addDays(left.from, 1);
  if (right && to > addDays(right.to, -1)) to = addDays(right.to, -1) > me.to ? addDays(right.to, -1) : me.to;
  if (left && left.to > from) out[left.id] = { from: left.from, to: from };
  if (right && right.from < to) out[right.id] = { from: to, to: right.to };
  if (from !== me.from || to !== me.to) out[id] = { from, to };
  return out;
}

export default function StayGrid({ plan, days, cityColor, parks, noted, openDay, openStay, travel, missing, hint, onNights, onOpen, onDay, onLeg, onParks }: {
  /** The parks of each stay, by the stay's id; under "" the ones on days without a bed. */
  plan: Plan; days: string[]; cityColor: (stay: PlanStay) => string; parks: Record<string, StayPark[]>;
  noted: ReadonlySet<string>; openDay: string | null; openStay: string | null; travel: Record<string, TravelCell>; missing: Record<string, MissingLeg>;
  /** A night without a bed that most likely belongs to this stay: the park of that day is near it. */
  hint: (stay: PlanStay, date: string) => boolean;
  onNights: (stay: string, a: string, b: string, on: boolean) => void; onOpen: (stay: string) => void;
  onDay: (date: string) => void; onLeg: (date: string, from: string, to: string) => void; onParks: () => void;
}) {
  const [box, width] = useWidth<HTMLDivElement>();
  const { sweep, square } = useSweep((row, a, b, on) => onNights(row, days[a], days[b], on));
  // While a run is swept the stays already show what they will be.
  const swept = sweep ? stayPaint(plan.stays, sweep.row, days[Math.min(sweep.from, sweep.to)], days[Math.max(sweep.from, sweep.to)], sweep.on) : {};
  const span = (s: PlanStay): Span => swept[s.id] ?? s;
  const stays = [...plan.stays].sort((a, b) => a.from.localeCompare(b.from));
  const first = (p: StayPark) => p.days[0] ?? "";
  const under = (key: string) => [...(parks[key] ?? [])].sort((a, b) => first(a).localeCompare(first(b)));
  // Parks on days without a bed stand where they fall between the stays.
  const loose = under("");
  const looseBefore = (n: number) => loose.filter(p => (n < stays.length ? first(p) < stays[n].from : true) && (!n || first(p) >= stays[n - 1].from));
  const glide = useGlide([...stays.flatMap(s => [s.id, ...under(s.id).map(p => `${s.id}:${p.id}`)]), ...loose.map(p => `:${p.id}`)].join(","));
  /** A park under its stay: its name, and its days in its colour. */
  const parkLine = (stay: string, p: StayPark) => (
    <div key={`${stay}:${p.id}`} data-row data-staypark={p.id} data-under={stay || undefined} ref={glide(`${stay}:${p.id}`)} className={`${LINE} mt-[3px]`} style={{ gridTemplateColumns: cols }}>
      <button type="button" onClick={onParks} title={`${p.name} · ${p.days.map(d => `${weekday(d)} ${dayMonth(d)}`).join(", ")}`} style={{ color: p.color, gridColumn: 1, gridRow: 1 }}
        className="sticky left-0 z-10 flex h-[22px] min-w-0 items-center bg-[#0f172a] pl-[28px] pr-2 text-left text-[13px] font-semibold transition-[filter] hover:brightness-125 cursor-pointer"><span className="truncate">{p.name}</span></button>
      {p.days.map(d => days.includes(d) && <div key={d} data-c={days.indexOf(d)} data-parkday={`${p.id}:${d}`} title={`${p.name} · ${weekday(d)} ${dayMonth(d)}`} className="h-[22px] rounded-[3px]" style={{ ...at(days.indexOf(d)), background: p.color }} />)}
    </div>
  );
  const nightsOf = (s: PlanStay) => daysBetween(s.from, s.to);
  const label = (s: PlanStay) => `${nightsOf(s)} ${nightsOf(s) === 1 ? "night" : "nights"}`;
  const fresh = useFresh(stays.flatMap(s => days.filter(d => span(s).from <= d && d < span(s).to).map(d => `${s.id}:${d}`)).join("|"));
  const ticks = useTicks(stays.map(s => `${s.id}=${label(s)}`).join("|"));

  const min = 34;
  const cols = gridCols(days.length, min);
  const cell = cellWidth(width, days.length, min);
  return (
    <div ref={box} data-grid data-staygrid data-sweeping={sweep ? "1" : undefined} className="-mx-4 select-none overflow-x-auto px-4 pb-1 md:mx-0 md:px-0">
      <style>{gridCss(days.length)}</style>
      <div className="pt-3" style={{ minWidth: gridMin(days.length, min) }}>
        <GridHead plan={plan} days={days} cols={cols} noted={noted} openDay={openDay} onDay={onDay} />
        <TravelLine days={days} cols={cols} tall travel={travel} missing={missing} onDay={onDay} onLeg={onLeg} />
        <div className="h-[6px]" />
        {stays.map((s, n) => {
          const color = cityColor(s);
          const now = span(s);
          const a = days.indexOf(now.from < days[0] ? days[0] : now.from), last = addDays(now.to, -1), b = days.indexOf(last > days[days.length - 1] ? days[days.length - 1] : last);
          // The name of the place: beside its nights, on the side where there is room for all of it.
          const name = s.name.trim();
          const room = { right: (days.length - 1 - b) * (cell + 2), left: a * (cell + 2) };
          const want = !name || a < 0 || b < 0 ? null : textWidth(name, 12.5) + 10 <= room.right || room.right >= room.left ? "right" : "left";
          const side = want === "right" && b >= days.length - 1 ? null : want === "left" && a <= 0 ? null : want;
          return [
            ...looseBefore(n).map(p => parkLine("", p)),
            <div key={s.id} data-row data-stayrow={s.id} ref={glide(s.id)} className={`${LINE} relative ${n ? "mt-[11px]" : "mt-[3px]"}`} style={{ gridTemplateColumns: cols }}>
              <button type="button" onClick={() => onOpen(s.id)} aria-expanded={openStay === s.id} title={[s.city, s.name].filter(Boolean).join(" · ")} style={{ gridColumn: 1, gridRow: 1 }}
                className={`sticky left-0 z-10 flex h-[34px] min-w-0 items-center gap-2 bg-[#0f172a] pr-2 text-left text-[13px] font-bold transition-colors cursor-pointer hover:text-brand-light sm:text-[14px] ${openStay === s.id ? "text-brand-light" : "text-white"}`}>
                <BedDouble size={18} strokeWidth={2.4} className="w-[20px] shrink-0" style={{ color }} />
                <span className="flex min-w-0 flex-col">
                  <span className={`truncate leading-tight ${s.city || s.name ? "" : "text-[#F87171]"}`}>{s.city || s.name || "Where?"}</span>
                  <span className="text-[11px] font-black leading-tight sm:hidden" style={{ color }}>{label(s)}</span>
                </span>
              </button>
              {days.map((d, i) => {
                const real = s.from <= d && d < s.to;
                const here = now.from <= d && d < now.to;
                const ring = !here && hint(s, d);
                return (
                  <button key={d} type="button" data-c={i} data-night={`${s.id}:${d}`} data-hint={ring ? "1" : undefined} aria-pressed={here} {...square(s.id, i, real)}
                    title={`${s.city || s.name || "Stay"} · night of ${weekday(d)} ${dayMonth(d)}${ring ? " · the park of this day is near" : ""}`}
                    className={`${SQ} h-[34px] cursor-pointer ${here ? "hover:outline-white" : "hover:outline-white/60"} ${here && fresh.has(`${s.id}:${d}`) ? "pg-pop" : ""}`}
                    style={{ ...at(i), background: here ? color : isWeekend(d) ? "rgba(145,204,255,0.09)" : "rgba(255,255,255,0.045)", boxShadow: ring ? `inset 0 0 0 2px ${color}` : undefined }} />
                );
              })}
              {side && (
                <span data-stayname={s.id} className={`pointer-events-none z-[5] flex items-center whitespace-nowrap px-[9px] text-[12.5px] font-bold leading-none ${side === "right" ? "justify-start" : "justify-end"}`}
                  style={{ color, gridRow: 1, gridColumn: side === "right" ? `${b + 3} / ${days.length + 2}` : `2 / ${a + 2}` }}>{name}</span>
              )}
              <div data-nights={s.id} className="whitespace-nowrap pl-2 text-[13px] font-black tabular-nums" style={{ color, gridColumn: days.length + 2, gridRow: 1 }}><Count tick={ticks[s.id]}>{label(s)}</Count></div>
            </div>,
            ...under(s.id).map(p => parkLine(s.id, p)),
          ];
        })}
        {looseBefore(stays.length).map(p => parkLine("", p))}
      </div>
    </div>
  );
}
