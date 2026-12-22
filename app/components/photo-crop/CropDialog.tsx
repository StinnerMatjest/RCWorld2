"use client";

import React, { useState } from "react";
import { PhotoCropper } from "./PhotoCropper";
import { cutPhoto, type CropRect } from "./cutPhoto";
import { useObjectUrl } from "./useObjectUrl";

/**
 * Crops one photo: a picked file or the URL of a photo already on R2.
 * Gives the cropped part back as a new JPEG file; the original is never changed.
 */
export function CropDialog({ source, onDone, onCancel }: {
  source: File | string;
  onDone: (cropped: File) => void;
  onCancel: () => void;
}) {
  const fileUrl = useObjectUrl(typeof source === "string" ? null : source);
  const src = typeof source === "string" ? source : fileUrl;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const apply = async (rect: CropRect) => {
    setBusy(true);
    setError(null);
    try {
      onDone(await cutPhoto(source, rect));
    } catch (err) {
      setError(err instanceof Error ? err.message : "The crop could not be made.");
      setBusy(false);
    }
  };

  if (!src) return null;
  return (
    <>
      <PhotoCropper src={src} busy={busy} onCancel={onCancel} onApply={apply} />
      {error && <p className="fixed bottom-24 inset-x-0 z-[1101] text-center text-red-400 text-sm font-semibold">{error}</p>}
    </>
  );
}
