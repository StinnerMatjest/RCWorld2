"use client";

import { useRef, useState } from "react";
import { Plus, Ticket, X } from "lucide-react";
import { newId, type PlanPark, type PlanTicket } from "@/app/lib/tripPlan";
import { Field, TextButton, type Dispatch } from "./parts";

// A park's tickets: files kept with the trip (a PDF, a picture of the QR code) and links.
// `big`: at the gate, on the phone. Each ticket is one large button and nothing else.

export const ticketsOf = (park: PlanPark): PlanTicket[] => [...(park.tickets ?? []), ...(park.ticketUrl ? [{ id: "_link", name: "Ticket link", url: park.ticketUrl }] : [])];

export default function Tickets({ planId, park, dispatch, big = false }: { planId: number; park: PlanPark; dispatch: Dispatch; big?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [linking, setLinking] = useState(false);
  const picker = useRef<HTMLInputElement | null>(null);
  const list = ticketsOf(park);
  const href = (t: PlanTicket) => (t.file ? `/api/planner/${planId}/files/${t.file}` : t.url ?? "#");

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true); setError("");
    for (const f of Array.from(files)) {
      try {
        const type = f.type || (/\.pkpass$/i.test(f.name) ? "application/vnd.apple.pkpass" : "application/octet-stream");
        const res = await fetch(`/api/planner/${planId}/files`, { method: "POST", headers: { "Content-Type": type, "x-file-name": encodeURIComponent(f.name) }, body: f });
        const data = (await res.json().catch(() => ({}))) as { id?: number; error?: string };
        if (!res.ok || !data.id) throw new Error(data.error || "Could not save the file");
        dispatch({ t: "addTicket", park: park.id, ticket: { id: newId(), name: f.name.replace(/\.[a-z0-9]+$/i, "") || "Ticket", file: data.id } });
      } catch (e) { setError(e instanceof Error ? e.message : "Could not save the file"); }
    }
    setBusy(false);
    if (picker.current) picker.current.value = "";
  };

  if (big) {
    if (!list.length) return null;
    return (
      <div data-tickets={park.id} className="flex flex-col gap-2">
        {list.map(t => (
          <a key={t.id} href={href(t)} target="_blank" rel="noopener noreferrer" data-ticket={t.id}
            className="flex min-h-[56px] items-center justify-center gap-2.5 rounded-md bg-brand px-4 text-center text-lg font-black text-[#0b1220] transition-colors hover:bg-brand-light">
            <Ticket size={22} strokeWidth={2.5} className="shrink-0" /><span className="min-w-0 break-words">{list.length > 1 ? t.name : "Tickets"}</span>
          </a>
        ))}
      </div>
    );
  }

  return (
    <div data-tickets={park.id}>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
        {list.map(t => (
          <span key={t.id} className="group/t inline-flex min-w-0 items-center gap-1.5">
            <a href={href(t)} target="_blank" rel="noopener noreferrer" data-ticket={t.id} className="inline-flex min-w-0 items-center gap-1.5 text-sm font-bold text-white transition-colors hover:text-brand-light">
              <Ticket size={16} strokeWidth={2.25} className="shrink-0 text-brand-light" /><span className="truncate">{t.name}</span>
            </a>
            <button type="button" aria-label={`Remove ${t.name}`} onClick={() => (t.id === "_link" ? dispatch({ t: "setPark", id: park.id, patch: { ticketUrl: "" } }) : dispatch({ t: "removeTicket", park: park.id, id: t.id }))}
              className="text-slate-500 transition-colors hover:text-white cursor-pointer"><X size={14} strokeWidth={2.5} /></button>
          </span>
        ))}
        <TextButton onClick={() => picker.current?.click()}><Plus size={15} strokeWidth={3} />{busy ? "Saving…" : "File"}</TextButton>
        <TextButton onClick={() => setLinking(v => !v)}><Plus size={15} strokeWidth={3} />Link</TextButton>
      </div>
      {linking && (
        <div className="mt-1.5 max-w-md">
          <Field autoFocus value="" placeholder="https://" label="Ticket link" className="text-sm"
            onCommit={v => { if (v.trim()) dispatch({ t: "addTicket", park: park.id, ticket: { id: newId(), name: "Ticket link", url: v.trim() } }); setLinking(false); }} />
        </div>
      )}
      {error && <p className="mt-1.5 text-sm font-semibold text-[#F87171]">{error}</p>}
      <input ref={picker} type="file" hidden multiple accept="application/pdf,image/*,.pkpass" aria-label={`Ticket file for ${park.name}`} onChange={e => upload(e.target.files)} />
    </div>
  );
}
