import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/app/lib/db";
import { revalidateContent } from "@/app/lib/revalidate";
import { logChange } from "@/app/lib/changelog";
import { ensureCoasterVisitStates, getParkCoasterStates } from "@/app/lib/coasterVisitStateStore";
import {
  COASTER_STATE_LABELS,
  COASTER_VISIT_STATES,
  resolveCoasterStates,
  type CoasterVisitState,
} from "@/app/utils/coasterVisitState";

/** The stored coaster states of every visit of the park. */
export async function GET(_req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const parkId = Number((await context.params).id);
  if (!Number.isInteger(parkId)) return NextResponse.json({ error: "Invalid park id" }, { status: 400 });
  try {
    return NextResponse.json({ states: await getParkCoasterStates(parkId) });
  } catch (error) {
    console.error("Failed to fetch coaster states:", error);
    return NextResponse.json({ error: "Failed to fetch coaster states" }, { status: 500 });
  }
}

/** Set (or, with state null, clear) the state of one coaster on one visit. */
export async function PUT(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const parkId = Number((await context.params).id);
  const { visitId, coasterId, state } = await req.json();
  if (!Number.isInteger(parkId) || !Number.isInteger(visitId) || !Number.isInteger(coasterId)
    || (state !== null && !COASTER_VISIT_STATES.includes(state))) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  try {
    await ensureCoasterVisitStates();
    // The visit and the coaster must both belong to this park.
    const check = await pool.query(
      `SELECT (SELECT 1 FROM visits WHERE id = $1 AND park_id = $3) AS visit_ok,
              (SELECT name FROM rollercoasters WHERE id = $2 AND park_id = $3) AS coaster_name`,
      [visitId, coasterId, parkId],
    );
    if (!check.rows[0].visit_ok || !check.rows[0].coaster_name) {
      return NextResponse.json({ error: "Visit or coaster not found in this park" }, { status: 404 });
    }

    if (state === null) {
      await pool.query(`DELETE FROM visit_coaster_states WHERE visit_id = $1 AND coaster_id = $2`, [visitId, coasterId]);
    } else {
      await pool.query(
        `INSERT INTO visit_coaster_states (visit_id, coaster_id, state) VALUES ($1, $2, $3)
         ON CONFLICT (visit_id, coaster_id) DO UPDATE SET state = EXCLUDED.state`,
        [visitId, coasterId, state],
      );
    }

    // rollercoasters.is_defunct (used by the manufacturer pages) follows the park's newest visit.
    const [visits, coaster, stored] = await Promise.all([
      pool.query(`SELECT id, date FROM visits WHERE park_id = $1 ORDER BY date DESC, id DESC`, [parkId]),
      pool.query(`SELECT id, year FROM rollercoasters WHERE id = $1`, [coasterId]),
      getParkCoasterStates(parkId),
    ]);
    const parkVisits = visits.rows.map((v) => ({ id: v.id, date: new Date(v.date).toISOString() }));
    const newest = resolveCoasterStates(coaster.rows, parkVisits[0], parkVisits, stored)[coasterId];
    await pool.query(`UPDATE rollercoasters SET is_defunct = $2 WHERE id = $1`, [coasterId, newest === "defunct"]);

    logChange({
      parkId,
      entityType: "coaster",
      entityId: coasterId,
      label: check.rows[0].coaster_name,
      action: "update",
      summary: `Set ${check.rows[0].coaster_name} to "${state ? COASTER_STATE_LABELS[state as CoasterVisitState] : "automatic"}" on visit #${visitId}`,
    });
    revalidateContent();
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Failed to save coaster state:", error);
    return NextResponse.json({ error: "Failed to save coaster state" }, { status: 500 });
  }
}
