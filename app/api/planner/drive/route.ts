import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/app/lib/adminAuth";

// GET /api/planner/drive?pts=37.296,127.203;37.511,127.098;...
//   -> { min: (number|null)[][], km: (number|null)[][] }   by car, from every place to every other
// One question to the public OSRM router for the whole trip. Only coordinates of parks and of the
// cities we sleep in leave here (rounded to about 100 m), nothing about who is asking.

type Table = { min: (number | null)[][]; km: (number | null)[][] };
const kept = new Map<string, Table>();

export async function GET(req: NextRequest) {
  if (!(await isAdminRequest(req))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const pts = (req.nextUrl.searchParams.get("pts") ?? "").split(";").map(p => p.split(",").map(Number)).filter(p => p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180).slice(0, 60);
  if (pts.length < 2) return NextResponse.json({ min: [], km: [] });
  const key = pts.map(p => `${p[1].toFixed(3)},${p[0].toFixed(3)}`).join(";");
  const cached = kept.get(key);
  if (cached) return NextResponse.json(cached, { headers: { "Cache-Control": "private, max-age=86400" } });
  try {
    const res = await fetch(`https://router.project-osrm.org/table/v1/driving/${key}?annotations=duration,distance`, { headers: { "User-Agent": "trip-planner" }, signal: AbortSignal.timeout(12000) });
    if (!res.ok) throw new Error(`router ${res.status}`);
    const data = (await res.json()) as { code?: string; durations?: (number | null)[][]; distances?: (number | null)[][] };
    if (data.code !== "Ok" || !data.durations) throw new Error(`router ${data.code}`);
    const table: Table = {
      min: data.durations.map(row => row.map(s => (typeof s === "number" ? Math.round(s / 60) : null))),
      km: (data.distances ?? data.durations.map(r => r.map(() => null))).map(row => row.map(m => (typeof m === "number" ? Math.round(m / 100) / 10 : null))),
    };
    if (kept.size > 200) kept.clear();
    kept.set(key, table);
    return NextResponse.json(table, { headers: { "Cache-Control": "private, max-age=86400" } });
  } catch (error) {
    console.error("Planner drive times failed:", error);
    return NextResponse.json({ min: [], km: [] }, { status: 502 });
  }
}
