-- D1 schema for the Trip Portal Template (same tables as the local demo).
-- Apply with: wrangler d1 execute <DB_NAME> --remote --file=./seed/schema.sql
CREATE TABLE IF NOT EXISTS members (id TEXT PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS expenses (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, category TEXT NOT NULL,
  payer_id TEXT NOT NULL, amount INTEGER NOT NULL, currency TEXT NOT NULL,
  split_member_ids TEXT NOT NULL, spent_on TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS checks (
  key TEXT PRIMARY KEY, checked INTEGER NOT NULL, checked_at TEXT);
CREATE TABLE IF NOT EXISTS votes (
  spot TEXT PRIMARY KEY, count INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS payments (
  key TEXT PRIMARY KEY, paid INTEGER NOT NULL, paid_at TEXT);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT);
