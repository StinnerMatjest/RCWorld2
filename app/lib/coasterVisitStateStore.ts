import { pool } from "@/app/lib/db";
import type { StoredCoasterState } from "@/app/utils/coasterVisitState";

// The choices made by hand about a coaster on one visit (see
// app/utils/coasterVisitState.ts). The table is created in place; runs once per process.
let ready: Promise<void> | null = null;
export function ensureCoasterVisitStates(): Promise<void> {
  if (!ready) {
    ready = pool
      .query(`
        CREATE TABLE IF NOT EXISTS visit_coaster_states (
          visit_id   INTEGER NOT NULL REFERENCES visits(id) ON DELETE CASCADE,
          coaster_id INTEGER NOT NULL REFERENCES rollercoasters(id) ON DELETE CASCADE,
          state      TEXT NOT NULL CHECK (state IN ('open', 'not_open', 'defunct')),
          PRIMARY KEY (visit_id, coaster_id)
        );
      `)
      .then(() => undefined)
      .catch((err) => { ready = null; throw err; });
  }
  return ready;
}

/** Every stored state of every visit of a park. */
export async function getParkCoasterStates(parkId: number): Promise<StoredCoasterState[]> {
  await ensureCoasterVisitStates();
  const result = await pool.query(
    `SELECT s.visit_id, s.coaster_id, s.state
       FROM visit_coaster_states s
       JOIN visits v ON v.id = s.visit_id
      WHERE v.park_id = $1`,
    [parkId],
  );
  return result.rows.map((r) => ({ visitId: r.visit_id, coasterId: r.coaster_id, state: r.state }));
}
