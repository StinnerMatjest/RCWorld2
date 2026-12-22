import { NextResponse } from "next/server";
import sharp from "sharp";
import { isR2Image } from "@/app/lib/imageVariants";

/**
 * Cuts a part out of a photo that is already on R2 and returns it as a JPEG.
 * Nothing is stored here: the caller uploads the result through /api/upload,
 * which makes the stored sizes like for any other photo.
 * The rectangle is given as fractions (0 to 1) of the photo as it is shown (EXIF rotation applied).
 * Admin only (the middleware guards every non-GET API route).
 */
export async function POST(request: Request) {
  const { url, x, y, w, h } = (await request.json()) as { url: string; x: number; y: number; w: number; h: number };
  if (typeof url !== "string" || !isR2Image(url)) return NextResponse.json({ error: "Only photos from the park bucket can be cropped" }, { status: 400 });
  if (![x, y, w, h].every((n) => typeof n === "number" && Number.isFinite(n)) || x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > 1.0001 || y + h > 1.0001) {
    return NextResponse.json({ error: "Invalid crop area" }, { status: 400 });
  }

  const res = await fetch(url);
  if (!res.ok) return NextResponse.json({ error: "Could not read the photo" }, { status: 400 });
  const source = Buffer.from(await res.arrayBuffer());

  const meta = await sharp(source, { failOn: "none" }).metadata();
  if (!meta.width || !meta.height) return NextResponse.json({ error: "Not an image" }, { status: 400 });
  const turned = (meta.orientation ?? 1) >= 5;
  const fullW = turned ? meta.height : meta.width;
  const fullH = turned ? meta.width : meta.height;

  const left = Math.min(Math.round(x * fullW), fullW - 1);
  const top = Math.min(Math.round(y * fullH), fullH - 1);
  const width = Math.max(1, Math.min(Math.round(w * fullW), fullW - left));
  const height = Math.max(1, Math.min(Math.round(h * fullH), fullH - top));

  const cut = await sharp(source, { failOn: "none" })
    .rotate()
    .extract({ left, top, width, height })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 95 })
    .toBuffer();

  return new NextResponse(new Uint8Array(cut), { headers: { "Content-Type": "image/jpeg" } });
}
