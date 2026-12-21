// What a coaster was like on one particular visit of its park.
//
//   open      the coaster was there and running
//   not_open  it did not exist yet (Mecalodon on a 2024 visit)
//   defunct   it was gone (Loup Garou after its conversion)
//
// Only choices made by hand are stored, one per visit and coaster. Everything
// else is worked out, so a new visit needs no data entry:
//   1. a stored state for this visit wins;
//   2. otherwise a coaster stays defunct once an earlier visit marked it so;
//   3. otherwise it is not_open if its opening year is after the visit's year,
//      and open if not.

export type CoasterVisitState = "open" | "not_open" | "defunct";

export const COASTER_VISIT_STATES: CoasterVisitState[] = ["open", "not_open", "defunct"];

export const COASTER_STATE_LABELS: Record<CoasterVisitState, string> = {
  open: "Open",
  not_open: "Not yet open",
  defunct: "Defunct",
};

export type StoredCoasterState = { visitId: number; coasterId: number; state: CoasterVisitState };

type VisitRef = { id: number; date: string };

/** "2026-04-25T00:00:00.000Z" -> "2026-04-25": visit dates are calendar days. */
const day = (date: string) => String(date).slice(0, 10);

/** The state of each coaster on `visit`, by coaster id. Without a visit every coaster is open. */
export function resolveCoasterStates(
  coasters: { id: number; year?: number | null }[],
  visit: VisitRef | undefined,
  parkVisits: VisitRef[],
  stored: StoredCoasterState[],
): Record<number, CoasterVisitState> {
  const states: Record<number, CoasterVisitState> = {};
  if (!visit) {
    for (const c of coasters) states[c.id] = "open";
    return states;
  }

  const visitDay = day(visit.date);
  const visitYear = Number(visitDay.slice(0, 4));
  const storedState = new Map(stored.map((s) => [`${s.visitId}:${s.coasterId}`, s.state]));
  const earlierVisits = parkVisits
    .filter((v) => day(v.date) < visitDay)
    .sort((a, b) => day(b.date).localeCompare(day(a.date)));

  for (const c of coasters) {
    const own = storedState.get(`${visit.id}:${c.id}`);
    if (own) { states[c.id] = own; continue; }

    // The most recent earlier visit that made a choice about this coaster.
    const earlier = earlierVisits.map((v) => storedState.get(`${v.id}:${c.id}`)).find(Boolean);
    if (earlier === "defunct") { states[c.id] = "defunct"; continue; }

    states[c.id] = c.year && c.year > visitYear ? "not_open" : "open";
  }
  return states;
}
