"use client";

import { useEffect, useRef, useState } from "react";
import type * as Leaflet from "leaflet";
import "leaflet/dist/leaflet.css";

// The map of a trip, readable in order: every park carries its number in the trip (1 = the
// first one we visit), a ring marks each city we sleep in, and one line with arrows goes from
// city to city. A day's own way (from the bed, by the parks, to the bed) is only drawn while
// that day is under the mouse or open. A pin can be dragged to where the place really is.

/** `no`: a park's place in the trip, counted from 1; none while it has no day. */
export type MapPoint = { key: string; kind: "park" | "city"; id: string; name: string; lat: number; lng: number; color: string; no?: number };
export type MapLeg = { date: string; line: [number, number][] };

type Props = {
  points: MapPoint[];
  legs: MapLeg[];
  /** From city to city, in the order we sleep in them. */
  route: [number, number][];
  /** The day whose way is lit, and the pins that are lit. */
  hotDate: string | null;
  hot: string[];
  /** The pins that may be dragged to a new place right now (the park or stay that is open). All others stay put. */
  movable: string[];
  /** The name of the park waiting to be put on the map by a click, if any. */
  placing: string | null;
  /** What the map should show, and a key that changes when it should move there (another trip, a day opened). */
  frame: [number, number][];
  frameKey: string;
  onPick: (p: MapPoint) => void;
  onMove: (p: MapPoint, lat: number, lng: number) => void;
  onPlace: (lat: number, lng: number) => void;
  onHover: (key: string | null) => void;
};

const BASE = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}";
const NAMES = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}";
const CREDIT = "Map: Esri, HERE, Garmin, © OpenStreetMap contributors";

const CSS = `
.pm-map, .pm-map .leaflet-container { background: #0b1220; font: inherit; }
.pm-map .pm-base { filter: brightness(0.74) sepia(1) hue-rotate(186deg) saturate(1.7) contrast(1.08); }
.pm-map .leaflet-control-attribution { background: transparent; color: #64748b; font-size: 10px; padding: 0 6px 3px; }
.pm-map .leaflet-control-attribution a { color: inherit; }
.pm-map .leaflet-bar { border: 0; box-shadow: none; }
.pm-map .leaflet-bar a { background: #0f172a; color: #fff; border: 1px solid rgba(255,255,255,0.12); width: 30px; height: 30px; line-height: 28px; }
.pm-map .leaflet-bar a:hover { background: #1e293b; color: #f8941e; }
.pm-map.pm-placing .leaflet-container, .pm-map.pm-placing .leaflet-interactive { cursor: crosshair; }
.pm-pin { position: absolute; left: 0; top: 0; cursor: pointer; transition: opacity .15s; }
.pm-pin i { position: absolute; box-sizing: border-box; left: calc(var(--r) * -1); top: calc(var(--r) * -1); width: calc(var(--r) * 2); height: calc(var(--r) * 2); border-radius: 50%; background: var(--c); box-shadow: 0 0 0 2px #0b1220; transition: transform .15s; font: 800 12.5px/calc(var(--r) * 2) Arial, Helvetica, sans-serif; color: #0b1220; text-align: center; font-variant-numeric: tabular-nums; }
.pm-pin.pm-city i, .pm-pin.pm-loose i { background: #0b1220; border: 3px solid var(--c); }
.pm-pin b { position: absolute; white-space: nowrap; font: 700 12.5px/16px Arial, Helvetica, sans-serif; color: #fff; text-shadow: 0 0 3px #0b1220, 0 0 3px #0b1220, 0 0 6px #0b1220, 0 1px 2px #0b1220; padding: 0 2px; }
.pm-pin.pm-city b { color: var(--c); font-size: 14px; font-weight: 800; }
.pm-pin[data-side="r"] b { left: calc(var(--r) + 5px); top: -8px; }
.pm-pin[data-side="l"] b { right: calc(var(--r) + 5px); top: -8px; }
.pm-pin[data-side="t"] b { left: 0; top: calc(var(--r) * -1 - 20px); transform: translateX(-50%); }
.pm-pin[data-side="b"] b { left: 0; top: calc(var(--r) + 4px); transform: translateX(-50%); }
.pm-pin[data-side="tr"] b { left: var(--r); top: calc(var(--r) * -1 - 12px); }
.pm-pin[data-side="br"] b { left: var(--r); top: calc(var(--r) - 4px); }
.pm-pin[data-side="tl"] b { right: var(--r); top: calc(var(--r) * -1 - 12px); }
.pm-pin[data-side="bl"] b { right: var(--r); top: calc(var(--r) - 4px); }
.pm-pin[data-side="none"] b { visibility: hidden; }
.pm-pin[data-side="none"]:hover b { visibility: visible; left: calc(var(--r) + 5px); top: -8px; }
.pm-dim .pm-pin:not(.pm-hot) { opacity: 0.45; }
.pm-pin.pm-movable { cursor: grab; }
.pm-pin.pm-movable i { box-shadow: 0 0 0 2px #fff, 0 0 0 5px rgba(255,255,255,0.25); }
.pm-pin.pm-hot i { transform: scale(1.2); box-shadow: 0 0 0 2px #fff; }
.pm-pin.pm-hot { z-index: 5; }
.pm-arrow { position: absolute; left: -10px; top: -10px; width: 20px; height: 20px; pointer-events: none; }
.pm-arrow svg { display: block; }
.pm-dim .pm-arrow { opacity: 0.35; }
`;

