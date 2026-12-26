import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/app/lib/adminAuth";
import { planRev } from "@/app/lib/tripPlanStore";
import { hearPlan } from "@/app/lib/tripPlanLive";

// GET /api/planner/[id]/live  -> a stream that stays open (server-sent events). For us only.
//   event: rev     { rev }                    once at the start: is the page behind?
//   event: change  { rev, plan, ops, from }   each time somebody saves

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  if (!(await isAdminRequest(req))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    if ((await planRev(id)) === null) return NextResponse.json({ error: "Not found" }, { status: 404 });
  } catch (error) {
    console.error("Planner live failed:", error);
    return NextResponse.json({ error: "Could not open the stream" }, { status: 500 });
  }

  const enc = new TextEncoder();
  let stop = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(ctrl) {
      let open = true;
      const put = (text: string) => { if (!open) return; try { ctrl.enqueue(enc.encode(text)); } catch { stop(); } };
      const unhear = hearPlan(id, note => put(`event: change\ndata: ${JSON.stringify(note)}\n\n`));
      // A line now and then keeps the connection from being closed as idle.
      const beat = setInterval(() => put(": here\n\n"), 20000);
      stop = () => {
        if (!open) return;
        open = false;
        clearInterval(beat);
        unhear?.();
        req.signal.removeEventListener("abort", stop);
        try { ctrl.close(); } catch { /* closed already */ }
      };
      req.signal.addEventListener("abort", stop);
      if (!unhear) { put("retry: 30000\n\n"); stop(); return; }
      put("retry: 2000\n\n");
      // Listening first, then the number: a save in between is heard, not missed.
      planRev(id).then(rev => { if (rev !== null) put(`event: rev\ndata: ${JSON.stringify({ rev })}\n\n`); }).catch(() => { /* the page asks by itself */ });
    },
    cancel() { stop(); },
  });
  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no", "X-Robots-Tag": "noindex" },
  });
}
