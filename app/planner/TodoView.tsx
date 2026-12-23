"use client";

import { useState } from "react";
import { Check, X } from "lucide-react";
import { newId, type Plan } from "@/app/lib/tripPlan";
import { TODO_GROUPS, type Todo } from "@/app/lib/tripTodos";
import { Field, HAIR, TextButton, type Dispatch } from "./parts";

// What is still to do before the trip. The planner finds what the plan lacks (tickets, a journey
// between two cities, a bed); we tick off what is dealt with, and write our own lines on top.

const Tick = ({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) => (
  <button type="button" role="checkbox" aria-checked={on} aria-label={label} onClick={onClick}
    className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-[4px] border-2 transition-colors cursor-pointer ${on ? "border-brand bg-brand text-[#0b1220]" : "border-[#5b6f8d] text-transparent hover:border-brand-light"}`}>
    <Check size={15} strokeWidth={3.5} />
  </button>
);

export default function TodoView({ plan, todos, dispatch, onGo, onAddLeg }: {
  plan: Plan; todos: Todo[]; dispatch: Dispatch; onGo: (t: Todo) => void; onAddLeg: (t: Todo) => void;
}) {
  const [text, setText] = useState("");
  const add = () => { if (text.trim()) dispatch({ t: "addTodo", todo: { id: newId(), text: text.trim() } }); setText(""); };
  const done = (t: Todo) => plan.done.includes(t.key);
  const head = "pt-8 text-xl font-black tracking-[-0.4px] text-white";
  return (
    <div data-todos className="gap-x-12 min-[1100px]:columns-2">
      <section className="break-inside-avoid">
      <h2 className={head}>Ours</h2>
      <div className={`mt-3 border-t ${HAIR}`}>
        {plan.todos.map(t => (
          <div key={t.id} data-own={t.id} className={`group/own flex min-h-[46px] items-center gap-3 border-b ${HAIR}`}>
            <Tick on={!!t.done} label={t.text || "To-do"} onClick={() => dispatch({ t: "setTodo", id: t.id, patch: { done: !t.done } })} />
            <div className="min-w-0 flex-1"><Field value={t.text} label="To-do" onCommit={v => (v.trim() ? dispatch({ t: "setTodo", id: t.id, patch: { text: v.trim() } }) : dispatch({ t: "removeTodo", id: t.id }))}
              className={`!border-transparent focus:!border-brand font-semibold ${t.done ? "!text-[#7d90ac] line-through" : ""}`} /></div>
            <button type="button" aria-label="Remove" onClick={() => dispatch({ t: "removeTodo", id: t.id })} className="p-1 text-slate-500 transition-colors hover:text-white cursor-pointer"><X size={16} strokeWidth={2.5} /></button>
          </div>
        ))}
        <form onSubmit={e => { e.preventDefault(); add(); }} className={`flex min-h-[46px] items-center gap-3 border-b ${HAIR}`}>
          <span className="h-[22px] w-[22px] shrink-0 rounded-[4px] border-2 border-dashed border-[#44546d]" />
          <input value={text} onChange={e => setText(e.target.value)} onBlur={add} placeholder="Something to remember" aria-label="New to-do"
            className="w-full bg-transparent py-1.5 font-semibold text-white outline-none placeholder:font-normal placeholder:text-slate-400" />
        </form>
      </div>
      </section>

      {TODO_GROUPS.map(g => {
        const list = todos.filter(t => t.group === g.key);
        if (!list.length) return null;
        const sorted = [...list.filter(t => !done(t)), ...list.filter(done)];
        return (
          <section key={g.key} data-todogroup={g.key} className="break-inside-avoid">
            <h2 className={head}>{g.label}</h2>
            <div className={`mt-3 border-t ${HAIR}`}>
              {sorted.map(t => (
                <div key={t.key} data-todo={t.key} data-done={done(t) ? "1" : "0"} className={`flex min-h-[46px] items-center gap-3 border-b ${HAIR} py-1.5`}>
                  <Tick on={done(t)} label={t.text} onClick={() => dispatch({ t: "setDone", key: t.key, on: !done(t) })} />
                  <button type="button" onClick={() => onGo(t)} className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 text-left cursor-pointer group/go">
                    <span className={`font-bold transition-colors ${done(t) ? "text-[#7d90ac] line-through" : "text-white group-hover/go:text-brand-light"}`}>{t.text}</span>
                    {t.sub && <span className="text-[13px] text-[#9aabc2]">{t.sub}</span>}
                  </button>
                  {t.leg && !done(t) && <TextButton onClick={() => onAddLeg(t)} className="shrink-0">Add it</TextButton>}
                </div>
              ))}
            </div>
          </section>
        );
      })}
      {todos.length === 0 && <p className="pt-8 text-[#cbd5e1]">Nothing is missing from the plan.</p>}
    </div>
  );
}
