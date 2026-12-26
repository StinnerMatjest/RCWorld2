"use client";

import { dayMonth, daysBetween } from "@/app/lib/tripPlan";
import { periodName, type Period } from "@/app/lib/tripStays";

// What the line of the trip is drawn with (see Route.tsx): home, the cities in the order we are
// in them, home. Where we sleep stands under a city, how we get around between two.
//
// On a wide screen the line runs from left to right, at the foot of the first row: what is on it
// (home, a city, a journey) stands on that foot. A journey is written above the line, a city and
// what belongs to it under it. On a narrow screen the line runs from top to bottom.

export const RED = "#F87171", MUTED = "#9aabc2";
export const nightsSay = (n: number) => `${n} ${n === 1 ? "night" : "nights"}`;

const half = "minmax(60px, 0.5fr)";
/** The line and its columns: home, for every city two halves (the way there) and the city, the way home, home. */
export const ROUTE = "relative flex flex-col gap-y-2 pl-7 xl:grid xl:min-w-[var(--line)] xl:items-start xl:gap-y-4 xl:pl-0";
export const routeStyle = (cities: number) => ({
  gridTemplateColumns: ["64px", ...Array.from({ length: cities }, () => `${half} ${half} minmax(120px, 1fr)`), half, half, "64px"].join(" "),
  "--line": `${248 + cities * 240}px`,
}) as React.CSSProperties;
/** Where things stand: the city `n` itself, what is under it (it reaches out under the halves beside it), the way to it, and home at the end. */
export const cityCol = (n: number) => 4 + n * 3;
export const underCity = (n: number) => `${3 + n * 3} / span 3`;
export const wayTo = (n: number) => `${2 + n * 3} / span 2`;
export const lastCol = (cities: number) => 4 + cities * 3;

const ring = "rounded-full ring-4 ring-[#0f172a]";
/** What stands on the line, on a wide screen: at the foot of the first row, in the middle of its column. */
const ON_LINE = "z-[1] xl:static xl:self-end xl:justify-self-center";
// The line is 14 px above the foot of the first row: a dot is lifted by what it is lower than 28 px, halved.
export const RouteLine = () => <i className="absolute bottom-2 left-[8px] top-2 w-[2px] bg-white/[0.16] xl:static xl:mx-[32px] xl:mb-[13px] xl:h-[2px] xl:w-auto xl:self-end" style={{ gridColumn: "1 / -1", gridRow: 1 }} />;

export const HomeDot = ({ col }: { col: number }) => (
  <div className="relative z-[1] flex items-center xl:contents">
    <span className={`absolute -left-[26px] h-[14px] w-[14px] border-2 border-[#64779a] bg-[#0f172a] xl:mb-[7px] ${ON_LINE} ${ring}`} style={{ gridColumn: col, gridRow: 1 }} />
    <span className="text-[12.5px] font-semibold xl:-mt-[15px] xl:text-center" style={{ color: MUTED, gridColumn: col, gridRow: 2 }}>Home</span>
  </div>
);

/** A city: its dot on the line, and under it its name, its nights and its dates. Nights without a stay are a dashed red ring. */
export function CityHead({ period: p, n, color }: { period: Period; n: number; color: string }) {
  const col = cityCol(n);
  return (
    <div data-cityhead={p.key} className="relative z-[1] flex flex-wrap items-baseline gap-x-2.5 pt-1.5 xl:contents">
      <span className={`absolute -left-[30px] top-[10px] h-[22px] w-[22px] xl:mb-[3px] ${ON_LINE} ${ring}`} style={{ gridColumn: col, gridRow: 1, ...(p.empty ? { border: `2px dashed ${RED}`, background: "#0f172a" } : { background: color }) }} />
      <div className="contents xl:-mt-[10px] xl:flex xl:min-w-0 xl:flex-col xl:items-center xl:text-center" style={{ gridColumn: col, gridRow: 2 }}>
        <b className="max-w-full truncate text-[19px] font-black tracking-[-0.4px]" style={{ color: p.empty ? RED : "#FFFFFF" }}>{periodName(p)}</b>
        <span className="text-[13px] font-bold tabular-nums" style={{ color: p.empty ? RED : color }}>{nightsSay(daysBetween(p.from, p.to))}</span>
        <span className="text-[12.5px] tabular-nums" style={{ color: MUTED }}>{dayMonth(p.from)} – {dayMonth(p.to)}</span>
      </div>
    </div>
  );
}

/** The list under a city: the days in its parks. */
export const UNDER = "flex flex-col gap-[3px] xl:px-1.5";
export const DAY_ROW = "flex w-full items-center gap-2 rounded-[5px] px-2 py-[5px] text-left text-[13.5px]";
