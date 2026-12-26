"use client";

import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { Plus, Ticket, X } from "lucide-react";
import { newId, type PlanPark, type PlanTicket } from "@/app/lib/tripPlan";
import { Field, TextButton, type Dispatch } from "./parts";

// A park's tickets: files kept with the trip (a PDF, a picture of the QR code) and links.
// `big`: at the gate, on the phone. Each ticket is one large button and nothing else.
// A ticket that is a picture comes up on the page itself, as large as the screen; the others (a PDF,
// a wallet pass, a link) open in the browser as they always did.

export const ticketsOf = (park: PlanPark): PlanTicket[] => [...(park.tickets ?? []), ...(park.ticketUrl ? [{ id: "_link", name: "Ticket link", url: park.ticketUrl }] : [])];

type Shot = { id: string; name: string; src: string };

/** Which files are pictures: each is fetched once as one, so it is also at hand when it is asked for. */
const PICTURE = new Map<string, boolean>();
const ASKED = new Map<string, Promise<boolean>>();
const isPicture = (src: string) => {
  let asked = ASKED.get(src);
  if (!asked) {
    asked = new Promise<boolean>(done => {
      const img = new Image();
      img.onload = () => done(img.naturalWidth > 0);
      img.onerror = () => done(false);
      img.src = src;
    }).then(yes => { PICTURE.set(src, yes); return yes; });
    ASKED.set(src, asked);
  }
  return asked;
};
function usePictures(srcs: string[]) {
  const [, again] = useState(0);
  const key = srcs.join("|");
  useEffect(() => {
    let live = true;
    for (const src of key ? key.split("|") : []) if (!PICTURE.has(src)) void isPicture(src).then(() => { if (live) again(n => n + 1); });
    return () => { live = false; };
  }, [key]);
  return (src: string) => PICTURE.get(src);
}

/**
 * The tickets that are pictures, one to a screen: a swipe (or an arrow key) goes to the next one.
 * Done, Esc and the phone's own Back close it. The screen stays on while it shows.
 */
function TicketView({ shots, start, onClose }: { shots: Shot[]; start: number; onClose: () => void }) {
  const pages = useRef<HTMLDivElement | null>(null);
  const [at, setAt] = useState(start);
  const close = useRef(onClose);
  close.current = onClose;
  useLayoutEffect(() => { const el = pages.current; if (el) el.scrollLeft = start * el.clientWidth; }, [start]);
  useEffect(() => {
    // It was opened as a step of its own (see `show`): a step back is how it closes, whoever asks.
    const pop = () => close.current();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); if (!e.repeat) window.history.back(); return; }
      const way = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0, el = pages.current;
      if (way && el) { e.preventDefault(); el.scrollBy({ left: way * el.clientWidth, behavior: "smooth" }); }
    };
    window.addEventListener("popstate", pop);
    window.addEventListener("keydown", key, true);
    const root = document.documentElement, was = root.style.overflow;
    root.style.overflow = "hidden";
    let lock: WakeLockSentinel | null = null, gone = false;
    const wake = () => {
      if (document.visibilityState !== "visible" || !("wakeLock" in navigator)) return;
      navigator.wakeLock.request("screen").then(l => { if (gone) void l.release().catch(() => {}); else lock = l; }).catch(() => { /* not allowed: the screen dims as usual */ });
    };
    wake();
    document.addEventListener("visibilitychange", wake);
    return () => {
      gone = true;
      window.removeEventListener("popstate", pop);
      window.removeEventListener("keydown", key, true);
      document.removeEventListener("visibilitychange", wake);
      root.style.overflow = was;
      void lock?.release().catch(() => {});
    };
  }, []);
  const shown = shots[Math.min(at, shots.length - 1)];
  // Done: a tap just after a swipe can come without its click (the browser takes it as the end of the swipe),
  // so the finger leaving the button is enough when no click follows.
  const leaving = useRef(false), late = useRef(0);
  const leave = () => { window.clearTimeout(late.current); if (leaving.current) return; leaving.current = true; window.history.back(); };
  useEffect(() => () => window.clearTimeout(late.current), []);
  return createPortal(
    <div data-ticketview role="dialog" aria-modal="true" aria-label={shown?.name ?? "Ticket"}
      className="pl-view fixed inset-0 z-[90] flex flex-col bg-white pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] text-[#0b1220]">
      <div className="flex h-[52px] flex-none items-center justify-between gap-4 pl-4">
        <span data-ticketname className="min-w-0 truncate text-[17px] font-black">{shown?.name}</span>
        <button type="button" data-ticketdone onClick={leave} onPointerUp={() => { late.current = window.setTimeout(leave, 90); }} className="flex h-[52px] flex-none items-center px-4 text-[15px] font-bold cursor-pointer">Done</button>
      </div>
      <div ref={pages} data-ticketpages onScroll={e => { const el = e.currentTarget; if (el.clientWidth) setAt(Math.round(el.scrollLeft / el.clientWidth)); }}
        className="flex min-h-0 flex-1 snap-x snap-mandatory overflow-x-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {shots.map(s => (
          <div key={s.id} className="flex h-full flex-[0_0_100%] snap-center items-center justify-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={s.src} alt={s.name} draggable={false} className="h-full w-full object-contain" />
          </div>
        ))}
      </div>
    </div>,
    document.body,
  );
}

