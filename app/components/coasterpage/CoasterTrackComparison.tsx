import React from "react";
import type { CoasterTrackSpecs } from "@/app/types";

const fmt = (v: number, d = 0) => v.toLocaleString("en-GB", { maximumFractionDigits: d });
const duration = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")} min` : `${Math.round(s)} sec`);

type Row = { label: string; value: (t: CoasterTrackSpecs) => string | null };

/** The figures shown first, and the ones behind "More specs". */
const MAIN_ROWS: Row[] = [
  { label: "Top speed", value: (t) => (t.speed ? `${fmt(t.speed, 1)} mph` : null) },
  { label: "Height", value: (t) => (t.height ? `${fmt(t.height, 1)} ft` : null) },
  { label: "Length", value: (t) => (t.length ? `${fmt(t.length)} ft` : null) },
  { label: "Inversions", value: (t) => (t.inversions != null ? String(t.inversions) : null) },
];
const EXTRA_ROWS: Row[] = [
  { label: "Ride time", value: (t) => (t.duration ? duration(t.duration) : null) },
  { label: "Drop", value: (t) => (t.drop ? `${fmt(t.drop, 1)} ft` : null) },
  { label: "Max G-force", value: (t) => (t.gforce ? `${fmt(t.gforce, 1)} G` : null) },
  { label: "Steepest drop", value: (t) => (t.verticalAngle ? `${fmt(t.verticalAngle)}°` : null) },
];

/**
 * The numbers of a dual track coaster: one column per track, one row per
 * figure, so the tracks can be read against each other. Rows no track has a
 * value for are left out.
 */
export default function CoasterTrackComparison({ tracks, showAll }: { tracks: CoasterTrackSpecs[]; showAll: boolean }) {
  const rows = [...MAIN_ROWS, ...(showAll ? EXTRA_ROWS : [])].filter((r) => tracks.some((t) => r.value(t) !== null));
  const columns = `minmax(0, 1fr) repeat(${tracks.length}, minmax(0, 1fr))`;

  return (
    <div className="text-sm">
      <div className="grid gap-x-4 pb-2 border-b border-slate-800" style={{ gridTemplateColumns: columns }}>
        <span />
        {tracks.map((t, i) => (
          <span key={i} className="text-right text-xs font-bold uppercase tracking-wider text-brand truncate">{t.name || `Track ${i + 1}`}</span>
        ))}
      </div>
      {rows.map((r) => (
        <div key={r.label} className="grid gap-x-4 items-baseline py-2.5 border-b border-slate-800/70 last:border-0" style={{ gridTemplateColumns: columns }}>
          <span className="text-xs text-slate-400 uppercase tracking-wider">{r.label}</span>
          {tracks.map((t, i) => (
            <span key={i} className="text-right text-base md:text-lg font-bold text-white tabular-nums">{r.value(t) ?? "–"}</span>
          ))}
        </div>
      ))}
    </div>
  );
}
