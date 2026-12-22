"use client";

import React, { useState } from "react";

/**
 * The caption under a photo in the gallery viewer. Everyone sees it; in admin
 * mode it can be written or changed right there (a photo's caption was
 * otherwise only settable when the photo was added).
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
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Taps and drags in here must not swipe or close the viewer behind it.
  const keepInside = {
    onClick: (e: React.SyntheticEvent) => e.stopPropagation(),
    onPointerDown: (e: React.SyntheticEvent) => e.stopPropagation(),
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/coasters/${coasterId}/gallery`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageId, description: draft.trim() }),
      });
      if (!res.ok) throw new Error();
      onSaved(draft.trim());
      setEditing(false);
    } catch {
      setError("The caption could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  if (editing) {
    return (
      <div className="max-w-3xl mx-auto mb-6 space-y-2" {...keepInside}>
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          rows={2}
          autoFocus
          placeholder="Caption for this photo"
          className="w-full p-3 rounded-xl bg-slate-900 border border-slate-700 text-white placeholder-slate-500 focus:ring-1 focus:ring-brand focus:border-brand outline-none"
        />
        {error && <p className="text-red-400 text-sm font-semibold">{error}</p>}
        <div className="flex justify-center gap-3">
          <button type="button" onClick={() => setEditing(false)} disabled={saving} className="px-5 py-2 rounded-xl text-slate-300 font-bold hover:bg-slate-800 disabled:opacity-50 cursor-pointer">
            Cancel
          </button>
          <button type="button" onClick={save} disabled={saving} className="px-5 py-2 rounded-xl bg-brand hover:bg-brand-light text-white font-black disabled:opacity-50 cursor-pointer">
            {saving ? "Saving..." : "Save caption"}
          </button>
        </div>
      </div>
    );
  }

  if (!caption && !isAdmin) return null;
  return (
    <div className="max-w-3xl mx-auto mb-6 flex items-center justify-center gap-3" {...keepInside}>
      {caption ? (
        <p className="text-white text-center text-sm md:text-base font-medium drop-shadow-md">{caption}</p>
      ) : (
        <p className="text-slate-400 text-sm italic">No caption yet</p>
      )}
      {isAdmin && (
        <button
          type="button"
          onClick={() => { setDraft(caption); setError(null); setEditing(true); }}
          className="shrink-0 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-bold cursor-pointer"
        >
          {caption ? "Edit caption" : "Add caption"}
        </button>
      )}
    </div>
  );
}
