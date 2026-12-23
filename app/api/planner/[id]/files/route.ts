import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/app/lib/adminAuth";
import { addTripFile } from "@/app/lib/tripPlanStore";

// POST /api/planner/[id]/files   (the file itself as the body; its name in x-file-name)  -> { id, name }
// A ticket kept with the trip: a PDF, a picture of a QR code, a wallet pass. Only we can read it back.

const TICKET_TYPES = ["application/pdf", "image/png", "image/jpeg", "image/webp", "image/gif", "image/heic", "image/heif", "application/vnd.apple.pkpass"];
const MAX = 15 * 1024 * 1024;

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  if (!(await isAdminRequest(req))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const mime = (req.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!TICKET_TYPES.includes(mime)) return NextResponse.json({ error: "A PDF or a picture, please" }, { status: 415 });
  if (Number(req.headers.get("content-length") ?? 0) > MAX) return NextResponse.json({ error: "That file is too big (15 MB at most)" }, { status: 413 });
  try {
    const data = Buffer.from(await req.arrayBuffer());
    if (!data.length || data.length > MAX) return NextResponse.json({ error: data.length ? "That file is too big (15 MB at most)" : "The file is empty" }, { status: data.length ? 413 : 400 });
    let name = "Ticket";
    try { name = decodeURIComponent(req.headers.get("x-file-name") ?? "").replace(/[\u0000-\u001f"\\/]/g, " ").trim().slice(0, 160) || "Ticket"; } catch { /* keep "Ticket" */ }
    const fileId = await addTripFile(id, name, mime, data);
    return fileId ? NextResponse.json({ id: fileId, name }) : NextResponse.json({ error: "Not found" }, { status: 404 });
  } catch (error) {
    console.error("Planner file upload failed:", error);
    return NextResponse.json({ error: "Could not save the file" }, { status: 500 });
  }
}
