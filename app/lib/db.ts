import { Pool, types } from "pg";

// A DATE column has no time or zone, but pg turns it into midnight in the
// server's own timezone. On a machine outside UTC (your laptop) that is the
// evening before in UTC, so every visit date showed one day early in
// development while the UTC live server was right. Read DATEs as UTC midnight
// everywhere so every machine gives the same date.
types.setTypeParser(types.builtins.DATE, (value) => new Date(`${value}T00:00:00Z`));

// Single shared connection pool for the whole app. Route modules each creating
// their own Pool multiplies idle connections against Postgres' limit.
// Cached on globalThis so Next.js dev hot-reload doesn't leak pools.
const globalForPg = globalThis as unknown as { pgPool?: Pool };

export const pool =
  globalForPg.pgPool ??
  new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
  });

globalForPg.pgPool = pool;
