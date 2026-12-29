import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import HomeClient from "./HomeClient";
import { ADMIN_COOKIE, isAdminRequest } from "@/app/lib/adminAuth";
import type { Visit, Park } from "@/app/types";

export const metadata: Metadata = {
  title: "ParkRating – ThemePark Reviews",
  description:
    "Explore theme park reviews and coaster rankings from dedicated enthusiasts 🎢 Discover top rides and plan your next visit with ParkRating.",
  alternates: { canonical: "https://parkrating.com" },
  openGraph: {
    siteName: "ParkRating",
    type: "website",
    url: "https://parkrating.com",
    title: "ParkRating – ThemePark Reviews",
    description:
      "Explore theme park reviews and coaster rankings from dedicated enthusiasts 🎢 Discover top rides and plan your next visit with ParkRating.",
    images: ["/images/og-default.png"],
  },
};

// Render at request time, not build time: the Docker build has no env vars and
// no running API, so a build-time prerender would bake in the empty fallback.
export const dynamic = "force-dynamic";

const BASE = process.env.NEXT_PUBLIC_API_BASE_URL;

/**
 * `adminCookie`: the visitor's admin cookie, if it is a valid one. The ratings
 * API only gives drafts (unpublished visits) to admins, so an admin's list is
 * asked for with the cookie and never cached. Without it a park whose only
 * visit is a draft came back with no rating, and showed as "Pending Setup".
 */
async function getInitialData(adminCookie: string | null): Promise<{ ratings?: Visit[]; parks?: Park[] }> {
  try {
    const [ratingsRes, parksRes] = await Promise.all([
      adminCookie
        ? fetch(`${BASE}api/ratings`, { cache: "no-store", headers: { cookie: `${ADMIN_COOKIE}=${adminCookie}` } })
        : fetch(`${BASE}api/ratings`, { cache: "force-cache", next: { tags: ["content"] } }),
      fetch(`${BASE}api/parks`, { cache: "force-cache", next: { tags: ["content"] } }),
    ]);
    if (!ratingsRes.ok || !parksRes.ok) return {};
    const [ratingsData, parksData] = await Promise.all([ratingsRes.json(), parksRes.json()]);
    // Visitors also get the "Review in progress" entries: a draft's overall score for a park with nothing published.
    const teasers: Visit[] = Array.isArray(ratingsData.teasers) ? ratingsData.teasers : [];
    return {
      ratings: Array.isArray(ratingsData.ratings) ? [...ratingsData.ratings, ...teasers] : undefined,
      parks: Array.isArray(parksData.parks) ? parksData.parks : undefined,
    };
  } catch {
    // Fall back to client-side fetching (HomeClient handles missing props)
    return {};
  }
}

/** The fields the home cards read; the park page's own photo sets stay out of this HTML. */
function forCards(p: Park): Park {
  const { id, name, slug, continent, country, city, imagepath, imageSize, imageFocus, cardImagepath, cardImageSize, cardCut } = p;
  return { id, name, slug, continent, country, city, imagepath, imageSize, imageFocus, cardImagepath, cardImageSize, cardCut };
}

export default async function Page() {
  // The admin cookie is readable server-side, so admins get the admin grid
  // (pending parks, drafts) in the SSR HTML — no post-hydration reshuffle.
  const cookieStore = await cookies();
  const initialAdminMode = await isAdminRequest({ cookies: cookieStore });
  const [{ ratings, parks }, headerList] = await Promise.all([
    getInitialData(initialAdminMode ? (cookieStore.get(ADMIN_COOKIE)?.value ?? null) : null),
    headers(),
  ]);
  // The card strip (phones) and the card grid (tablets and up) used to both be
  // in the HTML with CSS hiding one, which made every browser download both
  // sets of images. Pick one from the user agent for the first paint; the
  // client switches on the real viewport if the guess was wrong.
  const ua = headerList.get("user-agent") ?? "";
  const initialIsMobile = /Mobi|iPhone|iPod|Android.*Mobile/i.test(ua);
  return (
    <>
      <h1 className="sr-only">ParkRating: Theme Park Reviews &amp; Roller Coaster Rankings</h1>
      <HomeClient initialRatings={ratings} initialParks={parks?.map(forCards)} initialAdminMode={initialAdminMode} initialIsMobile={initialIsMobile} />
    </>
  );
}
