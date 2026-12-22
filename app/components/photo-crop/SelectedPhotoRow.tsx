"use client";

import React from "react";
import { useObjectUrl } from "./useObjectUrl";

/** One photo about to be added to the gallery: a small preview, its name and a Crop button. */
export function SelectedPhotoRow({ source, label, isCropped, canCrop, onCrop }: {
  /** A picked file, or the preview address of a photo from the park gallery. */
  source: File | string;
  label: string;
  isCropped: boolean;
  canCrop: boolean;
  onCrop: () => void;
}) {
  const fileUrl = useObjectUrl(typeof source === "string" || !source.type.startsWith("image/") ? null : source);
  const thumb = typeof source === "string" ? source : fileUrl;

  return (
    <div className="flex items-center gap-3 bg-slate-950 border border-slate-800 rounded-xl p-2">
      <div className="w-14 h-14 shrink-0 rounded-lg overflow-hidden bg-slate-800">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {thumb ? <img src={thumb} alt="" className="w-full h-full object-cover" /> : <span className="w-full h-full flex items-center justify-center text-[10px] font-bold uppercase text-slate-500">{typeof source !== "string" && source.type.startsWith("video/") ? "Video" : ""}</span>}
      </div>
      <p className="flex-1 min-w-0 truncate text-sm text-slate-300">
        {label}
        {isCropped && <span className="ml-2 text-xs font-bold text-brand">Cropped</span>}
      </p>
      {canCrop && (
        <button type="button" onClick={onCrop} className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-sm font-bold cursor-pointer">
          {isCropped ? "Crop again" : "Crop"}
        </button>
      )}
    </div>
  );
}
