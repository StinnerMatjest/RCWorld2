"use client";

import { TRAVEL_MODES, type PlanItem } from "@/app/lib/tripPlan";
import { Field, MODE_ICON, PLACES } from "./parts";

export const PURPLE = "#b298fc";

/** A journey, open: how, from where to where, when, a note. `draft`: it is not made yet; filling something out, or "Done", makes it. */
export function LegEditor({ item, draft, took, onSet, onRemove, onClose }: {
  item: PlanItem; draft: boolean; took: string; onSet: (patch: Partial<PlanItem>) => void; onRemove: () => void; onClose: () => void;
}) {
  const mode = item.mode ?? "train";
  return (
    <div data-legedit={item.id} className="pl-in rounded-[6px] bg-[#16253f] p-3.5 text-left sm:p-4">
      <div className="flex flex-wrap gap-x-5 gap-y-1.5">
        {TRAVEL_MODES.map(m => {
          const Icon = MODE_ICON[m.key];
          return (
            <button key={m.key} type="button" aria-pressed={mode === m.key} onClick={() => onSet({ mode: m.key })}
              className={`inline-flex items-center gap-1.5 text-sm font-semibold transition-colors cursor-pointer ${mode === m.key ? "text-white" : "text-[#7d90ac] hover:text-white"}`}>
              <Icon size={16} strokeWidth={2.25} style={mode === m.key ? { color: PURPLE } : undefined} />{m.label}
            </button>
          );
        })}
      </div>
      <div className="mt-3 flex max-w-3xl flex-wrap items-center gap-x-3 gap-y-2">
        <span className="flex min-w-[15rem] shrink grow basis-[24rem] items-center gap-2">
          <Field value={item.from ?? ""} placeholder="From" list={PLACES} onCommit={v => onSet({ from: v })} className="font-bold" />
          <span className="text-slate-400">→</span>
          <Field value={item.to ?? ""} placeholder="To" list={PLACES} onCommit={v => onSet({ to: v })} className="font-bold" />
        </span>
        <span className="flex shrink-0 items-center gap-2">
          <span className="w-[3.9rem]"><Field type="time" value={item.dep ?? ""} placeholder="Leaves" onCommit={v => onSet({ dep: v })} className="text-center" /></span>
          <span className="text-slate-400">–</span>
          <span className="w-[3.9rem]"><Field type="time" value={item.arr ?? ""} placeholder="Arrives" onCommit={v => onSet({ arr: v })} className="text-center" /></span>
        </span>
        {/* a flight leaves and lands in two time zones: how long it takes is said, not counted */}
        {mode === "flight"
          ? <span className="flex shrink-0 items-center gap-2 text-sm"><span className="text-slate-400">Duration</span><span className="w-[3.9rem]"><Field type="time" value={item.dur ?? ""} onCommit={v => onSet({ dur: v })} label="How long the flight takes, hours and minutes" className="text-center" /></span></span>
          : took && <b className="shrink-0 text-sm tabular-nums" style={{ color: PURPLE }}>{took}</b>}
      </div>
      <div className="mt-2 max-w-3xl"><Field multiline value={item.text ?? ""} placeholder="Note" onCommit={v => onSet({ text: v })} className="text-sm text-slate-100" /></div>
      <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2">
        {!draft && <button type="button" data-removeleg onClick={onRemove} className="text-sm font-semibold text-[#cbd5e1] hover:text-[#F87171] cursor-pointer">Remove</button>}
        <button type="button" data-legdone onClick={() => { if (draft) onSet({}); onClose(); }} className="ml-auto text-sm font-semibold text-white hover:text-brand-light cursor-pointer">Done</button>
      </div>
    </div>
  );
}
