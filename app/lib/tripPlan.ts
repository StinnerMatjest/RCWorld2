/**
 * A trip plan (the planner at /planner) and the changes that can be made to it.
 *
 * Both phones hold a copy of the plan and send small changes ("move this park to
 * the 23rd"), never the whole plan, so two people planning at once do not undo
 * each other. The same function applies a change in the browser (at once, so the
 * page never waits) and on the server (to the stored plan).
 */

export type PlanLink = { id: string; label: string; url: string };

/**
 * A park on the trip. `feed` names it in the opening-hours and crowd feeds ("qt:125|tpw:..."; "" = in neither). `lat`/`lng`: where it is on the map.
 * `spare`: days in the park that lost their place (the day became a rest day) and have no new day yet.
 * `locked`: its days are settled; nothing in the planner moves them until it is unlocked.
 */
export type PlanPark = { id: string; name: string; feed: string; ticketUrl?: string; tickets?: PlanTicket[]; spare?: number; locked?: boolean; lat?: number; lng?: number };
/** A ticket to a park: a file kept with the trip (`file`: its number in trip_files) or a link. */
export type PlanTicket = { id: string; name: string; file?: number; url?: string };
/** Something we wrote down to get done before the trip. */
export type PlanTodo = { id: string; text: string; done?: boolean };

export type TravelMode = "train" | "bus" | "car" | "flight" | "metro" | "ferry" | "walk";
export const TRAVEL_MODES: { key: TravelMode; label: string }[] = [
  { key: "train", label: "Train" },
  { key: "flight", label: "Flight" },
  { key: "bus", label: "Bus" },
  { key: "metro", label: "Metro" },
  { key: "car", label: "Car" },
  { key: "ferry", label: "Ferry" },
  { key: "walk", label: "Walk" },
];

/** One thing on a day: a park visit, a leg of transport, or a line of text. */
export type PlanItem = {
  id: string;
  kind: "park" | "travel" | "note";
  /** park: the id of a PlanPark; open/close are typed-in hours that replace the fetched ones. */
  park?: string;
  open?: string;
  close?: string;
  /** travel */
  mode?: TravelMode;
  from?: string;
  to?: string;
  dep?: string;
  arr?: string;
  /** How long it takes, "HH:MM": a flight says it, as its two times are in two time zones. */
  dur?: string;
  /** note: the line itself. park and travel: a remark under it. */
  text?: string;
  url?: string;
};

/** A place to sleep from `from` (check-in day) to `to` (check-out day). */
export type PlanStay = { id: string; city: string; name: string; url?: string; from: string; to: string; checkIn?: string; checkOut?: string; text?: string; lat?: number; lng?: number };

export type Plan = {
  title: string;
  /** YYYY-MM-DD, both days included. */
  start: string;
  end: string;
  notes: string;
  parks: PlanPark[];
  stays: PlanStay[];
  days: Record<string, PlanItem[]>;
  links: PlanLink[];
  /** Our own to-dos. */
  todos: PlanTodo[];
  /** The things the planner found missing (app/lib/tripTodos.ts) that we ticked off: their keys. */
  done: string[];
};

/** A place on the map in a change; null takes it off the map again. */
type Spot = { lat?: number | null; lng?: number | null };

