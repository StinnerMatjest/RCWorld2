/**
 * Opening hours and crowd level of a park on a date, for the trip planner.
 *
 * - Opening hours come from the park's published calendar on ThemeParks.wiki when
 *   it reaches that far ahead (usually one to three months). A date the calendar
 *   reaches past without having it is a day the park is closed.
 * - Crowd level (how busy the park was, 0 to 100 %) and the hours it kept come
 *   from the Queue-Times crowd calendar ("Powered by Queue-Times.com" must be
 *   shown). It only knows days that have happened, so for a date ahead we look at
 *   the same weekday one year earlier (52 weeks back): a Thursday in March is
 *   compared with last year's Thursday in the same week. The crowd calendar only
 *   lists the days a park was open: a day it does not list, after days it does,
 *   is a day the park was closed, which is our guess for this year too. (A day
 *   before the first one it lists says nothing: it may not have known the park yet.)
 *
 * A park is named by the same key the checklist uses ("qt:125|tpw:b4dd..."), see
 * app/lib/parkLive.ts. Pages are kept in memory: past months for a week, the
 * rest for six hours.
 */

export type DayInfo = {
  /** HH:MM in the park's own time. */
  open?: string;
  close?: string;
  /** Where the hours came from: the park's calendar for that date, or the day one year earlier. */
  hours?: "calendar" | "lastyear";
  /** The park is closed: its calendar is out for that date and the date is not in it, or (`closedFrom`) it was closed a year earlier. */
  closed?: boolean;
  /** "lastyear": closed is a guess from the matching weekday a year back; the park's own calendar does not reach the date. */
  closedFrom?: "lastyear";
  /** How busy, 0 to 100. */
  crowd?: number;
  /** "actual" for a day that has happened, "lastyear" for the matching weekday a year back. */
  crowdFrom?: "actual" | "lastyear";
  /** The day the crowd level (and last-year hours) were read from. */
  ref?: string;
  holiday?: boolean;
};

const HOUR = 3600 * 1000;
const TIMEOUT = 9000;
const UA = "ParkRating planner (parkrating.com)";

async function getText(url: string): Promise<{ status: number; text: string }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT);
  try {
    const res = await fetch(url, { cache: "no-store", redirect: "manual", signal: ctrl.signal, headers: { "User-Agent": UA } });
    return { status: res.status, text: res.status === 200 ? await res.text() : "" };
  } finally {
    clearTimeout(timer);
  }
}

function parsePick(key: string): { qt: string | null; tpw: string | null } {
  const part = (p: string) => key.split("|").find(x => x.startsWith(`${p}:`))?.slice(p.length + 1) || null;
  const qt = part("qt"), tpw = part("tpw");
  return { qt: qt && /^\d+$/.test(qt) ? qt : null, tpw: tpw && /^[0-9a-f-]{36}$/i.test(tpw) ? tpw : null };
}

const today = () => new Date().toISOString().slice(0, 10);
function shift(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// The promise is kept, not the answer, so twenty days of one month asked for at once fetch the page once.
// A page that did not come (null: the feed was busy, or down) says nothing about its month, so it
// is only kept for ten minutes, and never as a month in which the park was closed.
type Cached<T> = { at: number; ttl: number; value: Promise<T> };
const MISS = HOUR / 6;
const cache = new Map<string, Cached<unknown>>();
function cached<T>(key: string, ttl: number, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key) as Cached<T> | undefined;
  if (hit && Date.now() - hit.at < hit.ttl) return hit.value;
  const value = load();
  const entry: Cached<unknown> = { at: Date.now(), ttl, value };
  cache.set(key, entry);
  value.then(v => { if (v === null) entry.ttl = MISS; }, () => { if (cache.get(key) === entry) cache.delete(key); });
  if (cache.size > 600) cache.delete(cache.keys().next().value as string);
  return value;
}

// ---- ThemeParks.wiki: the park's own calendar ------------------------------

type Hours = { open: string; close: string };
/** date -> hours for one month. */
type Schedule = { days: Record<string, Hours> };

/** null: the page did not come. */
async function tpwMonth(id: string, ym: string): Promise<Schedule | null> {
  return cached(`tpw:${id}:${ym}`, 6 * HOUR, async () => {
    const [y, m] = ym.split("-");
    const { status, text } = await getText(`https://api.themeparks.wiki/v1/entity/${id}/schedule/${y}/${m}`);
    const days: Record<string, Hours> = {};
    if (status !== 200) return null;
    const data = JSON.parse(text) as { schedule?: { date: string; type: string; openingTime?: string; closingTime?: string }[] };
    for (const s of data.schedule ?? []) {
      if (s.type !== "OPERATING" || !s.openingTime || !s.closingTime || days[s.date]) continue;
      // The times carry the park's own offset ("2026-12-28T10:30:00+01:00"): the clock time is in the text.
      days[s.date] = { open: s.openingTime.slice(11, 16), close: s.closingTime.slice(11, 16) };
    }
    return { days };
  });
}

