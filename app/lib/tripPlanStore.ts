import { pool } from "@/app/lib/db";
import { applyPlanOps, cleanPlan, type Plan, type PlanOp } from "@/app/lib/tripPlan";

// Trip plans for the planner at /planner: one row per trip, the plan as JSON.
// `rev` counts saved changes, so a phone can tell that the other one has saved
// since it last looked. The table is made on first use.
let schemaReady: Promise<void> | null = null;
function ensureSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = pool.query(`
      CREATE TABLE IF NOT EXISTS trip_plans (
        id SERIAL PRIMARY KEY,
        data JSONB NOT NULL,
        rev INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`)
      // Tickets and other files of a trip. They are kept here, not in the public image store: a ticket is only for us.
      .then(() => pool.query(`
      CREATE TABLE IF NOT EXISTS trip_files (
        id SERIAL PRIMARY KEY,
        plan_id INTEGER NOT NULL,
        name TEXT NOT NULL,
        mime TEXT NOT NULL,
        size INTEGER NOT NULL,
        data BYTEA NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`))
      .then(() => undefined).catch((err) => { schemaReady = null; throw err; });
  }
  return schemaReady;
}

export type PlanSummary = { id: number; title: string; start: string; end: string };
export type StoredPlan = { id: number; rev: number; plan: Plan };

export async function listPlans(): Promise<PlanSummary[]> {
  await ensureSchema();
  const res = await pool.query(`SELECT id, data->>'title' AS title, data->>'start' AS start, data->>'end' AS "end" FROM trip_plans ORDER BY data->>'start'`);
  return res.rows;
}

export async function getPlan(id: number): Promise<StoredPlan | null> {
  await ensureSchema();
  const res = await pool.query(`SELECT id, rev, data FROM trip_plans WHERE id = $1`, [id]);
  const row = res.rows[0];
  if (!row) return null;
  const plan = cleanPlan(row.data);
  return plan ? { id: row.id, rev: row.rev, plan } : null;
}

export async function planRev(id: number): Promise<number | null> {
  await ensureSchema();
  const res = await pool.query(`SELECT rev FROM trip_plans WHERE id = $1`, [id]);
  return res.rows[0]?.rev ?? null;
}

export async function createPlan(input: unknown): Promise<StoredPlan | null> {
  const plan = cleanPlan(input);
  if (!plan) return null;
  await ensureSchema();
  const res = await pool.query(`INSERT INTO trip_plans (data) VALUES ($1) RETURNING id, rev`, [JSON.stringify(plan)]);
  return { id: res.rows[0].id, rev: res.rows[0].rev, plan };
}

/** Applies changes to the stored plan, one saver at a time (the row is locked while it is read and written). */
export async function savePlanOps(id: number, ops: PlanOp[]): Promise<StoredPlan | null> {
  await ensureSchema();
  // Read, apply, write back only if nobody saved in between; otherwise read again. Two trips to the
  // database instead of a locked transaction's four, and two phones still never overwrite each other.
  for (let attempt = 0; attempt < 6; attempt++) {
    const res = await pool.query(`SELECT rev, data FROM trip_plans WHERE id = $1`, [id]);
    const row = res.rows[0];
    const current = row ? cleanPlan(row.data) : null;
    if (!row || !current) return null;
    const plan = applyPlanOps(current, ops);
    if (plan === current) return { id, rev: row.rev, plan: current };
    const saved = await pool.query(
      `UPDATE trip_plans SET data = $2, rev = rev + 1, updated_at = now() WHERE id = $1 AND rev = $3 RETURNING rev`,
      [id, JSON.stringify(plan), row.rev],
    );
    if (saved.rows[0]) return { id, rev: saved.rows[0].rev, plan };
  }
  throw new Error("trip plan busy");
}

export async function deletePlan(id: number): Promise<boolean> {
  await ensureSchema();
  const res = await pool.query(`DELETE FROM trip_plans WHERE id = $1`, [id]);
  if ((res.rowCount ?? 0) > 0) await pool.query(`DELETE FROM trip_files WHERE plan_id = $1`, [id]);
  return (res.rowCount ?? 0) > 0;
}

// ---- files of a trip (tickets) ----

export type TripFile = { id: number; name: string; mime: string; data: Buffer };

export async function addTripFile(planId: number, name: string, mime: string, data: Buffer): Promise<number | null> {
  await ensureSchema();
  const res = await pool.query(
    `INSERT INTO trip_files (plan_id, name, mime, size, data) SELECT $1, $2, $3, $4, $5 WHERE EXISTS (SELECT 1 FROM trip_plans WHERE id = $1) RETURNING id`,
    [planId, name, mime, data.length, data],
  );
  return res.rows[0]?.id ?? null;
}

export async function getTripFile(planId: number, fileId: number): Promise<TripFile | null> {
  await ensureSchema();
  const res = await pool.query(`SELECT id, name, mime, data FROM trip_files WHERE id = $1 AND plan_id = $2`, [fileId, planId]);
  return res.rows[0] ?? null;
}