export type PlanOp =
  | { t: "setMeta"; patch: Partial<Pick<Plan, "title" | "start" | "end" | "notes">> }
  | { t: "addPark"; park: PlanPark }
  | { t: "setPark"; id: string; patch: Partial<Omit<PlanPark, "id" | "lat" | "lng">> & Spot }
  | { t: "removePark"; id: string }
  | { t: "addItem"; date: string; item: PlanItem; index?: number }
  | { t: "setItem"; id: string; patch: Partial<Omit<PlanItem, "id" | "kind">> }
  | { t: "moveItem"; id: string; date: string; index?: number }
  | { t: "removeItem"; id: string }
  | { t: "addStay"; stay: PlanStay }
  | { t: "setStay"; id: string; patch: Partial<Omit<PlanStay, "id" | "lat" | "lng">> & Spot }
  | { t: "removeStay"; id: string }
  | { t: "addLink"; link: PlanLink }
  | { t: "setLink"; id: string; patch: Partial<Omit<PlanLink, "id">> }
  | { t: "removeLink"; id: string }
  | { t: "addTicket"; park: string; ticket: PlanTicket }
  | { t: "removeTicket"; park: string; id: string }
  | { t: "addTodo"; todo: PlanTodo; index?: number }
  | { t: "setTodo"; id: string; patch: Partial<Omit<PlanTodo, "id">> }
  | { t: "removeTodo"; id: string }
  | { t: "setDone"; key: string; on: boolean };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const isDate = (s: unknown): s is string => typeof s === "string" && DATE.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export function newId(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);
}
/** Every day of the trip, first to last (at most 120, so a typo in a year cannot hang the page). */
export function tripDays(plan: Pick<Plan, "start" | "end">): string[] {
  if (!isDate(plan.start) || !isDate(plan.end)) return [];
  const n = Math.min(Math.max(daysBetween(plan.start, plan.end), 0), 119);
  return Array.from({ length: n + 1 }, (_, i) => addDays(plan.start, i));
}

export function emptyPlan(title: string, start: string, end: string): Plan {
  return { title, start, end, notes: "", parks: [], stays: [], days: {}, links: [], todos: [], done: [] };
}

/** The stay that covers the night after `date` (check-in day up to, not including, check-out day). */
export function stayOn(plan: Plan, date: string): PlanStay | null {
  return plan.stays.find(s => s.from <= date && date < s.to) ?? null;
}
/** The stay a day belongs to: the one slept in that night, or on the last morning the one woken up in. */
export function stayFor(plan: Plan, date: string): PlanStay | null {
  return stayOn(plan, date) ?? plan.stays.find(s => s.to === date) ?? null;
}

// ---- cleaning what arrives over the network -------------------------------

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");
const time = (v: unknown): string => (typeof v === "string" && TIME.test(v) ? v : "");
const coord = (v: unknown, max: number): number | undefined => (typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= max ? Math.round(v * 1e5) / 1e5 : undefined);
/** lat and lng only ever come as a pair. */
const spot = (src: Record<string, unknown>): { lat?: number; lng?: number } => {
  const lat = coord(src.lat, 90), lng = coord(src.lng, 180);
  return lat !== undefined && lng !== undefined ? { lat, lng } : { lat: undefined, lng: undefined };
};
const url = (v: unknown): string => {
  const s = str(v, 2000).trim();
  return /^https?:\/\//i.test(s) ? s : s ? `https://${s}` : "";
};

function cleanTicket(v: unknown): PlanTicket | null {
  const src = v as Record<string, unknown> | null;
  if (!src || typeof src !== "object") return null;
  const id = str(src.id, 40);
  const file = typeof src.file === "number" && Number.isInteger(src.file) && src.file > 0 ? src.file : undefined;
  const link = file ? "" : url(src.url);
  if (!id || (!file && !link)) return null;
  return { id, name: str(src.name, 160).trim() || "Ticket", ...(file ? { file } : { url: link }) };
}
const spare = (v: unknown): number | undefined => { const n = Math.floor(Number(v)); return n > 0 ? Math.min(n, 30) : undefined; };
const cleanTickets = (v: unknown): PlanTicket[] => (Array.isArray(v) ? v.slice(0, 20).map(cleanTicket).filter((t): t is PlanTicket => !!t) : []);

