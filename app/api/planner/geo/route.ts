import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/app/lib/adminAuth";
import { locate } from "@/app/lib/planGeo";

export const dynamic = "force-dynamic";

// GET /api/planner/geo?kind=park|city|any&q=Everland&feed=qt:125&near=36.5,127.8
// -> { lat, lng, label } or {} when the place was not found. Admin only.
export async function GET(req: NextRequest) {
  if (!(await isAdminRequest(req))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const p = req.nextUrl.searchParams;
  const kind = p.get("kind") === "city" ? "city" : p.get("kind") === "any" ? "any" : "park";
  const [lat, lng] = (p.get("near") ?? "").split(",").map(Number);
  const near = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
  const spot = await locate(p.get("q") ?? "", kind, p.get("feed") ?? "", near).catch(() => null);
  return NextResponse.json(spot ?? {}, { headers: { "Cache-Control": "private, no-store" } });
}
