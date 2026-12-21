// A visit's address on its park page: /park/liseberg/2026-04-25.
// The slug is the visit's date. Two visits on the same day (rare) tell
// themselves apart by a number: the first stays "2026-04-25", the next is
// "2026-04-25-2", in the order the visits were created.

type VisitRef = { id: number; date: string };

/** "2026-04-25T00:00:00.000Z" -> "2026-04-25". Visit dates are calendar days stored as UTC midnight. */
const visitDay = (date: string) => String(date).slice(0, 10);

/** The visit's slug among the visits of its park. */
export function visitSlugOf(visit: VisitRef, parkVisits: VisitRef[]): string {
  const day = visitDay(visit.date);
  const sameDay = parkVisits.filter((v) => visitDay(v.date) === day).sort((a, b) => a.id - b.id);
  const position = sameDay.findIndex((v) => v.id === visit.id);
  return position > 0 ? `${day}-${position + 1}` : day;
}

/** The visit a slug names, or undefined when the park has no such visit. */
export function findVisitBySlug<T extends VisitRef>(parkVisits: T[], slug: string | undefined): T | undefined {
  const match = slug?.match(/^(\d{4}-\d{2}-\d{2})(?:-(\d+))?$/);
  if (!match) return undefined;
  const sameDay = parkVisits.filter((v) => visitDay(v.date) === match[1]).sort((a, b) => a.id - b.id);
  return sameDay[match[2] ? Number(match[2]) - 1 : 0];
}

/** Link to a visit when only its date is at hand (the first visit of that day). */
export const visitPath = (parkSlug: string, date: string) => `/park/${parkSlug}/${visitDay(date)}`;
