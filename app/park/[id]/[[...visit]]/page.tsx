// One page for /park/liseberg and /park/liseberg/2026-04-25 (the optional
// [[...visit]] segment holds the visit's slug, see app/lib/visitSlug.ts), so
// switching visits keeps the page mounted.
import { permanentRedirect, redirect, notFound } from "next/navigation";
import ParkPageClient from "../ParkPageClient";
import { LEGACY_PARK_SLUGS } from "@/app/lib/slug";
import { findVisitBySlug, visitSlugOf } from "@/app/lib/visitSlug";
import type { StoredCoasterState } from "@/app/utils/coasterVisitState";
import { computeParkRanks, type ParkRanks, type RankedPark } from "@/app/utils/parkRanks";

type PageProps = {
  params: Promise<{
    id: string;
    visit?: string[];
  }>;
  searchParams: Promise<{ visit?: string; [param: string]: string | undefined }>;
};

type Scores = {
  overall: number;
  bestCoaster: number;
  parkAppearance: number;
  coasterDepth: number;
  waterRides: number;
  flatRidesAndDarkRides: number;
  food: number;
  snacksAndDrinks: number;
  parkPracticality: number;
  rideOperations: number;
  parkManagement: number;
  visitCount: string;
} | null;

const BASE = process.env.NEXT_PUBLIC_API_BASE_URL;

async function getPark(id: string) {
  const res = await fetch(`${BASE}api/park/${id}`, { cache: "force-cache", next: { tags: ["content"] } });
  const data = await res.json();
  if (!res.ok || data.error) return null;
  return data;
}

