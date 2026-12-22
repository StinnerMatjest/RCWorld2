"use client";

import React, { useState } from "react";
import { useScrollLock } from "@/app/hooks/useScrollLock";
import { CropDialog } from "@/app/components/photo-crop/CropDialog";
import { SelectedPhotoRow } from "@/app/components/photo-crop/SelectedPhotoRow";
import { canCropFile } from "@/app/components/photo-crop/cutPhoto";

type ImageUploaderModalProps = {
  visitId: number;
  parkName: string;
  onCloseAction: () => void;
  onUploadSuccessAction?: () => void;
  /** Called after a photo marked "Header image" became this visit's header. */
  onHeaderSetAction?: () => void;
};

export default function ImageUploaderModal({
  visitId,
  parkName,
  onCloseAction,
  onUploadSuccessAction,
  onHeaderSetAction,
}: ImageUploaderModalProps) {
  useScrollLock();
  const [files, setFiles] = useState<File[]>([]);
  const [description, setDescription] = useState("");
  const [isHeader, setIsHeader] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Cropping a picked photo replaces it in the list with the cropped copy (a new JPEG).
  const [croppedIndexes, setCroppedIndexes] = useState<number[]>([]);
  const [cropIndex, setCropIndex] = useState<number | null>(null);

  const pickFiles = (picked: File[]) => {
    setFiles(picked);
    setCroppedIndexes([]);
  };

  const applyCrop = (cropped: File) => {
    const index = cropIndex;
    if (index === null) return;
    setFiles((list) => list.map((f, i) => (i === index ? cropped : f)));
    setCroppedIndexes((list) => (list.includes(index) ? list : [...list, index]));
    setCropIndex(null);
  };

  // New state for tracking upload progress
  const [loading, setLoading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);

  const uploadImage = async () => {
    if (files.length === 0) {
      setError("Please select at least one image file to upload.");
      return;
    }

    setError(null);
    setLoading(true);
    setUploadProgress(0);

    const isBulk = files.length > 1;
    const finalDescription = isBulk ? "" : description;
    const finalIsHeader = isBulk ? false : isHeader;
    let headerSet = false;

    try {
      await Promise.all(
        files.map(async (file, index) => {
          const formData = new FormData();
          formData.append("file", file);

          const fileSuffix = isBulk ? ` (${index + 1})` : "";
          const r2Title = finalDescription
            ? `${parkName} - ${finalDescription}${fileSuffix}`
            : `${parkName}${fileSuffix}`;

          formData.append("title", r2Title);

          // Upload to R2
          const r2Response = await fetch("/api/upload", { method: "POST", body: formData });
          if (!r2Response.ok) throw new Error(`Image upload failed for ${file.name}.`);

          const r2Result = await r2Response.json();
          const imagePath = r2Result.imagePath;

          // Build backend title automatically
          const backendTitle = `${parkName} - ${finalDescription || "untitled"}${fileSuffix}${finalIsHeader ? " - HEADER" : ""}`;

          const galleryPayload = {
            title: backendTitle,
            description: finalDescription,
            path: imagePath,
          };

          // Save to visit gallery
          const galleryResponse = await fetch(`/api/visits/${visitId}/gallery`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(galleryPayload),
          });

          if (!galleryResponse.ok) {
            const errorText = await galleryResponse.text();
            throw new Error(`Failed to save gallery image ${file.name}: ` + errorText);
          }

          // "Header image" used to only add " - HEADER" to the title. It now
          // makes the photo this visit's header (and the park's, for the newest visit).
          if (finalIsHeader) {
            const headerResponse = await fetch(`/api/visits/${visitId}/header`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ imagepath: imagePath }),
            });
            if (!headerResponse.ok) throw new Error("The photo was added, but could not be set as the header.");
            headerSet = true;
          }

          // Increment progress safely for concurrent promises
          setUploadProgress((prev) => prev + 1);
        })
      );

      if (onUploadSuccessAction) onUploadSuccessAction();
      if (headerSet) onHeaderSetAction?.();
      onCloseAction();
    } catch (err: unknown) {
      if (err instanceof Error) setError(err.message || "Something went wrong.");
      else setError("An unexpected error occurred");
      setLoading(false); // Only set to false on error so they can read it, otherwise modal closes
    }
  };

  const handleUploadClick = (e: React.FormEvent) => {
    e.preventDefault();
    uploadImage();
  };

  // Calculate percentage for the progress bar
  const progressPercentage = files.length > 0 ? Math.round((uploadProgress / files.length) * 100) : 0;

  const isBulk = files.length > 1;

  return (
    // The same look as the coaster gallery's uploader (coasterpage/CoasterGallery.tsx).
    <div className="fixed inset-0 z-[1000] bg-black/80 flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        <h2 className="px-6 py-4 border-b border-slate-700 text-lg font-bold text-white">Add Gallery Image</h2>

        {loading ? (
          // --- UPLOADING STATE ---
          <div className="flex-1 py-16 flex flex-col items-center justify-center text-center space-y-6">
            <div className="relative w-16 h-16">
              <div className="absolute inset-0 border-4 border-brand/20 rounded-full"></div>
              <div className="absolute inset-0 border-4 border-brand border-t-transparent rounded-full animate-spin"></div>
            </div>

            <div className="space-y-2 w-full px-8">
              <h3 className="text-xl font-bold text-white">Uploading Images...</h3>
              <p className="text-sm text-slate-400">
                {uploadProgress} of {files.length} completed
              </p>

              {/* Progress Bar */}
              <div className="w-full bg-slate-950 rounded-full h-2 mt-4 overflow-hidden border border-slate-800">
                <div
                  className="bg-brand h-2 transition-all duration-300 ease-out"
                  style={{ width: `${progressPercentage}%` }}
                ></div>
              </div>
            </div>
          </div>
        ) : (
          // --- FORM STATE ---
          <form onSubmit={handleUploadClick} className="flex-1 min-h-0 flex flex-col">
            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              <div>
                <label className="block text-sm font-bold mb-2 text-slate-300">Select Files</label>
                <input
                  type="file"
                  accept="image/*,video/*"
                  multiple
                  onChange={(e) => pickFiles(Array.from(e.target.files || []))}
                  className="block w-full text-sm text-slate-400 file:mr-4 file:py-2.5 file:px-4 file:rounded-xl file:border-0 file:text-sm file:font-bold file:bg-slate-800 file:text-white hover:file:bg-slate-700 bg-slate-950 border border-slate-700 rounded-xl p-2 cursor-pointer transition-colors"
                />
                {files.length > 0 && (
                  <p className="mt-2 text-xs text-brand font-semibold">
                    {files.length} file{files.length > 1 ? "s" : ""} selected.
                  </p>
                )}
              </div>

              {/* The photos about to be added: a preview of each, with the option to crop it first */}
              {files.length > 0 && (
                <div className="space-y-2">
                  {files.map((file, i) => (
                    <SelectedPhotoRow
                      key={i}
                      source={file}
                      label={file.name}
                      isCropped={croppedIndexes.includes(i)}
                      canCrop={canCropFile(file)}
                      onCrop={() => setCropIndex(i)}
                    />
                  ))}
                </div>
              )}

              <div className="bg-slate-800/50 p-5 rounded-xl border border-slate-700 space-y-4">
                <div>
                  <label className="block text-sm font-bold mb-2 text-slate-300">Caption / Description</label>
                  <textarea
                    value={isBulk ? "" : description}
                    onChange={(e) => setDescription(e.target.value)}
                    disabled={isBulk}
                    placeholder={isBulk ? "Disabled when adding several photos" : "Optional image description"}
                    rows={2}
                    className="w-full p-3 rounded-xl bg-slate-900 border border-slate-700 text-white placeholder-slate-500 focus:ring-1 focus:ring-brand focus:border-brand outline-none disabled:opacity-50"
                  />
                </div>
                <label className="flex items-center gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isBulk ? false : isHeader}
                    onChange={(e) => setIsHeader(e.target.checked)}
                    disabled={isBulk}
                    className="w-5 h-5 accent-brand disabled:opacity-50"
                  />
                  <span className={`text-sm font-bold ${isBulk ? "text-slate-600" : "text-slate-300"}`}>
                    Use as this visit&apos;s header {isBulk && "(Disabled for bulk uploads)"}
                  </span>
                </label>
              </div>

              {error && <p className="text-red-400 text-sm font-semibold">{error}</p>}
            </div>

            <div className="p-4 border-t border-slate-700 bg-slate-900 flex justify-end gap-3">
              <button type="button" onClick={onCloseAction} className="px-6 py-2.5 rounded-xl text-slate-300 font-bold hover:bg-slate-800 transition-colors cursor-pointer">
                Cancel
              </button>
              <button type="submit" className="px-6 py-2.5 rounded-xl bg-brand hover:bg-brand-light text-white font-black shadow-lg transition-colors cursor-pointer">
                Upload
              </button>
            </div>
          </form>
        )}

        {cropIndex !== null && files[cropIndex] && (
          <CropDialog source={files[cropIndex]} onDone={applyCrop} onCancel={() => setCropIndex(null)} />
        )}
      </div>
    </div>
  );
}
