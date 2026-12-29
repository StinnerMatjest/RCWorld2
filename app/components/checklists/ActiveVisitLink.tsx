"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

/** Admin only: straight to the checklist of the visit in progress (started, not completed). Nothing when there is none. */
export default function ActiveVisitLink() {
  const [visit, setVisit] = useState<{ slug: string; title: string } | null>(null);
  useEffect(() => {
    let gone = false;
    fetch("/api/checklists?active", { cache: "no-store" })
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (!gone && d?.active?.slug) setVisit(d.active); })
      .catch(() => {});
    return () => { gone = true; };
  }, []);
  if (!visit) return null;
  const park = String(visit.title ?? "").replace(/\s+\d{4}\s+visit$/i, "").trim();
  return (
    <div className="flex justify-center px-4 pt-3 pb-1">
      <Link href={`/checklists/${visit.slug}`}
        className="flex max-w-full items-center gap-2.5 rounded-full bg-brand px-4 py-2.5 text-sm font-bold text-slate-900 hover:bg-brand-light">
        <span className="h-2 w-2 shrink-0 rounded-full bg-slate-900" aria-hidden="true" />
        <span className="truncate">Visit in progress · {park}</span>
        <span aria-hidden="true">›</span>
      </Link>
    </div>
  );
}
