/**
 * Where a park or a city is, for the map in the trip planner.
 *
 * - A park that is in the Queue-Times feed is taken from there (exact).
 * - Otherwise the name is looked up in OpenStreetMap (Nominatim, then Photon).
 *   Only a match that is an attraction counts for a park and only a town for a
 *   city: a street that happens to share the name would put the pin in the
 *   wrong town, and a missing pin is better than a wrong one (it can be placed
 *   by hand on the map).
 * - Before a park is added, the places its name can be are listed to choose from.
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
  // A lookup that failed (the geocoder was busy, or down) is not kept: it is asked again the next time.
  const value: Promise<Spot | null> = load().catch(() => { if (cache.get(key)?.value === value) cache.delete(key); return null; });
  cache.set(key, { at: Date.now(), value });
  value.then(v => { if (!v && cache.get(key)?.value === value) cache.set(key, { at: Date.now() - 29 * DAY, value }); }); // a miss is asked again after a day
  return value;
}

// One lookup at a time, a second apart: the public geocoders ask for that.
let line: Promise<unknown> = Promise.resolve();
function inTurn<T>(job: () => Promise<T>): Promise<T> {
  const run = line.then(job, job);
  line = run.then(() => new Promise(r => setTimeout(r, 1100)), () => new Promise(r => setTimeout(r, 1100)));
  return run;
}

/** Throws when the answer did not come (busy, down, too slow): that is not the same as nothing found. */
async function getJson<T>(url: string): Promise<T | null> {
  const res = await fetch(url, { headers: { "User-Agent": AGENT, Accept: "application/json" }, signal: AbortSignal.timeout(9000), cache: "no-store" });
  if (!res.ok) throw new Error(`${new URL(url).hostname}: HTTP ${res.status}`);
  return (await res.json()) as T;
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
  // A list that did not come is not kept for the week: it is asked for again.
  list.then(m => { if (!m.size && qt?.list === list) qt = null; });
  return list;
}

// ---- OpenStreetMap ------------------------------------------------------------

type Kind = "park" | "city";
const PARK_TYPES = new Set(["theme_park", "attraction", "water_park", "zoo", "amusement_arcade", "park", "resort", "museum", "aquarium"]);
const CITY_TYPES = new Set(["city", "town", "village", "municipality", "administrative", "suburb", "borough", "county", "state", "province", "island", "hamlet", "district", "quarter", "neighbourhood"]);
const fits = (kind: Kind, type: string) => (kind === "park" ? PARK_TYPES.has(type) : CITY_TYPES.has(type));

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

// ---- a park by name, to choose between before it is added ---------------------

/** A place a name can be. `where`: its town and country, to tell it from a namesake. */
export type Found = { lat: number; lng: number; name: string; where: string };

/** Places that carry a park's name without being the park. */
const NOT_PARKS = new Set(["hotel", "guest_house", "hostel", "motel", "apartment", "chalet", "camp_site", "caravan_site", "information", "artwork", "viewpoint", "picnic_site", "pitch", "playground", "sports_centre", "fitness_centre"]);
const finds = new Map<string, { at: number; value: Promise<Found[]> }>();

/** The parks a name can be, the likeliest first: at most six. Only the name is sent out. */
export function findParks(q: string, near: Spot | null = null): Promise<Found[]> {
  const text = q.trim().slice(0, 120);
  if (text.length < 3) return Promise.resolve([]);
  const key = `${text.toLowerCase()}:${near ? `${Math.round(near.lat)},${Math.round(near.lng)}` : ""}`;
  const hit = finds.get(key);
  if (hit && Date.now() - hit.at < DAY) return hit.value;
  const value = (async () => {
    const sure: Found[] = [], maybe: Found[] = [];
    const add = (list: Found[], f: Found) => { if (ok(f.lat, f.lng) && f.name && ![...sure, ...maybe].some(o => km(o, f) < 3)) list.push(f); };
    const rows = await inTurn(() => getJson<{ lat: string; lon: string; type: string; category?: string; name?: string; display_name: string; address?: Record<string, string> }[]>(
      `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=12&addressdetails=1&accept-language=en&q=${encodeURIComponent(text)}`)).catch(() => null);
    for (const r of rows ?? []) {
      const park = PARK_TYPES.has(r.type);
      if (!park && (NOT_PARKS.has(r.type) || (r.category !== "tourism" && r.category !== "leisure"))) continue;
      const adr = r.address ?? {};
      add(park ? sure : maybe, { lat: Number(r.lat), lng: Number(r.lon), name: (r.name || r.display_name.split(",")[0]).trim(), where: [adr.city ?? adr.town ?? adr.village ?? adr.municipality ?? adr.county, adr.country].filter(Boolean).join(", ") });
    }
    if (!sure.length && !maybe.length) {
      const bias = near ? `&lat=${near.lat}&lon=${near.lng}` : "";
      const data = await inTurn(() => getJson<{ features: { geometry: { coordinates: [number, number] }; properties: { name?: string; osm_value?: string; city?: string; country?: string } }[] }>(
        `https://photon.komoot.io/api/?limit=10&lang=en&q=${encodeURIComponent(text)}${bias}`)).catch(() => null);
      for (const f of data?.features ?? []) {
        const [lng, lat] = f.geometry?.coordinates ?? [];
        if (PARK_TYPES.has(f.properties?.osm_value ?? "")) add(sure, { lat, lng, name: (f.properties.name ?? "").trim(), where: [f.properties.city, f.properties.country].filter(Boolean).join(", ") });
      }
    }
    return [...sure, ...maybe].slice(0, 6);
  })().catch(() => [] as Found[]);
  finds.set(key, { at: Date.now(), value });
  value.then(v => { if (!v.length && finds.get(key)?.value === value) finds.delete(key); }); // nothing found is asked again
  if (finds.size > 300) finds.delete(finds.keys().next().value as string);
  return value;
}

// ---- together -------------------------------------------------------------------

/** Where `q` is. `kind` says what counts as a match; `feed` is the park's feed key; `near` is the rest of the trip. */
export async function locate(q: string, kind: Kind, feed = "", near: Spot | null = null): Promise<Spot | null> {
  const text = q.trim().slice(0, 300);
  const qtId = /(?:^|\|)qt:(\d+)/.exec(feed)?.[1];
  if (kind === "park" && qtId) {
    const spot = (await qtSpots()).get(qtId);
    if (spot) return spot;
  }
  if (!text) return null;
  const where = near ? `${Math.round(near.lat)},${Math.round(near.lng)}` : "";
  return cached(`${kind}:${text.toLowerCase()}:${where}`, async () => {
    let failed = false;
    const miss = () => { failed = true; return null; };
    const hit = (await nominatim(text, kind).catch(miss)) ?? (await photon(text, kind, near).catch(miss));
    // Found nowhere while a geocoder did not answer is not "not there": it is asked again, not kept as a miss.
    if (!hit && failed) throw new Error("place lookup failed");
    return hit;
  });
}
