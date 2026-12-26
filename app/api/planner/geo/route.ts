import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/app/lib/adminAuth";
import { findParks, locate } from "@/app/lib/planGeo";

export const dynamic = "force-dynamic";

// GET /api/planner/geo?kind=park|city&q=Everland&feed=qt:125&near=36.5,127.8
// -> { lat, lng, label } or {} when the place was not found. Admin only.
// GET /api/planner/geo?kind=find&q=Everland&near=36.5,127.8 -> { hits: [{ lat, lng, name, where }] }: the parks that name can be.
export async function GET(req: NextRequest) {
  if (!(await isAdminRequest(req))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const p = req.nextUrl.searchParams;
  const kind = p.get("kind") === "city" ? "city" : "park";
  const [lat, lng] = (p.get("near") ?? "").split(",").map(Number);
  const near = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
  if (p.get("kind") === "find") return NextResponse.json({ hits: await findParks(p.get("q") ?? "", near) }, { headers: { "Cache-Control": "private, no-store" } });
  const spot = await locate(p.get("q") ?? "", kind, p.get("feed") ?? "", near).catch(() => null);
  return NextResponse.json(spot ?? {}, { headers: { "Cache-Control": "private, no-store" } });
}
