import { dayMonth, tripDays, weekday, type Plan, type TravelMode } from "./tripPlan";
import type { Move, Period } from "./tripStays";

// What is to do before a trip, worked out from the plan itself. Two kinds of lines:
// what the plan lacks (a park without a day, a move between two cities without a journey, a night
// without a stay), and what is to be booked: the tickets of every park we go to, every journey,
// every stay. All of those are listed, always: this is where we verify that each is booked, by
// ticking it off. Nothing is stored but the keys of the ones we ticked off (plan.done).
//
// Where we have to go is said by the cities of the trip (app/lib/tripStays.ts): the stays we
// have entered. A stay is a line whether its hotel is filled in or not: it is ticked off when it
// is booked. One that has no place yet is something the plan lacks.
//
// What the plan lacks stands first in its group. A park whose ticket is saved under it is dealt
// with by that (`auto`): its line is ticked off by itself.

export type TodoGroup = "parks" | "tickets" | "transport" | "sleep" | "days";
export type Todo = {
  key: string;
  group: TodoGroup;
  /** The whole of it, as a sentence. */
  text: string;
  /** The thing itself, without the words around it: the park, the two ends of a journey, the city, the day. */
  name: string;
  /** The quiet part that goes with `name`: the day, the dates, the hotel. */
  when?: string;
  /** The plan lacks it (it is filled out in the plan); the others are things to get done. */
  missing?: boolean;
  /** What the plan holds deals with it (a ticket is saved under the park): it is ticked off by itself. */
  auto?: boolean;
  /** How a journey is made. */
  mode?: TravelMode;
  /** Where to go to deal with it. */
  date?: string;
  park?: string;
  stay?: string;
};

export const TODO_GROUPS: { key: TodoGroup; label: string }[] = [
  { key: "parks", label: "Parks" },
  { key: "tickets", label: "Tickets" },
  { key: "transport", label: "Travel" },
  { key: "sleep", label: "Stays" },
  { key: "days", label: "Days" },
];

const on = (d: string) => `${weekday(d)} ${dayMonth(d)}`;
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const byDate = (a: Todo, b: Todo) => (a.date ?? "").localeCompare(b.date ?? "");
/** What the plan lacks first, then in the order of the trip. */
const lacksFirst = (a: Todo, b: Todo) => Number(!a.missing) - Number(!b.missing) || byDate(a, b);

/**
 * `periods`, `moves`: the cities of the trip and the days we move between them (cityPeriods, tripMoves).
 * `closed`: whether a park is known to be closed on a day (from the opening-hours feed).
 */
export function planTodos(plan: Plan, periods: Period[], moves: Move[], closed?: (parkId: string, date: string) => boolean): Todo[] {
  const out: Todo[] = [];
  const days = tripDays(plan);
  const visits: Record<string, string[]> = {};
  for (const d of days) for (const i of plan.days[d] ?? []) if (i.kind === "park" && i.park) (visits[i.park] ??= []).push(d);

  // parks
  for (const p of plan.parks) {
    if (!visits[p.id]?.length) out.push({ key: `day:${p.id}`, group: "parks", text: `${p.name} has no day`, name: p.name, when: "no day yet", missing: true, park: p.id });
    else if (p.spare) out.push({ key: `spare:${p.id}`, group: "parks", text: `${p.name}: ${p.spare === 1 ? "a day is" : `${p.spare} days are`} not placed`, name: p.name, when: `${count(p.spare, "day", "days")} not placed`, missing: true, park: p.id });
  }
  for (const d of days) {
    const here = (plan.days[d] ?? []).filter(i => i.kind === "park");
    for (const i of here) if (i.park && closed?.(i.park, d)) {
      const name = plan.parks.find(p => p.id === i.park)?.name ?? "The park";
      out.push({ key: `closed:${i.park}:${d}`, group: "parks", text: `${name} is closed that day`, name, when: `closed ${on(d)}`, missing: true, date: d, park: i.park });
    }
  }

  // tickets, in the order of the trip: every park we go to; the ones we have saved under the park are said
  const tickets: Todo[] = [];
  for (const p of plan.parks) {
    const when = visits[p.id], saved = (p.tickets?.length ?? 0) + (p.ticketUrl ? 1 : 0);
    if (when?.length) tickets.push({ key: `ticket:${p.id}`, group: "tickets", text: `Tickets for ${p.name}`, name: p.name, when: `${when.map(on).join(" · ")}${saved ? ` · ${count(saved, "ticket", "tickets")} saved` : ""}`, auto: saved > 0, date: when[0], park: p.id });
  }
  out.push(...tickets.sort(byDate));

  // travel, in the order of the trip: getting there, from each city to the next, and home; and every journey, to book.
  // A day out to a park far from the bed is not a move: it is said on the line of the trip only.
  const travel: Todo[] = [];
  for (const m of moves) {
    if (m.done || m.kind === "trip") continue;
    const text = m.kind === "arrive" ? (m.toPlace ? `No transport to ${m.toPlace}` : "No transport to get there")
      : m.kind === "leave" ? (m.fromPlace ? `No transport home from ${m.fromPlace}` : "No transport home")
      : `No transport from ${m.from} to ${m.to}`;
    travel.push({ key: `leg:${m.key}`, group: "transport", text, name: `${m.from || "Home"} → ${m.to || "Home"}`, when: on(m.date), missing: true, date: m.date });
  }
  for (const d of days) for (const i of plan.days[d] ?? []) {
    // A journey has no booking of its own in the plan: the line is ticked off when it is booked.
    if (i.kind !== "travel" || !["train", "flight", "bus", "ferry"].includes(i.mode ?? "train")) continue;
    const route = [i.from, i.to].filter(Boolean).join(" → ") || "the journey";
    travel.push({ key: `book:${i.id}`, group: "transport", text: `Book ${route}`, name: route, when: `${on(d)}${i.dep ? ` · ${i.dep}` : ""}`, mode: i.mode ?? "train", date: d });
  }
  out.push(...travel.sort(lacksFirst));

  // stays, in the order of the trip: the nights that have no stay yet (a night on a plane needs none), and every stay, to book
  const sleep: Todo[] = [];
  for (const p of periods) for (const g of p.gaps) {
    sleep.push({ key: `bed:${g.from}`, group: "sleep", text: "No stay yet", name: "No stay yet", when: `${dayMonth(g.from)} – ${dayMonth(g.to)}`, missing: true, date: g.from });
  }
  for (const s of plan.stays) {
    const town = s.city.trim(), place = s.name.trim(), dates = `${dayMonth(s.from)} – ${dayMonth(s.to)}`;
    sleep.push({ key: `stay:${s.id}`, group: "sleep", text: `Book ${place || "a place"}${town ? ` in ${town}` : ""}`, name: town || place || "No city yet", when: !place ? `no place yet · ${dates}` : town ? `${place} · ${dates}` : dates, missing: !place, stay: s.id, date: s.from });
  }
  out.push(...sleep.sort(lacksFirst));

  // days with nothing on them
  for (const d of days) if (!(plan.days[d] ?? []).length) out.push({ key: `empty:${d}`, group: "days", text: `Nothing planned on ${on(d)}`, name: on(d), when: "nothing planned", date: d });
  return out;
}
