import { addDays, kmBetween, tripDays, type Plan, type PlanPark, type PlanStay } from "./tripPlan";

// Where we are night by night, and on which days we have to move: said by the stays, and by
// nothing else. A stay is a city and its nights (the hotel or Airbnb comes later, if at all).
//
// A night with a stay is where the stay says. A night without one is nowhere yet: no town is
// guessed for it. Such nights are a run of their own, "No stay yet", waiting to be given a city.
// The journeys come last: one for every day we go from one city we have entered to the next.

export type Span = { from: string; to: string };
type Spot = { lat: number; lng: number };

/** A park further than this from the bed is far: the way to it says how far. */
const FAR = 60;

const placed = <T extends { lat?: number; lng?: number }>(x: T | null | undefined): x is T & Spot => !!x && typeof x.lat === "number" && typeof x.lng === "number";
const cityOf = (s: PlanStay) => (s.city || s.name).trim();
const keyOf = (s: string) => s.trim().toLowerCase();
const byFrom = (a: PlanStay, b: PlanStay) => a.from.localeCompare(b.from);

/** A run of nights in one city, or (`empty`) a run of nights that have no stay yet. */
export type Period = {
  /** Its first night: the same for as long as the period starts where it does. */
  key: string;
  /** The city, as its stays say. "" for nights without a stay. */
  city: string;
  /** What makes nights one period: the city, whatever its spelling. "?" for nights without a stay. */
  cityKey: string;
  /** No stay is on these nights: where we are then is not said yet. */
  empty: boolean;
  /** Nights `from <= d < to`. */
  from: string;
  to: string;
  /** The stays on its nights, in order. */
  stays: PlanStay[];
  /** Its nights without a stay, run by run: all of them when it is `empty`, else none. */
  gaps: Span[];
  /** The parks we visit from here; `km`: how far from the bed, when we know where the bed is. */
  parks: { park: PlanPark; days: string[]; km: number | null }[];
  /** Where its bed is, when a stay says. */
  spot: Spot | null;
};

/**
 * The trip as a row of cities: which nights we are where. A night with a stay is where the stay
 * is. Nights without one are a period of their own, with no city. A night on a plane belongs to
 * neither.
 */
export function cityPeriods(plan: Plan): Period[] {
  const days = tripDays(plan), nights = days.slice(0, -1);
  const stays = [...plan.stays].sort(byFrom);
  const items = (d: string) => plan.days[d] ?? [];
  const parksOn = (d: string) => items(d).filter(i => i.kind === "park").map(i => plan.parks.find(p => p.id === i.park)).filter((p): p is PlanPark => !!p);
  const bedOn = (d: string) => stays.find(s => s.from <= d && d < s.to) ?? null;

  const out: Period[] = [];
  for (const d of nights) {
    const s = bedOn(d);
    // A night on a plane needs no stay. A flight that lands the same day (its two times say so) leaves the night for one.
    if (!s && items(d).some(i => i.kind === "travel" && i.mode === "flight" && !(i.dep && i.arr && i.arr > i.dep))) continue;
    const key = s ? keyOf(cityOf(s)) || `stay:${s.id}` : "?";
    let p = out[out.length - 1];
    if (!p || p.to !== d || p.cityKey !== key) {
      p = { key: d, city: s ? cityOf(s) : "", cityKey: key, empty: !s, from: d, to: d, stays: [], gaps: [], parks: [], spot: null };
      out.push(p);
    }
    p.to = addDays(d, 1);
    if (s) {
      if (!p.stays.includes(s)) p.stays.push(s);
      if (!p.spot && placed(s)) p.spot = { lat: s.lat, lng: s.lng };
    } else {
      const g = p.gaps[p.gaps.length - 1];
      if (g && g.to === d) g.to = p.to; else p.gaps.push({ from: d, to: p.to });
    }
  }

  // The parks of each period: a park day goes with the night after it, or with the city we wake in
  // when that is the nearer. A city we wake in that is close to the park has it before nights
  // that have no stay yet.
  const at = (d: string) => out.find(p => p.from <= d && d < p.to) ?? null;
  for (const d of days) for (const park of parksOn(d)) {
    const sleep = at(d), wake = at(addDays(d, -1));
    const far = (p: Period | null) => (p?.spot && placed(park) ? kmBetween(p.spot, park) : null);
    const a = far(wake), b = far(sleep);
    const home = wake && sleep?.empty && a !== null && a <= FAR ? wake
      : sleep && wake && sleep !== wake && a !== null && b !== null && a < b ? wake : sleep ?? wake;
    if (!home) continue;
    const line = home.parks.find(x => x.park.id === park.id);
    if (line) line.days.push(d); else home.parks.push({ park, days: [d], km: home.spot && placed(park) ? kmBetween(home.spot, park) : null });
  }
  // A stay that has no night of its own (another one lies over it) still stands with the nights it is on.
  for (const s of stays) if (!out.some(p => p.stays.includes(s))) { const p = at(s.from) ?? at(addDays(s.to, -1)); if (p) { p.stays.push(s); p.stays.sort(byFrom); } }
  return out;
}

/** What a period is called: its city. Nights without a stay say so. */
export const periodName = (p: Period) => p.city || (p.empty ? "No stay yet" : "No city yet");

