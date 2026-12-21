"use client";

import React, { useState, useEffect, useCallback } from "react";
import type { CoasterTrackSpecs, RollerCoasterSpecs } from "@/app/types";

interface CoasterSpecsModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSave: (updatedSpecs: RollerCoasterSpecs) => void;
    initialSpecs: RollerCoasterSpecs | null | undefined;
    coasterId: number;
}

const TAG_CATEGORIES = {
    "Seating": {
        tags: ["Sit Down", "Standup", "Inverted", "Wing", "Floorless", "Flying", "Suspended", "Straddle"],
        isSingleChoice: true
    },
    "Type": {
        tags: ["Spinning", "Shuttle", "Powered", "Mine Train", "Dive Machine", "Dueling", "Dual Track", "Scenic Railway", "Side Friction", "Bobsled", "Möbius"],
        isSingleChoice: false
    },
    "Height Class": {
        tags: ["Mega", "Hyper", "Giga", "Strata", "Exa"],
        isSingleChoice: true
    },
    "Launch System": {
        tags: ["Launched", "Boost Launch", "Swing Launch", "Backwards Launch", "LSM", "LIM", "Hydraulic", "Air Launch", "Tire Launch", "Flywheel Launch", "Electric Winch"],
        isSingleChoice: false
    },
    "Layout": {
        tags: ["Wild Mouse", "Zyklon", "Jungle Mouse", "Cyclone", "Wacky Worm", "Figure 8", "Out-and-Back", "Twister", "Spaghetti Bowl", "L-Shape", "Terrain Coaster", "Switch Track"],
        isSingleChoice: false
    },
    "Lift & Drop": {
        tags: ["Double Lift", "Triple Lift", "Quad Lift", "Launched Lift", "Vertical Lift", "Elevator Lift", "Spiral Lift", "Vertical Drop", "Beyond Vertical", "Inverting Drop", "Station Drop", "Drop Track"],
        isSingleChoice: false
    },
    "Model": {
        tags: ["Cloned", "Custom"],
        isSingleChoice: true
    },
    "Station": {
        tags: ["Moving Station", "Dual Station", "Drop from Station"],
        isSingleChoice: false
    },
    "Miscellaneous": {
        tags: ["Fully Enclosed", "Semi Enclosed", "Indoor", "Virtual Reality", "Brakeman", "Onboard Sound", "Station Fly-by", "Special Backcar"],
        isSingleChoice: false
    },
};

const MATERIAL_OPTIONS = ["Steel", "Wood", "Hybrid"];

const EMPTY_TRACK: CoasterTrackSpecs = {
    name: null, length: null, height: null, drop: null, speed: null,
    inversions: null, verticalAngle: null, gforce: null, duration: null,
};

/** The number fields of one track, in the order the form shows them. */
const TRACK_FIELDS: { label: string; name: keyof Omit<CoasterTrackSpecs, "name"> }[] = [
    { label: "Length (ft)", name: "length" },
    { label: "Height (ft)", name: "height" },
    { label: "Drop (ft)", name: "drop" },
    { label: "Speed (mph)", name: "speed" },
    { label: "Inversions", name: "inversions" },
    { label: "Angle (°)", name: "verticalAngle" },
    { label: "G-Force", name: "gforce" },
    { label: "Duration (s)", name: "duration" },
];

