import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/app/lib/db";
import { revalidateContent } from "@/app/lib/revalidate";
import { photoFramings } from "@/app/lib/visitHeader";
import { getImageSizes } from "@/app/lib/imageDims";
import { reviewPositions } from "@/app/lib/framing";

type GalleryRow = {
  id: number; title: string; path: string; description: string; is_header: boolean;
  focus_mobile: string | null; focus_desktop: string | null; featured: boolean; is_header_mobile: boolean;
};

// The header photo is cropped separately for the phone hero (portrait) and the
// desktop hero (wide). Both crops live on the gallery row that is the header,
// as "cx cy zoom" strings (see FocusedImage). Added in place; runs once per process.
let focusColumns: Promise<void> | null = null;
function ensureFocusColumns(): Promise<void> {
  if (!focusColumns) {
    focusColumns = pool
      .query(`ALTER TABLE coastergallery
              ADD COLUMN IF NOT EXISTS focus_mobile TEXT,
              ADD COLUMN IF NOT EXISTS focus_desktop TEXT,
              ADD COLUMN IF NOT EXISTS featured BOOLEAN NOT NULL DEFAULT false,
              ADD COLUMN IF NOT EXISTS is_header_mobile BOOLEAN NOT NULL DEFAULT false`)
      .then(() => undefined)
      .catch((err) => { focusColumns = null; throw err; });
  }
  return focusColumns;
}

