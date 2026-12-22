"use client";

import { VideoThumb } from "@/app/components/VideoThumb";
import { R2Image } from "@/app/components/R2Image";
import { isR2Image, variantKey, variantUrl, VARIANT_WIDTHS } from "@/app/lib/imageVariants";

/** The viewer offers every stored size and the original; the browser takes the smallest that fills the screen. */
const viewerSrcSet = (path: string) => (isR2Image(path) ? [...VARIANT_WIDTHS.map((w) => `${variantKey(path, w)} ${w}w`), `${path} 4000w`].join(", ") : undefined);
const viewerSrc = (path: string) => (isR2Image(path) ? variantKey(path, 1920) : path);
import React, { useState, useEffect, useRef } from "react";
import { placeCover, replaceCovers, tileFraming } from "@/app/lib/coverPlacement";
import { useAdminMode } from "../../context/AdminModeContext";
import { useScrollLock } from "@/app/hooks/useScrollLock";
import { useDragAutoScroll } from "@/app/hooks/useDragAutoScroll";
import LoadingSpinner from "@/app/components/LoadingSpinner";
import { CropDialog } from "@/app/components/photo-crop/CropDialog";
import { SelectedPhotoRow } from "@/app/components/photo-crop/SelectedPhotoRow";
import { GalleryCaptionEditor } from "./GalleryCaptionEditor";
import { canCropFile } from "@/app/components/photo-crop/cutPhoto";

/** Photos from the park gallery that can be cropped: stored images in a format browsers show (not clips or GIFs). */
const canCropStoredPhoto = (path: string) => isR2Image(path) && /\.(jpe?g|png|webp|avif)$/i.test(path);

/** Sends a photo through the normal upload (which also makes its stored sizes); gives back its public address. */
async function uploadPhoto(file: File, title: string): Promise<string> {
    const formData = new FormData();
    formData.append("file", file);
    formData.append("title", title);
    const res = await fetch("/api/upload", { method: "POST", body: formData });
    if (!res.ok) throw new Error(`Upload failed for ${file.name}`);
    return (await res.json()).imagePath;
}

interface CoasterGalleryProps {
    coasterId: number;
    coasterName: string;
    parkId: number;
    /** The photos the page already has: the grid shows them at once and only refetches after an edit. */
    initialImages?: GalleryImage[];
}

type GalleryImage = {
    id: number;
    title: string;
    path: string;
    description: string;
    is_header: boolean;
    /** Position of the photo in its gallery tile ("x y 1"); null = the photo's framing elsewhere (tileFraming). */
    tile_focus?: string | null;
    /** The photo's curated framings and its place in the review, which a tile without its own position follows. */
    focus?: string | null;
    strip_focus?: string | null;
    review_pos?: string | null;
};