const CoasterSpecsModal: React.FC<CoasterSpecsModalProps> = ({
    isOpen,
    onClose,
    onSave,
    initialSpecs,
    coasterId,
}) => {
    const [formData, setFormData] = useState<Partial<RollerCoasterSpecs>>({});
    const [selectedTags, setSelectedTags] = useState<string[]>([]);
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        if (isOpen) {
            document.body.style.overflow = "hidden";
        } else {
            document.body.style.overflow = "unset";
        }
        return () => { document.body.style.overflow = "unset"; };
    }, [isOpen]);

    useEffect(() => {
        if (isOpen) {
            setFormData(initialSpecs || {});
            const existingTags = initialSpecs?.classification
                ? initialSpecs.classification.split("|").map(t => t.trim()).filter(Boolean)
                : [];

            const migratedTags = existingTags.map(tag => {
                if (tag === "Enclosed") return "Fully Enclosed";
                if (tag === "Clone") return "Cloned";
                return tag;
            });

            setSelectedTags(migratedTags);
        }
    }, [isOpen, initialSpecs]);

    const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
        const { name, value, type } = e.target;
        let finalValue: string | number | null = value;
        if (type === "number") {
            finalValue = value === "" ? null : parseFloat(value);
        }
        setFormData((prev) => ({ ...prev, [name]: finalValue }));
    };

    // Dual track: the other tracks after the first. The first track is the form's own numbers.
    const extraTracks = formData.extraTracks ?? [];
    const setExtraTracks = (next: CoasterTrackSpecs[]) => setFormData((prev) => ({ ...prev, extraTracks: next }));
    const changeExtraTrack = (index: number, e: React.ChangeEvent<HTMLInputElement>) => {
        const { name, value, type } = e.target;
        const finalValue = type === "number" ? (value === "" ? null : parseFloat(value)) : value;
        setExtraTracks(extraTracks.map((t, i) => (i === index ? { ...t, [name]: finalValue } : t)));
    };

    // Dual tracks are often twins: start a track from the first track's numbers and change what differs.
    const copyFirstTrack = (index: number) => {
        const first = Object.fromEntries(TRACK_FIELDS.map((f) => [f.name, formData[f.name] ?? null]));
        setExtraTracks(extraTracks.map((t, i) => (i === index ? { ...t, ...first } : t)));
    };

    const toggleTag = useCallback((tag: string, categoryKey: string) => {
        const category = TAG_CATEGORIES[categoryKey as keyof typeof TAG_CATEGORIES];

        setSelectedTags(prev => {
            const isAlreadySelected = prev.includes(tag);

            if (isAlreadySelected) {
                let nextTags = prev.filter(t => t !== tag);

                // RULE: If base "Launched" is removed, remove all dependent launch tags
                if (tag === "Launched") {
                    const dependentLaunchTags = category.tags.filter(t => t !== "Launched");
                    nextTags = nextTags.filter(t => !dependentLaunchTags.includes(t));
                }

                return nextTags;
            }

            // RULE 1 Prevent picking Height Class if Shuttle is active
            if (categoryKey === "Height Class" && prev.includes("Shuttle")) {
                return prev;
            }

            // RULE: Prevent picking sub-launch tags if "Launched" is not active
            if (categoryKey === "Launch System" && tag !== "Launched" && !prev.includes("Launched")) {
                return prev;
            }

            let nextTags = [...prev];

            if (category.isSingleChoice) {
                // Remove all other tags in category
                nextTags = nextTags.filter(t => !category.tags.includes(t));

                // RULE 2: Allow "Sit Down" and "Straddle" to coexist
                if (categoryKey === "Seating") {
                    if (tag === "Sit Down" && prev.includes("Straddle")) {
                        nextTags.push("Straddle");
                    } else if (tag === "Straddle" && prev.includes("Sit Down")) {
                        nextTags.push("Sit Down");
                    }
                }
            }

            nextTags.push(tag);

            if (tag === "Shuttle") {
                nextTags = nextTags.filter(t => !TAG_CATEGORIES["Height Class"].tags.includes(t));
            }

            return nextTags;
        });
    }, []);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);

        const finalData = {
            ...formData,
            classification: selectedTags.join(" | ")
        };

        try {
            const res = await fetch(`/api/coasters/${coasterId}/specs`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(finalData),
            });

            if (!res.ok) throw new Error("Failed to save");

            const data = await res.json();
            onSave(data.specs);
            onClose();
        } catch (error) {
            console.error(error);
        } finally {
            setLoading(false);
        }
    };

    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-4">
            <div className="relative bg-gray-950 rounded-none w-full max-w-3xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">

                {/* Top Right Close Button */}
                <button
                    type="button"
                    onClick={onClose}
                    className="absolute top-5 right-5 p-2 text-gray-500 hover:text-white transition-colors cursor-pointer z-10"
                >
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <line x1="18" y1="6" x2="6" y2="18"></line>
                        <line x1="6" y1="6" x2="18" y2="18"></line>
                    </svg>
                </button>

                <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
                    <div className="p-8 md:p-10 overflow-y-auto flex-1 min-h-0 custom-scrollbar">
                        <header className="mb-10 pr-8"> {/* Added pr-8 to prevent text overlap with the X */}
                            <h2 className="text-4xl font-black text-white uppercase italic tracking-tighter leading-none">
                                Edit Specs
                            </h2>
                            <p className=" text-blue-400 text-[10px] font-black uppercase tracking-[0.3em] mt-2">
                                Data Configuration
                            </p>
                        </header>

                        {/* TAGS SECTION */}
                        <div className="mb-12">
                            <div className="columns-1 sm:columns-2 gap-x-12">
                                {Object.entries(TAG_CATEGORIES).map(([categoryName, data]) => (
                                    <div key={categoryName} className="break-inside-avoid flex flex-col mb-8">
                                        <div className="flex justify-between items-end border-b border-gray-800 pb-1 mb-2.5">
                                            <h4 className="text-[10px] font-black text-gray-400 uppercase tracking-[0.15em] leading-none">
                                                {categoryName}
                                            </h4>
                                            {data.isSingleChoice && (
                                                <span className="text-[8px] font-black text-blue-500 uppercase tracking-tighter leading-none">
                                                    Single Selection
                                                </span>
                                            )}
                                        </div>
                                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                                            {data.tags.map(tag => {
                                                const isSelected = selectedTags.includes(tag);

                                                const isHeightDisabled = categoryName === "Height Class" && selectedTags.includes("Shuttle");
                                                const isLaunchSubTagDisabled = categoryName === "Launch System" && tag !== "Launched" && !selectedTags.includes("Launched");
                                                const isDisabled = isHeightDisabled || isLaunchSubTagDisabled;

                                                return (
                                                    <button
                                                        key={tag}
                                                        type="button"
                                                        onClick={() => {
                                                            toggleTag(tag, categoryName);
                                                            // Picking the Dual Track tag opens the fields for the second track.
                                                            if (tag === "Dual Track" && !isSelected && extraTracks.length === 0) setExtraTracks([{ ...EMPTY_TRACK }]);
                                                        }}
                                                        disabled={isDisabled}
                                                        className={`px-3 py-1.5 rounded-full text-[11px] font-bold transition-all border ${isDisabled
                                                            ? " bg-gray-800 border-gray-800 text-gray-600 cursor-not-allowed opacity-60"
                                                            : isSelected
                                                                ? "bg-blue-600 border-blue-600 text-white"
                                                                : " bg-gray-900 border-gray-800 text-gray-400 hover:border-blue-500 cursor-pointer"
                                                            }`}
                                                    >
                                                        {tag}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* DUAL TRACK: names for the tracks; the numbers of the others follow below */}
                        {extraTracks.length > 0 && (
                            <div className="mb-6">
                                <Input label="Track 1 name" name="trackName" value={formData.trackName} onChange={handleChange} type="text" placeholder="Force" />
                            </div>
                        )}

                        {/* INPUT FIELDS */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-6">
                            <div className="flex flex-col">
                                <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2 ml-1">Type</label>
                                <div className="relative">
                                    <select
                                        name="type"
                                        value={formData.type || ""}
                                        onChange={handleChange}
                                        className="w-full rounded-none border border-gray-700 bg-gray-900 p-2.5 text-xs font-bold focus:border-blue-600 outline-none transition-all appearance-none cursor-pointer"
                                    >
                                        <option value="">Select</option>
                                        {MATERIAL_OPTIONS.map(opt => (
                                            <option key={opt} value={opt}>{opt}</option>
                                        ))}
                                    </select>
                                    <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-2 text-gray-400">
                                        <svg className="fill-current h-4 w-4" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><path d="M9.293 12.95l.707.707L15.657 8l-1.414-1.414L10 10.828 7.343 8.172 5.929 9.586l3.364 3.364z" /></svg>
                                    </div>
                                </div>
                            </div>

                            <Input label="Length (ft)" name="length" value={formData.length} onChange={handleChange} />
                            <Input label="Height (ft)" name="height" value={formData.height} onChange={handleChange} />
                            <Input label="Drop (ft)" name="drop" value={formData.drop} onChange={handleChange} />
                            <Input label="Speed (mph)" name="speed" value={formData.speed} onChange={handleChange} />
                            <Input label="Inversions" name="inversions" value={formData.inversions} onChange={handleChange} />
                            <Input label="Angle (°)" name="verticalAngle" value={formData.verticalAngle} onChange={handleChange} />
                            <Input label="G-Force" name="gforce" value={formData.gforce} onChange={handleChange} />
                            <Input label="Duration (s)" name="duration" value={formData.duration} onChange={handleChange} />
                        </div>

                        {extraTracks.map((track, index) => (
                            <div key={index} className="mt-8 border-t border-gray-800 pt-6">
                                <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 mb-4">
                                    <div className="flex-1 max-w-xs">
                                        <Input label={`Track ${index + 2} name`} name="name" value={track.name} onChange={(e: React.ChangeEvent<HTMLInputElement>) => changeExtraTrack(index, e)} type="text" placeholder="Fear" />
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => copyFirstTrack(index)}
                                        className="text-[10px] font-black text-blue-400 hover:text-blue-300 uppercase tracking-widest pb-3 cursor-pointer"
                                    >
                                        Copy track 1
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setExtraTracks(extraTracks.filter((_, i) => i !== index))}
                                        className="text-[10px] font-black text-gray-500 hover:text-red-400 uppercase tracking-widest pb-3 cursor-pointer"
                                    >
                                        Remove track
                                    </button>
                                </div>
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-6">
                                    {TRACK_FIELDS.map((f) => (
                                        <Input key={f.name} label={f.label} name={f.name} value={track[f.name]} onChange={(e: React.ChangeEvent<HTMLInputElement>) => changeExtraTrack(index, e)} />
                                    ))}
                                </div>
                            </div>
                        ))}
                        {extraTracks.length < 3 && (
                            <button
                                type="button"
                                onClick={() => setExtraTracks([...extraTracks, { ...EMPTY_TRACK }])}
                                className="mt-6 text-[10px] font-black text-blue-400 hover:text-blue-300 uppercase tracking-widest cursor-pointer"
                            >
                                {extraTracks.length === 0 ? "+ Dual track (add a second track)" : "+ Add another track"}
                            </button>
                        )}

                        <div className="mt-8">
                            <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2 ml-1">Notes</label>
                            <textarea
                                name="notes"
                                rows={2}
                                className="w-full rounded-none border border-gray-700 bg-gray-900 p-3 text-sm font-medium focus:border-blue-600 outline-none transition-all resize-none"
                                value={formData.notes || ""}
                                onChange={handleChange}
                            />
                        </div>
                    </div>

                    <div className="p-6 bg-gray-900 border-t border-gray-800 flex shrink-0 justify-end gap-6">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-6 py-2 text-xs font-black text-gray-400 hover:text-white transition-colors uppercase tracking-[0.2em] cursor-pointer"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={loading}
                            className="px-8 py-3 text-xs font-black text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 transition-all uppercase tracking-[0.2em] rounded-none cursor-pointer"
                        >
                            {loading ? "Saving..." : "Save Changes"}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};

const Input = ({ label, name, value, onChange, type = "number", step = "0.1", placeholder }: any) => (
    <div className="flex flex-col">
        <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2 ml-1">{label}</label>
        <input
            type={type}
            step={step}
            placeholder={placeholder}
            name={name}
            value={value ?? ""}
            onChange={onChange}
            className="w-full rounded-none border border-gray-700 bg-gray-900 p-2.5 text-xs font-bold focus:border-blue-600 outline-none transition-all"
        />
    </div>
);

export default CoasterSpecsModal;