import { addDays, dayMonth, tripDays, weekday, type Plan, type PlanStay } from "./tripPlan";

// What a trip still lacks, worked out from the plan itself: a park without a day, a park day
// without tickets, a move between two cities without a journey, a night without a bed. Nothing
// is stored but the keys of the ones we ticked off (plan.done).

export type TodoGroup = "parks" | "tickets" | "transport" | "sleep" | "days";
export type Todo = {
  key: string;
  group: TodoGroup;
  text: string;
  /** A second, quieter part of the line: the day, the dates. */
  sub?: string;
  /** Where to go to deal with it. */
  date?: string;
  park?: string;
  stay?: string;
  /** A journey that is missing altogether: what to add, and on which day. */
  leg?: { date: string; from: string; to: string };
};

export const TODO_GROUPS: { key: TodoGroup; label: string }[] = [
  { key: "parks", label: "Parks" },
  { key: "tickets", label: "Tickets" },
  { key: "transport", label: "Transport" },
  { key: "sleep", label: "Where we sleep" },
  { key: "days", label: "Days" },
];

const on = (d: string) => `${weekday(d)} ${dayMonth(d)}`;
const city = (s: PlanStay) => (s.city || s.name).trim();
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** `closed`: whether a park is known to be closed on a day (from the opening-hours feed). */
export function planTodos(plan: Plan, closed?: (parkId: string, date: string) => boolean): Todo[] {
  const out: Todo[] = [];
  const days = tripDays(plan);
  const visits: Record<string, string[]> = {};
  for (const d of days) for (const i of plan.days[d] ?? []) if (i.kind === "park" && i.park) (visits[i.park] ??= []).push(d);

  // parks
  for (const p of plan.parks) {
    if (!visits[p.id]?.length) out.push({ key: `day:${p.id}`, group: "parks", text: `${p.name} has no day`, park: p.id });
    else if (p.spare) out.push({ key: `spare:${p.id}`, group: "parks", text: `${p.name}: ${p.spare === 1 ? "a day is" : `${p.spare} days are`} not placed`, sub: `it has ${visits[p.id].map(on).join(" · ")}`, park: p.id });
  }
  for (const d of days) {
    const here = (plan.days[d] ?? []).filter(i => i.kind === "park");
    for (const i of here) if (i.park && closed?.(i.park, d)) out.push({ key: `closed:${i.park}:${d}`, group: "parks", text: `${plan.parks.find(p => p.id === i.park)?.name ?? "The park"} is closed that day`, sub: on(d), date: d });
  }

  // tickets: every park we go to
  for (const p of plan.parks) {
    const when = visits[p.id];
    if (when?.length && !p.tickets?.length && !p.ticketUrl) out.push({ key: `ticket:${p.id}`, group: "tickets", text: `Tickets for ${p.name}`, sub: when.map(on).join(" · "), date: when[0], park: p.id });
  }

  // transport: from one city we sleep in to the next, and every journey that is not booked
  const stays = [...plan.stays].sort((a, b) => a.from.localeCompare(b.from));
  for (let n = 1; n < stays.length; n++) {
    const a = stays[n - 1], b = stays[n];
    if (!city(a) || !city(b) || same(city(a), city(b))) continue;
    const legs = [a.to, b.from].flatMap(d => (plan.days[d] ?? []).filter(i => i.kind === "travel"));
    const there = legs.some(i => !i.to || same(i.to, city(b)) || i.to.toLowerCase().includes(city(b).toLowerCase()));
    if (!there) out.push({ key: `leg:${a.id}>${b.id}`, group: "transport", text: `No transport from ${city(a)} to ${city(b)}`, sub: on(b.from), date: b.from, leg: { date: b.from, from: city(a), to: city(b) } });
  }
  for (const d of days) for (const i of plan.days[d] ?? []) {
    if (i.kind !== "travel" || !["train", "flight", "bus", "ferry"].includes(i.mode ?? "train") || i.url) continue;
    const route = [i.from, i.to].filter(Boolean).join(" → ") || "the journey";
    out.push({ key: `book:${i.id}`, group: "transport", text: `Book ${route}`, sub: `${on(d)}${i.dep ? ` · ${i.dep}` : " · no time yet"}`, date: d });
  }

  // where we sleep: nights without a bed, beds without a booking
  let gap: string | null = null;
  const nights = days.slice(0, -1);
  nights.forEach((d, n) => {
    // A night on a plane needs no bed.
    const bed = stays.some(s => s.from <= d && d < s.to) || (plan.days[d] ?? []).some(i => i.kind === "travel" && i.mode === "flight");
    if (!bed && !gap) gap = d;
    if (gap && (bed || n === nights.length - 1)) {
      const last = bed ? d : addDays(d, 1);
      out.push({ key: `bed:${gap}`, group: "sleep", text: "Nowhere to sleep", sub: `${dayMonth(gap)} – ${dayMonth(last)}`, date: gap });
      gap = null;
    }
  });
  for (const s of stays) if (!s.url && !s.name.trim()) out.push({ key: `stay:${s.id}`, group: "sleep", text: `Book a place in ${city(s) || "…"}`, sub: `${dayMonth(s.from)} – ${dayMonth(s.to)}`, stay: s.id, date: s.from });

  // days with nothing on them
  for (const d of days) if (!(plan.days[d] ?? []).length) out.push({ key: `empty:${d}`, group: "days", text: "Nothing planned", sub: on(d), date: d });
  return out;
}
