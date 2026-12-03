import { attachDatabasePool } from "@vercel/functions/db-connections";
import { drizzle } from "drizzle-orm/node-postgres";
import type { NodePgDatabase, NodePgQueryResultHKT } from "drizzle-orm/node-postgres";
import type { PgDatabase } from "drizzle-orm/pg-core";
import { Pool } from "pg";
import { attachPoolErrorHandler } from "@/db/pool-errors";
import * as schema from "@/db/schema";
import { getConfig } from "@/server/config";

export type Database = NodePgDatabase<typeof schema>;

/*
 * What a query needs: the connection or a transaction on it. Both extend
 * PgDatabase, but a transaction is not a NodePgDatabase instance, so services
 * that run in either take this (no-unsafe-class-instance-assignment).
 * Database is for code that opens and owns its transaction: inside one,
 * drizzle turns a nested transaction into a savepoint and drops its config.
 */
export type DbOrTx = PgDatabase<NodePgQueryResultHKT, typeof schema>;

type Cached = { pool: Pool; db: Database };

/*
 * One pool per process. Creating a Pool does not open a connection, so this is
 * safe at import time and testable without a running database. Next bundles
 * instrumentation, the proxy and routes as separate module graphs, each with
 * its own copy of this file, so the cache is process-wide like the config
 * warning's flag - otherwise each graph would open (and listen on) its own pool.
 */
const CACHE = Symbol.for("door-to-door.database");
const processWide = globalThis as Record<symbol, Cached | undefined>;

/*
 * Sized for Vercel's Fluid compute, where each instance has its own pool
 * (#250). attachDatabasePool keeps an instance awake until its idle
 * connections have closed, idleTimeoutMillis after the last query, so none
 * survives a suspension for the next request to find dead. The instance
 * outlives its last request by that long, so it is short: reconnecting from
 * sin1 to Neon costs about 10-20 ms (#247). max is per instance; Neon's
 * pooler, not this, bounds the database's own connections. Ten lets ten
 * requests query at once before the next waits. Off Vercel the attach does
 * nothing and the pool behaves as any other.
 */
const MAX_CONNECTIONS = 10;
const IDLE_TIMEOUT_MS = 5_000;

export function createDatabase(connectionString: string): { pool: Pool; db: Database } {
  const pool = new Pool({
    connectionString,
    max: MAX_CONNECTIONS,
    idleTimeoutMillis: IDLE_TIMEOUT_MS,
  });
  attachPoolErrorHandler(pool);
  attachDatabasePool(pool);
  return { pool, db: drizzle(pool, { schema }) };
}

function current(): Cached {
  const existing = processWide[CACHE] ?? createDatabase(getConfig().databaseUrl);
  processWide[CACHE] = existing;
  return existing;
}

export function getDatabase(): Database {
  return current().db;
}

export function getPool(): Pool {
  return current().pool;
}

/* Tests reset the cache so each can supply its own connection. */
export async function resetDatabase(): Promise<void> {
  const previous = processWide[CACHE];
  processWide[CACHE] = undefined;
  if (previous) {
    await previous.pool.end();
  }
}
