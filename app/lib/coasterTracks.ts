import { pool } from "@/app/lib/db";
import type { CoasterTrackSpecs, RollerCoasterSpecs } from "@/app/types";

// Dual track coasters (Winjas Force/Fear, Stampida Red/Blue) have two sets of
// numbers. The first track is the coaster's normal specs row, so lists, rankings
// and games keep working on it unchanged. Further tracks live next to it in
// rollercoasterspecs.extra_tracks as a JSON list, and only the coaster page reads them.
//
// Columns are added in place; runs once per process.
let ready: Promise<void> | null = null;
export function ensureTrackColumns(): Promise<void> {
  if (!ready) {
    ready = pool
      .query(`
        ALTER TABLE rollercoasterspecs
          ADD COLUMN IF NOT EXISTS track_name TEXT,
          ADD COLUMN IF NOT EXISTS extra_tracks JSONB NOT NULL DEFAULT '[]'::jsonb;
      `)
      .then(() => undefined)
      .catch((err) => { ready = null; throw err; });
  }
  return ready;
}

const toNum = (v: unknown): number | null => (v === "" || v === null || v === undefined || Number.isNaN(Number(v)) ? null : Number(v));
const toInt = (v: unknown): number | null => { const n = toNum(v); return n === null ? null : Math.round(n); };

/** The extra tracks of a request body, cleaned: numbers or null, blank names dropped, nothing empty kept. */
export function cleanExtraTracks(input: unknown): CoasterTrackSpecs[] {
  if (!Array.isArray(input)) return [];
  return input
    .map((t: Record<string, unknown>): CoasterTrackSpecs => ({
      name: typeof t?.name === "string" && t.name.trim() ? t.name.trim() : null,
      length: toNum(t?.length),
      height: toNum(t?.height),
      drop: toNum(t?.drop),
      speed: toNum(t?.speed),
      inversions: toInt(t?.inversions),
      verticalAngle: toNum(t?.verticalAngle),
      gforce: toNum(t?.gforce),
      duration: toInt(t?.duration),
    }))
    .filter((t) => Object.values(t).some((v) => v !== null));
}

/** A rollercoasterspecs row (duration may be aliased) as the specs object the pages use. */
export function specsFromRow(row: Record<string, unknown>): RollerCoasterSpecs {
  const text = (v: unknown) => (typeof v === "string" ? v : null);
  const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return {
    type: text(row.type),
    classification: text(row.classification),
    length: num(row.length),
    height: num(row.height),
    drop: num(row.drop),
    speed: num(row.speed),
    inversions: num(row.inversions),
    verticalAngle: num(row.vertical_angle),
    gforce: num(row.gforce),
    duration: num(row.duration ?? row.duration_sec),
    notes: text(row.notes),
    trackName: text(row.track_name),
    extraTracks: Array.isArray(row.extra_tracks) ? (row.extra_tracks as CoasterTrackSpecs[]) : [],
  };
}
