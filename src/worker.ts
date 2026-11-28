// The single Worker-style fetch handler shared by BOTH runtimes:
//   - local demo: src/local-server.ts runs this handler with LocalStore
//   - production: the default export below runs it with CloudflareStore (D1)
// API routes:
//   GET  /api/config            trip config + members
//   GET  /api/expenses          expense list
//   POST /api/expenses          add an expense {title, category, payer_id, amount, currency?, split_member_ids, spent_on?}
//   DELETE /api/expenses/:id    delete one expense
//   GET  /api/settle            balances + minimal transfers with paid/unpaid state
//   POST /api/settle/toggle     {key, paid} -> set one transfer's paid state (timestamped)
//   GET  /api/itinerary         day-by-day itinerary + spots with vote counts
//   POST /api/spots/vote        {spot, delta: +1|-1} -> anonymous shared vote counter
//   GET  /api/packing           packing list + missions with shared check states
//   POST /api/packing/check     {key, checked} -> set one checklist/mission state
//   POST /api/settings/fx-rate  {rate} -> override the config FX rate from the site (rate: null resets to the config value)
//   POST /api/chat              DEMO STUB chat (see chatReply)
import type { Store, TripConfig, Expense, Member } from "./types.ts";
import { computeSettlement } from "./settle.ts";
import { CloudflareStore, type CloudflareEnv } from "./cloudflare-store.ts";

export interface StaticAssets { [path: string]: { bytes: Uint8Array; content_type: string } }

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8" } });

let counter = 0;
const newId = (prefix: string): string => `${prefix}${Date.now().toString(36)}${(counter += 1).toString(36)}`;

// --- LLM chat -------------------------------------------------------------
// This server endpoint is a DEMO STUB: it returns canned replies and never
// calls any external API. The REAL AI chat is BYOK and is implemented in
// the browser (static/app.js): a visitor enters their own key in the chat
// settings, and the browser calls the provider (OpenAI-compatible API)
// directly with the trip data as context. Keys live only in that device's
// localStorage and are never sent to this server, so there is nothing to
// wire up here; this stub only answers when BYOK is not in use.
function chatReply(config: TripConfig, message: string, byokKeyPresent: boolean): { reply: string; demo: true; byok: string } {
  const byok = config.chat.default_enabled
    ? (byokKeyPresent ? "ヘッダーでキーを受け取りました（実AI接続はブラウザ側のBYOKで行われます。これは定型文応答です）" : "有効ですがキーが未送信です")
    : "既定でOFF（config の chat.default_enabled が false）";
  let body = `「${message}」ですね。このデモでは日程・精算の質問に定型文で答えます。`;
  if (/精算|割り勘|誰が|払/.test(message)) body = "精算は「精算」タブで自動計算されます。送金ごとに支払い済みの記録も付けられます。";
  else if (/日程|予定|行程|どこ/.test(message)) body = `日程は「情報」タブにあります。${config.trip.destination}、${config.trip.dates.start} から ${config.trip.dates.end} の旅程です。`;
  else if (/ホテル|宿/.test(message)) body = `宿泊は ${config.lodging?.name ?? "未設定"}（${config.lodging?.area ?? ""}）です。`;
  return { reply: body, demo: true, byok };
}

// Reconcile the stored member list with the config on startup.
// The members table is the UI's source of truth, so a database carried over
// from a previous trip would otherwise keep showing that trip's members
// forever (the config alone cannot fix it). Rules:
//   - no stored members        -> seed from the config
//   - same member IDs          -> refresh names from the config (renames are
//                                 safe: expenses reference members by ID)
//   - different member ID set  -> a different trip: replace the members AND
//                                 clear the previous trip's data (expenses,
//                                 payments, checks, votes, settings)
export async function syncMembers(store: Store, configMembers: Member[]): Promise<"seeded" | "renamed" | "reset" | "unchanged"> {
  const stored = await store.listMembers();
  if (stored.length === 0) {
    for (const m of configMembers) await store.insertMember(m);
    return "seeded";
  }
  const storedIds = new Set(stored.map((m) => m.id));
  const configIds = new Set(configMembers.map((m) => m.id));
  const sameIds = storedIds.size === configIds.size && [...configIds].every((id) => storedIds.has(id));
  if (!sameIds) {
    await store.clearAll();
    for (const m of configMembers) await store.insertMember(m);
    return "reset";
  }
  const renamed = configMembers.some((m) => stored.find((s) => s.id === m.id)?.name !== m.name);
  if (renamed) {
    await store.replaceMembers(configMembers);
    return "renamed";
  }
  return "unchanged";
}

