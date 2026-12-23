"use client";

import { useState } from "react";

/** The planner is ours alone: the same password as the rest of the admin tools. */
export default function PlannerLogin() {
  const [password, setPassword] = useState("");
  const [wrong, setWrong] = useState(false);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch("/api/authenticate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }) });
      if (res.ok) { try { window.localStorage.setItem("parkrating_admin_mode", "1"); } catch { /* private mode */ } window.location.reload(); return; }
      setWrong(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="mx-auto max-w-xs px-4 py-24 text-center">
      <h1 className="text-3xl font-black text-white">Trip planner</h1>
      <input type="password" autoFocus value={password} onChange={e => { setPassword(e.target.value); setWrong(false); }} placeholder="Password" aria-label="Password"
        className={`mt-8 w-full border-b bg-transparent py-2 text-center text-lg text-white outline-none placeholder:text-slate-500 focus:border-brand ${wrong ? "border-[#F87171]" : "border-white/20"}`} />
      <button type="submit" disabled={busy || !password} className="mt-6 w-full rounded-xl bg-brand px-6 py-3 font-bold text-white transition-colors hover:bg-brand-light disabled:opacity-40 cursor-pointer">Open</button>
    </form>
  );
}