/** A day we have to get from one place to another. */
export type Move = {
  key: string;
  /** Getting there, from one city to the next, going home, or (`trip`) the way to a park on a day we are in it. */
  kind: "arrive" | "move" | "leave" | "trip";
  /** The day of it: the day of its journey when it has one, else the day we change beds. */
  date: string;
  /** What it is called: "" for home. */
  from: string;
  to: string;
  /** What its journey is filled out with: the city or the park by name, "" while nothing says. */
  fromPlace: string;
  toPlace: string;
  /** A journey on that day takes us there. */
  done: boolean;
  /** A park far from the bed: how far. */
  km?: number;
};

/** A journey's place is this city (or park): the same name, or one that has it in it. A place that is not filled out is. */
export const goes = (place: string | undefined, city: string) => !city || !place?.trim() || keyOf(place) === keyOf(city) || keyOf(place).includes(keyOf(city));

/**
 * The days we have to move: to the first city, from each city to the next, home from the last.
 * Only cities we have entered count: nights without a stay are passed over, so nothing is asked
 * for to or from a place that is not said yet. And every day in a park (`trip`), in the city or
 * far from it: how we get to the park can be planned too, but nothing says it has to be. `done`:
 * a journey on that day. Where we sleep is said by the stays, not by the journey, so any journey
 * of the day is it, whatever place it names (we fly to an airport, we go by way of another town):
 * only the way to a park of that day is not.
 */
export function tripMoves(plan: Plan, periods: Period[]): Move[] {
  const days = tripDays(plan);
  const legs = (d: string) => (plan.days[d] ?? []).filter(i => i.kind === "travel");
  const out: Move[] = [];
  const known = periods.filter(p => !p.empty);
  const first = known[0], last = known[known.length - 1];
  const parksOn = (d: string) => periods.flatMap(p => p.parks.filter(v => v.days.includes(d)).map(v => v.park.name));
  /** A journey to one of its day's parks: the way to the park. */
  const toPark = (d: string, to?: string) => !!to?.trim() && parksOn(d).some(name => goes(to, name));
  /** A day has a journey that is not the way to one of its parks. */
  const travels = (d: string) => legs(d).some(i => !toPark(d, i.to));
  if (first) {
    const before = days.filter(d => d <= first.from);
    const hit = before.find(d => legs(d).some(i => goes(i.to, first.city))) ?? [...before].reverse().find(travels);
    out.push({ key: "arrive", kind: "arrive", date: hit ?? first.from, from: "", to: periodName(first), fromPlace: "", toPlace: first.city, done: !!hit });
  }
  for (let n = 1; n < known.length; n++) {
    const a = known[n - 1], b = known[n];
    if (a.cityKey === b.cityKey) continue;
    const between = days.filter(d => d >= a.to && d <= b.from);
    const hit = between.find(d => legs(d).some(i => goes(i.to, b.city))) ?? between.find(travels);
    out.push({ key: `move:${b.from}`, kind: "move", date: hit ?? b.from, from: periodName(a), to: periodName(b), fromPlace: a.city, toPlace: b.city, done: !!hit });
  }
  if (last) {
    const after = days.filter(d => d >= last.to);
    // From the last city to a park of that day is the way to the park, not the way home.
    const hit = after.find(d => legs(d).some(i => !toPark(d, i.to) && goes(i.from, last.city))) ?? after.find(travels);
    out.push({ key: "leave", kind: "leave", date: hit ?? last.to, from: periodName(last), to: "", fromPlace: last.city, toPlace: "", done: !!hit });
  }
  for (const p of periods) for (const v of p.parks) {
    const km = v.km !== null && v.km >= FAR ? Math.round(v.km) : undefined;
    for (const d of v.days) out.push({ key: `trip:${v.park.id}:${d}`, kind: "trip", date: d, from: p.city, to: v.park.name, fromPlace: p.city, toPlace: v.park.name, done: legs(d).some(i => !!i.to?.trim() && goes(i.to, v.park.name)), km });
  }
  // On a day with both, the move between cities stands before the way to the park.
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * What becomes of the other stays when one gets the nights `from`..`to` (the day we check in, the
 * day we check out). The stay gets the nights it is given: what we say about it is what holds. A
 * stay it lies over is cut back to the nights it has left (`cut`); one with no night left is gone
 * (`gone`); one it stands in the middle of goes on after it too (`after`: those nights, to be a
 * stay of their own).
 */
export function makeRoom(stays: PlanStay[], id: string, from: string, to: string): { cut: Record<string, Span>; gone: string[]; after: { of: PlanStay; from: string; to: string }[] } {
  const cut: Record<string, Span> = {}, gone: string[] = [], after: { of: PlanStay; from: string; to: string }[] = [];
  if (!(from < to)) return { cut, gone, after };
  for (const o of stays) {
    if (o.id === id || !(o.from < to && from < o.to)) continue;
    if (o.from < from) { cut[o.id] = { from: o.from, to: from }; if (o.to > to) after.push({ of: o, from: to, to: o.to }); }
    else if (o.to > to) cut[o.id] = { from: to, to: o.to };
    else gone.push(o.id);
  }
  return { cut, gone, after };
}