function cleanItemFields(src: Record<string, unknown>): Partial<PlanItem> {
  const out: Partial<PlanItem> = {};
  if ("park" in src) out.park = str(src.park, 40);
  if ("open" in src) out.open = time(src.open);
  if ("close" in src) out.close = time(src.close);
  if ("mode" in src) out.mode = TRAVEL_MODES.some(m => m.key === src.mode) ? (src.mode as TravelMode) : "train";
  if ("from" in src) out.from = str(src.from, 120);
  if ("to" in src) out.to = str(src.to, 120);
  if ("dep" in src) out.dep = time(src.dep);
  if ("arr" in src) out.arr = time(src.arr);
  if ("dur" in src) out.dur = time(src.dur);
  if ("text" in src) out.text = str(src.text, 4000);
  if ("url" in src) out.url = url(src.url);
  return out;
}
function cleanItem(v: unknown): PlanItem | null {
  const src = v as Record<string, unknown> | null;
  if (!src || typeof src !== "object") return null;
  const kind = src.kind === "park" || src.kind === "travel" || src.kind === "note" ? src.kind : null;
  const id = str(src.id, 40);
  if (!kind || !id) return null;
  return { id, kind, ...cleanItemFields(src) };
}
function cleanStayFields(src: Record<string, unknown>): Partial<PlanStay> {
  const out: Partial<PlanStay> = {};
  if ("city" in src) out.city = str(src.city, 80);
  if ("name" in src) out.name = str(src.name, 160);
  if ("url" in src) out.url = url(src.url);
  if ("from" in src && isDate(src.from)) out.from = src.from;
  if ("to" in src && isDate(src.to)) out.to = src.to;
  if ("checkIn" in src) out.checkIn = time(src.checkIn);
  if ("checkOut" in src) out.checkOut = time(src.checkOut);
  if ("text" in src) out.text = str(src.text, 2000);
  if ("lat" in src || "lng" in src) Object.assign(out, spot(src));
  return out;
}

/** A whole plan as sent when a trip is made: only what a plan may hold, in the sizes it may hold. */
export function cleanPlan(v: unknown): Plan | null {
  const src = v as Record<string, unknown> | null;
  if (!src || typeof src !== "object" || !isDate(src.start) || !isDate(src.end) || src.end < src.start) return null;
  const plan = emptyPlan(str(src.title, 120) || "New trip", src.start, src.end);
  plan.notes = str(src.notes, 20000);
  for (const p of Array.isArray(src.parks) ? src.parks.slice(0, 80) : []) {
    const id = str(p?.id, 40), name = str(p?.name, 120);
    if (id && name) plan.parks.push({ id, name, feed: str(p?.feed, 120), ticketUrl: url(p?.ticketUrl), tickets: cleanTickets(p?.tickets), spare: spare(p?.spare), locked: p?.locked === true || undefined, ...spot(p ?? {}) });
  }
  for (const s of Array.isArray(src.stays) ? src.stays.slice(0, 60) : []) {
    const id = str(s?.id, 40);
    const f = cleanStayFields(s ?? {});
    if (id && f.from && f.to) plan.stays.push({ id, city: f.city ?? "", name: f.name ?? "", from: f.from, to: f.to, url: f.url, checkIn: f.checkIn, checkOut: f.checkOut, text: f.text, lat: f.lat, lng: f.lng });
  }
  const days = src.days && typeof src.days === "object" ? (src.days as Record<string, unknown>) : {};
  for (const [date, items] of Object.entries(days)) {
    if (!isDate(date) || !Array.isArray(items)) continue;
    const list = items.slice(0, 40).map(cleanItem).filter((i): i is PlanItem => !!i);
    if (list.length) plan.days[date] = list;
  }
  for (const l of Array.isArray(src.links) ? src.links.slice(0, 80) : []) {
    const id = str(l?.id, 40);
    if (id) plan.links.push({ id, label: str(l?.label, 160), url: url(l?.url) });
  }
  for (const t of Array.isArray(src.todos) ? src.todos.slice(0, 200) : []) {
    const id = str(t?.id, 40);
    if (id) plan.todos.push({ id, text: str(t?.text, 400), done: t?.done === true });
  }
  plan.done = Array.isArray(src.done) ? [...new Set(src.done.filter((k): k is string => typeof k === "string" && !!k).map(k => k.slice(0, 120)))].slice(0, 500) : [];
  return plan;
}

// ---- applying changes ------------------------------------------------------

function findItem(plan: Plan, id: string): { date: string; index: number } | null {
  for (const [date, items] of Object.entries(plan.days)) {
    const index = items.findIndex(i => i.id === id);
    if (index >= 0) return { date, index };
  }
  return null;
}

/**
 * The plan after one change. Never throws and never changes `plan` itself; a
 * change that no longer fits (its item was removed by the other phone, say) is
 * simply dropped. Adding the same thing twice adds it once, so a change that is
 * sent again after a bad connection does no harm.
 */
