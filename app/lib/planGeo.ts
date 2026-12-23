/**
 * Where a park or a city is, for the map in the trip planner.
 *
 * - A park that is in the Queue-Times feed is taken from there (exact).
 * - Otherwise the name is looked up in OpenStreetMap (Nominatim, then Photon).
 *   Only a match that is an attraction counts for a park and only a town for a
 *   city: a street that happens to share the name would put the pin in the
 *   wrong town, and a missing pin is better than a wrong one (it can be placed
 *   by hand on the map).
 * - A Google Maps link or a pair of coordinates pasted by hand is read as is.
 *
 * Only the place name is sent out, with a generic client name.
 */

export type Spot = { lat: number; lng: number; label?: string };

const AGENT = "trip-planner/1.0";
const DAY = 24 * 3600 * 1000;
const cache = new Map<string, { at: number; value: Promise<Spot | null> }>();
function cached(key: string, load: () => Promise<Spot | null>): Promise<Spot | null> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 30 * DAY) return hit.value;
  const value = load().catch(() => null);
  cache.set(key, { at: Date.now(), value });
  value.then(v => { if (!v) cache.set(key, { at: Date.now() - 29 * DAY, value }); }); // a miss is asked again after a day
  return value;
}

// One lookup at a time, a second apart: the public geocoders ask for that.
let line: Promise<unknown> = Promise.resolve();
function inTurn<T>(job: () => Promise<T>): Promise<T> {
  const run = line.then(job, job);
  line = run.then(() => new Promise(r => setTimeout(r, 1100)), () => new Promise(r => setTimeout(r, 1100)));
  return run;
}

async function getJson<T>(url: string): Promise<T | null> {
  const res = await fetch(url, { headers: { "User-Agent": AGENT, Accept: "application/json" }, signal: AbortSignal.timeout(9000), cache: "no-store" });
  return res.ok ? ((await res.json()) as T) : null;
}

const ok = (lat: number, lng: number) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
const km = (a: Spot, b: Spot) => {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};

// ---- Queue-Times ------------------------------------------------------------

let qt: { at: number; list: Promise<Map<string, Spot>> } | null = null;
function qtSpots(): Promise<Map<string, Spot>> {
  if (qt && Date.now() - qt.at < 7 * DAY) return qt.list;
  const list = (async () => {
    const out = new Map<string, Spot>();
    const groups = await getJson<{ parks: { id: number; name: string; latitude?: string; longitude?: string }[] }[]>("https://queue-times.com/parks.json");
    for (const g of groups ?? []) for (const p of g.parks ?? []) {
      const lat = Number(p.latitude), lng = Number(p.longitude);
      if (p.latitude && p.longitude && ok(lat, lng)) out.set(String(p.id), { lat, lng, label: p.name });
    }
    return out;
  })().catch(() => new Map<string, Spot>());
  qt = { at: Date.now(), list };
  return list;
}

// ---- OpenStreetMap ------------------------------------------------------------

type Kind = "park" | "city" | "any";
const PARK_TYPES = new Set(["theme_park", "attraction", "water_park", "zoo", "amusement_arcade", "park", "resort", "museum", "aquarium"]);
const CITY_TYPES = new Set(["city", "town", "village", "municipality", "administrative", "suburb", "borough", "county", "state", "province", "island", "hamlet", "district", "quarter", "neighbourhood"]);
const fits = (kind: Kind, type: string) => kind === "any" || (kind === "park" ? PARK_TYPES.has(type) : CITY_TYPES.has(type));

async function nominatim(q: string, kind: Kind): Promise<Spot | null> {
  const rows = await inTurn(() => getJson<{ lat: string; lon: string; type: string; category?: string; display_name: string }[]>(
    `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&accept-language=en&q=${encodeURIComponent(q)}`));
  const hit = (rows ?? []).find(r => fits(kind, r.type) || (kind === "city" && (r.category === "place" || r.category === "boundary")) || (kind === "park" && (r.category === "tourism" || r.category === "leisure")));
  return hit && ok(Number(hit.lat), Number(hit.lon)) ? { lat: Number(hit.lat), lng: Number(hit.lon), label: hit.display_name.split(",").slice(0, 2).join(",") } : null;
}

async function photon(q: string, kind: Kind, near: Spot | null): Promise<Spot | null> {
  const bias = near ? `&lat=${near.lat}&lon=${near.lng}` : "";
  const data = await inTurn(() => getJson<{ features: { geometry: { coordinates: [number, number] }; properties: { name?: string; osm_value?: string; city?: string; country?: string } }[] }>(
    `https://photon.komoot.io/api/?limit=6&lang=en&q=${encodeURIComponent(q)}${bias}`));
  for (const f of data?.features ?? []) {
    const [lng, lat] = f.geometry?.coordinates ?? [];
    if (!ok(lat, lng) || !fits(kind, f.properties?.osm_value ?? "")) continue;
    // With the rest of the trip as a guide, a namesake on another continent is not it.
    if (near && km(near, { lat, lng }) > 1500) continue;
    return { lat, lng, label: [f.properties.name, f.properties.city ?? f.properties.country].filter(Boolean).join(", ") };
  }
  return null;
}

// ---- what a person pastes -----------------------------------------------------

/** "35.07, 128.51" or the coordinates inside a Google Maps address. */
export function readCoords(text: string): Spot | null {
  const t = text.trim();
  const tries = [
    /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/, // the pin of a place page
    /[?&](?:q|ll|query|destination|center)=(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/,
    /@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/, // the middle of the view
    /^(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)$/,
  ];
  for (const re of tries) {
    const m = re.exec(t);
    if (m && ok(Number(m[1]), Number(m[2]))) return { lat: Number(m[1]), lng: Number(m[2]) };
  }
  return null;
}

const GOOGLE_SHORT = /^https:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps)\//i;

/** A short Google Maps share link: follow it (only ever to Google) and read the coordinates of where it lands. */
async function followShare(link: string): Promise<Spot | null> {
  let url = link;
  for (let hop = 0; hop < 4; hop++) {
    const host = new URL(url).hostname;
    if (!/(^|\.)google\.[a-z.]+$|(^|\.)goo\.gl$/i.test(host)) return null;
    const res = await fetch(url, { redirect: "manual", headers: { "User-Agent": AGENT }, signal: AbortSignal.timeout(9000), cache: "no-store" });
    const next = res.headers.get("location");
    if (!next) return null;
    url = new URL(next, url).toString();
    const spot = readCoords(decodeURIComponent(url));
    if (spot) return spot;
  }
  return null;
}

// ---- together -------------------------------------------------------------------

/** Where `q` is. `kind` says what counts as a match; `feed` is the park's feed key; `near` is the rest of the trip. */
export async function locate(q: string, kind: Kind, feed = "", near: Spot | null = null): Promise<Spot | null> {
  const text = q.trim().slice(0, 300);
  if (kind === "any") {
    const typed = readCoords(text);
    if (typed) return typed;
    if (GOOGLE_SHORT.test(text)) return cached(`share:${text}`, () => followShare(text));
    if (/^https?:\/\//i.test(text)) return null;
  }
  const qtId = /(?:^|\|)qt:(\d+)/.exec(feed)?.[1];
  if (kind === "park" && qtId) {
    const spot = (await qtSpots()).get(qtId);
    if (spot) return spot;
  }
  if (!text) return null;
  const where = near ? `${Math.round(near.lat)},${Math.round(near.lng)}` : "";
  return cached(`${kind}:${text.toLowerCase()}:${where}`, async () =>
    (await nominatim(text, kind).catch(() => null)) ?? (await photon(text, kind, near).catch(() => null)));
}
