import { Pool, QueryResultRow } from 'pg';
import { RCM_SCHEMA_SQL } from './schema';

declare global {
  var __rcmPgPool: Pool | undefined;
  var __rcmPgSchemaReady: Promise<void> | undefined;
}

function getPgUrl(): string {
  const raw = process.env.DATABASE_URL || 'postgresql://mind@127.0.0.1:5432/smart_rcm_eligibility';
  return raw.replace('postgresql+psycopg://', 'postgresql://');
}

export function getPgPool(): Pool {
  if (!global.__rcmPgPool) {
    global.__rcmPgPool = new Pool({
      connectionString: getPgUrl(),
      max: 10,
      idleTimeoutMillis: 30000,
    });
  }
  return global.__rcmPgPool;
}

export async function ensurePgSchema(): Promise<void> {
  if (!global.__rcmPgSchemaReady) {
    global.__rcmPgSchemaReady = (async () => {
      const pool = getPgPool();
      const pgSql = RCM_SCHEMA_SQL
        .replace(/INTEGER PRIMARY KEY AUTOINCREMENT/gi, 'SERIAL PRIMARY KEY')
        .replace(/\bREAL\b/gi, 'DOUBLE PRECISION')
        .replace(/PRAGMA[^;]*;/gi, '');
      await pool.query(pgSql);
    })();
  }
  return global.__rcmPgSchemaReady;
}

export async function pgQuery<T extends QueryResultRow = Record<string, unknown>>(
  sql: string,
  params: unknown[] = []
): Promise<T[]> {
  await ensurePgSchema();
  const res = await getPgPool().query<T>(sql, params);
  return res.rows;
}

export async function pgQueryOne<T extends QueryResultRow = Record<string, unknown>>(
  sql: string,
  params: unknown[] = []
): Promise<T | undefined> {
  const rows = await pgQuery<T>(sql, params);
  return rows[0];
}

export async function pgExec(sql: string, params: unknown[] = []): Promise<void> {
  await ensurePgSchema();
  await getPgPool().query(sql, params);
}
