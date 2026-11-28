// Settlement computation: net balances + a minimal set of transfers.
//
// Rules:
// - Each expense is split equally among its split members. When the amount
//   does not divide evenly, the remainder (a few whole currency units) is
//   assigned one unit at a time to the first split members, so shares always
//   sum exactly to the expense amount.
// - Transfers are computed with a greedy debtor/creditor matching, which
//   yields at most (members - 1) transfers for a single connected group.
// - Transfer amounts are rounded to the nearest `rounding` units (config:
//   currency.settlement_rounding, 10 for the KRW demo). A transfer that
//   rounds to 0 is dropped, and any residual smaller than the rounding unit
//   is treated as forgiven — this is the documented KRW rounding rule.
import type { Expense } from "./types.ts";

export interface Transfer {
  from: string; to: string; amount: number; currency: string;
  key: string; // stable identity used for paid/unpaid tracking: `${from}>${to}:${amount}:${currency}`
}

export function splitShares(amount: number, memberIds: string[]): Map<string, number> {
  const shares = new Map<string, number>();
  if (memberIds.length === 0) return shares;
  const base = Math.floor(amount / memberIds.length);
  let rest = amount - base * memberIds.length;
  for (const id of memberIds) {
    shares.set(id, base + (rest > 0 ? 1 : 0));
    if (rest > 0) rest -= 1;
  }
  return shares;
}

export function computeSettlement(
  expenses: Expense[], currency: string, rounding = 1,
): { balances: Record<string, number>; transfers: Transfer[] } {
  const balances: Record<string, number> = {};
  const add = (id: string, v: number) => { balances[id] = (balances[id] ?? 0) + v; };
  for (const e of expenses) {
    if (e.currency !== currency) continue; // settlement is computed per currency; the demo uses one
    add(e.payer_id, e.amount);
    for (const [id, share] of splitShares(e.amount, e.split_member_ids)) add(id, -share);
  }
  const debtors = Object.entries(balances).filter(([, v]) => v < 0)
    .map(([id, v]) => ({ id, amount: -v })).sort((a, b) => b.amount - a.amount);
  const creditors = Object.entries(balances).filter(([, v]) => v > 0)
    .map(([id, v]) => ({ id, amount: v })).sort((a, b) => b.amount - a.amount);
  const round = (n: number) => (rounding > 1 ? Math.round(n / rounding) * rounding : n);
  const transfers: Transfer[] = [];
  let i = 0, j = 0;
  while (i < debtors.length && j < creditors.length) {
    const pay = Math.min(debtors[i].amount, creditors[j].amount);
    const amount = round(pay);
    if (amount > 0) {
      const from = debtors[i].id, to = creditors[j].id;
      transfers.push({ from, to, amount, currency, key: `${from}>${to}:${amount}:${currency}` });
    }
    debtors[i].amount -= pay; creditors[j].amount -= pay;
    if (debtors[i].amount <= 0) i += 1;
    if (creditors[j].amount <= 0) j += 1;
  }
  return { balances, transfers };
}