async function getScores(id: string): Promise<Scores> {
  try {
    const res = await fetch(`${BASE}api/park/${id}/scores`, { cache: "force-cache", next: { tags: ["content"] } });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

const CATEGORY_LABELS: Record<string, string> = {
  description:          "Overview",
  bestCoaster:          "Best Coaster",
  coasterDepth:         "Coaster Depth",
  waterRides:           "Water Rides",
  flatRidesAndDarkRides: "Flat Rides & Dark Rides",
  flatridesAndDarkrides: "Flat Rides & Dark Rides",
  parkAppearance:       "Park Appearance",
  food:                 "Food",
  snacksAndDrinks:      "Snacks & Drinks",
  parkPracticality:     "Park Practicality",
  rideOperations:       "Ride Operations",
  parkManagement:       "Park Management",
};

async function getReviewTexts(id: string): Promise<{ texts: { category: string; text: string }[]; date: string | null }> {
  try {
    const res = await fetch(`${BASE}api/park/${id}/review`, { cache: "force-cache", next: { tags: ["content"] } });
    if (!res.ok) return { texts: [], date: null };
    const data = await res.json();
    return { texts: data.texts ?? [], date: data.date ?? null };
  } catch {
    return { texts: [], date: null };
  }
}

// Published visits only, mapped/sorted the same way ParkPageClient does — so the
// server's first paint matches the client's first render (drafts never included).
async function getRatings(numericId: number): Promise<any[]> {
  try {
    const res = await fetch(`${BASE}api/park/${numericId}/ratings`, { cache: "force-cache", next: { tags: ["content"] } });
    if (!res.ok) return [];
    const data = await res.json();
    const all = Array.isArray(data.ratings) ? data.ratings : [];
    return all
      .filter((r: any) => r.published)
      .map((r: any) => ({
        ...r,
        warnings: (r.warnings ?? []).map((w: any) => ({
          id: w.id, ratingId: w.ratingId, category: w.category, ride: w.ride, note: w.note,
          severity: w.severity || "Moderate",
        })),
      }))
      .sort((a: any, b: any) => new Date(b.date).getTime() - new Date(a.date).getTime());
  } catch {
    return [];
  }
}

// The coasters endpoint returns a plain array; seed it so the list renders on the
// first paint instead of behind the shimmer skeleton.
// null = fetch failed (client will fetch); [] = park genuinely has no coasters.
async function getCoasters(numericId: number): Promise<any[] | null> {
  try {
    const res = await fetch(`${BASE}api/park/${numericId}/coasters`, { cache: "force-cache", next: { tags: ["content"] } });
    if (!res.ok) return null;
    const data = await res.json();
    return Array.isArray(data) ? data : null;
  } catch {
    return null;
  }
}

// The coaster states chosen per visit (open / not yet open / defunct), seeded so the
// coaster list is right on the first paint. Null = fetch failed (client will fetch).
async function getCoasterStates(numericId: number): Promise<StoredCoasterState[] | null> {
  try {
    const res = await fetch(`${BASE}api/park/${numericId}/coaster-states`, { cache: "force-cache", next: { tags: ["content"] } });
    if (!res.ok) return null;
    const data = await res.json();
    return Array.isArray(data.states) ? data.states : null;
  } catch {
    return null;
  }
}

// Where the park stands (country, world, per group), from the ranked list of
// every park. Null when the list is unavailable: the hero then shows the score alone.
async function getParkRanks(parkId: number): Promise<ParkRanks | null> {
  try {
    const res = await fetch(`${BASE}api/parks/ranked`, { cache: "force-cache", next: { tags: ["content"] } });
    if (!res.ok) return null;
    const data = await res.json();
    return computeParkRanks((data.parks ?? []) as RankedPark[], parkId);
  } catch {
    return null;
  }
}

// Photos of the active visit; seeded so the gallery is in the first paint and
// the client doesn't refetch it.
async function getVisitGallery(ratingId: number): Promise<any[] | undefined> {
  try {
    const res = await fetch(`${BASE}api/visits/${ratingId}/gallery`, { cache: "force-cache", next: { tags: ["content"] } });
    if (!res.ok) return undefined;
    const data = await res.json();
    return Array.isArray(data.gallery) ? data.gallery : undefined;
  } catch {
    return undefined;
  }
}

async function getParkTexts(numericId: number, ratingId: number) {
  const empty = { explanations: {}, sectionImages: {}, sectionLayouts: {}, sectionSpoilers: {} };
  try {
    const res = await fetch(`${BASE}api/park/${numericId}/parkTexts?visitId=${ratingId}`, { cache: "force-cache", next: { tags: ["content"] } });
    if (!res.ok) return empty;
    const rows = await res.json();
    if (!Array.isArray(rows)) return empty;
    const explanations: Record<string, string> = {};
    const sectionImages: Record<string, string> = {};
    const sectionLayouts: Record<string, string> = {};
    const sectionSpoilers: Record<string, boolean> = {};
    // Only this visit's sections. Rows from other visits of the same park share
    // category names, and letting them through showed an older visit's text.
    for (const item of rows) {
      if (Number(item.visitId) === ratingId) {
        explanations[item.category] = item.text;
        if (item.imageUrl) sectionImages[item.category] = item.imageUrl;
        if (item.imageLayout) sectionLayouts[item.category] = item.imageLayout;
        sectionSpoilers[item.category] = item.isSpoiler || false;
      }
    }
    return { explanations, sectionImages, sectionLayouts, sectionSpoilers };
  } catch {
    return empty;
  }
}

export async function generateMetadata({ params }: PageProps) {
  const { id } = await params;
  const [data, scores] = await Promise.all([getPark(id), getScores(id)]);

  if (!data) return {};

  const scoreStr = scores?.overall != null ? `scores ${scores.overall}/10` : null;
  const visitsStr = scores?.visitCount ? `${scores.visitCount} visit${Number(scores.visitCount) !== 1 ? "s" : ""}` : null;

  const title = `${data.name} | Parkrating`;
  const description = scoreStr
    ? `${data.name} in ${data.country} ${scoreStr} on ParkRating across ${visitsStr}. Detailed theme park review covering coasters, food, ride operations and more.`
    : `${data.name} in ${data.country}. Read our theme park review, ratings and coaster rankings from our visit.`;
  const image = data.imagepath || "/images/og-default.png";

  return {
    title,
    description,
    alternates: {
      canonical: `https://parkrating.com/park/${data.slug}`,
    },
    openGraph: {
      title,
      description,
      url: `https://parkrating.com/park/${data.slug}`,
      siteName: "ParkRating",
      type: "article",
      images: [image],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [image],
    },
  };
}

export default async function Page({ params, searchParams }: PageProps) {
  const { id, visit: visitSegments } = await params;
  const { visit: legacyVisitId, ...otherParams } = await searchParams;
  if (visitSegments && visitSegments.length > 1) notFound();
  const visitSlug = visitSegments?.[0];
  const isNumeric = /^\d+$/.test(id);
  const [data, scores, review] = await Promise.all([getPark(id), getScores(id), getReviewTexts(id)]);

  if (!data) {
    const target = LEGACY_PARK_SLUGS[id];
    if (target) permanentRedirect(`/park/${target}`);
    notFound();
  }

  if (isNumeric && data.slug) {
    permanentRedirect(`/park/${data.slug}${visitSlug ? `/${visitSlug}` : ""}`);
  }

  // Server-render the published review prose into the initial HTML (same text the
  // client shows). Honor ?visit= deep links when they name a published rating;
  // otherwise fall back to the latest published visit (the client default).
  const [ratings, coasters, ranks, coasterStates] = await Promise.all([getRatings(data.id), getCoasters(data.id), getParkRanks(data.id), getCoasterStates(data.id)]);

  // Old links, /park/liseberg?visit=102, go to the visit's own address.
  const legacyVisit = legacyVisitId ? ratings.find((r: any) => r.id === Number(legacyVisitId)) : undefined;
  if (legacyVisit) {
    const rest = new URLSearchParams(otherParams as Record<string, string>).toString();
    permanentRedirect(`/park/${data.slug}/${visitSlugOf(legacyVisit, ratings)}${rest ? `?${rest}` : ""}`);
  }

  // A visit address that names no published visit falls back to the park page.
  const requestedVisit = visitSlug ? findVisitBySlug(ratings, visitSlug) : undefined;
  if (visitSlug && !requestedVisit) redirect(`/park/${data.slug}`);
  const activeRatingId = requestedVisit?.id ?? ratings[0]?.id ?? null;
  const [texts, galleryImages] = activeRatingId
    ? await Promise.all([getParkTexts(data.id, activeRatingId), getVisitGallery(activeRatingId)])
    : [{ explanations: {}, sectionImages: {}, sectionLayouts: {}, sectionSpoilers: {} }, [] as any[]];

  // AmusementPark (a LocalBusiness) is a type Google accepts review snippets for;
  // TouristAttraction is not, and Search Console flagged it.
  const jsonLd = scores ? {
    "@context": "https://schema.org",
    "@type": "AmusementPark",
    "name": data.name,
    "description": `ParkRating review of ${data.name} in ${data.country}. Overall score: ${scores.overall}/10.`,
    "url": `https://parkrating.com/park/${data.slug}`,
    ...(data.imagepath ? { "image": data.imagepath } : {}),
    "address": {
      "@type": "PostalAddress",
      "addressCountry": data.country,
      "addressLocality": data.city ?? undefined,
    },
    "aggregateRating": {
      "@type": "AggregateRating",
      "ratingValue": String(scores.overall),
      "bestRating": "11",
      "worstRating": "0",
      "reviewCount": String(scores.visitCount),
      "ratingExplanation": "Composite score across 10 categories rated by ParkRating reviewers. Scores are typically 0–10, but exceptional parks can break the scale and score 11.",
    },
    "additionalProperty": [
      { "@type": "PropertyValue", "name": "Best Coaster",            "value": String(scores.bestCoaster) },
      { "@type": "PropertyValue", "name": "Park Appearance",         "value": String(scores.parkAppearance) },
      { "@type": "PropertyValue", "name": "Coaster Depth",           "value": String(scores.coasterDepth) },
      { "@type": "PropertyValue", "name": "Water Rides",             "value": String(scores.waterRides) },
      { "@type": "PropertyValue", "name": "Flat Rides & Dark Rides", "value": String(scores.flatRidesAndDarkRides) },
      { "@type": "PropertyValue", "name": "Food",                    "value": String(scores.food) },
      { "@type": "PropertyValue", "name": "Snacks & Drinks",         "value": String(scores.snacksAndDrinks) },
      { "@type": "PropertyValue", "name": "Park Practicality",       "value": String(scores.parkPracticality) },
      { "@type": "PropertyValue", "name": "Ride Operations",         "value": String(scores.rideOperations) },
      { "@type": "PropertyValue", "name": "Park Management",         "value": String(scores.parkManagement) },
    ].filter(p => p.value !== "null"),
    ...(review.texts.length > 0 ? {
      "review": {
        "@type": "Review",
        "author": { "@type": "Organization", "name": "ParkRating", "url": "https://parkrating.com" },
        ...(review.date ? { "datePublished": review.date.split("T")[0] } : {}),
        "reviewBody": review.texts
          .map(t => `${CATEGORY_LABELS[t.category] ?? t.category}: ${t.text}`)
          .join("\n\n"),
      }
    } : {}),
  } : null;

  const breadcrumbs = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: "https://parkrating.com" },
      { "@type": "ListItem", position: 2, name: "Parks", item: "https://parkrating.com/parks" },
      { "@type": "ListItem", position: 3, name: data.name, item: `https://parkrating.com/park/${data.slug}` },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbs) }}
      />
      {jsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
      )}
      <ParkPageClient
        key={data.id}
        initialId={id}
        initialPark={data}
        initialVisitId={activeRatingId}
        initialGalleryImages={galleryImages}
        initialRatings={ratings}
        initialCoasters={coasters ?? undefined}
        initialCoasterStates={coasterStates ?? undefined}
        initialRanks={ranks}
        initialExplanations={texts.explanations}
        initialSectionImages={texts.sectionImages}
        initialSectionLayouts={texts.sectionLayouts}
        initialSectionSpoilers={texts.sectionSpoilers}
      />
    </>
  );
}