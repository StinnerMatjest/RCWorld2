import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/app/lib/adminAuth";
import { createPlan, listPlans } from "@/app/lib/tripPlanStore";

// The trip planner (/planner). Admin only, reading included: plans hold where we sleep and when.
// GET  /api/planner         -> { plans: [{ id, title, start, end }] }
// POST /api/planner { plan } -> { id, rev, plan }

const NO_STORE = { headers: { "Cache-Control": "no-store" } };

export async function GET(req: NextRequest) {
  if (!(await isAdminRequest(req))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    return NextResponse.json({ plans: await listPlans() }, NO_STORE);
  } catch (error) {
    console.error("Planner list failed:", error);
    return NextResponse.json({ error: "Could not load the trips" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  if (!(await isAdminRequest(req))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const body = await req.json().catch(() => null);
    const made = await createPlan(body?.plan);
    if (!made) return NextResponse.json({ error: "A trip needs a first and a last day" }, { status: 400 });
    return NextResponse.json(made, { status: 201, ...NO_STORE });
  } catch (error) {
    console.error("Planner create failed:", error);
    return NextResponse.json({ error: "Could not save the trip" }, { status: 500 });
  }
}
