import { createRequire } from "node:module";
import type { DatabaseSync } from "node:sqlite";

// Loaded through require: bundlers and Vitest do not know the `node:sqlite` built-in.
const { DatabaseSync: Database } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");

export type DB = DatabaseSync;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin','user')),
  created_at INTEGER NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  name TEXT,
  last_login_at INTEGER
);
CREATE TABLE IF NOT EXISTS auth_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS auth_sessions_user ON auth_sessions(user_id);
CREATE TABLE IF NOT EXISTS login_attempts (
  state TEXT PRIMARY KEY,
  nonce TEXT NOT NULL,
  verifier TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS workouts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  data TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS workouts_user ON workouts(user_id);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  workout_id TEXT,
  workout_name TEXT NOT NULL,
  state TEXT NOT NULL,
  revision INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active','finished')),
  started_at INTEGER NOT NULL,
  ended_at INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_session ON sessions(user_id) WHERE status = 'active';
CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER,
  revoked_at INTEGER
);
CREATE TABLE IF NOT EXISTS pairing_codes (
  code TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  expires_at INTEGER NOT NULL,
  used_at INTEGER
);
CREATE TABLE IF NOT EXISTS homes (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  equipment TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS homes_owner ON homes(owner_id);
CREATE TABLE IF NOT EXISTS home_members (
  home_id TEXT NOT NULL REFERENCES homes(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id),
  added_at INTEGER NOT NULL,
  PRIMARY KEY (home_id, user_id)
);
CREATE TABLE IF NOT EXISTS events (
  session_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  device_id TEXT,
  seq INTEGER NOT NULL,
  type TEXT NOT NULL,
  received_at INTEGER NOT NULL,
  PRIMARY KEY (session_id, event_id)
);
-- Detection debug mode (admins): accelerometer uploads of the watch, one row per piece of a set.
CREATE TABLE IF NOT EXISTS detection_chunks (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  set_key TEXT NOT NULL,
  idx INTEGER NOT NULL,
  data TEXT NOT NULL,
  received_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, set_key, idx)
);
`;

export function openDb(path: string): DB {
  const db = new Database(path);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  db.exec(SCHEMA);
  // Databases created before sign-in existed lack the new user columns.
  const cols = (db.prepare("PRAGMA table_info(users)").all() as { name: string }[]).map((c) => c.name);
  if (!cols.includes("active")) db.exec("ALTER TABLE users ADD COLUMN active INTEGER NOT NULL DEFAULT 1");
  if (!cols.includes("name")) db.exec("ALTER TABLE users ADD COLUMN name TEXT");
  if (!cols.includes("nickname")) db.exec("ALTER TABLE users ADD COLUMN nickname TEXT");
  if (!cols.includes("picture")) db.exec("ALTER TABLE users ADD COLUMN picture TEXT");
  if (!cols.includes("last_login_at")) db.exec("ALTER TABLE users ADD COLUMN last_login_at INTEGER");
  if (!cols.includes("rep_peaks")) db.exec("ALTER TABLE users ADD COLUMN rep_peaks INTEGER NOT NULL DEFAULT 2");
  if (!cols.includes("rep_gap_ds")) db.exec("ALTER TABLE users ADD COLUMN rep_gap_ds INTEGER NOT NULL DEFAULT 12");
  if (!cols.includes("rep_sensitivity")) db.exec("ALTER TABLE users ADD COLUMN rep_sensitivity INTEGER NOT NULL DEFAULT 5");
  if (!cols.includes("detect_debug")) db.exec("ALTER TABLE users ADD COLUMN detect_debug INTEGER NOT NULL DEFAULT 0");
  return db;
}

/** Run `fn` in one write transaction. */
export function tx<T>(db: DB, fn: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}
