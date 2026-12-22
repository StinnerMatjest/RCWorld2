"use client";

import React, { useState } from "react";

/**
 * The caption under a photo in the coaster gallery viewer. Looks and works like
 * the park gallery's (parkpage/PhotoViewer.tsx): everyone sees the caption, in
 * admin mode a pencil next to it edits it in place.
 */
export function GalleryCaptionEditor({ coasterId, imageId, caption, isAdmin, onSaved }: {
  coasterId: number;
  imageId: number;
  caption: string;
  isAdmin: boolean;
  onSaved: (caption: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(caption);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/coasters/${coasterId}/gallery`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageId, description: draft }),
      });
      if (!res.ok) throw new Error("save failed");
      onSaved(draft.trim());
      setEditing(false);
    } catch { alert("Failed to save the caption."); } finally { setBusy(false); }
  };

  return (
    // Taps and drags in here must not swipe or close the viewer behind it.
    <div className="max-w-2xl mx-auto mb-6" onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
      {editing ? (
        <div className="flex flex-col gap-2">
          <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={2} autoFocus placeholder="Caption"
            className="w-full p-2.5 rounded-lg bg-black/60 text-white border border-white/20 focus:outline-none focus:border-brand text-sm resize-none" />
          <div className="flex justify-end gap-3">
            <button type="button" onClick={() => setEditing(false)} className="px-3 py-1.5 text-sm font-bold text-white/70 hover:text-white cursor-pointer">Cancel</button>
            <button type="button" onClick={save} disabled={busy} className="px-4 py-1.5 text-sm font-bold bg-brand hover:bg-brand-light rounded-md cursor-pointer disabled:opacity-50">{busy ? "Saving…" : "Save"}</button>
          </div>
        </div>
      ) : (isAdmin || caption) && (
        <p className="text-center text-sm sm:text-base text-white/90 leading-snug min-h-[1.25rem] flex items-center justify-center gap-2">
          <span>{caption || <span className="text-white/40 italic">No caption</span>}</span>
          {isAdmin && (
            <button type="button" onClick={() => { setDraft(caption); setEditing(true); }} title="Edit caption"
              className="flex-shrink-0 w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 text-white/70 hover:text-white flex items-center justify-center cursor-pointer">
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" /></svg>
            </button>
          )}
        </p>
      )}
    </div>
  );
}