type Box = { x: number; y: number; w: number; h: number };
const hits = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** How big a pin is drawn: a park with a number, a city, a park that has no day yet. */
const radius = (p: MapPoint) => (p.kind === "city" ? 7 : p.no ? 11 : 6);

type Made = { p: MapPoint; el: HTMLElement; marker: Leaflet.Marker };
type Arrow = { el: HTMLElement; a: Leaflet.LatLng; b: Leaflet.LatLng };

export default function PlanMap({ points, legs, route, hotDate, hot, movable, placing, frame, frameKey, onPick, onMove, onPlace, onHover }: Props) {
  const box = useRef<HTMLDivElement | null>(null);
  const lib = useRef<typeof Leaflet | null>(null);
  const map = useRef<Leaflet.Map | null>(null);
  const pins = useRef<Leaflet.LayerGroup | null>(null);
  const lines = useRef<Leaflet.LayerGroup | null>(null);
  const made = useRef<Made[]>([]);
  const arrows = useRef<Arrow[]>([]);
  const hotNow = useRef<string[]>(hot);
  hotNow.current = hot;
  const fitted = useRef("");
  const [ready, setReady] = useState(false);
  const [turn, setTurn] = useState(0);
  const calls = useRef({ onPick, onMove, onPlace, onHover, placing });
  calls.current = { onPick, onMove, onPlace, onHover, placing };

  // Names go where there is room: beside, above or below the pin, never on top of another name or pin.
  const layout = useRef(() => {
    const m = map.current;
    if (!m) return;
    const size = m.getSize(), lit = hotNow.current;
    for (const ar of arrows.current) ar.el.style.display = m.latLngToContainerPoint(ar.a).distanceTo(m.latLngToContainerPoint(ar.b)) < 70 ? "none" : "";
    const at = made.current.map(x => ({ ...x, pt: m.latLngToContainerPoint(x.marker.getLatLng()) }));
    const dots: Box[] = at.map(a => { const r = radius(a.p) + 1; return { x: a.pt.x - r, y: a.pt.y - r, w: r * 2, h: r * 2 }; });
    const taken: Box[] = [];
    const order = at.map((a, i) => ({ a, i })).sort((x, y) => Number(lit.includes(y.a.p.key)) - Number(lit.includes(x.a.p.key)) || Number(y.a.p.kind === "city") - Number(x.a.p.kind === "city"));
    for (const { a, i } of order) {
      const label = a.el.lastElementChild as HTMLElement;
      const w = label.offsetWidth, h = label.offsetHeight || 16;
      const { x, y } = a.pt, r = radius(a.p);
      const spots: [string, Box][] = [
        ["r", { x: x + r + 5, y: y - h / 2, w, h }], ["l", { x: x - r - 5 - w, y: y - h / 2, w, h }],
        ["t", { x: x - w / 2, y: y - r - 4 - h, w, h }], ["b", { x: x - w / 2, y: y + r + 4, w, h }],
        ["tr", { x: x + r, y: y - r - 12, w, h }], ["br", { x: x + r, y: y + r - 4, w, h }],
        ["tl", { x: x - r - w, y: y - r - 12, w, h }], ["bl", { x: x - r - w, y: y + r - 4, w, h }],
      ];
      const free = (b: Box) => !taken.some(t => hits(t, b)) && !dots.some((d, j) => j !== i && hits(d, b));
      const inside = (b: Box) => b.x >= 2 && b.y >= 2 && b.x + b.w <= size.x - 2 && b.y + b.h <= size.y - 2;
      const pick = spots.find(([, b]) => free(b) && inside(b)) ?? spots.find(([, b]) => free(b));
      a.el.dataset.side = pick ? pick[0] : lit.includes(a.p.key) ? "r" : "none";
      if (pick) taken.push(pick[1]);
    }
  });

  useEffect(() => {
    let gone = false;
    (async () => {
      const L = (await import("leaflet")).default;
      if (gone || !box.current) return;
      const touch = window.matchMedia("(pointer: coarse)").matches;
      // On a phone one finger scrolls the page past the map; two fingers move and zoom it.
      const m = L.map(box.current, { zoomSnap: 1, zoomDelta: 1, dragging: !touch, worldCopyJump: true, minZoom: 2, maxZoom: 16 }).setView([30, 10], 2);
      m.attributionControl.setPrefix(false);
      L.tileLayer(BASE, { maxZoom: 16, detectRetina: true, className: "pm-base", attribution: CREDIT }).addTo(m);
      const names = L.tileLayer(NAMES, { maxZoom: 16, className: "pm-names", opacity: 0 }).addTo(m);
      lines.current = L.layerGroup().addTo(m);
      pins.current = L.layerGroup().addTo(m);
      m.on("click", e => { if (calls.current.placing) calls.current.onPlace(e.latlng.lat, e.latlng.lng); });
      m.on("zoomend moveend resize", () => layout.current());
      // Seen from far away the map's own town names sit right under our labels, so they only show close up.
      const far = () => { names.setOpacity(m.getZoom() < 10 ? 0 : 0.55); m.getContainer().dataset.zoom = String(m.getZoom()); };
      m.on("zoomend", far); far();
      lib.current = L; map.current = m;
      setReady(true);
    })();
    return () => { gone = true; map.current?.remove(); map.current = null; };
  }, []);

  // The map keeps its size right when the column it sits in changes.
  useEffect(() => {
    if (!ready || !box.current) return;
    // Taller or shorter (the page scrolling under the site's header): keep the view. Another width
    // (the window resized, a phone turned): frame the trip again.
    let width = box.current.clientWidth;
    const ro = new ResizeObserver(() => {
      map.current?.invalidateSize({ pan: false });
      const now = box.current?.clientWidth ?? width;
      if (Math.abs(now - width) > 60) { width = now; fitted.current = ""; setTurn(t => t + 1); }
    });
    ro.observe(box.current);
    return () => ro.disconnect();
  }, [ready]);

  // The pins. They are only made again when the places change, never because the mouse moved:
  // a pin that is rebuilt under the mouse flickers and cannot be clicked or dragged.
  useEffect(() => {
    const L = lib.current;
    if (!ready || !L || !pins.current) return;
    pins.current.clearLayers();
    made.current = [];
    for (const p of points) {
      const el = document.createElement("div");
      el.className = `pm-pin pm-${p.kind}${p.kind === "park" && !p.no ? " pm-loose" : ""}`;
      el.style.setProperty("--c", p.color);
      el.style.setProperty("--r", `${radius(p)}px`);
      el.dataset.side = "r";
      el.dataset.pin = p.key;
      const dot = document.createElement("i"), name = document.createElement("b");
      if (p.no) dot.textContent = String(p.no);
      name.textContent = p.name;
      el.append(dot, name);
      const marker = L.marker([p.lat, p.lng], { icon: L.divIcon({ html: el, className: "", iconSize: [0, 0] }), draggable: true, keyboard: false, zIndexOffset: p.kind === "city" ? 0 : 200 });
      marker.on("click", () => calls.current.onPick(p));
      marker.on("mouseover", () => calls.current.onHover(p.key));
      marker.on("mouseout", () => calls.current.onHover(null));
      marker.on("dragend", () => { const at = marker.getLatLng(); calls.current.onMove(p, at.lat, at.lng); });
      marker.addTo(pins.current);
      marker.dragging?.disable();
      made.current.push({ p, el, marker });
    }
    layout.current();
  }, [ready, points]);

  // Which pins are lit, and which may be dragged.
  useEffect(() => {
    if (!ready) return;
    for (const { p, el, marker } of made.current) {
      const lit = hot.includes(p.key), free = movable.includes(p.key);
      el.classList.toggle("pm-hot", lit);
      el.classList.toggle("pm-movable", free);
      marker.setZIndexOffset(lit || free ? 1000 : p.kind === "city" ? 0 : 200);
      if (free) marker.dragging?.enable(); else marker.dragging?.disable();
    }
    box.current?.classList.toggle("pm-dim", hot.length > 0 && points.some(p => hot.includes(p.key)));
    layout.current();
  }, [ready, points, hot, movable]);

  // The lines.
  useEffect(() => {
    const L = lib.current, m = map.current;
    if (!ready || !L || !m || !lines.current) return;
    lines.current.clearLayers();
    arrows.current = [];
    const lit = legs.find(l => l.date === hotDate);
    // From city to city, with an arrow on every stretch. The arrow sits past the middle, so the way
    // there and the way back along the same line show as two arrows, not one on top of the other.
    if (route.length > 1) {
      L.polyline(route, { color: "#ffffff", weight: 2, opacity: lit ? 0.22 : 0.7, interactive: false }).addTo(lines.current);
      for (let i = 1; i < route.length; i++) {
        const a = m.project(route[i - 1], 10), b = m.project(route[i], 10);
        const el = document.createElement("div");
        el.className = "pm-arrow";
        el.style.transform = `rotate(${(Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI}deg)`;
        el.innerHTML = '<svg width="20" height="20" viewBox="0 0 14 14"><path d="M2 1.5 L13 7 L2 12.5 L5 7 Z" fill="#fff" stroke="#0b1220" stroke-width="1"/></svg>';
        L.marker(m.unproject(a.add(b.subtract(a).multiplyBy(0.6)), 10), { icon: L.divIcon({ html: el, className: "", iconSize: [0, 0] }), interactive: false, keyboard: false }).addTo(lines.current);
        arrows.current.push({ el, a: L.latLng(route[i - 1]), b: L.latLng(route[i]) });
      }
    }
    if (lit) L.polyline(lit.line, { color: "#f8941e", weight: 3, opacity: 1, interactive: false }).addTo(lines.current);
    layout.current();
  }, [ready, legs, route, hotDate]);

  // What the map shows.
  useEffect(() => {
    const L = lib.current, m = map.current;
    if (!ready || !L || !m || !frame.length || fitted.current === frameKey) return;
    const first = !fitted.current;
    fitted.current = frameKey;
    const pad = Math.min(120, Math.round(m.getSize().x / 3.5));
    if (frame.length === 1) m.setView(frame[0], 10, { animate: !first });
    else m.fitBounds(L.latLngBounds(frame), { paddingTopLeft: [Math.min(70, pad), 48], paddingBottomRight: [pad, 48], maxZoom: 11, animate: !first, duration: 0.5 });
    layout.current();
  }, [ready, turn, frame, frameKey]);

  return (
    <>
      <style>{CSS}</style>
      <div className={`pm-map isolate h-full w-full ${placing ? "pm-placing" : ""}`}>
        <div ref={box} data-map className="h-full w-full" />
      </div>
    </>
  );
}