export default function Tickets({ planId, park, dispatch, big = false }: { planId: number; park: PlanPark; dispatch: Dispatch; big?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [linking, setLinking] = useState(false);
  const picker = useRef<HTMLInputElement | null>(null);
  const list = ticketsOf(park);
  const href = (t: PlanTicket) => (t.file ? `/api/planner/${planId}/files/${t.file}` : t.url ?? "#");
  const picture = usePictures(list.filter(t => t.file).map(href));
  const shots: Shot[] = list.filter(t => t.file && picture(href(t))).map(t => ({ id: t.id, name: t.name, src: href(t) }));
  const [shown, setShown] = useState<string | null>(null);
  /**
   * A plain tap on a picture shows it here; anything else (a PDF, a link, Ctrl+click) is left to the browser.
   * A file we do not know yet (it is on its way) is waited for, and then goes one way or the other.
   */
  const show = (e: MouseEvent, t: PlanTicket) => {
    if (!t.file || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    const src = href(t), known = picture(src);
    if (known === false) return;
    e.preventDefault();
    const open = () => { window.history.pushState({ ticket: t.id }, ""); setShown(t.id); };
    if (known) open();
    else void isPicture(src).then(yes => { if (yes) open(); else if (!window.open(src, "_blank")) window.location.assign(src); });
  };
  const view = shown && shots.length > 0 ? <TicketView shots={shots} start={Math.max(0, shots.findIndex(s => s.id === shown))} onClose={() => setShown(null)} /> : null;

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
          <a key={t.id} href={href(t)} target="_blank" rel="noopener noreferrer" data-ticket={t.id} onClick={e => show(e, t)}
            className="flex min-h-[56px] items-center justify-center gap-2.5 rounded-md bg-brand px-4 text-center text-lg font-black text-[#0b1220] transition-colors hover:bg-brand-light">
            <Ticket size={22} strokeWidth={2.5} className="shrink-0" /><span className="min-w-0 break-words">{list.length > 1 ? t.name : "Tickets"}</span>
          </a>
        ))}
        {view}
      </div>
    );
  }

  return (
    <div data-tickets={park.id}>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
        {list.map(t => (
          <span key={t.id} className="group/t inline-flex min-w-0 items-center gap-1.5">
            <a href={href(t)} target="_blank" rel="noopener noreferrer" data-ticket={t.id} onClick={e => show(e, t)} className="inline-flex min-w-0 items-center gap-1.5 text-sm font-bold text-white transition-colors hover:text-brand-light">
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
      {view}
      <input ref={picker} type="file" hidden multiple accept="application/pdf,image/*,.pkpass" aria-label={`Ticket file for ${park.name}`} onChange={e => upload(e.target.files)} />
    </div>
  );
}
