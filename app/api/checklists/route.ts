import { pool } from "@/app/lib/db";
import { NextResponse } from "next/server";
import { Checklist } from "@/app/types";
import { PARK_PICK } from "@/app/lib/checklistOps";
import { ensureChecklistSchema } from "@/app/lib/checklistStore";


export async function GET(request: Request) {
  try {
    // ?active: only the visit in progress (started, not completed), for the front page's shortcut.
    if (new URL(request.url).searchParams.has("active")) {
      const active = await pool.query(
        `SELECT slug, title FROM checklists
         WHERE is_finished IS NOT TRUE AND visit_start IS NOT NULL
         ORDER BY visit_start DESC, id DESC
         LIMIT 1`
      );
      return NextResponse.json({ active: active.rows[0] ?? null }, { status: 200, headers: { "Cache-Control": "no-store" } });
    }

    const query = `
      SELECT
        id,
        title,
        slug,
        description,
        items,
        visit_start,
        visit_end,
        duration,
        is_finished,
        park_id,
        COALESCE(sessions, '[]'::jsonb) AS sessions,
        COALESCE(notes, '{}'::jsonb)    AS notes
      FROM checklists
      ORDER BY id DESC
    `;
    const result = await pool.query(query);

    const checklists: Checklist[] = result.rows.map((row) => ({
      id: row.id,
      title: row.title,
      slug: row.slug,
      description: row.description,
      items: row.items,
      visit_start: row.visit_start,
      visit_end: row.visit_end,
      duration: row.duration,
      is_finished: row.is_finished,
      park_id: row.park_id,
      sessions: row.sessions,
      notes: row.notes,
    }));

    return NextResponse.json({ checklists }, { status: 200 });
  } catch (error) {
    console.error("Database query error:", error);
    return NextResponse.json(
      { error: "Failed to fetch checklists" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { title, slug, description, items } = body;

    if (!title || !slug || !items) {
      return NextResponse.json(
        { error: "Missing required fields" },
        { status: 400 }
      );
    }

    // The park in the live feeds, picked when the checklist is made ("" = none).
    await ensureChecklistSchema();
    const livePark = typeof body.livePark === "string" && body.livePark.length <= 160 ? body.livePark : null;

    const query = `
      INSERT INTO checklists (title, slug, description, items, park_id, live_links)
      VALUES ($1, $2, $3, $4::jsonb, $5, $6::jsonb)
      ON CONFLICT (slug) DO NOTHING
      RETURNING id, slug
    `;

    const values = [title, slug, description, JSON.stringify(items), body.parkId, livePark === null ? null : JSON.stringify({ [PARK_PICK]: livePark })];
    const result = await pool.query(query, values);

    // If result.rows.length is 0, it means the conflict triggered (checklist already exists)
    if (result.rows.length === 0) {
      return NextResponse.json(
        { message: "Checklist already exists", slug: slug },
        { status: 200 }
      );
    }

    return NextResponse.json(
      { message: "Checklist created", slug: result.rows[0].slug },
      { status: 201 }
    );
  } catch (error) {
    console.error("Error creating checklist:", error);
    return NextResponse.json(
      { error: "Failed to create checklist" },
      { status: 500 }
    );
  }
}