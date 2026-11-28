// Production adapter for Cloudflare: D1 (SQL).
// Implements exactly the same Store interface as the local demo adapter.
// Bindings (see wrangler.toml.example): DB (D1).
// The D1 schema is identical to the local one; create the tables with:
//   wrangler d1 execute <DB_NAME> --remote --file=./seed/schema.sql
import type { Store, Member, Expense, PaymentState, CheckState } from "./types.ts";

// Minimal structural types for the Cloudflare bindings (avoids a workers-types dependency).
interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  run(): Promise<unknown>;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[] }>;
}
interface D1Database { prepare(sql: string): D1PreparedStatement }
export interface CloudflareEnv { DB: D1Database; ASSETS?: { fetch(req: Request): Promise<Response> } }

const SCHEMA_STATEMENTS = [
  "CREATE TABLE IF NOT EXISTS members (id TEXT PRIMARY KEY, name TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS expenses (id TEXT PRIMARY KEY, title TEXT NOT NULL, category TEXT NOT NULL, payer_id TEXT NOT NULL, amount INTEGER NOT NULL, currency TEXT NOT NULL, split_member_ids TEXT NOT NULL, spent_on TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS payments (key TEXT PRIMARY KEY, paid INTEGER NOT NULL, paid_at TEXT)",
  "CREATE TABLE IF NOT EXISTS checks (key TEXT PRIMARY KEY, checked INTEGER NOT NULL, checked_at TEXT)",
  "CREATE TABLE IF NOT EXISTS votes (spot TEXT PRIMARY KEY, count INTEGER NOT NULL DEFAULT 0)",
  "CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT)",
];

export class CloudflareStore implements Store {
  private db: D1Database;
  constructor(env: CloudflareEnv) { this.db = env.DB; }
  async init(): Promise<void> {
    for (const s of SCHEMA_STATEMENTS) await this.db.prepare(s).run();
    // Migration for databases created before spent_on existed.
    try { await this.db.prepare("ALTER TABLE expenses ADD COLUMN spent_on TEXT NOT NULL DEFAULT ''").run(); } catch { /* column already present */ }
  }
  async clearAll(): Promise<void> {
    for (const t of ["members", "expenses", "payments", "checks", "votes", "settings"]) await this.db.prepare(`DELETE FROM ${t}`).run();
  }
  async insertMember(m: Member): Promise<void> {
    await this.db.prepare("INSERT INTO members (id, name) VALUES (?, ?)").bind(m.id, m.name).run();
  }
  async replaceMembers(members: Member[]): Promise<void> {
    await this.db.prepare("DELETE FROM members").run();
    for (const m of members) await this.insertMember(m);
  }
  async listMembers(): Promise<Member[]> {
    const { results } = await this.db.prepare("SELECT id, name FROM members ORDER BY rowid").all<Member>();
    return results;
  }
  async insertExpense(e: Expense): Promise<void> {
    await this.db.prepare("INSERT INTO expenses (id,title,category,payer_id,amount,currency,split_member_ids,spent_on,created_at) VALUES (?,?,?,?,?,?,?,?,?)")
      .bind(e.id, e.title, e.category, e.payer_id, e.amount, e.currency, JSON.stringify(e.split_member_ids), e.spent_on, e.created_at).run();
  }
  async deleteExpense(id: string): Promise<void> {
    await this.db.prepare("DELETE FROM expenses WHERE id = ?").bind(id).run();
  }
  async listExpenses(): Promise<Expense[]> {
    const { results } = await this.db.prepare("SELECT * FROM expenses ORDER BY rowid").all<Record<string, unknown>>();
    return results.map((r) => ({ ...r, split_member_ids: JSON.parse(r.split_member_ids as string) } as unknown as Expense));
  }
  async getPayment(key: string): Promise<PaymentState | null> {
    const row = await this.db.prepare("SELECT paid, paid_at FROM payments WHERE key = ?").bind(key)
      .first<{ paid: number; paid_at: string | null }>();
    return row ? { paid: row.paid === 1, paid_at: row.paid_at } : null;
  }
  async setPayment(key: string, paid: boolean): Promise<PaymentState> {
    const paid_at = paid ? new Date().toISOString() : null;
    await this.db.prepare("INSERT INTO payments (key, paid, paid_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET paid=excluded.paid, paid_at=excluded.paid_at")
      .bind(key, paid ? 1 : 0, paid_at).run();
    return { paid, paid_at };
  }
  async listChecks(): Promise<Record<string, CheckState>> {
    const { results } = await this.db.prepare("SELECT key, checked, checked_at FROM checks").all<{ key: string; checked: number; checked_at: string | null }>();
    return Object.fromEntries(results.map((r) => [r.key, { checked: r.checked === 1, checked_at: r.checked_at }]));
  }
  async setCheck(key: string, checked: boolean): Promise<CheckState> {
    const checked_at = checked ? new Date().toISOString() : null;
    await this.db.prepare("INSERT INTO checks (key, checked, checked_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET checked=excluded.checked, checked_at=excluded.checked_at")
      .bind(key, checked ? 1 : 0, checked_at).run();
    return { checked, checked_at };
  }
  async listVotes(): Promise<Record<string, number>> {
    const { results } = await this.db.prepare("SELECT spot, count FROM votes").all<{ spot: string; count: number }>();
    return Object.fromEntries(results.map((r) => [r.spot, r.count]));
  }
  async vote(spot: string, delta: number): Promise<number> {
    await this.db.prepare("INSERT INTO votes (spot, count) VALUES (?, MAX(0, ?)) ON CONFLICT(spot) DO UPDATE SET count = MAX(0, count + ?)")
      .bind(spot, delta, delta).run();
    const row = await this.db.prepare("SELECT count FROM votes WHERE spot = ?").bind(spot).first<{ count: number }>();
    return row?.count ?? 0;
  }
  async getSetting(key: string): Promise<string | null> {
    const row = await this.db.prepare("SELECT value FROM settings WHERE key = ?").bind(key).first<{ value: string }>();
    return row?.value ?? null;
  }
  async setSetting(key: string, value: string | null): Promise<void> {
    if (value === null) {
      await this.db.prepare("DELETE FROM settings WHERE key = ?").bind(key).run();
      return;
    }
    await this.db.prepare("INSERT INTO settings (key, value, updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at")
      .bind(key, value, new Date().toISOString()).run();
  }
}