export function applyPlanOp(plan: Plan, op: PlanOp): Plan {
  const next: Plan = { ...plan, parks: [...plan.parks], stays: [...plan.stays], links: [...plan.links], days: { ...plan.days }, todos: [...(plan.todos ?? [])], done: [...(plan.done ?? [])] };
  const src = op as unknown as Record<string, unknown>;
  switch (op.t) {
    case "setMeta": {
      const p = (src.patch ?? {}) as Record<string, unknown>;
      if ("title" in p) next.title = str(p.title, 120);
      if ("notes" in p) next.notes = str(p.notes, 20000);
      const start = "start" in p && isDate(p.start) ? p.start : next.start;
      const end = "end" in p && isDate(p.end) ? p.end : next.end;
      if (start <= end) { next.start = start; next.end = end; }
      return next;
    }
    case "addPark": {
      const p = (src.park ?? {}) as Record<string, unknown>;
      const id = str(p.id, 40), name = str(p.name, 120).trim();
      if (!id || !name || next.parks.some(x => x.id === id) || next.parks.length >= 80) return plan;
      next.parks.push({ id, name, feed: str(p.feed, 120), ticketUrl: url(p.ticketUrl), tickets: cleanTickets(p.tickets), spare: spare(p.spare), locked: p.locked === true || undefined, ...spot(p) });
      return next;
    }
    case "setPark": {
      const i = next.parks.findIndex(x => x.id === op.id);
      if (i < 0) return plan;
      const p = (src.patch ?? {}) as Record<string, unknown>;
      const cur = { ...next.parks[i] };
      if ("name" in p && str(p.name, 120).trim()) cur.name = str(p.name, 120).trim();
      if ("feed" in p) cur.feed = str(p.feed, 120);
      if ("ticketUrl" in p) cur.ticketUrl = url(p.ticketUrl);
      if ("spare" in p) cur.spare = spare(p.spare);
      if ("locked" in p) cur.locked = p.locked === true || undefined;
      if ("lat" in p || "lng" in p) Object.assign(cur, spot(p));
      next.parks[i] = cur;
      return next;
    }
    case "removePark": {
      if (!next.parks.some(x => x.id === op.id)) return plan;
      next.parks = next.parks.filter(x => x.id !== op.id);
      for (const [date, items] of Object.entries(next.days)) {
        const kept = items.filter(i => !(i.kind === "park" && i.park === op.id));
        if (kept.length !== items.length) { if (kept.length) next.days[date] = kept; else delete next.days[date]; }
      }
      return next;
    }
    case "addItem": {
      const item = cleanItem(src.item);
      if (!item || !isDate(op.date) || findItem(next, item.id)) return plan;
      if (item.kind === "park" && !next.parks.some(p => p.id === item.park)) return plan;
      const list = [...(next.days[op.date] ?? [])];
      if (list.length >= 40) return plan;
      const at = typeof op.index === "number" ? Math.max(0, Math.min(op.index, list.length)) : list.length;
      list.splice(at, 0, item);
      next.days[op.date] = list;
      return next;
    }
    case "setItem": {
      const at = findItem(next, op.id);
      if (!at) return plan;
      const list = [...next.days[at.date]];
      const patch = cleanItemFields((src.patch ?? {}) as Record<string, unknown>);
      if (patch.park !== undefined && !next.parks.some(p => p.id === patch.park)) delete patch.park;
      list[at.index] = { ...list[at.index], ...patch };
      next.days[at.date] = list;
      return next;
    }
    case "moveItem": {
      const at = findItem(next, op.id);
      if (!at || !isDate(op.date)) return plan;
      const fromList = [...next.days[at.date]];
      const [item] = fromList.splice(at.index, 1);
      if (fromList.length) next.days[at.date] = fromList; else delete next.days[at.date];
      const toList = at.date === op.date ? fromList : [...(next.days[op.date] ?? [])];
      const index = typeof op.index === "number" ? Math.max(0, Math.min(op.index, toList.length)) : toList.length;
      toList.splice(index, 0, item);
      next.days[op.date] = toList;
      return next;
    }
    case "removeItem": {
      const at = findItem(next, op.id);
      if (!at) return plan;
      const list = next.days[at.date].filter(i => i.id !== op.id);
      if (list.length) next.days[at.date] = list; else delete next.days[at.date];
      return next;
    }
    case "addStay": {
      const s = (src.stay ?? {}) as Record<string, unknown>;
      const id = str(s.id, 40);
      const f = cleanStayFields(s);
      if (!id || !f.from || !f.to || f.to < f.from || next.stays.some(x => x.id === id) || next.stays.length >= 60) return plan;
      next.stays.push({ id, city: f.city ?? "", name: f.name ?? "", from: f.from, to: f.to, url: f.url, checkIn: f.checkIn, checkOut: f.checkOut, text: f.text, lat: f.lat, lng: f.lng });
      next.stays.sort((a, b) => a.from.localeCompare(b.from));
      return next;
    }
    case "setStay": {
      const i = next.stays.findIndex(x => x.id === op.id);
      if (i < 0) return plan;
      const cur = { ...next.stays[i], ...cleanStayFields((src.patch ?? {}) as Record<string, unknown>) };
      if (cur.to < cur.from) return plan;
      next.stays[i] = cur;
      next.stays.sort((a, b) => a.from.localeCompare(b.from));
      return next;
    }
    case "removeStay":
      next.stays = next.stays.filter(x => x.id !== op.id);
      return next;
    case "addLink": {
      const l = (src.link ?? {}) as Record<string, unknown>;
      const id = str(l.id, 40);
      if (!id || next.links.some(x => x.id === id) || next.links.length >= 80) return plan;
      next.links.push({ id, label: str(l.label, 160), url: url(l.url) });
      return next;
    }
    case "setLink": {
      const i = next.links.findIndex(x => x.id === op.id);
      if (i < 0) return plan;
      const p = (src.patch ?? {}) as Record<string, unknown>;
      const cur = { ...next.links[i] };
      if ("label" in p) cur.label = str(p.label, 160);
      if ("url" in p) cur.url = url(p.url);
      next.links[i] = cur;
      return next;
    }
    case "removeLink":
      next.links = next.links.filter(x => x.id !== op.id);
      return next;
    case "addTicket": {
      const i = next.parks.findIndex(x => x.id === op.park);
      const ticket = cleanTicket(src.ticket);
      const had = i < 0 ? [] : next.parks[i].tickets ?? [];
      if (i < 0 || !ticket || had.some(t => t.id === ticket.id) || had.length >= 20) return plan;
      next.parks[i] = { ...next.parks[i], tickets: [...had, ticket] };
      return next;
    }
    case "removeTicket": {
      const i = next.parks.findIndex(x => x.id === op.park);
      if (i < 0 || !(next.parks[i].tickets ?? []).some(t => t.id === op.id)) return plan;
      next.parks[i] = { ...next.parks[i], tickets: (next.parks[i].tickets ?? []).filter(t => t.id !== op.id) };
      return next;
    }
    case "addTodo": {
      const t = (src.todo ?? {}) as Record<string, unknown>;
      const id = str(t.id, 40);
      if (!id || next.todos.some(x => x.id === id) || next.todos.length >= 200) return plan;
      const at = typeof op.index === "number" ? Math.max(0, Math.min(op.index, next.todos.length)) : next.todos.length;
      next.todos.splice(at, 0, { id, text: str(t.text, 400), done: t.done === true });
      return next;
    }
    case "setTodo": {
      const i = next.todos.findIndex(x => x.id === op.id);
      if (i < 0) return plan;
      const p = (src.patch ?? {}) as Record<string, unknown>;
      const cur = { ...next.todos[i] };
      if ("text" in p) cur.text = str(p.text, 400);
      if ("done" in p) cur.done = p.done === true;
      next.todos[i] = cur;
      return next;
    }
    case "removeTodo":
      if (!next.todos.some(x => x.id === op.id)) return plan;
      next.todos = next.todos.filter(x => x.id !== op.id);
      return next;
    case "setDone": {
      const key = str(src.key, 120);
      if (!key || next.done.includes(key) === (op.on === true)) return plan;
      next.done = op.on === true ? [...next.done, key].slice(-500) : next.done.filter(k => k !== key);
      return next;
    }
    default:
      return plan;
  }
}

