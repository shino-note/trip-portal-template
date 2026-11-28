// Shared types + the tiny storage interface.
// Two adapters implement Store:
//   (a) LocalStore      — demo: node:sqlite (src/local-store.ts)
//   (b) CloudflareStore — production: D1 (src/cloudflare-store.ts)

export interface MoneyDef { code: string; symbol: string; decimals: number }

export interface TripConfig {
  trip: {
    title: string; subtitle: string; destination: string;
    dates: { start: string; end: string; label?: string };
    timezone: string;
  };
  currency: {
    home: MoneyDef; local: MoneyDef;
    fx_rate_to_home: number;           // 1 unit of local currency = this many home units
    settlement_rounding?: number;      // e.g. 10 = round transfers to the nearest 10 local units
  };
  members: Member[];
  features: { settlement: boolean; payment_tracking: boolean; packing: boolean; itinerary: boolean; map: boolean; llm_chat: boolean };
  chat: { byok_provider: string; default_enabled: boolean };
  packing?: Array<{ category: string; items: string[] }>;
  missions?: Array<{ title: string; note?: string }>;
  itinerary?: Array<{ day: number; date: string; title: string; items: Array<{ time: string; text: string }> }>;
  spots?: Array<{ name: string; note: string; lat?: number; lng?: number }>;
  lodging?: { name: string; area: string; note: string; lat?: number; lng?: number };
  design?: {
    accent?: string;          // theme color, hex like "#d9534f" (CSS --accent)
    hero_image_url?: string;  // if set, replaces the bundled /assets/hero.png
    expense_example?: string; // placeholder example for the expense title input
  };
}

export interface Member { id: string; name: string }

export interface Expense {
  id: string; title: string; category: string;
  payer_id: string; amount: number; currency: string; // amount is in the expense's own currency, integer minor units per config decimals (KRW/JPY: whole units)
  split_member_ids: string[]; spent_on: string; // YYYY-MM-DD, the day the money was spent
  created_at: string;
}

export interface PaymentState { paid: boolean; paid_at: string | null }

export interface CheckState { checked: boolean; checked_at: string | null }

export interface Store {
  init(): Promise<void>;
  clearAll(): Promise<void>;
  insertMember(m: Member): Promise<void>;
  replaceMembers(members: Member[]): Promise<void>; // delete all members, then insert these (order preserved)
  listMembers(): Promise<Member[]>;
  insertExpense(e: Expense): Promise<void>;
  listExpenses(): Promise<Expense[]>;
  deleteExpense(id: string): Promise<void>;
  getPayment(key: string): Promise<PaymentState | null>;
  setPayment(key: string, paid: boolean): Promise<PaymentState>;
  listChecks(): Promise<Record<string, CheckState>>;
  setCheck(key: string, checked: boolean): Promise<CheckState>;
  listVotes(): Promise<Record<string, number>>;
  vote(spot: string, delta: number): Promise<number>;
  getSetting(key: string): Promise<string | null>;
  setSetting(key: string, value: string | null): Promise<void>; // null deletes the key
}
