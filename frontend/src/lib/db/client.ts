import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { RCM_SCHEMA_SQL } from './schema';

const require = createRequire(import.meta.url);

export interface SqliteDatabase {
  exec(sql: string): void;
  prepare(sql: string): {
    run(...params: unknown[]): { changes: number; lastInsertRowid: number | bigint };
    get(...params: unknown[]): Record<string, unknown> | undefined;
    all(...params: unknown[]): Array<Record<string, unknown>>;
  };
}

declare global {
  var __rcmSqliteDb: SqliteDatabase | undefined;
  var __rcmDbInitialized: boolean | undefined;
}

function getDbPath(): string {
  const dir = path.join(process.cwd(), '.data');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return path.join(dir, 'rcm_demo.db');
}

export function getDb(): SqliteDatabase {
  if (!global.__rcmSqliteDb) {
    const sqliteMod = (
      process as unknown as {
        getBuiltinModule: (id: string) => {
          DatabaseSync: new (filename: string) => SqliteDatabase;
        };
      }
    ).getBuiltinModule('node:sqlite');
    const db = new sqliteMod.DatabaseSync(getDbPath());
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA foreign_keys = ON;');
    db.exec(RCM_SCHEMA_SQL);
    global.__rcmSqliteDb = db;
  }
  return global.__rcmSqliteDb;
}

export function genId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`;
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function addAuditLog(
  db: SqliteDatabase,
  params: {
    claimId?: string | null;
    entityType: string;
    entityId: string;
    action: string;
    actor: string;
    details?: Record<string, unknown>;
  }
): void {
  db.prepare(
    `INSERT INTO audit_logs (id, claim_id, entity_type, entity_id, action, actor, details_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    genId('aud'),
    params.claimId ?? null,
    params.entityType,
    params.entityId,
    params.action,
    params.actor,
    JSON.stringify(params.details ?? {}),
    nowIso()
  );
}

export function addTimelineEvent(
  db: SqliteDatabase,
  params: {
    claimId: string;
    stepName: string;
    status: string;
    actor: string;
    referenceId?: string | null;
    summary: string;
  }
): void {
  db.prepare(
    `INSERT INTO claim_timeline_events (id, claim_id, step_name, status, actor, reference_id, summary, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    genId('tl'),
    params.claimId,
    params.stepName,
    params.status,
    params.actor,
    params.referenceId ?? null,
    params.summary,
    nowIso()
  );
}