const CoasterImageManagerModal = ({
    coasterId, coasterName, parkId, onClose, onSuccess
}: {
    coasterId: number; coasterName: string; parkId: number; onClose: () => void; onSuccess: () => void;
}) => {
    useScrollLock();
    const [mode, setMode] = useState<"upload" | "select">("select");
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [uploadProgress, setUploadProgress] = useState(0);

    // Form State
    const [description, setDescription] = useState("");
    const [isHeader, setIsHeader] = useState(false);

    // Select Mode State
    const [parkImages, setParkImages] = useState<any[]>([]);
    // Any number of park photos can be picked at once, in the order they were clicked.
    const [selectedParkImageUrls, setSelectedParkImageUrls] = useState<string[]>([]);
    const [loadingParkImages, setLoadingParkImages] = useState(true);

    // Upload Mode State
    const [files, setFiles] = useState<File[]>([]);

    // Cropping: a crop is a new file, the park gallery's original is never changed.
    const [croppedParkPhotos, setCroppedParkPhotos] = useState<Record<string, File>>({});
    const [croppedFileIndexes, setCroppedFileIndexes] = useState<number[]>([]);
    const [cropTarget, setCropTarget] = useState<{ kind: "file"; index: number } | { kind: "park"; path: string } | null>(null);

    const applyCrop = (cropped: File) => {
        if (cropTarget?.kind === "file") {
            const index = cropTarget.index;
            setFiles(list => list.map((f, i) => (i === index ? cropped : f)));
            setCroppedFileIndexes(list => (list.includes(index) ? list : [...list, index]));
        } else if (cropTarget?.kind === "park") {
            const path = cropTarget.path;
            setCroppedParkPhotos(map => ({ ...map, [path]: cropped }));
        }
        setCropTarget(null);
    };

    // With several photos at once there is no single caption or header image.
    const isBulk = (mode === "select" ? selectedParkImageUrls.length : files.length) > 1;

    const toggleParkImage = (path: string) =>
        setSelectedParkImageUrls(urls => urls.includes(path) ? urls.filter(u => u !== path) : [...urls, path]);

    const pickFiles = (picked: File[]) => {
        setFiles(picked);
        setCroppedFileIndexes([]);
    };

    useEffect(() => {
        if (mode === "select" && parkImages.length === 0) {
            const fetchParkImages = async () => {
                try {
                    const res = await fetch(`/api/park/${parkId}/gallery`);
                    const data = await res.json();
                    setParkImages(data.gallery || []);
                } catch (err) {
                    console.error("Failed to load park images", err);
                } finally {
                    setLoadingParkImages(false);
                }
            };
            fetchParkImages();
        }
    }, [mode, parkId, parkImages.length]);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);
        setError(null);
        setUploadProgress(0);

        try {
            if (mode === "select") {
                if (selectedParkImageUrls.length === 0) throw new Error("Please select an image first.");

                for (let i = 0; i < selectedParkImageUrls.length; i++) {
                    const fileSuffix = isBulk ? ` (${i + 1})` : "";
                    const title = `${coasterName}${fileSuffix}${!isBulk && isHeader ? " - HEADER" : ""}`;
                    // A cropped photo is uploaded as a new image; an uncropped one is shared with the park gallery as before.
                    const parkPath = selectedParkImageUrls[i];
                    const cropped = croppedParkPhotos[parkPath];
                    const path = cropped ? await uploadPhoto(cropped, `${coasterName}${fileSuffix}`) : parkPath;
                    const res = await fetch(`/api/coasters/${coasterId}/gallery`, {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                            path,
                            title,
                            description: isBulk ? "" : description,
                            isHeader: isBulk ? false : isHeader,
                        })
                    });
                    if (!res.ok) throw new Error("Failed to save image to coaster gallery.");
                    setUploadProgress(i + 1);
                }

            } else {
                if (files.length === 0) throw new Error("Please select files to upload.");

                for (let i = 0; i < files.length; i++) {
                    const file = files[i];
                    const fileSuffix = isBulk ? ` (${i + 1})` : "";

                    // 1. Upload to R2
                    const imagePath = await uploadPhoto(file, `${coasterName}${fileSuffix}`);

                    // 2. Save to DB
                    const dbTitle = `${coasterName}${fileSuffix}${!isBulk && isHeader ? " - HEADER" : ""}`;
                    const dbRes = await fetch(`/api/coasters/${coasterId}/gallery`, {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                            path: imagePath,
                            title: dbTitle,
                            description: isBulk ? "" : description,
                            isHeader: isBulk ? false : isHeader
                        })
                    });
                    if (!dbRes.ok) throw new Error(`Database save failed for ${file.name}`);
                    setUploadProgress(i + 1);
                }
            }

            onSuccess();
            onClose();
        } catch (err: any) {
            setError(err.message || "An unexpected error occurred.");
            setLoading(false);
        }
    };

    return (
        <div className="fixed inset-0 z-[1000] bg-black/80 flex items-center justify-center p-4">
            <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">

                {/* Header Tabs */}
                <div className="flex border-b border-slate-700 bg-slate-900/50">
                    <button
                        onClick={() => setMode("select")}
                        className={`flex-1 py-4 font-bold text-sm tracking-wide transition-colors cursor-pointer ${mode === "select" ? "text-brand border-b-2 border-brand bg-slate-800/50" : "text-slate-400 hover:text-white"}`}
                    >
                        Select from Park Gallery
                    </button>
                    <button
                        onClick={() => setMode("upload")}
                        className={`flex-1 py-4 font-bold text-sm tracking-wide transition-colors cursor-pointer ${mode === "upload" ? "text-brand border-b-2 border-brand bg-slate-800/50" : "text-slate-400 hover:text-white"}`}
                    >
                        Upload New File(s)
                    </button>
                </div>

                <div className="flex-1 overflow-y-auto p-6">
                    {loading ? (
                        <div className="flex flex-col items-center justify-center py-20 space-y-4">
                            <LoadingSpinner />
                            <p className="text-white font-bold">
                                {mode === "upload" ? `Uploading ${uploadProgress} of ${files.length}...` : `Saving ${uploadProgress} of ${selectedParkImageUrls.length}...`}
                            </p>
                        </div>
                    ) : (
                        <div className="space-y-6">
                            {/* Selection Grid */}
                            {mode === "select" && (
                                <div className="space-y-4">
                                    {loadingParkImages ? (
                                        <div className="flex justify-center py-10"><LoadingSpinner /></div>
                                    ) : parkImages.length === 0 ? (
                                        <p className="text-center text-slate-400 py-10">No images found in the park gallery.</p>
                                    ) : (<>
                                        <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-3 max-h-[40vh] overflow-y-auto p-2 bg-slate-950 rounded-xl border border-slate-800">
                                            {parkImages.map(img => (
                                                <div
                                                    key={img.id}
                                                    onClick={() => toggleParkImage(img.path)}
                                                    className={`relative aspect-square rounded-lg overflow-hidden cursor-pointer border-2 transition-all ${selectedParkImageUrls.includes(img.path) ? "border-brand scale-95 shadow-[0_0_15px_rgba(var(--brand-rgb),0.3)]" : "border-transparent hover:border-slate-600"}`}
                                                >
                                                    {/\.(mp4|webm|ogg)$/i.test(img.path) ? (
                                                        <VideoThumb src={img.path} className="w-full h-full" />
                                                    ) : (
                                                        // The small stored variant: the full photos made this list crawl.
                                                        // eslint-disable-next-line @next/next/no-img-element
                                                        <img src={variantUrl(img.path, 480)} alt="" loading="lazy" decoding="async" className="w-full h-full object-cover" />
                                                    )}
                                                    {selectedParkImageUrls.includes(img.path) && (
                                                        <div className="absolute top-2 right-2 bg-brand text-white p-1 rounded-full"><svg className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth="3" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg></div>
                                                    )}
                                                </div>
                                            ))}
                                        </div>
                                        {selectedParkImageUrls.length > 0 && <p className="text-xs text-brand font-semibold">{selectedParkImageUrls.length} photo(s) selected. Tap a photo again to deselect it.</p>}
                                    </>)}
                                </div>
                            )}

                            {/* Upload Input */}
                            {mode === "upload" && (
                                <div>
                                    <label className="block text-sm font-bold mb-2 text-slate-300">Select Files</label>
                                    <input
                                        type="file"
                                        accept="image/*,video/*"
                                        multiple
                                        onChange={(e) => pickFiles(Array.from(e.target.files || []))}
                                        className="block w-full text-sm text-slate-400 file:mr-4 file:py-2.5 file:px-4 file:rounded-xl file:border-0 file:text-sm file:font-bold file:bg-slate-800 file:text-white hover:file:bg-slate-700 bg-slate-950 border border-slate-700 rounded-xl p-2 cursor-pointer transition-colors"
                                    />
                                    {files.length > 0 && <p className="mt-2 text-xs text-brand font-semibold">{files.length} file(s) selected.</p>}
                                </div>
                            )}

                            {/* Photos about to be added, each with the option to crop it first */}
                            {mode === "select" && selectedParkImageUrls.some(canCropStoredPhoto) && (
                                <div className="space-y-2">
                                    {selectedParkImageUrls.map((path, i) => (
                                        <SelectedPhotoRow
                                            key={path}
                                            source={variantUrl(path, 480)}
                                            label={`Photo ${i + 1}`}
                                            isCropped={path in croppedParkPhotos}
                                            canCrop={canCropStoredPhoto(path)}
                                            onCrop={() => setCropTarget({ kind: "park", path })}
                                        />
                                    ))}
                                </div>
                            )}
                            {mode === "upload" && files.some(canCropFile) && (
                                <div className="space-y-2">
                                    {files.map((file, i) => (
                                        <SelectedPhotoRow
                                            key={i}
                                            source={file}
                                            label={file.name}
                                            isCropped={croppedFileIndexes.includes(i)}
                                            canCrop={canCropFile(file)}
                                            onCrop={() => setCropTarget({ kind: "file", index: i })}
                                        />
                                    ))}
                                </div>
                            )}

                            {/* Shared Metadata Form */}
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
                                        Set as Header Image
                                    </span>
                                </label>
                            </div>

                            {error && <p className="text-red-400 text-sm font-semibold">{error}</p>}
                        </div>
                    )}
                </div>

                {cropTarget && (
                    <CropDialog
                        source={cropTarget.kind === "file" ? files[cropTarget.index] : cropTarget.path}
                        onDone={applyCrop}
                        onCancel={() => setCropTarget(null)}
                    />
                )}

                <div className="p-4 border-t border-slate-700 bg-slate-900 flex justify-end gap-3">
                    <button onClick={onClose} disabled={loading} className="px-6 py-2.5 rounded-xl text-slate-300 font-bold hover:bg-slate-800 transition-colors disabled:opacity-50 cursor-pointer">
                        Cancel
                    </button>
                    <button onClick={handleSubmit} disabled={loading} className="px-6 py-2.5 rounded-xl bg-brand hover:bg-brand-light text-white font-black shadow-lg transition-colors disabled:opacity-50 cursor-pointer">
                        Save to Coaster Gallery
                    </button>
                </div>
            </div>
        </div>
    );
}

