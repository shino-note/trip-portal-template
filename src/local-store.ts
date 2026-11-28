// Local demo adapter: Node's built-in SQLite (node:sqlite, Node 24).
// Zero external dependencies.
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Store, Member, Expense, PaymentState, CheckState } from "./types.ts";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS members (id TEXT PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS expenses (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, category TEXT NOT NULL,
  payer_id TEXT NOT NULL, amount INTEGER NOT NULL, currency TEXT NOT NULL,
  split_member_ids TEXT NOT NULL, spent_on TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS payments (
  key TEXT PRIMARY KEY, paid INTEGER NOT NULL, paid_at TEXT);
CREATE TABLE IF NOT EXISTS checks (
  key TEXT PRIMARY KEY, checked INTEGER NOT NULL, checked_at TEXT);
CREATE TABLE IF NOT EXISTS votes (
  spot TEXT PRIMARY KEY, count INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT);
`;

export class LocalStore implements Store {
  private db: DatabaseSync;
  constructor(dataDir: string) {
    mkdirSync(dataDir, { recursive: true });
    this.db = new DatabaseSync(join(dataDir, "demo.db"));
  }
  async init(): Promise<void> {
    this.db.exec(SCHEMA);
    // Migration for databases created before spent_on existed.
    try { this.db.exec("ALTER TABLE expenses ADD COLUMN spent_on TEXT NOT NULL DEFAULT ''"); } catch { /* column already present */ }
  }
  async clearAll(): Promise<void> {
    this.db.exec("DELETE FROM members; DELETE FROM expenses; DELETE FROM payments; DELETE FROM checks; DELETE FROM votes; DELETE FROM settings;");
  }
  async insertMember(m: Member): Promise<void> {
    this.db.prepare("INSERT INTO members (id, name) VALUES (?, ?)").run(m.id, m.name);
  }
  async replaceMembers(members: Member[]): Promise<void> {
    this.db.prepare("DELETE FROM members").run();
    for (const m of members) this.db.prepare("INSERT INTO members (id, name) VALUES (?, ?)").run(m.id, m.name);
  }
  async listMembers(): Promise<Member[]> {
    return this.db.prepare("SELECT id, name FROM members ORDER BY rowid").all() as unknown as Member[];
  }
  async insertExpense(e: Expense): Promise<void> {
    this.db.prepare("INSERT INTO expenses (id,title,category,payer_id,amount,currency,split_member_ids,spent_on,created_at) VALUES (?,?,?,?,?,?,?,?,?)")
      .run(e.id, e.title, e.category, e.payer_id, e.amount, e.currency, JSON.stringify(e.split_member_ids), e.spent_on, e.created_at);
  }
  async deleteExpense(id: string): Promise<void> {
    this.db.prepare("DELETE FROM expenses WHERE id = ?").run(id);
  }
  async listExpenses(): Promise<Expense[]> {
    const rows = this.db.prepare("SELECT * FROM expenses ORDER BY rowid").all() as unknown as Array<Record<string, unknown>>;
    return rows.map((r) => ({ ...r, split_member_ids: JSON.parse(r.split_member_ids as string) } as unknown as Expense));
  }
  async getPayment(key: string): Promise<PaymentState | null> {
    const row = this.db.prepare("SELECT paid, paid_at FROM payments WHERE key = ?").get(key) as unknown as { paid: number; paid_at: string | null } | undefined;
    return row ? { paid: row.paid === 1, paid_at: row.paid_at } : null;
  }
  async setPayment(key: string, paid: boolean): Promise<PaymentState> {
    const paid_at = paid ? new Date().toISOString() : null;
    this.db.prepare("INSERT INTO payments (key, paid, paid_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET paid=excluded.paid, paid_at=excluded.paid_at")
      .run(key, paid ? 1 : 0, paid_at);
    return { paid, paid_at };
  }
  async listChecks(): Promise<Record<string, CheckState>> {
    const rows = this.db.prepare("SELECT key, checked, checked_at FROM checks").all() as unknown as Array<{ key: string; checked: number; checked_at: string | null }>;
    return Object.fromEntries(rows.map((r) => [r.key, { checked: r.checked === 1, checked_at: r.checked_at }]));
  }
  async setCheck(key: string, checked: boolean): Promise<CheckState> {
    const checked_at = checked ? new Date().toISOString() : null;
    this.db.prepare("INSERT INTO checks (key, checked, checked_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET checked=excluded.checked, checked_at=excluded.checked_at")
      .run(key, checked ? 1 : 0, checked_at);
    return { checked, checked_at };
  }
  async listVotes(): Promise<Record<string, number>> {
    const rows = this.db.prepare("SELECT spot, count FROM votes").all() as unknown as Array<{ spot: string; count: number }>;
    return Object.fromEntries(rows.map((r) => [r.spot, r.count]));
  }
  async vote(spot: string, delta: number): Promise<number> {
    this.db.prepare("INSERT INTO votes (spot, count) VALUES (?, MAX(0, ?)) ON CONFLICT(spot) DO UPDATE SET count = MAX(0, count + ?)")
      .run(spot, delta, delta);
    const row = this.db.prepare("SELECT count FROM votes WHERE spot = ?").get(spot) as unknown as { count: number };
    return row.count;
  }
  async getSetting(key: string): Promise<string | null> {
    const row = this.db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as unknown as { value: string } | undefined;
    return row?.value ?? null;
  }
  async setSetting(key: string, value: string | null): Promise<void> {
    if (value === null) {
      this.db.prepare("DELETE FROM settings WHERE key = ?").run(key);
      return;
    }
    this.db.prepare("INSERT INTO settings (key, value, updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at")
      .run(key, value, new Date().toISOString());
  }
}
