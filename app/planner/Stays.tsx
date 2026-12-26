"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { dayMonth, daysBetween, newId, weekday, type Plan, type PlanOp, type PlanStay } from "@/app/lib/tripPlan";
import { makeRoom } from "@/app/lib/tripStays";
import { Field } from "./parts";
import { nightsSay } from "./routeParts";

// A stay, as the Route page fills it out: the hotel or Airbnb, its city, the day and the time we
// check in and out, a note. The days we give a stay are the days it gets: a stay it now lies over
// is cut back, and one with no night left is gone. One base for the whole trip is one stay that
// runs from the first day to the last.
//
// Another stay is added by saying it ("Add a stay"): the city, the day we check in, the day we
// check out. It gets those nights, and the stays that had them make room.

const on = (d: string) => `${weekday(d)} ${dayMonth(d)}`;
const keyOf = (s: string) => s.trim().toLowerCase();

/** A stay gets the nights `from`..`to`, as one step: the stays that had them make room. `fresh`: the stay is made by it. */
export const roomOps = (stays: PlanStay[], stay: PlanStay, from: string, to: string, fresh: boolean): PlanOp[] => {
  const room = makeRoom(stays, stay.id, from, to);
  return [
    ...room.gone.map((id): PlanOp => ({ t: "removeStay", id })),
    ...Object.entries(room.cut).map(([id, span]): PlanOp => ({ t: "setStay", id, patch: span })),
    ...room.after.map((a): PlanOp => ({ t: "addStay", stay: { ...a.of, id: newId(), from: a.from, to: a.to } })),
    fresh ? { t: "addStay", stay: { ...stay, from, to } } : { t: "setStay", id: stay.id, patch: { from, to } },
  ];
};

export type StayPatch = Extract<PlanOp, { t: "setStay" }>["patch"];

/** `empty`: what it says while no day is picked. */
const DaySelect = ({ label, value, days, empty, onPick }: { label: string; value: string; days: string[]; empty?: string; onPick: (date: string) => void }) => (
  <select aria-label={label} title={label} value={value} onChange={e => onPick(e.target.value)} className="rounded-[6px] bg-white/[0.09] py-1 pl-2 pr-1 font-semibold text-white outline-none transition-colors hover:bg-white/[0.16] focus-visible:ring-1 focus-visible:ring-brand cursor-pointer" style={{ colorScheme: "dark" }}>
    {empty !== undefined && <option value="">{empty}</option>}
    {(!value || days.includes(value) ? days : [value, ...days].sort()).map(d => <option key={d} value={d}>{on(d)}</option>)}
  </select>
);

/**
 * A stay is added by saying it: the city, the day we check in, the day we check out. It gets those
 * nights; the stays that had them make room. `onAdded`: the day it begins.
 */
export function AddStay({ plan, days, dispatchAll, onAdded }: { plan: Plan; days: string[]; dispatchAll: (ops: PlanOp[]) => void; onAdded: (from: string) => void }) {
  const [on, setOn] = useState(false);
  const [city, setCity] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  if (!on) return <button type="button" data-addstay-open onClick={() => setOn(true)} className="inline-flex items-center gap-1 text-sm font-semibold text-brand transition-colors hover:text-brand-light cursor-pointer"><Plus size={15} strokeWidth={3} />Add a stay</button>;
  const ok = !!from && !!to && from < to;
  const close = () => { setCity(""); setFrom(""); setTo(""); setOn(false); };
  const add = () => {
    if (!ok) return;
    dispatchAll(roomOps(plan.stays, { id: newId(), city: city.trim(), name: "", from, to }, from, to, true));
    onAdded(from);
    close();
  };
  return (
    <form data-addstay onSubmit={e => { e.preventDefault(); add(); }} onKeyDown={e => { if (e.key === "Escape") close(); }} className="flex basis-full flex-wrap items-center gap-x-5 gap-y-2 text-sm">
      <input autoFocus value={city} onChange={e => setCity(e.target.value)} placeholder="City" aria-label="City of the stay"
        className="w-[13rem] min-w-0 border-b border-brand bg-transparent py-1.5 font-semibold text-white outline-none placeholder:text-slate-400" />
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums">
        <DaySelect label="The day we check in" empty="Check in" value={from} days={days.slice(0, -1)} onPick={v => { setFrom(v); if (to && !(v < to)) setTo(""); }} />
        <span className="text-slate-400">–</span>
        <DaySelect label="The day we check out" empty="Check out" value={to} days={days.filter(d => d > (from || days[0]))} onPick={setTo} />
        {ok && <b className="ml-1 text-white">{nightsSay(daysBetween(from, to))}</b>}
      </span>
      <button type="submit" data-addstay-go disabled={!ok} className="font-semibold text-brand transition-colors hover:text-brand-light disabled:cursor-default disabled:text-slate-500 cursor-pointer">Add</button>
      <button type="button" onClick={close} className="font-semibold text-white transition-colors hover:text-brand-light cursor-pointer">Cancel</button>
    </form>
  );
}