const CoasterGallery: React.FC<CoasterGalleryProps> = ({ coasterId, coasterName, parkId, initialImages }) => {
    const { isAdminMode } = useAdminMode();
    const [images, setImages] = useState<GalleryImage[]>(initialImages ?? []);
    // Tiles framed by a focus point are placed for their size: after each render
    // (photos that were already in) and when the window changes size.
    const gridRef = useRef<HTMLDivElement>(null);
    useEffect(() => { if (gridRef.current) replaceCovers(gridRef.current); });
    useEffect(() => {
        const again = () => { if (gridRef.current) replaceCovers(gridRef.current); };
        window.addEventListener("resize", again);
        return () => window.removeEventListener("resize", again);
    }, []);
    const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
    const [loading, setLoading] = useState(true);
    const [direction, setDirection] = useState<"left" | "right" | null>(null);
    const [scale, setScale] = useState(1);

    // Manage Modal State
    const [isManageModalOpen, setIsManageModalOpen] = useState(false);
    const [isDeleting, setIsDeleting] = useState(false);

    // Image position
    const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
    const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
    useDragAutoScroll(draggedIndex !== null);
    const [isSavingOrder, setIsSavingOrder] = useState(false);

    useEffect(() => {
        if (selectedIndex !== null) {
            const prev = document.body.style.overflow;
            document.body.style.overflow = "hidden";
            return () => { document.body.style.overflow = prev; };
        }
    }, [selectedIndex]);

    const dotsContainerRef = useRef<HTMLDivElement | null>(null);
    const modalContainerRef = useRef<HTMLDivElement>(null);
    const selected = selectedIndex !== null ? images[selectedIndex] : null;

    const fetchImages = async () => {
        setLoading(true);
        try {
            const res = await fetch(`/api/coasters/${coasterId}/gallery?name=${encodeURIComponent(coasterName)}&parkId=${parkId}`);
            const data = await res.json();
            setImages(data.gallery || []);
        } catch (err) {
            console.error("Failed to fetch coaster gallery images", err);
        } finally {
            setLoading(false);
        }
    };


    const handleDragStart = (e: React.DragEvent, index: number) => {
        if (!isAdminMode) return;
        setDraggedIndex(index);
        e.dataTransfer.effectAllowed = "move";
        // Ghost image transparency trick
        setTimeout(() => {
            const el = document.getElementById(`gallery-img-${index}`);
            if (el) el.classList.add("opacity-50");
        }, 0);
    };

    const handleDragOver = (e: React.DragEvent, index: number) => {
        if (!isAdminMode || draggedIndex === null) return;
        e.preventDefault(); // Necessary to allow dropping
        setDragOverIndex(index);
    };

    const handleDragEnd = (index: number) => {
        setDraggedIndex(null);
        setDragOverIndex(null);
        const el = document.getElementById(`gallery-img-${index}`);
        if (el) el.classList.remove("opacity-50");
    };

    const handleDrop = async (e: React.DragEvent, dropIndex: number) => {
        e.preventDefault();
        if (!isAdminMode || draggedIndex === null || draggedIndex === dropIndex) {
            handleDragEnd(draggedIndex || 0);
            return;
        }

        // 1. Reorder locally for instant UI update
        const newImages = [...images];
        const [movedImage] = newImages.splice(draggedIndex, 1);
        newImages.splice(dropIndex, 0, movedImage);

        setImages(newImages);
        handleDragEnd(draggedIndex);

        // 2. Save to database
        setIsSavingOrder(true);
        try {
            const reorderedIds = newImages.map(img => img.id);
            const res = await fetch(`/api/coasters/${coasterId}/gallery`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ reorderedIds }),
            });
            if (!res.ok) throw new Error("Failed to save new order");
        } catch (err) {
            console.error(err);
            alert("Failed to save image order. Refresh the page to sync.");
            fetchImages(); // Revert to DB state on failure
        } finally {
            setIsSavingOrder(false);
        }
    };

    // Photos given by the page need no fetch on open.
    useEffect(() => {
        if (initialImages) { setImages(initialImages); setLoading(false); return; }
        fetchImages();
    }, [coasterName, initialImages]); // eslint-disable-line react-hooks/exhaustive-deps

    const handleDeleteImage = async () => {
        if (!selected) return;
        if (!window.confirm("Are you sure you want to remove this image from the coaster gallery?")) return;

        setIsDeleting(true);
        try {
            const res = await fetch(`/api/coasters/${coasterId}/gallery?imageId=${selected.id}`, { method: "DELETE" });
            if (!res.ok) throw new Error("Delete failed");
            setSelectedIndex(null);
            fetchImages();
        } catch (err) {
            console.error(err);
            alert("Failed to delete image.");
        } finally {
            setIsDeleting(false);
        }
    };

    /** STABLE SWIPE HOOK */
    function useSwipe(
        onSwipeLeft: () => void,
        onSwipeRight: () => void,
        opts?: { threshold?: number; verticalRestraint?: number }
    ) {
        const { threshold = 55, verticalRestraint = 120 } = opts || {};
        const start = useRef<{ x: number; y: number } | null>(null);
        const moved = useRef(false);

        const onPointerDown = (e: React.PointerEvent) => {
            start.current = { x: e.clientX, y: e.clientY };
            moved.current = false;
        };

        const onPointerMove = (e: React.PointerEvent) => {
            if (!start.current) return;
            const dx = e.clientX - start.current.x;
            const dy = e.clientY - start.current.y;
            if (Math.abs(dx) > 10 || Math.abs(dy) > 10) moved.current = true;
        };

        const onPointerUp = (e: React.PointerEvent) => {
            if (!start.current) return;
            const dx = e.clientX - start.current.x;
            const dy = e.clientY - start.current.y;
            start.current = null;
            if (Math.abs(dy) > verticalRestraint) return;
            if (dx <= -threshold) onSwipeLeft();
            else if (dx >= threshold) onSwipeRight();
        };

        const onPointerCancel = () => {
            start.current = null;
            moved.current = false;
        };

        const onPointerLeave = (e: React.PointerEvent) => {
            if (start.current) onPointerUp(e);
        };

        return { onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onPointerLeave, didDrag: () => moved.current };
    }

    const goNext = () => {
        setDirection("right");
        setSelectedIndex((p) => (p !== null && p < (images?.length ?? 0) - 1 ? p + 1 : p));
    };

    const goPrev = () => {
        setDirection("left");
        setSelectedIndex((p) => (p !== null && p > 0 ? p - 1 : p));
    };

    const swipe = useSwipe(goNext, goPrev, { threshold: 55, verticalRestraint: 120 });

    const isDesktop = () => typeof window !== "undefined" && window.innerWidth > 768;

    const handleImageClick = (e: React.MouseEvent) => {
        e.stopPropagation();
        if (swipe.didDrag()) return;

        if (isDesktop()) {
            if (!document.fullscreenElement) {
                modalContainerRef.current?.requestFullscreen().catch(() => { });
            } else {
                document.exitFullscreen();
            }
        } else {
            if (selected?.path) window.open(selected.path, "_blank");
        }
    };

    useEffect(() => {
        const handler = (e: KeyboardEvent) => {
            // Ignore key events if the user is typing in an input or textarea
            if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
                return;
            }

            if (e.key === "Escape") {
                if (document.fullscreenElement) document.exitFullscreen();
                setSelectedIndex(null);
            }

            // Only trigger gallery navigation if an image is actually open
            if (selectedIndex !== null) {
                if (e.key === "ArrowLeft") { e.preventDefault(); goPrev(); }
                if (e.key === "ArrowRight") { e.preventDefault(); goNext(); }
            }
        };
        window.addEventListener("keydown", handler);
        return () => window.removeEventListener("keydown", handler);
    }, [selectedIndex, images]);

    const animClass = direction === "right" ? "animate-slide-in-right" : direction === "left" ? "animate-slide-in-left" : "";

    return (
        <div className="space-y-6">
            <style>{`
                @keyframes slideInRight { 0% { opacity: 0.7; transform: translateX(16px) scale(0.985); } 100% { opacity: 1; transform: translateX(0) scale(1); } }
                @keyframes slideInLeft { 0% { opacity: 0.7; transform: translateX(-16px) scale(0.985); } 100% { opacity: 1; transform: translateX(0) scale(1); } }
                .animate-slide-in-right { animation: slideInRight 220ms cubic-bezier(0.22, 1, 0.36, 1); }
                .animate-slide-in-left { animation: slideInLeft 220ms cubic-bezier(0.22, 1, 0.36, 1); }
            `}</style>

            {/* Manage Modal */}
            {isManageModalOpen && (
                <CoasterImageManagerModal
                    coasterId={coasterId}
                    coasterName={coasterName}
                    parkId={parkId}
                    onClose={() => setIsManageModalOpen(false)}
                    onSuccess={fetchImages}
                />
            )}

            {/* Header */}
            <div className="flex items-center justify-between">
                <h2 className="text-2xl md:text-3xl font-bold text-white tracking-tight">All photos</h2>
                {isAdminMode && (
                    <button
                        onClick={() => setIsManageModalOpen(true)}
                        className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold rounded-lg shadow-md transition-colors cursor-pointer"
                    >
                        + Upload
                    </button>
                )}
            </div>

            {/* Grid */}
            {loading ? (
                <div className="flex justify-center py-10"><LoadingSpinner /></div>
            ) : !images?.length ? (
                <p className="text-center py-10 text-gray-500 bg-gray-900/50 rounded-2xl border border-gray-800 border-dashed">
                    No images found for this coaster.
                </p>
            ) : (
                <div ref={gridRef} className="grid grid-cols-2 md:grid-cols-3 gap-3">
                    {images.map((img, index) => (
                        <div
                            key={img.id}
                            id={`gallery-img-${index}`}
                            data-framing={`tile:${img.path}`}
                            data-focus={tileFraming(img).focus}
                            // Only allow dragging in admin mode
                            draggable={isAdminMode}
                            onDragStart={(e) => handleDragStart(e, index)}
                            onDragOver={(e) => handleDragOver(e, index)}
                            onDragLeave={() => setDragOverIndex(null)}
                            onDrop={(e) => handleDrop(e, index)}
                            onDragEnd={() => handleDragEnd(index)}
                            onClick={() => {
                                // Prevent clicking if we are actively dragging/saving
                                if (isSavingOrder || draggedIndex !== null) return;
                                setDirection(null);
                                setSelectedIndex(index);
                            }}
                            className={`group cursor-pointer overflow-hidden rounded-xl border-2 transition-all duration-300 relative
                                ${isAdminMode ? "cursor-grab active:cursor-grabbing" : ""}
                                ${dragOverIndex === index ? "border-brand scale-105 shadow-2xl z-10" : "border-transparent hover:border-brand/50 hover:shadow-[0_0_15px_rgba(var(--brand-rgb),0.1)]"}
                            `}
                        >
                            {/* Loading Spinner Overlay when saving order */}
                            {isSavingOrder && (
                                <div className="absolute inset-0 bg-black/50 z-20 flex items-center justify-center backdrop-blur-sm">
                                    <div className="w-6 h-6 border-2 border-brand border-t-transparent rounded-full animate-spin"></div>
                                </div>
                            )}

                            {img.is_header && (
                                <div className="absolute top-2 left-2 z-10 bg-brand text-white text-[10px] font-bold px-2 py-1 rounded shadow-md uppercase tracking-wider">
                                    Header
                                </div>
                            )}
                            {img.path.match(/\.(mp4|webm|ogg)$/i) ? (
                                // A still, not a playing clip: the clip plays in the viewer when opened.
                                <div className="relative rounded-xl overflow-hidden h-40 md:h-48 w-full bg-black pointer-events-none">
                                    <VideoThumb src={img.path} className="w-full h-full transition-transform duration-500 group-hover:scale-105" />
                                    <span className="absolute inset-0 flex items-center justify-center">
                                        <span className="w-11 h-11 rounded-full bg-black/55 flex items-center justify-center">
                                            <svg className="w-5 h-5 text-white ml-0.5" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
                                        </span>
                                    </span>
                                </div>
                            ) : (
                                <R2Image
                                    src={img.path}
                                    alt={img.title || "Gallery"}
                                    width={400} height={300}
                                    sizes="(min-width: 1024px) 25vw, (min-width: 768px) 33vw, 50vw"
                                    style={{ objectPosition: tileFraming(img).position }}
                                    onLoad={tileFraming(img).focus ? (e) => placeCover(e.currentTarget, tileFraming(img).focus) : undefined}
                                    className="rounded-xl object-cover h-40 md:h-48 w-full transition-transform duration-500 group-hover:scale-105 pointer-events-none"
                                />
                            )}
                        </div>
                    ))}
                </div>
            )}

            {/* FULLSCREEN MODAL VIEWER */}
            {selected && (
                <div
                    ref={modalContainerRef}
                    className="fixed inset-0 z-[2000] bg-black/95 flex items-center justify-center"
                    onClick={() => {
                        if (!swipe.didDrag()) {
                            if (document.fullscreenElement) document.exitFullscreen();
                            setSelectedIndex(null);
                        }
                    }}
                >
                    <div
                        className="relative w-full h-full flex flex-col touch-pan-y select-none cursor-grab active:cursor-grabbing"
                        onPointerDown={swipe.onPointerDown}
                        onPointerMove={swipe.onPointerMove}
                        onPointerUp={swipe.onPointerUp}
                        onPointerCancel={swipe.onPointerCancel}
                        onPointerLeave={swipe.onPointerLeave}
                        onClick={(e) => {
                            if (swipe.didDrag()) e.stopPropagation();
                        }}
                    >
                        {/* Top Controls */}
                        <div className="absolute top-0 left-0 right-0 p-4 flex justify-between items-start z-[60] pointer-events-none">
                            <div className="pointer-events-auto flex items-center gap-4">
                                {isAdminMode && (
                                    <button
                                        onClick={(e) => { e.stopPropagation(); handleDeleteImage(); }}
                                        disabled={isDeleting}
                                        className="text-red-500/70 hover:text-red-500 transition cursor-pointer disabled:opacity-50 bg-black/40 p-2 rounded-full backdrop-blur-md"
                                        title="Remove Image from Coaster"
                                    >
                                        <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                        </svg>
                                    </button>
                                )}
                                {!selected.path.match(/\.(mp4|webm|ogg)$/i) && (
                                    <a
                                        href={`/api/download?url=${encodeURIComponent(selected.path)}`}
                                        download
                                        onClick={(e) => e.stopPropagation()}
                                        className="text-white/70 hover:text-white transition bg-black/40 p-2 rounded-full backdrop-blur-md"
                                        title="Download image"
                                    >
                                        <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5 5-5M12 15V3" />
                                        </svg>
                                    </a>
                                )}
                                <button
                                    onClick={(e) => { e.stopPropagation(); setSelectedIndex(null); }}
                                    className="text-white/80 hover:text-white text-3xl font-bold cursor-pointer bg-black/40 w-9 h-9 flex items-center justify-center rounded-full backdrop-blur-md pb-1"
                                >
                                    &times;
                                </button>
                            </div>
                        </div>

                        {/* Arrows */}
                        {selectedIndex! > 0 && (
                            <button
                                onClick={(e) => { e.stopPropagation(); goPrev(); }}
                                className="absolute left-6 top-1/2 -translate-y-1/2 text-white/50 hover:text-white text-6xl hidden md:block z-[60] transition-colors pb-2"
                            >
                                &#8249;
                            </button>
                        )}

                        {selectedIndex !== null && selectedIndex < (images?.length ?? 0) - 1 && (
                            <button
                                onClick={(e) => { e.stopPropagation(); goNext(); }}
                                className="absolute right-6 top-1/2 -translate-y-1/2 text-white/50 hover:text-white text-6xl hidden md:block z-[60] transition-colors pb-2"
                            >
                                &#8250;
                            </button>
                        )}

                        {/* Image Viewer */}
                        <div className="flex-1 flex items-center justify-center w-full h-full overflow-hidden">
                            {/* The neighbours are fetched ahead as the same files the viewer will show:
                                the stored size this screen needs, the original where it needs more. */}
                            <div className="absolute opacity-0 pointer-events-none w-0 h-0 overflow-hidden">
                                {[selectedIndex !== null ? selectedIndex - 1 : -1, selectedIndex !== null ? selectedIndex + 1 : -1]
                                    .filter((i) => i >= 0 && i < images.length && !images[i].path.match(/\.(mp4|webm|ogg)$/i))
                                    .map((i) => (
                                        // eslint-disable-next-line @next/next/no-img-element
                                        <img key={images[i].id} src={viewerSrc(images[i].path)} srcSet={viewerSrcSet(images[i].path)} sizes="100vw" alt="" decoding="async" />
                                    ))}
                            </div>
                            <div className={`relative ${animClass} w-full h-full flex items-center justify-center p-4 md:p-12`}>
                                {selected.path.match(/\.(mp4|webm|ogg)$/i) ? (
                                    <video src={selected.path} controls autoPlay loop className="w-auto h-auto max-w-full max-h-[85vh] object-contain rounded-lg shadow-2xl" />
                                ) : (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img
                                        src={viewerSrc(selected.path)} srcSet={viewerSrcSet(selected.path)} sizes="100vw"
                                        alt={selected.title || "Full Image"} fetchPriority="high" decoding="async" draggable={false}
                                        onClick={handleImageClick}
                                        className="w-auto h-auto max-w-full max-h-[85vh] object-contain cursor-pointer shadow-2xl rounded-lg"
                                    />
                                )}
                            </div>
                        </div>

                        {/* Bottom Bar: Descriptions and Dots */}
                        <div className="p-6 bg-gradient-to-t from-black/90 via-black/50 to-transparent z-50">
                            <GalleryCaptionEditor
                                key={selected.id}
                                coasterId={coasterId}
                                imageId={selected.id}
                                caption={selected.description}
                                isAdmin={isAdminMode}
                                onSaved={(description) => setImages(list => list.map(img => (img.id === selected.id ? { ...img, description } : img)))}
                            />
                            <div className="w-full flex items-center justify-center" ref={dotsContainerRef}>
                                <div
                                    className="px-3 py-2 rounded-full bg-black/50 border border-white/10 backdrop-blur-xl"
                                    style={{ transform: `scale(${scale})`, transformOrigin: "center center" }}
                                    onClick={(e) => e.stopPropagation()}
                                >
                                    <div className="flex items-center gap-2">
                                        {images.map((_, i) => (
                                            <button
                                                key={i}
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    setDirection(i > (selectedIndex || 0) ? "right" : "left");
                                                    setSelectedIndex(i);
                                                }}
                                                className={`h-2 rounded-full transition-all duration-300 ${i === selectedIndex ? "w-6 bg-brand shadow-[0_0_8px_rgba(var(--brand-rgb),0.8)]" : "w-2 bg-white/30 hover:bg-white/60"}`}
                                            />
                                        ))}
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default CoasterGallery;