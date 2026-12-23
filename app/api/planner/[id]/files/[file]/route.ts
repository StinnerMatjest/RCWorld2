import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/app/lib/adminAuth";
import { getTripFile } from "@/app/lib/tripPlanStore";

// GET /api/planner/[id]/files/[file]  -> the ticket itself, shown in the browser. For us only.

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string; file: string }> }) {
  if (!(await isAdminRequest(req))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id, file } = await ctx.params;
  const planId = Number(id), fileId = Number(file);
  if (!Number.isInteger(planId) || planId <= 0 || !Number.isInteger(fileId) || fileId <= 0) return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    const found = await getTripFile(planId, fileId);
    if (!found) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return new NextResponse(new Uint8Array(found.data), {
      headers: {
        "Content-Type": found.mime,
        "Content-Length": String(found.data.length),
        "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(found.name)}`,
        "Cache-Control": "private, max-age=86400",
        "X-Content-Type-Options": "nosniff",
        "X-Robots-Tag": "noindex",
      },
    });
  } catch (error) {
    console.error("Planner file read failed:", error);
    return NextResponse.json({ error: "Could not read the file" }, { status: 500 });
  }
}
