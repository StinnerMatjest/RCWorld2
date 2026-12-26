"use client";

import { useState } from "react";
import { BedDouble, Check, Plus, X } from "lucide-react";
import { newId, type Plan } from "@/app/lib/tripPlan";
import type { Period } from "@/app/lib/tripStays";
import { TODO_GROUPS, type Todo } from "@/app/lib/tripTodos";
import { Field, HAIR, MODE_ICON, type Dispatch } from "./parts";
import { MUTED, RED } from "./routeParts";
import { PURPLE } from "./Travels";

// What is still to do before the trip. The planner finds what the plan lacks (a journey between
// two cities, a night without a stay) and what is to be booked (tickets, every journey, every
// stay); we tick off what is dealt with, and write our own lines on top.
//
// A line is the thing itself (the park, the two ends of a journey, the city) behind a picture of
// what it is: the park's number, how we travel, a bed in the city's colour. What the plan lacks is
// red, behind a red plus, and stands first. A click on a line goes to where it is dealt with. A
// group says how many of its lines are left. A line that is ticked stays where it is while the page
// is open. A park with a ticket saved under it is ticked off by
// that: its tick goes to the park, where the ticket is.

const Tick = ({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) => (
  <button type="button" role="checkbox" aria-checked={on} aria-label={label} onClick={onClick}
    className={`relative flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-[4px] border-2 transition-colors cursor-pointer before:absolute before:-inset-[10px] before:content-[''] ${on ? "border-brand bg-brand text-[#0b1220]" : "border-[#5b6f8d] text-transparent hover:border-brand-light"}`}>
    <Check size={15} strokeWidth={3.5} />
  </button>
);

export default function TodoView({ plan, todos, periods, hue, badge, dispatch, onGo }: {
  plan: Plan; todos: Todo[]; periods: Period[];
  /** A city's colour, by the key of its period. */
  hue: (cityKey: string) => string;
  /** A park's number in the park's colour. */
  badge: (park: string | undefined, small?: boolean) => React.ReactNode;
  dispatch: Dispatch; onGo: (t: Todo) => void;
}) {
  const [text, setText] = useState("");
  const add = () => { if (text.trim()) dispatch({ t: "addTodo", todo: { id: newId(), text: text.trim() } }); setText(""); };
  const done = (t: Todo) => !!t.auto || plan.done.includes(t.key);
  // A line that is ticked stays where it stands, struck through, so a second click takes the tick
  // back: what was dealt with when the page was opened stands last, and the rest keeps its place.
  const [last] = useState(() => new Set(todos.filter(done).map(t => t.key)));
  const head = "text-xl font-black tracking-[-0.4px] text-white";
  const rows = `mt-3 border-t ${HAIR}`;

  /** What a line is, as a picture: what the plan lacks is a red plus; else how we travel, a bed in the city's colour, the park's number. */
  const mark = (t: Todo) => {
    if (t.missing && !t.key.startsWith("closed:")) return <span className="flex h-[20px] w-[20px] items-center justify-center rounded-full border border-dashed border-current" style={{ color: RED }}><Plus size={12} strokeWidth={3} /></span>;
    if (t.mode) { const Icon = MODE_ICON[t.mode]; return <Icon size={18} strokeWidth={2.3} style={{ color: PURPLE }} />; }
    if (t.stay) { const p = periods.find(x => x.stays.some(s => s.id === t.stay)); return <BedDouble size={18} strokeWidth={2.3} style={{ color: p ? hue(p.cityKey) : MUTED }} />; }
    return t.park ? badge(t.park) : null;
  };
  /** A line: ticked off when it is dealt with; a click on it goes to where that is done. */
  const line = (t: Todo) => {
    const off = done(t), red = !!t.missing && !off;
    return (
      <div key={t.key} data-todo={t.key} data-done={off ? "1" : "0"} className={`flex min-h-[42px] items-center gap-3 border-b ${HAIR} py-1`}>
        <Tick on={off} label={t.text} onClick={() => (t.auto ? onGo(t) : dispatch({ t: "setDone", key: t.key, on: !off }))} />
        <button type="button" onClick={() => onGo(t)} className={`group/go flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer ${off ? "opacity-50" : ""}`}>
          <span className="flex w-[22px] shrink-0 justify-center">{mark(t)}</span>
          <span className="flex min-w-0 flex-wrap items-baseline gap-x-2.5">
            <b className={`transition-colors ${off ? "text-[#9aabc2] line-through" : red ? "" : "text-white group-hover/go:text-brand-light"}`} style={red ? { color: RED } : undefined}>{t.name}</b>
            {t.when && <span className="text-[13px] tabular-nums" style={{ color: red ? RED : MUTED }}>{t.when}</span>}
          </span>
        </button>
      </div>
    );
  };

  return (
    <div data-todos className="gap-x-12 min-[1100px]:columns-2">
      <section className="break-inside-avoid pt-8">
        <h2 className={head}>Ours</h2>
        <div className={rows}>
          {plan.todos.map(t => (
            <div key={t.id} data-own={t.id} className={`group/own flex min-h-[42px] items-center gap-3 border-b ${HAIR}`}>
              <Tick on={!!t.done} label={t.text || "To-do"} onClick={() => dispatch({ t: "setTodo", id: t.id, patch: { done: !t.done } })} />
              <div className="min-w-0 flex-1"><Field value={t.text} label="To-do" onCommit={v => (v.trim() ? dispatch({ t: "setTodo", id: t.id, patch: { text: v.trim() } }) : dispatch({ t: "removeTodo", id: t.id }))}
                className={`!border-transparent focus:!border-brand font-semibold ${t.done ? "!text-[#7d90ac] line-through" : ""}`} /></div>
              <button type="button" aria-label="Remove" onClick={() => dispatch({ t: "removeTodo", id: t.id })} className="p-1 text-slate-500 transition-colors hover:text-white cursor-pointer"><X size={16} strokeWidth={2.5} /></button>
            </div>
          ))}
          <form onSubmit={e => { e.preventDefault(); add(); }} className={`flex min-h-[42px] items-center gap-3 border-b ${HAIR}`}>
            <span className="h-[22px] w-[22px] shrink-0 rounded-[4px] border-2 border-dashed border-[#44546d]" />
            <input value={text} onChange={e => setText(e.target.value)} onBlur={add} placeholder="Something to remember" aria-label="New to-do"
              className="w-full bg-transparent py-1.5 font-semibold text-white outline-none placeholder:font-normal placeholder:text-slate-400" />
          </form>
        </div>
      </section>

      {TODO_GROUPS.map(g => {
        const list = todos.filter(t => t.group === g.key), left = list.filter(t => !done(t)).length;
        return list.length > 0 && (
          <section key={g.key} data-todogroup={g.key} className="break-inside-avoid pt-8">
            <h2 className={head}>{g.label}{left > 0 && <span className="ml-2.5 text-brand-light tabular-nums">{left}</span>}</h2>
            {/* what was dealt with when the page was opened stands last */}
            <div className={rows}>{[...list.filter(t => !last.has(t.key)), ...list.filter(t => last.has(t.key))].map(line)}</div>
          </section>
        );
      })}
      {todos.length === 0 && <p className="pt-8 text-[#cbd5e1]">Nothing is missing from the plan.</p>}
    </div>
  );
}