const COLS = "id, title, path, description, is_header, focus_mobile, focus_desktop, featured, is_header_mobile";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const coasterId = Number(id);

    if (!coasterId || isNaN(coasterId)) {
      return NextResponse.json({ error: "Invalid or missing coaster ID" }, { status: 400 });
    }

    await ensureFocusColumns();

    // The selects carry the hero crops (focus_mobile / focus_desktop) and the
    // strip flag (featured) along with the basics: the hero, the header crop
    // editor and the photo strip all read them from here.
    const headerRes = await pool.query<GalleryRow>(
      `SELECT ${COLS} FROM coastergallery WHERE coaster_id = $1 AND is_header = true ORDER BY id DESC`,
      [coasterId]
    );
    const allActiveHeaders = headerRes.rows;
    let activeHeader: GalleryRow | null = headerRes.rows[0] || null;

    if (!activeHeader) {
      const fallbackRes = await pool.query<GalleryRow>(
        `SELECT ${COLS} FROM coastergallery WHERE coaster_id = $1 ORDER BY sort_order ASC, id ASC LIMIT 1`,
        [coasterId]
      );
      activeHeader = fallbackRes.rows[0] || null;
    }

    const galleryRes = await pool.query<GalleryRow>(
      `SELECT ${COLS} FROM coastergallery WHERE coaster_id = $1 ORDER BY sort_order ASC, id ASC`,
      [coasterId]
    );
    const paths = galleryRes.rows.map((r) => r.path);
    const [tiles, strip, curated, review, dims] = await Promise.all([
      photoFramings("gallery-tile", paths),
      photoFramings("curated-desktop", paths),
      // The same photo curated on its park page: its phone-deck framing, newest visit first.
      pool.query(`SELECT DISTINCT ON (path) path, focus FROM visitgallery WHERE path = ANY($1::text[]) AND focus IS NOT NULL ORDER BY path, visit_id DESC`, [paths])
        .then((r) => Object.fromEntries(r.rows.map((x) => [x.path, x.focus as string]))),
      // Where each photo sits in the coaster's review (a gallery tile falls back to it).
      pool.query(`SELECT image_url FROM coastertext WHERE coaster_id = $1`, [coasterId]).then((r) => reviewPositions(r.rows.map((x) => x.image_url))),
      getImageSizes(paths),
    ]);
    // The photo strip's 4:5 card (CoasterPhotoStrip) uses strip_focus, the curated image's
    // desktop framing shared with the park page, else focus (that photo's park-deck framing).
    // w/h: the original's size (the strip editor shows each photo in its own shape).
    const gallery = galleryRes.rows.map((r) => ({ ...r, focus: curated[r.path] ?? null, strip_focus: strip[r.path] ?? null, tile_focus: tiles[r.path] ?? null, review_pos: review[r.path] ?? null, w: dims[r.path]?.w ?? null, h: dims[r.path]?.h ?? null }));
    const headerImage = activeHeader?.path || null;
    // The cover's own phone photo (newest flagged row); its focus_mobile is the phone framing.
    const phoneRow = galleryRes.rows.filter((r) => r.is_header_mobile && r.path !== headerImage).sort((x, y) => y.id - x.id)[0] ?? null;
    const headerFocus = {
      mobile: (phoneRow ? phoneRow.focus_mobile : activeHeader?.focus_mobile) ?? null,
      desktop: activeHeader?.focus_desktop ?? null,
    };
    const headerPhone = phoneRow ? { id: phoneRow.id, path: phoneRow.path, size: dims[phoneRow.path] ?? null } : null;

    return NextResponse.json({ headerImage, headerFocus, headerPhone, activeHeader, allActiveHeaders, gallery });
  } catch (error) {
    console.error("Failed to fetch coaster gallery images", error);
    return NextResponse.json({ error: "Failed to fetch coaster gallery images" }, { status: 500 });
  }
}

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  revalidateContent();
  const client = await pool.connect();
  try {
    const { id } = await context.params;
    const coasterId = parseInt(id, 10);
    const { reorderedIds } = await req.json();

    if (!reorderedIds || !Array.isArray(reorderedIds)) {
      return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
    }

    await client.query("BEGIN");

    // Update the sort_order for every image based on its new array index
    for (let i = 0; i < reorderedIds.length; i++) {
      await client.query(
        `UPDATE coastergallery SET sort_order = $1 WHERE id = $2 AND coaster_id = $3`,
        [i, reorderedIds[i], coasterId]
      );
    }

    await client.query("COMMIT");
    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Failed to reorder gallery:", error);
    return NextResponse.json({ error: "Failed to reorder" }, { status: 500 });
  } finally {
    client.release();
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  revalidateContent();
  try {
    const { id } = await context.params;
    const coasterId = parseInt(id, 10);
    const { path, title, description, isHeader } = await req.json();

    // If this new image is set as the header, un-header the others for this coaster
    if (isHeader) {
      await pool.query(`UPDATE coastergallery SET is_header = false WHERE coaster_id = $1`, [coasterId]);
    }

    const res = await pool.query(
      `INSERT INTO coastergallery (coaster_id, path, title, description, is_header)
             VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [coasterId, path, title || "", description || "", isHeader || false]
    );

    return NextResponse.json({ success: true, image: res.rows[0] }, { status: 201 });
  } catch (error) {
    console.error("Failed to save coaster image:", error);
    return NextResponse.json({ error: "Failed to save image" }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  revalidateContent();
  try {
    const { id } = await context.params; // coasterId
    const { searchParams } = new URL(req.url);
    const imageId = searchParams.get("imageId");

    if (!imageId) return NextResponse.json({ error: "Missing image ID" }, { status: 400 });

    await pool.query("DELETE FROM coastergallery WHERE id = $1 AND coaster_id = $2", [imageId, id]);

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Failed to delete coaster image:", error);
    return NextResponse.json({ error: "Delete failed" }, { status: 500 });
  }
}

const FOCUS_RE = /^\d?\.?\d+(\.\d+)? \d?\.?\d+(\.\d+)? \d+(\.\d+)?$/;
const cleanFocus = (v: unknown): string | null =>
  typeof v === "string" && FOCUS_RE.test(v.trim()) ? v.trim() : null;

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  revalidateContent();
  const client = await pool.connect();
  try {
    const { id } = await context.params;
    const coasterId = parseInt(id, 10);
    const body = await req.json();
    await ensureFocusColumns();

    if (Array.isArray(body.featuredIds)) {
      const ids = body.featuredIds.map(Number).filter((n: number) => Number.isFinite(n));
      await client.query(
        `UPDATE coastergallery SET featured = (id = ANY($2::int[])) WHERE coaster_id = $1`,
        [coasterId, ids]
      );
      return NextResponse.json({ success: true, featuredIds: ids }, { status: 200 });
    }

    // The cover's own phone photo: { phoneCover: true, imageId, focusMobile? } sets it, { phoneCover: false } drops it.
    // The desktop cover (is_header) is left as it is.
    if (body.phoneCover === false) {
      await client.query(`UPDATE coastergallery SET is_header_mobile = false WHERE coaster_id = $1`, [coasterId]);
      return NextResponse.json({ success: true }, { status: 200 });
    }
    if (body.phoneCover === true) {
      const phoneId = Number(body.imageId);
      if (!phoneId) return NextResponse.json({ error: "Missing imageId" }, { status: 400 });
      await client.query("BEGIN");
      await client.query(`UPDATE coastergallery SET is_header_mobile = (id = $1) WHERE coaster_id = $2`, [phoneId, coasterId]);
      if (body.focusMobile !== undefined) {
        await client.query(`UPDATE coastergallery SET focus_mobile = $3 WHERE id = $1 AND coaster_id = $2`, [phoneId, coasterId, cleanFocus(body.focusMobile)]);
      }
      await client.query("COMMIT");
      return NextResponse.json({ success: true }, { status: 200 });
    }

    const imageId = Number(body.imageId);
    if (!imageId) return NextResponse.json({ error: "Missing imageId" }, { status: 400 });

    // A new caption: { imageId, description }.
    if (typeof body.description === "string" && body.featured === undefined && body.focusMobile === undefined && body.focusDesktop === undefined) {
      const res = await client.query(
        `UPDATE coastergallery SET description = $3 WHERE id = $1 AND coaster_id = $2 RETURNING ${COLS}`,
        [imageId, coasterId, body.description.trim().slice(0, 1000)]
      );
      if (!res.rows[0]) return NextResponse.json({ error: "Photo not found" }, { status: 404 });
      return NextResponse.json({ success: true, image: res.rows[0] }, { status: 200 });
    }

    if (typeof body.featured === "boolean" && body.focusMobile === undefined && body.focusDesktop === undefined) {
      const res = await client.query(
        `UPDATE coastergallery SET featured = $3 WHERE id = $1 AND coaster_id = $2 RETURNING ${COLS}`,
        [imageId, coasterId, body.featured]
      );
      return NextResponse.json({ success: true, image: res.rows[0] ?? null }, { status: 200 });
    }

    await client.query("BEGIN");
    await client.query(`UPDATE coastergallery SET is_header = false WHERE coaster_id = $1`, [coasterId]);
    const res = await client.query(
      `UPDATE coastergallery
         SET is_header = true,
             focus_mobile = COALESCE($3, focus_mobile),
             focus_desktop = COALESCE($4, focus_desktop)
       WHERE id = $1 AND coaster_id = $2
       RETURNING ${COLS}`,
      [imageId, coasterId, cleanFocus(body.focusMobile), cleanFocus(body.focusDesktop)]
    );

    await client.query("COMMIT");

    return NextResponse.json({ success: true, image: res.rows[0] ?? null }, { status: 200 });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Failed to patch coaster header:", error);
    return NextResponse.json({ error: "Failed to set header" }, { status: 500 });
  } finally {
    client.release();
  }
}
