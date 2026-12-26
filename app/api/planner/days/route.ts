import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/app/lib/adminAuth";
import { parkDays } from "@/app/lib/parkCalendar";
import { addDays, daysBetween, isDate } from "@/app/lib/tripPlan";

// GET /api/planner/days?feed=qt:125|tpw:...&from=2027-03-15&to=2027-04-06
//   -> { days: { "2027-03-18": { open, close, hours, crowd, crowdFrom, ref, closed, holiday } } }
// Opening hours and crowd level of one park for every day of a trip (app/lib/parkCalendar.ts).

export async function GET(req: NextRequest) {
  if (!(await isAdminRequest(req))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const q = req.nextUrl.searchParams;
  const feed = (q.get("feed") ?? "").slice(0, 120);
  const from = q.get("from"), to = q.get("to");
  if (!feed || !isDate(from) || !isDate(to) || to < from) return NextResponse.json({ days: {} });
  const n = Math.min(daysBetween(from, to), 119);
  const dates = Array.from({ length: n + 1 }, (_, i) => addDays(from, i));
  try {
    return NextResponse.json({ days: await parkDays(feed, dates) }, { headers: { "Cache-Control": "private, max-age=600" } });
  } catch (error) {
    console.error("Planner days failed:", error);
    return NextResponse.json({ days: {} }, { status: 502 });
  }
}