export function applyPlanOps(plan: Plan, ops: PlanOp[]): Plan {
  return ops.reduce((p, op) => (op && typeof op === "object" ? applyPlanOp(p, op) : p), plan);
}

// ---- taking a change back ----------------------------------------------------

/** The old values of the fields a patch touches, as a patch ("" or null where there was nothing). */
function before<T extends object>(cur: T, patch: object): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const was = cur as Record<string, unknown>;
  for (const k of Object.keys(patch)) out[k] = was[k] ?? (k === "lat" || k === "lng" ? null : "");
  if ("lat" in out || "lng" in out) { out.lat = was.lat ?? null; out.lng = was.lng ?? null; }
  return out;
}

/** The changes that undo `op`, worked out on the plan as it is just before `op`. Empty when `op` changes nothing. */
export function invertPlanOp(plan: Plan, op: PlanOp): PlanOp[] {
  switch (op.t) {
    case "setMeta": return [{ t: "setMeta", patch: before(plan, op.patch ?? {}) }];
    case "addPark": return plan.parks.some(p => p.id === op.park?.id) ? [] : [{ t: "removePark", id: op.park.id }];
    case "setPark": { const cur = plan.parks.find(p => p.id === op.id); return cur ? [{ t: "setPark", id: op.id, patch: before(cur, op.patch ?? {}) }] : []; }
    case "removePark": {
      const park = plan.parks.find(p => p.id === op.id);
      if (!park) return [];
      const back: PlanOp[] = [{ t: "addPark", park }];
      for (const [date, items] of Object.entries(plan.days)) items.forEach((item, index) => { if (item.kind === "park" && item.park === op.id) back.push({ t: "addItem", date, item, index }); });
      return back;
    }
    case "addItem": return findItem(plan, op.item?.id) ? [] : [{ t: "removeItem", id: op.item.id }];
    case "setItem": { const at = findItem(plan, op.id); return at ? [{ t: "setItem", id: op.id, patch: before(plan.days[at.date][at.index], op.patch ?? {}) }] : []; }
    case "moveItem": { const at = findItem(plan, op.id); return at ? [{ t: "moveItem", id: op.id, date: at.date, index: at.index }] : []; }
    case "removeItem": { const at = findItem(plan, op.id); return at ? [{ t: "addItem", date: at.date, item: plan.days[at.date][at.index], index: at.index }] : []; }
    case "addStay": return plan.stays.some(s => s.id === op.stay?.id) ? [] : [{ t: "removeStay", id: op.stay.id }];
    case "setStay": { const cur = plan.stays.find(s => s.id === op.id); return cur ? [{ t: "setStay", id: op.id, patch: before(cur, op.patch ?? {}) }] : []; }
    case "removeStay": { const cur = plan.stays.find(s => s.id === op.id); return cur ? [{ t: "addStay", stay: cur }] : []; }
    case "addLink": return plan.links.some(l => l.id === op.link?.id) ? [] : [{ t: "removeLink", id: op.link.id }];
    case "setLink": { const cur = plan.links.find(l => l.id === op.id); return cur ? [{ t: "setLink", id: op.id, patch: before(cur, op.patch ?? {}) }] : []; }
    case "removeLink": { const cur = plan.links.find(l => l.id === op.id); return cur ? [{ t: "addLink", link: cur }] : []; }
    case "addTicket": return plan.parks.find(p => p.id === op.park)?.tickets?.some(t => t.id === op.ticket?.id) ? [] : [{ t: "removeTicket", park: op.park, id: op.ticket.id }];
    case "removeTicket": { const cur = plan.parks.find(p => p.id === op.park)?.tickets?.find(t => t.id === op.id); return cur ? [{ t: "addTicket", park: op.park, ticket: cur }] : []; }
    case "addTodo": return (plan.todos ?? []).some(t => t.id === op.todo?.id) ? [] : [{ t: "removeTodo", id: op.todo.id }];
    case "setTodo": { const cur = (plan.todos ?? []).find(t => t.id === op.id); return cur ? [{ t: "setTodo", id: op.id, patch: { ...("text" in (op.patch ?? {}) ? { text: cur.text } : {}), ...("done" in (op.patch ?? {}) ? { done: cur.done === true } : {}) } }] : []; }
    case "removeTodo": { const i = (plan.todos ?? []).findIndex(t => t.id === op.id); return i >= 0 ? [{ t: "addTodo", todo: plan.todos[i], index: i }] : []; }
    case "setDone": return (plan.done ?? []).includes(op.key) === (op.on === true) ? [] : [{ t: "setDone", key: op.key, on: !op.on }];
    default: return [];
  }
}

