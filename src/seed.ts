// Fictional sample data for the Seoul demo trip.
// ALL people, amounts and places in this file are invented sample data.
// Seeding is idempotent: it clears every table first, so re-running the demo
// always starts from the same clean state.
import type { Store, TripConfig, Expense } from "./types.ts";
import { computeSettlement } from "./settle.ts";

const ALL = ["m1", "m2", "m3", "m4", "m5"];
const T = "2027-03-12T09:00:00.000Z";

export const SAMPLE_EXPENSES: Expense[] = [
  { id: "e1", title: "空港バス（仁川空港→明洞）5人分", category: "交通", payer_id: "m1", amount: 85000, currency: "KRW", split_member_ids: ALL, spent_on: "2027-03-12", created_at: T },
  { id: "e2", title: "地下鉄 交通カードチャージ", category: "交通", payer_id: "m2", amount: 50000, currency: "KRW", split_member_ids: ALL, spent_on: "2027-03-12", created_at: T },
  { id: "e3", title: "ホテル 2泊分", category: "宿泊", payer_id: "m1", amount: 360000, currency: "KRW", split_member_ids: ALL, spent_on: "2027-03-12", created_at: T },
  { id: "e4", title: "サムギョプサル夕食", category: "食費", payer_id: "m3", amount: 78000, currency: "KRW", split_member_ids: ALL, spent_on: "2027-03-12", created_at: T },
  { id: "e5", title: "景福宮 入場料 5人分", category: "観光", payer_id: "m4", amount: 15000, currency: "KRW", split_member_ids: ALL, spent_on: "2027-03-13", created_at: T },
  { id: "e6", title: "広蔵市場 屋台グルメ", category: "食費", payer_id: "m5", amount: 42000, currency: "KRW", split_member_ids: ALL, spent_on: "2027-03-13", created_at: T },
  { id: "e7", title: "南山ケーブルカー＋タワー展望台", category: "観光", payer_id: "m2", amount: 80000, currency: "KRW", split_member_ids: ALL, spent_on: "2027-03-13", created_at: T },
  { id: "e8", title: "明洞ショッピング（お土産）", category: "買い物", payer_id: "m2", amount: 64000, currency: "KRW", split_member_ids: ["m2", "m4"], spent_on: "2027-03-14", created_at: T },
  { id: "e9", title: "弘大カフェ", category: "食費", payer_id: "m3", amount: 28000, currency: "KRW", split_member_ids: ALL, spent_on: "2027-03-14", created_at: T },
  { id: "e10", title: "タクシー（弘大→ホテル）", category: "交通", payer_id: "m5", amount: 23000, currency: "KRW", split_member_ids: ALL, spent_on: "2027-03-14", created_at: T },
];

// The bundled sample trip is identified strictly: currency, member ids,
// member names AND the sample title must all match. A real trip that merely
// shares the currency/member-id shape (e.g. a genuine 5-person Korea trip
// using m1..m5) must NOT be mistaken for the sample.
const SAMPLE_TITLE = "ソウル2泊3日の旅（サンプル）";
const SAMPLE_MEMBER_NAMES: Record<string, string> = {
  m1: "高橋健一", m2: "佐藤美咲", m3: "鈴木翔太", m4: "田中由紀", m5: "伊藤大輔",
};

export function isSampleTrip(config: TripConfig): boolean {
  return config.currency.local.code === "KRW"
    && config.trip.title === SAMPLE_TITLE
    && ALL.every((id) => config.members.some((m) => m.id === id && m.name === SAMPLE_MEMBER_NAMES[id]));
}

export async function seed(store: Store, config: TripConfig): Promise<void> {
  await store.init();
  await store.clearAll();
  for (const m of config.members) await store.insertMember(m);
  // The sample expenses belong to the Seoul sample trip only. When the
  // config has been rewritten for another trip, start with no expenses —
  // the same as production.
  const sampleTrip = isSampleTrip(config);
  if (sampleTrip) {
    for (const e of SAMPLE_EXPENSES) await store.insertExpense(e);
    // Seed a MIXED paid/unpaid settlement state: mark the first computed
    // transfer as already paid (with a timestamp), leave the rest unpaid.
    if (config.features.payment_tracking) {
      const { transfers } = computeSettlement(SAMPLE_EXPENSES, config.currency.local.code, config.currency.settlement_rounding ?? 1);
      if (transfers.length > 0) await store.setPayment(transfers[0].key, true);
    }
  }
  // Seed some spot votes so the itinerary page shows the counters.
  if (config.features.itinerary) {
    const seedVotes: Record<string, number> = { "景福宮": 3, "南山ソウルタワー": 2, "広蔵市場": 1 };
    for (const [spot, n] of Object.entries(seedVotes)) {
      if ((config.spots ?? []).some((s) => s.name === spot)) for (let i = 0; i < n; i++) await store.vote(spot, 1);
    }
  }
  // Seed a couple of packing checks so the shared checklist shows its
  // checked state (and progress bar) in the demo. Sample trip only: a
  // custom trip must start with everything unchecked.
  if (sampleTrip && config.features.packing) {
    const first = config.packing?.[0];
    if (first?.items[0]) await store.setCheck(`pack:${first.category}:${first.items[0]}`, true);
    if (first?.items[1]) await store.setCheck(`pack:${first.category}:${first.items[1]}`, true);
    const mission = config.missions?.[0];
    if (mission) await store.setCheck(`mission:${mission.title}`, true);
  }
}
