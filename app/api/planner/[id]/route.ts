import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/app/lib/adminAuth";
import { deletePlan, getPlan, planRev, savePlanOps } from "@/app/lib/tripPlanStore";
import { tellPlan } from "@/app/lib/tripPlanLive";
import type { PlanOp } from "@/app/lib/tripPlan";

// GET    /api/planner/[id]           -> { id, rev, plan }
// GET    /api/planner/[id]?rev=1     -> { rev }   (cheap: has the other phone saved?)
// POST   /api/planner/[id] { ops, from }   -> { id, rev, plan }   the plan after the changes; the others who have it open hear of it
// DELETE /api/planner/[id]

const NO_STORE = { headers: { "Cache-Control": "no-store" } };
type Ctx = { params: Promise<{ id: string }> };

async function planId(ctx: Ctx): Promise<number | null> {
  const id = Number((await ctx.params).id);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export async function GET(req: NextRequest, ctx: Ctx) {
  if (!(await isAdminRequest(req))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const id = await planId(ctx);
  if (!id) return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    if (req.nextUrl.searchParams.has("rev")) {
      const rev = await planRev(id);
      return rev === null ? NextResponse.json({ error: "Not found" }, { status: 404 }) : NextResponse.json({ rev }, NO_STORE);
    }
    const stored = await getPlan(id);
    return stored ? NextResponse.json(stored, NO_STORE) : NextResponse.json({ error: "Not found" }, { status: 404 });
  } catch (error) {
    console.error("Planner read failed:", error);
    return NextResponse.json({ error: "Could not load the trip" }, { status: 500 });
  }
}

export async function POST(req: NextRequest, ctx: Ctx) {
  if (!(await isAdminRequest(req))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const id = await planId(ctx);
  if (!id) return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    const body = await req.json().catch(() => null);
    const ops: PlanOp[] = Array.isArray(body?.ops) ? body.ops.slice(0, 200) : [];
    const saved = await savePlanOps(id, ops);
    if (saved && ops.length) tellPlan(id, { rev: saved.rev, plan: saved.plan, ops, from: typeof body?.from === "string" ? body.from.slice(0, 40) : "" });
    return saved ? NextResponse.json(saved, NO_STORE) : NextResponse.json({ error: "Not found" }, { status: 404 });
  } catch (error) {
    console.error("Planner save failed:", error);
    return NextResponse.json({ error: "Could not save" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  if (!(await isAdminRequest(req))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const id = await planId(ctx);
  if (!id) return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    return (await deletePlan(id)) ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "Not found" }, { status: 404 });
  } catch (error) {
    console.error("Planner delete failed:", error);
    return NextResponse.json({ error: "Could not delete" }, { status: 500 });
  }
}