/** Kilometres between two places, as the crow flies. */
export function kmBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/** Minutes from "09:30" to "17:00"; a time at or before the start is taken as the next day (a park open past midnight, a night train). */
export function minutesBetween(from?: string, to?: string): number | null {
  if (!from || !to || !TIME.test(from) || !TIME.test(to)) return null;
  const m = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  const d = m(to) - m(from);
  return d > 0 ? d : d + 1440;
}
/** 95 -> "1 h 35", 60 -> "1 h", 40 -> "40 min". */
export function asHours(minutes: number): string {
  const m = Math.round(minutes);
  if (m < 60) return `${m} min`;
  return m % 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}` : `${m / 60} h`;
}

// ---- words -----------------------------------------------------------------

// The grids word a thousand dates at every draw, and making a formatter is the slow part of wording
// one: so there is one formatter for each wording, and every date is worded once.
const wording = (opts: Intl.DateTimeFormatOptions) => {
  const f = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...opts }), said = new Map<string, string>();
  return (date: string): string => {
    let s = said.get(date);
    if (s === undefined) {
      const t = new Date(`${date}T12:00:00Z`);
      s = Number.isNaN(t.getTime()) ? "Invalid Date" : f.format(t);
      if (said.size > 4000) said.clear();
      said.set(date, s);
    }
    return s;
  };
};
export const weekday = wording({ weekday: "short" });
export const dayMonth = wording({ day: "numeric", month: "short" });
export const longDate = wording({ weekday: "long", day: "numeric", month: "long" });

/** "Seoul → Gyeongju" for a leg, with whatever is known. */
export function legLine(i: PlanItem): string {
  const mode = TRAVEL_MODES.find(m => m.key === i.mode)?.label ?? "Travel";
  const route = [i.from, i.to].filter(Boolean).join(" → ");
  const times = i.dep && i.arr ? `${i.dep}–${i.arr}` : i.dep ? `${i.dep}` : i.arr ? `arr. ${i.arr}` : "";
  return [route || mode, route ? mode : "", times].filter(Boolean).join(" · ");
}

/** The plan as the notes file it replaces: one line per day, grouped by where we sleep. */
export function planAsText(plan: Plan): string {
  const out: string[] = [`${plan.title} (${dayMonth(plan.start)} – ${dayMonth(plan.end)})`];
  let lastStay: string | null | undefined;
  tripDays(plan).forEach((date, n) => {
    const stay = stayFor(plan, date);
    if ((stay?.id ?? null) !== lastStay && stay) {
      out.push("", `${(stay.city || stay.name).toUpperCase()}${stay.checkIn || stay.checkOut ? ` (Check in ${stay.checkIn || "?"} – Checkout ${stay.checkOut || "?"})` : ""}`);
      if (stay.name) out.push(`${stay.name}${stay.url ? `: ${stay.url}` : ""}`);
    }
    lastStay = stay?.id ?? null;
    const items = (plan.days[date] ?? []).map(i => {
      if (i.kind === "park") return plan.parks.find(p => p.id === i.park)?.name ?? "Park";
      if (i.kind === "travel") return legLine(i);
      return i.text ?? "";
    }).filter(Boolean);
    out.push(`Day ${n + 1}: ${weekday(date)} ${dayMonth(date)} — ${items.join(" / ")}`);
  });
  if (plan.notes.trim()) out.push("", plan.notes.trim());
  return out.join("\n");
}
