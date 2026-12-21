import type { Metadata } from "next";
import CoasterLibraryClient from "./CoasterLibraryClient";

export const metadata: Metadata = {
  title: "Coaster Library | Ratings, Rankings & Ride Data | ParkRating",
  description:
    "Every roller coaster we've ridden, rated and ranked. Detailed ride counts, manufacturer breakdowns and enthusiast insights across every park we've visited.",
  alternates: { canonical: "https://parkrating.com/coasterLibrary" },
};

// Render at request time, not build time (Docker build has no env/API).
export const dynamic = "force-dynamic";

async function getCoasters() {
  try {
    const res = await fetch(`${process.env.NEXT_PUBLIC_API_BASE_URL}api/coasters`, {
      cache: "force-cache", next: { tags: ["content"] },
    });
    if (!res.ok) return [];
    const data = await res.json();
    return data.coasters ?? [];
  } catch {
    return [];
  }
}

export default async function Page() {
  const allCoasters = await getCoasters();
  // The list shows rated coasters only; the header also counts every one we have ridden.
  const coasters = allCoasters.filter((c: { rating?: number | null }) => (c.rating ?? 0) > 0);
  const riddenCount = allCoasters.filter((c: { haveRidden?: boolean }) => c.haveRidden).length;

  const ranked = [...coasters]
    .sort((a: any, b: any) => {
      const r = (Number(b.rating) ?? 0) - (Number(a.rating) ?? 0);
      if (r !== 0) return r;
      // agreed tiebreak order within the score (tiebreak tool), unsettled last
      return (a.tieRank ?? Number.POSITIVE_INFINITY) - (b.tieRank ?? Number.POSITIVE_INFINITY);
    });

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    "name": "Roller Coaster Ratings by ParkRating",
    "description":
      "Every roller coaster rated by ParkRating, ranked by score. Includes ride counts, manufacturer data, and enthusiast insights.",
    "url": "https://parkrating.com/coasterLibrary",
    "numberOfItems": coasters.length,
    // Structured data lists reviewed coasters only; unreviewed pages are noindex.
    "itemListElement": ranked.filter((c: any) => c.hasReview).slice(0, 150).map((c: any, i: number) => ({
      "@type": "ListItem",
      "position": i + 1,
      "name": c.name,
      "url": `https://parkrating.com/coasters/${c.slug}`,
      "description": `${c.name} at ${c.parkName} — Rated ${Number(c.rating).toFixed(1)}/10 by ParkRating. Manufacturer: ${c.manufacturerName ?? "Unknown"}. Ridden ${c.rideCount ?? 1} time${(c.rideCount ?? 1) !== 1 ? "s" : ""}.`,
    })),
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <CoasterLibraryClient riddenCount={riddenCount} initialCoasters={coasters.map((c: any) => ({
        id: c.id, name: c.name, slug: c.slug, manufacturerName: c.manufacturerName, model: c.model, scale: c.scale,
        haveRidden: c.haveRidden, hasReview: c.hasReview, isBestCoaster: c.isBestCoaster, rideCount: c.rideCount, visitCount: c.visitCount,
        rating: c.rating, tieRank: c.tieRank, parkId: c.parkId, parkName: c.parkName, country: c.country, year: c.year,
        lastVisitDate: c.lastVisitDate, specs: c.specs ?? null,
      }))} />
    </>
  );
}
