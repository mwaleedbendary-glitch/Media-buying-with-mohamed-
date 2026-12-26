import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.join(here, 'migrations');

// Opens a database (":memory:" for tests), enables FK enforcement and WAL, runs pending migrations.
export function openDb(file = ':memory:') {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON;');
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  migrate(db);
  return db;
}

export function migrate(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')))`);
  const applied = new Set(db.prepare('SELECT name FROM schema_migrations').all().map((r) => r.name));
  const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();
  for (const f of files) {
    if (applied.has(f)) continue;
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, f), 'utf8');
    db.exec('BEGIN');
    try {
      db.exec(sql);
      db.prepare('INSERT INTO schema_migrations (name) VALUES (?)').run(f);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw new Error(`Migration ${f} failed: ${e.message}`);
    }
  }
}

// Build INSERT / UPDATE statements from a plain object. Keys must come from a validated whitelist.
// jsonCols are stringified on write.
export function insertRow(db, table, data, jsonCols = []) {
  const keys = Object.keys(data);
  const vals = keys.map((k) => serialize(data[k], jsonCols.includes(k)));
  const sql = `INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`;
  const r = db.prepare(sql).run(...vals);
  return Number(r.lastInsertRowid);
}

export function updateRow(db, table, id, data, jsonCols = [], touch = true) {
  const keys = Object.keys(data);
  if (keys.length === 0 && !touch) return;
  const sets = keys.map((k) => `${k} = ?`);
  if (touch) sets.push(`updated_at = datetime('now')`);
  const vals = keys.map((k) => serialize(data[k], jsonCols.includes(k)));
  db.prepare(`UPDATE ${table} SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id);
}

function serialize(v, isJson) {
  if (v === undefined) return null;
  if (isJson) return JSON.stringify(v ?? []);
  if (typeof v === 'boolean') return v ? 1 : 0;
  return v;
}

export function parseJsonCols(row, jsonCols) {
  if (!row) return row;
  const out = { ...row };
  for (const c of jsonCols) {
    try { out[c] = JSON.parse(out[c] ?? '[]'); } catch { out[c] = []; }
  }
  return out;
}