/**
 * The park's calendar reaches past a date: a later day in it is open, that month or in one of the
 * next three. (A winter month with two open days is published too: the season after it says so.)
 * A calendar that is out for the first weeks of a month only says nothing about the rest of it.
 */
async function reachesPast(id: string, date: string): Promise<boolean> {
  let ym = date.slice(0, 7);
  for (let n = 0; n <= 3; n++) {
    const month = await tpwMonth(id, ym).catch(() => null);
    if (month && Object.keys(month.days).some(d => d > date)) return true;
    const [y, m] = ym.split("-").map(Number);
    ym = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  }
  return false;
}

// ---- Queue-Times: the crowd calendar ---------------------------------------

type CrowdDay = { crowd?: number; open?: string; close?: string; holiday: boolean };

export function parseCrowdCalendar(html: string, id: string): Record<string, CrowdDay> {
  const out: Record<string, CrowdDay> = {};
  const re = new RegExp(`href="/parks/${id}/calendar/(\\d{4})/(\\d{2})/(\\d{2})"`, "g");
  const starts: { date: string; at: number }[] = [];
  for (let m = re.exec(html); m; m = re.exec(html)) starts.push({ date: `${m[1]}-${m[2]}-${m[3]}`, at: m.index });
  starts.forEach((s, i) => {
    const cell = html.slice(s.at, starts[i + 1]?.at ?? s.at + 3000);
    // A day Queue-Times has no measurements for is printed as 0 %: that is "unknown", not "empty".
    const pct = Number(/calendar-day-percent'>\s*(\d{1,3})/.exec(cell)?.[1] ?? 0);
    const at = cell.indexOf("calendar-day-hours");
    const hours = at < 0 ? null : /(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})/.exec(cell.slice(at));
    if (!pct && !hours) return;
    const pad = (t: string) => t.padStart(5, "0");
    out[s.date] = { ...(pct ? { crowd: Math.min(100, pct) } : {}), holiday: /Public holiday/.test(cell), ...(hours ? { open: pad(hours[1]), close: pad(hours[2]) } : {}) };
  });
  return out;
}

/** null: the page did not come (which is not a month without an open day). */
async function qtMonth(id: string, ym: string): Promise<Record<string, CrowdDay> | null> {
  const past = ym < today().slice(0, 7);
  return cached(`qt:${id}:${ym}`, past ? 168 * HOUR : 6 * HOUR, async () => {
    const [y, m] = ym.split("-");
    const { status, text } = await getText(`https://queue-times.com/parks/${id}/calendar/${y}/${m}`);
    return status === 200 ? parseCrowdCalendar(text, id) : null;
  });
}

/** The crowd calendar knew the park before a day: it lists an earlier day that month, or a day in one of the two months before. */
async function knownBefore(id: string, day: string, month: Record<string, CrowdDay>): Promise<boolean> {
  if (Object.keys(month).some(d => d < day)) return true;
  let [y, m] = day.split("-").map(Number);
  for (let n = 0; n < 2; n++) {
    if (--m < 1) { m = 12; y--; }
    const earlier = await qtMonth(id, `${y}-${String(m).padStart(2, "0")}`).catch(() => null);
    if (earlier && Object.keys(earlier).length) return true;
  }
  return false;
}

// ---- together --------------------------------------------------------------

/** What is known about each date for one park. Dates the feeds say nothing about are left out. */
export async function parkDays(feed: string, dates: string[]): Promise<Record<string, DayInfo>> {
  const { qt, tpw } = parsePick(feed);
  const out: Record<string, DayInfo> = {};
  const now = today();
  await Promise.all(dates.map(async (date) => {
    const info: DayInfo = {};
    if (tpw && date >= now) {
      const month = await tpwMonth(tpw, date.slice(0, 7)).catch(() => null);
      const h = month?.days[date];
      if (h) Object.assign(info, { open: h.open, close: h.close, hours: "calendar" as const });
      else if (month && await reachesPast(tpw, date)) info.closed = true;
    }
    if (qt) {
      // A day that has happened is read as it was; a day ahead from the same weekday 52 (or 104) weeks back.
      let ref = date;
      while (ref > now) ref = shift(ref, -364);
      const month = await qtMonth(qt, ref.slice(0, 7)).catch(() => null);
      const day = month?.[ref];
      // A year back the park was open on days before this one and not on this one: most likely closed again.
      if (!day && ref !== date && month && !info.open && !info.closed && await knownBefore(qt, ref, month)) Object.assign(info, { closed: true, closedFrom: "lastyear" as const, ref });
      if (day) {
        if (day.crowd !== undefined) { info.crowd = day.crowd; info.crowdFrom = ref === date ? "actual" : "lastyear"; }
        info.ref = ref;
        if (day.holiday && ref === date) info.holiday = true;
        if (!info.open && !info.closed && day.open && day.close) Object.assign(info, { open: day.open, close: day.close, hours: ref === date ? ("calendar" as const) : ("lastyear" as const) });
      }
    }
    if (Object.keys(info).length) out[date] = info;
  }));
  return out;
}