export function createApp(store: Store, config: TripConfig, assets: StaticAssets = {}) {
  const memberName = async (id: string): Promise<string> =>
    (await store.listMembers()).find((m) => m.id === id)?.name ?? id;

  // The FX rate starts from the config file, but can be overridden from the
  // site (POST /api/settings/fx-rate); the override lives in the store's
  // settings table and wins over the config value until it is reset.
  const FX_RATE_KEY = "fx_rate_to_home";
  async function effectiveConfig(): Promise<{ cfg: TripConfig; fxOverridden: boolean }> {
    const raw = await store.getSetting(FX_RATE_KEY);
    const parsed = raw === null ? NaN : Number(raw);
    if (raw !== null && Number.isFinite(parsed) && parsed > 0) {
      const cfg = structuredClone(config);
      cfg.currency.fx_rate_to_home = parsed;
      return { cfg, fxOverridden: true };
    }
    return { cfg: config, fxOverridden: false };
  }

  async function handle(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname;

    if (path === "/api/config") {
      const { cfg, fxOverridden } = await effectiveConfig();
      return json({ config: cfg, members: await store.listMembers(), fx_rate_overridden: fxOverridden, fx_rate_config: config.currency.fx_rate_to_home });
    }
    if (path === "/api/settings/fx-rate" && req.method === "POST") {
      const b = (await req.json().catch(() => ({}))) as { rate?: unknown };
      if (b.rate === null) {
        await store.setSetting(FX_RATE_KEY, null);
        return json({ fx_rate_to_home: config.currency.fx_rate_to_home, overridden: false });
      }
      if (typeof b.rate !== "number" || !Number.isFinite(b.rate) || b.rate <= 0 || b.rate > 1_000_000) {
        return json({ error: "rate must be a positive number" }, 400);
      }
      await store.setSetting(FX_RATE_KEY, String(b.rate));
      return json({ fx_rate_to_home: b.rate, overridden: true });
    }
    if (path === "/api/expenses" && req.method === "GET") {
      return json({ expenses: await store.listExpenses() });
    }
    if (path === "/api/expenses" && req.method === "POST") {
      const b = (await req.json()) as Partial<Expense>;
      if (!b.title || !b.payer_id || typeof b.amount !== "number" || !Array.isArray(b.split_member_ids) || b.split_member_ids.length === 0) {
        return json({ error: "title, payer_id, amount, split_member_ids (non-empty) are required" }, 400);
      }
      const now = new Date().toISOString();
      const expense: Expense = {
        id: newId("e"), title: b.title, category: b.category ?? "その他",
        payer_id: b.payer_id, amount: Math.round(b.amount),
        currency: b.currency ?? config.currency.local.code,
        split_member_ids: b.split_member_ids,
        spent_on: typeof b.spent_on === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.spent_on) ? b.spent_on : now.slice(0, 10),
        created_at: now,
      };
      await store.insertExpense(expense);
      return json({ expense }, 201);
    }
    const expenseDel = path.match(/^\/api\/expenses\/([^/]+)$/);
    if (expenseDel && req.method === "DELETE") {
      if (!(await store.listExpenses()).some((e) => e.id === expenseDel[1])) return json({ error: "expense not found" }, 404);
      await store.deleteExpense(expenseDel[1]);
      return json({ deleted: expenseDel[1] });
    }
    if (path === "/api/settle" && req.method === "GET") {
      const { cfg } = await effectiveConfig();
      const expenses = await store.listExpenses();
      const code = config.currency.local.code;
      const { balances, transfers } = computeSettlement(expenses, code, config.currency.settlement_rounding ?? 1);
      const withState = [];
      for (const t of transfers) {
        const state = config.features.payment_tracking ? await store.getPayment(t.key) : null;
        withState.push({
          ...t,
          from_name: await memberName(t.from), to_name: await memberName(t.to),
          paid: state?.paid ?? false, paid_at: state?.paid_at ?? null,
        });
      }
      const named: Record<string, { name: string; balance: number }> = {};
      for (const [id, v] of Object.entries(balances)) named[id] = { name: await memberName(id), balance: v };
      return json({
        currency: code, symbol: config.currency.local.symbol,
        fx_rate_to_home: cfg.currency.fx_rate_to_home, home_currency: config.currency.home,
        rounding: config.currency.settlement_rounding ?? 1,
        balances: named, transfers: withState,
      });
    }
    if (path === "/api/settle/toggle" && req.method === "POST") {
      if (!config.features.payment_tracking) return json({ error: "payment_tracking is disabled in config" }, 403);
      const b = (await req.json()) as { key?: string; paid?: boolean };
      if (!b.key || typeof b.paid !== "boolean") return json({ error: "key and paid are required" }, 400);
      return json({ key: b.key, ...(await store.setPayment(b.key, b.paid)) });
    }
    if (path === "/api/itinerary" && req.method === "GET") {
      if (!config.features.itinerary) return json({ error: "itinerary is disabled in config" }, 403);
      return json({ itinerary: config.itinerary ?? [], spots: config.spots ?? [], votes: await store.listVotes() });
    }
    if (path === "/api/spots/vote" && req.method === "POST") {
      if (!config.features.itinerary) return json({ error: "itinerary is disabled in config" }, 403);
      const b = (await req.json()) as { spot?: string; delta?: number };
      if (!b.spot || (b.delta !== 1 && b.delta !== -1)) return json({ error: "spot and delta (+1 or -1) are required" }, 400);
      if (!(config.spots ?? []).some((s) => s.name === b.spot)) return json({ error: "unknown spot" }, 400);
      return json({ spot: b.spot, count: await store.vote(b.spot, b.delta) });
    }
    if (path === "/api/packing" && req.method === "GET") {
      if (!config.features.packing) return json({ error: "packing is disabled in config" }, 403);
      return json({ packing: config.packing ?? [], missions: config.missions ?? [], states: await store.listChecks() });
    }
    if (path === "/api/packing/check" && req.method === "POST") {
      if (!config.features.packing) return json({ error: "packing is disabled in config" }, 403);
      const b = (await req.json()) as { key?: string; checked?: boolean };
      if (!b.key || typeof b.checked !== "boolean") return json({ error: "key and checked are required" }, 400);
      // Only accept keys that exist in the configured lists, so the checks
      // table cannot accumulate arbitrary keys.
      const valid = new Set<string>();
      for (const c of config.packing ?? []) for (const item of c.items) valid.add(`pack:${c.category}:${item}`);
      for (const m of config.missions ?? []) valid.add(`mission:${m.title}`);
      if (!valid.has(b.key)) return json({ error: "unknown check key" }, 400);
      return json({ key: b.key, ...(await store.setCheck(b.key, b.checked)) });
    }
    if (path === "/api/chat" && req.method === "POST") {
      if (!config.features.llm_chat) return json({ error: "llm_chat is disabled in config" }, 403);
      const b = (await req.json().catch(() => ({}))) as { message?: string };
      const keyPresent = Boolean(req.headers.get("x-chat-api-key"));
      return json(chatReply(config, b.message ?? "", keyPresent));
    }

    if (path === "/manifest.webmanifest" && req.method === "GET") {
      // PWA manifest, generated from the trip config so the installed app
      // carries the trip's own title.
      const manifest = {
        name: config.trip.title,
        short_name: config.trip.title,
        description: config.trip.subtitle,
        start_url: "/",
        scope: "/",
        display: "standalone",
        background_color: "#f7f9fa",
        theme_color: config.design?.accent ?? "#d9534f",
        icons: [
          { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      };
      return new Response(JSON.stringify(manifest), { headers: { "content-type": "application/manifest+json; charset=utf-8" } });
    }

    // Static assets (frontend files)
    const assetPath = path === "/" ? "/index.html" : path;
    const asset = assets[assetPath];
    if (asset) return new Response(asset.bytes as unknown as BodyInit, { headers: { "content-type": asset.content_type } });
    return json({ error: "not found", path }, 404);
  }
  return { fetch: handle };
}

// --- Cloudflare Workers entry point ---------------------------------------
// Used only in production (wrangler). Static files are served through the
// Workers Assets binding (ASSETS); API routes are handled here first.
export default {
  async fetch(req: Request, env: CloudflareEnv & { TRIP_CONFIG?: string }): Promise<Response> {
    const url = new URL(req.url);
    // /manifest.webmanifest is generated from the config by the app handler,
    // so it must NOT be delegated to the static assets binding.
    if (!url.pathname.startsWith("/api/") && url.pathname !== "/manifest.webmanifest") {
      if (env.ASSETS) return env.ASSETS.fetch(req);
      return new Response("Static assets binding (ASSETS) is not configured.", { status: 500 });
    }
    const config = JSON.parse(env.TRIP_CONFIG ?? "{}") as TripConfig;
    const store = new CloudflareStore(env);
    await store.init();
    // Keep the stored members in sync with the config (see syncMembers):
    // first run seeds them; a redeploy with a different trip replaces them
    // instead of silently keeping the previous trip's members.
    await syncMembers(store, config.members);
    return createApp(store, config).fetch(req);
  },
};