/**
 * A stay, open to be changed: the hotel or Airbnb, its city, the day and the time we check in and
 * out, a note. `draft`: nights without a stay, as the stay they will be; it is not made until
 * something is said of it.
 */
export function StayEditor({ stay: s, days, draft = false, onSet, onDates, onRemove, onClose }: {
  stay: PlanStay; days: string[]; draft?: boolean; onSet: (patch: StayPatch) => void; onDates: (from: string, to: string) => void; onRemove: () => void; onClose: () => void;
}) {
  return (
    <div data-stayedit={s.id} className="pl-in rounded-[6px] bg-[#16253f] p-3.5 text-left sm:p-4">
      <div className="flex max-w-3xl flex-wrap items-center gap-x-3 gap-y-2">
        <span className="min-w-[12rem] shrink grow basis-[18rem]"><Field value={s.name} placeholder="Hotel or Airbnb" onCommit={v => onSet({ name: v })} className="font-bold" /></span>
        <span className="min-w-[9rem] shrink grow basis-[10rem]"><Field value={s.city} placeholder="City" onCommit={v => onSet(keyOf(v) === keyOf(s.city) ? { city: v } : { city: v, lat: null, lng: null })} label="City of this place" /></span>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-7 gap-y-2 text-sm">
        <span className="flex items-center gap-2">
          <span className="text-slate-400">Check in</span>
          <DaySelect label="The day we check in" value={s.from} days={days.filter(d => d < s.to)} onPick={v => onDates(v, s.to)} />
          <span className="w-[3.9rem]"><Field type="time" value={s.checkIn ?? ""} onCommit={v => onSet({ checkIn: v })} label="Check-in time" className="text-center" /></span>
        </span>
        <span className="flex items-center gap-2">
          <span className="text-slate-400">Check out</span>
          <DaySelect label="The day we check out" value={s.to} days={days.filter(d => d > s.from)} onPick={v => onDates(s.from, v)} />
          <span className="w-[3.9rem]"><Field type="time" value={s.checkOut ?? ""} onCommit={v => onSet({ checkOut: v })} label="Check-out time" className="text-center" /></span>
        </span>
        <b className="tabular-nums text-white">{nightsSay(daysBetween(s.from, s.to))}</b>
      </div>
      <div className="mt-2 max-w-3xl"><Field multiline value={s.text ?? ""} placeholder="Note" onCommit={v => onSet({ text: v })} className="text-sm text-slate-100" /></div>
      <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2">
        {!draft && <button type="button" data-removestay onClick={onRemove} className="text-sm font-semibold text-[#cbd5e1] hover:text-[#F87171] cursor-pointer">Remove</button>}
        <button type="button" data-staydone onClick={onClose} className="ml-auto text-sm font-semibold text-white hover:text-brand-light cursor-pointer">Done</button>
      </div>
    </div>
  );
}
