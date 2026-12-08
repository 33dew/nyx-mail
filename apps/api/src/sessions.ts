import { DatabaseSync } from "node:sqlite";
import { config } from "./config.ts";
import { decrypt, encrypt, hashToken, newToken } from "./crypto.ts";

export const db = new DatabaseSync(config.databasePath);
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    secret TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS sessions_expires ON sessions (expires_at);
`);

export interface Session {
  id: string;
  email: string;
  password: string;
}

interface Row {
  id: string;
  email: string;
  secret: string;
  expires_at: number;
}

const ttl = () => config.sessionTtlDays * 24 * 60 * 60 * 1000;

export function createSession(email: string, password: string): string {
  const token = newToken();
  const now = Date.now();
  db.prepare(
    "INSERT INTO sessions (id, email, secret, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)",
  ).run(hashToken(token), email, encrypt(password), now, now, now + ttl());
  return token;
}

export function findSession(token: string): Session | null {
  const id = hashToken(token);
  const row = db.prepare("SELECT id, email, secret, expires_at FROM sessions WHERE id = ?").get(id) as Row | undefined;
  if (!row) return null;
  const now = Date.now();
  if (row.expires_at < now) {
    deleteSession(token);
    return null;
  }
  db.prepare("UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?").run(now, now + ttl(), id);
  try {
    return { id, email: row.email, password: decrypt(row.secret) };
  } catch {
    deleteSession(token);
    return null;
  }
}

export function sessionById(id: string): Session | null {
  const row = db.prepare("SELECT id, email, secret, expires_at FROM sessions WHERE id = ?").get(id) as Row | undefined;
  if (!row || row.expires_at < Date.now()) return null;
  try {
    return { id, email: row.email, password: decrypt(row.secret) };
  } catch {
    return null;
  }
}

export function deleteSession(token: string): void {
  db.prepare("DELETE FROM sessions WHERE id = ?").run(hashToken(token));
}

export function deleteSessionById(id: string): void {
  db.prepare("DELETE FROM sessions WHERE id = ?").run(id);
}

export function purgeExpired(): void {
  db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(Date.now());
}
