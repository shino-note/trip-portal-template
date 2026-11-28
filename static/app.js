// Trip Portal frontend: plain TypeScript-free vanilla JS, no build step.
const $ = (s) => document.querySelector(s);
// Amounts are stored as integer minor units (e.g. cents for USD).
// `decimals` comes from the config currency (KRW/JPY: 0, USD/EUR: 2) and
// converts minor units back to a major-unit display value.
const fmt = (n, symbol, decimals = 0) => {
  const v = n / 10 ** decimals;
  return symbol + v.toLocaleString("ja-JP", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
};
const fmtNum = (n, decimals = 0) => (n / 10 ** decimals).toLocaleString("ja-JP", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
// Escape any data string before interpolating it into innerHTML.
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
let CFG = null;
let MEMBERS = [];

async function api(path, options) {
  const res = await fetch(path, options);
  if (!res.ok) throw new Error(path + " -> " + res.status);
  return res.json();
}
const nameOf = (id) => (MEMBERS.find((m) => m.id === id) || {}).name || id;

// Expense form member pickers: payer is single-select, split is multi-select.
let PAYER = null;
let SPLIT = new Set();
function renderExpenseChips(members) {
  if (!members.some((m) => m.id === PAYER)) PAYER = members[0]?.id ?? null;
  for (const id of [...SPLIT]) if (!members.some((m) => m.id === id)) SPLIT.delete(id);
  if (SPLIT.size === 0) members.forEach((m) => SPLIT.add(m.id));
  $("#payer-chips").innerHTML = members.map((m) => `<button type="button" class="chip${m.id === PAYER ? " on" : ""}" data-payer="${esc(m.id)}">${esc(m.name)}</button>`).join("");
  document.querySelectorAll("[data-payer]").forEach((b) => b.addEventListener("click", () => { PAYER = b.dataset.payer; renderExpenseChips(MEMBERS); }));
  $("#split-chips").innerHTML = members.map((m) => `<button type="button" class="chip${SPLIT.has(m.id) ? " on" : ""}" data-split="${esc(m.id)}">${esc(m.name)}</button>`).join("");
  document.querySelectorAll("[data-split]").forEach((b) => b.addEventListener("click", () => { SPLIT.has(b.dataset.split) ? SPLIT.delete(b.dataset.split) : SPLIT.add(b.dataset.split); renderExpenseChips(MEMBERS); }));
  const allBtn = $("#split-all");
  if (allBtn) {
    allBtn.classList.toggle("on", SPLIT.size === members.length);
    allBtn.onclick = () => { SPLIT = new Set(members.map((m) => m.id)); renderExpenseChips(MEMBERS); };
  }
}

// Tabs (generic: every .tabs button maps to a #tab-<name> section)
document.querySelectorAll(".tabs button").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tabs button").forEach((b) => {
      b.classList.toggle("active", b === btn);
      const s = $("#tab-" + b.dataset.tab);
      if (s) s.hidden = b.dataset.tab !== btn.dataset.tab;
    });
    if (btn.dataset.tab === "map") initMap(); // Leaflet needs a visible container
  });
});

async function setFxRate(rate) {
  const r = await api("/api/settings/fx-rate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ rate }) });
  if (r && r.error) throw new Error(r.error);
  await loadInfo();
  await loadSettle();
}

async function loadInfo() {
  const { config, members, fx_rate_overridden, fx_rate_config } = await api("/api/config");
  CFG = config; MEMBERS = members;
  document.title = config.trip.title;
  // Per-trip design (config.design): theme color, hero image, expense example.
  const dz = config.design || {};
  if (dz.accent) {
    document.documentElement.style.setProperty("--accent", dz.accent);
    const tc = document.querySelector('meta[name="theme-color"]');
    if (tc) tc.setAttribute("content", dz.accent);
  }
  if (dz.hero_image_url) $("#hero").src = dz.hero_image_url;
  if (dz.expense_example) {
    const ti = document.querySelector('#expense-form input[name="title"]');
    if (ti) ti.placeholder = "例: " + dz.expense_example;
  }
  $("#trip-title").textContent = config.trip.title;
  $("#trip-subtitle").textContent = config.trip.subtitle;
  $("#trip-meta").textContent = `${config.trip.destination} ／ ${config.trip.dates.start} 〜 ${config.trip.dates.end}（${config.trip.dates.label || ""}）`;
  $("#itinerary").innerHTML = (config.itinerary || []).map((d) => `
    <div class="card"><h3>Day ${esc(d.day)}：${esc(d.title)}（${esc(d.date)}）</h3></div>`).join("") +
    `<p class="note">時刻入りの詳しい行程は「しおり」タブにあります。</p>`;
  // Countdown to departure (browser-local calendar days)
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const start = new Date(`${config.trip.dates.start}T00:00:00`);
  const end = new Date(`${config.trip.dates.end}T00:00:00`);
  let cd;
  if (today < start) {
    const days = Math.round((start - today) / 86400000);
    cd = `出発まで あと <strong>${days} 日</strong>`;
  } else if (today <= end) {
    cd = `旅行中！ <strong>${Math.round((today - start) / 86400000) + 1} 日目</strong>`;
  } else {
    cd = "旅行は終了しました。おつかれさまでした！";
  }
  $("#countdown").innerHTML = `<div class="card countdown-card">${cd}<br><small class="note">${esc(config.trip.dates.start)} 〜 ${esc(config.trip.dates.end)}（${esc(config.trip.dates.label || "")}）・ ${esc(config.trip.destination)}</small></div>`;
  // FX card: current rate (config value, or the site-side override) +
  // best-effort live rate from a public no-key API + an inline rate editor.
  // Domestic trips (local currency == home currency) have no FX to show:
  // hide the whole section, heading included.
  const cur = config.currency;
  const sameCurrency = cur.local.code === cur.home.code;
  if (sameCurrency) {
    const fxEl = $("#fx");
    fxEl.hidden = true;
    if (fxEl.previousElementSibling) fxEl.previousElementSibling.hidden = true;
  } else {
  $("#fx").innerHTML = `<p>設定レート： 1 ${esc(cur.local.code)} = ${cur.fx_rate_to_home} ${esc(cur.home.code)}</p>
    <p>${esc(cur.local.symbol)}10,000 ≒ ${esc(cur.home.symbol)}${Math.round(10000 * cur.fx_rate_to_home).toLocaleString("ja-JP")} ／ ${esc(cur.home.symbol)}10,000 ≒ ${esc(cur.local.symbol)}${Math.round(10000 / cur.fx_rate_to_home).toLocaleString("ja-JP")}</p>
    <p class="note" id="fx-live">実勢レートを取得中…</p>
    <div class="fx-edit">
      <label>レートを変更 <input id="fx-rate-input" type="number" step="any" min="0" placeholder="${esc(String(cur.fx_rate_to_home))}"></label>
      <button id="fx-rate-save" type="button">変更する</button>
      <span class="note" id="fx-rate-msg"></span>
      ${fx_rate_overridden ? `<p class="note">このレートはサイトで変更されたものです（設定ファイルの値: ${esc(String(fx_rate_config))}）。 <button id="fx-rate-reset" type="button">設定ファイルの値に戻す</button></p>` : ""}
    </div>`;
  $("#fx-rate-save").addEventListener("click", async () => {
    const v = parseFloat($("#fx-rate-input").value);
    const msg = $("#fx-rate-msg");
    if (!Number.isFinite(v) || v <= 0) { msg.textContent = "正の数値を入れてください"; return; }
    msg.textContent = "変更中…";
    try { await setFxRate(v); } catch { msg.textContent = "変更に失敗しました"; }
  });
  const resetBtn = $("#fx-rate-reset");
  if (resetBtn) resetBtn.addEventListener("click", async () => {
    try { await setFxRate(null); } catch { /* leave the card as-is on failure */ }
  });
  fetch(`https://open.er-api.com/v6/latest/${cur.local.code}`)
    .then((r) => r.json())
    .then((d) => {
      const el = $("#fx-live");
      if (!el) return;
      const live = d && d.rates && d.rates[cur.home.code];
      if (live) el.innerHTML = `参考（実勢レート）: 1 ${esc(cur.local.code)} ≒ ${esc(String(live))} ${esc(cur.home.code)}（<a href="https://www.exchangerate-api.com" target="_blank" rel="noopener noreferrer">Rates By Exchange Rate API</a>、${esc((d.time_last_update_utc || "").slice(0, 16))} 更新）`;
      else el.hidden = true;
    })
    .catch(() => { const el = $("#fx-live"); if (el) el.hidden = true; });
  }
  if (config.lodging) $("#lodging").innerHTML = `<h3>${esc(config.lodging.name)}</h3><p>${esc(config.lodging.area)}</p><p class="note">${esc(config.lodging.note)}</p>`;
  $("#spots").innerHTML = (config.spots || []).map((s) => `<div class="card"><h3>${esc(s.name)}</h3><p>${esc(s.note)}</p></div>`).join("");
  $("#members").innerHTML = members.map((m) => `<li>${esc(m.name)}（${esc(m.id)}）</li>`).join("");
  renderExpenseChips(members);
  const dateInput = document.querySelector('#expense-form input[name="spent_on"]');
  if (dateInput && !dateInput.value) dateInput.value = new Date().toISOString().slice(0, 10);
  // Expense amount is entered in major units (e.g. 12.34 USD) and stored in
  // minor units; adapt the input step and currency label to the config.
  const amt = document.querySelector('#expense-form input[name="amount"]');
  if (amt && config.currency && config.currency.local) {
    const d = config.currency.local.decimals || 0;
    amt.step = d ? String(1 / 10 ** d) : "1";
    amt.min = d ? String(1 / 10 ** d) : "1";
    const lbl = amt.closest("label");
    if (lbl && lbl.firstChild) lbl.firstChild.textContent = `金額（${config.currency.local.symbol}） `;
  }
}

async function loadSettle() {
  const s = await api("/api/settle");
  const sym = s.symbol;
  const dec = (CFG && CFG.currency && CFG.currency.local.decimals) || 0;
  const home = s.home_currency || (CFG && CFG.currency && CFG.currency.home) || { code: "JPY", decimals: 0, symbol: "¥" };
  const toHome = (minorLocal) => Math.round((minorLocal / 10 ** dec) * s.fx_rate_to_home * 10 ** (home.decimals || 0));
  const sameCurrency = s.currency === home.code;
  const noteMain = s.rounding === 1 && dec === 0
    ? `精算は ${s.currency} 建て。割り切れない端数は先頭のメンバーから ${fmtNum(1, dec)} ${s.currency} ずつ配分して、合計を一致させます。`
    : `精算は ${s.currency} 建て。送金金額は ${fmtNum(s.rounding, dec)} ${s.currency} 単位に四捨五入し、端数（${fmtNum(s.rounding, dec)} ${s.currency} 未満）は切り捨て扱いです。`;
  $("#settle-note").textContent = sameCurrency
    ? noteMain
    : noteMain + `参考レート: 1 ${s.currency} ≒ ${home.symbol}${s.fx_rate_to_home}`;
  $("#transfers").innerHTML = s.transfers.length ? s.transfers.map((t) => `
    <div class="card transfer">
      <div><strong>${esc(t.from_name)}</strong> → <strong>${esc(t.to_name)}</strong><br>
      <span class="badge ${t.paid ? "paid" : "unpaid"}">${t.paid ? "支払い済み" + (t.paid_at ? "（" + new Date(t.paid_at).toLocaleString("ja-JP") + "）" : "") : "未払い"}</span></div>
      <div class="amt">${fmt(t.amount, sym, dec)}${sameCurrency ? "" : `<small>≒ ${fmt(toHome(t.amount), home.symbol, home.decimals || 0)}</small>`}</div>
      <button class="toggle" data-key="${esc(t.key)}" data-paid="${t.paid}">${t.paid ? "未払いに戻す" : "支払い済みにする"}</button>
    </div>`).join("") : `<div class="card">精算が必要な送金はありません。</div>`;
  document.querySelectorAll("button.toggle").forEach((b) => b.addEventListener("click", async () => {
    await api("/api/settle/toggle", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: b.dataset.key, paid: b.dataset.paid !== "true" }) });
    loadSettle();
  }));
  $("#balances").innerHTML = `<div class="card"><table><tr><th>メンバー</th><th class="num">残高（+は受取）</th></tr>` +
    Object.values(s.balances).map((b) => `<tr><td>${esc(b.name)}</td><td class="num">${fmt(b.balance, sym, dec)}</td></tr>`).join("") + `</table></div>`;
  const { expenses } = await api("/api/expenses");
  $("#expenses").innerHTML = `<div class="card"><table><tr><th>内容</th><th>支払者</th><th class="num">金額</th><th></th></tr>` +
    expenses.map((e) => `<tr><td>${esc(e.title)}<br><small class="note">${e.spent_on ? esc(e.spent_on.replaceAll("-", "/")) + " ／ " : ""}${esc(e.category)} ／ 割り勘: ${e.split_member_ids.map((id) => esc(nameOf(id))).join("、")}</small></td><td>${esc(nameOf(e.payer_id))}</td><td class="num">${fmt(e.amount, sym, dec)}</td><td><button type="button" class="del" data-del="${esc(e.id)}">削除</button></td></tr>`).join("") + `</table></div>`;
  document.querySelectorAll("[data-del]").forEach((b) => b.addEventListener("click", async () => {
    if (!confirm("この支出を削除しますか？")) return;
    await api("/api/expenses/" + encodeURIComponent(b.dataset.del), { method: "DELETE" });
    loadSettle();
  }));
}

$("#expense-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const f = new FormData(ev.target);
  const err = $("#expense-error");
  const fail = (msg) => { err.textContent = msg; err.hidden = false; };
  const title = (f.get("title") || "").trim();
  const amountMajor = Number(f.get("amount"));
  if (!title) return fail("内容を入力してください。");
  if (!PAYER) return fail("払った人を選んでください。");
  if (!amountMajor || amountMajor <= 0) return fail("金額を入力してください。");
  if (SPLIT.size === 0) return fail("割り勘する人を1人以上選んでください。");
  err.hidden = true;
  const dec = (CFG && CFG.currency && CFG.currency.local.decimals) || 0;
  try {
    await api("/api/expenses", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title, category: (f.get("category") || "").trim() || "その他", payer_id: PAYER,
        amount: Math.round(amountMajor * 10 ** dec),
        spent_on: f.get("spent_on") || undefined,
        split_member_ids: MEMBERS.filter((m) => SPLIT.has(m.id)).map((m) => m.id),
      }),
    });
  } catch { return fail("保存できませんでした。通信状態を確認してください。"); }
  ev.target.querySelector('input[name="title"]').value = "";
  ev.target.querySelector('input[name="amount"]').value = "";
  loadSettle();
});

async function loadItinerary() {
  let data;
  try { data = await api("/api/itinerary"); } catch { return; } // feature disabled in config
  const { itinerary, spots, votes } = data;
  $("#shiori-days").innerHTML = itinerary.map((d) => `
    <div class="card"><h3>Day ${esc(d.day)}：${esc(d.title)}（${esc(d.date)}）</h3>
    <ul class="timeline">${d.items.map((i) => `<li><span class="time">${esc(i.time)}</span>${esc(i.text)}</li>`).join("")}</ul></div>`).join("");
  // Anonymous shared counters; "I voted" is remembered per device only.
  let voted = [];
  try { voted = JSON.parse(localStorage.getItem("trip-portal-voted-spots") || "[]"); } catch { voted = []; }
  $("#shiori-spots").innerHTML = spots.map((s) => `
    <div class="card spot-card">
      <div><h3>${esc(s.name)}</h3><p>${esc(s.note)}</p></div>
      <button type="button" class="vote-btn${voted.includes(s.name) ? " on" : ""}" data-vote="${esc(s.name)}">行きたい <span>${votes[s.name] ?? 0}</span></button>
    </div>`).join("");
  document.querySelectorAll("[data-vote]").forEach((b) => b.addEventListener("click", async () => {
    const spot = b.dataset.vote;
    const has = voted.includes(spot);
    await api("/api/spots/vote", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ spot, delta: has ? -1 : 1 }),
    });
    voted = has ? voted.filter((x) => x !== spot) : [...voted, spot];
    localStorage.setItem("trip-portal-voted-spots", JSON.stringify(voted));
    loadItinerary();
  }));
}

let MAP = null;
function loadMapList() {
  if (!CFG) return;
  const gq = (name, lat, lng) => (lat != null && lng != null)
    ? `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`
    : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${name} ${CFG.trip.destination || ""}`)}`;
  const rows = [];
  if (CFG.lodging) rows.push({ ...CFG.lodging, kind: "lodging" });
  for (const s of CFG.spots || []) rows.push({ ...s, kind: "spot" });
  $("#map-spots").innerHTML = rows.map((r) => `
    <div class="card spot-card">
      <div><h3>${r.kind === "lodging" ? "🏠 " : ""}${esc(r.name)}</h3><p>${esc(r.note || r.area || "")}</p></div>
      <a class="vote-btn" href="${gq(r.name, r.lat, r.lng)}" target="_blank" rel="noopener noreferrer">地図で開く</a>
    </div>`).join("");
}

function initMap() {
  if (!CFG) return;
  if (MAP) { setTimeout(() => MAP.invalidateSize(), 50); return; }
  const pins = [];
  if (CFG.lodging && CFG.lodging.lat != null) pins.push({ name: CFG.lodging.name, lat: CFG.lodging.lat, lng: CFG.lodging.lng, lodging: true });
  for (const s of CFG.spots || []) if (s.lat != null && s.lng != null) pins.push({ name: s.name, lat: s.lat, lng: s.lng, lodging: false });
  if (!window.L || !pins.length) {
    $("#map-fallback").hidden = false;
    $("#map").hidden = true;
    const lb = $("#locate-btn"); if (lb) lb.hidden = true;
    return;
  }
  MAP = L.map("map");
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors', maxZoom: 19 }).addTo(MAP);
  const bounds = [];
  for (const p of pins) {
    L.marker([p.lat, p.lng]).addTo(MAP).bindPopup(p.lodging ? `🏠 ${esc(p.name)}（宿泊）` : esc(p.name));
    bounds.push([p.lat, p.lng]);
  }
  MAP.fitBounds(bounds, { padding: [30, 30] });
  const btn = $("#locate-btn");
  if (btn) btn.onclick = () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition((pos) => {
      const ll = [pos.coords.latitude, pos.coords.longitude];
      L.marker(ll).addTo(MAP).bindPopup("現在地").openPopup();
      MAP.setView(ll, 15);
    });
  };
}

async function loadPacking() {
  let data;
  try { data = await api("/api/packing"); } catch { return; } // feature disabled in config
  const { packing, missions, states } = data;
  let total = 0, done = 0;
  const row = (key, label, st) => `
    <button type="button" class="check-row${st?.checked ? " on" : ""}" data-check="${esc(key)}">
      <span class="box">${st?.checked ? "✓" : ""}</span>
      <span class="check-label">${label}</span>
      ${st?.checked && st.checked_at ? `<small class="note">${new Date(st.checked_at).toLocaleString("ja-JP")}</small>` : ""}
    </button>`;
  $("#packing-list").innerHTML = packing.map((cat) => `
    <div class="card"><h3>${esc(cat.category)}</h3>
    ${cat.items.map((item) => {
      const st = states[`pack:${cat.category}:${item}`];
      total += 1; if (st?.checked) done += 1;
      return row(`pack:${cat.category}:${item}`, esc(item), st);
    }).join("")}</div>`).join("");
  const pct = total ? Math.round((done / total) * 100) : 0;
  $("#packing-progress").innerHTML = `<div class="card"><div class="progress-head"><strong>${done} / ${total} 完了</strong><span>${pct}%</span></div><div class="progress-bar"><div style="width:${pct}%"></div></div></div>`;
  $("#mission-list").innerHTML = missions.length ? missions.map((m) =>
    row(`mission:${m.title}`, `${esc(m.title)}${m.note ? `<br><small class="note">${esc(m.note)}</small>` : ""}`, states[`mission:${m.title}`]),
  ).join("") : `<p class="note">ミッションは設定されていません。</p>`;
  document.querySelectorAll("[data-check]").forEach((b) => b.addEventListener("click", async () => {
    await api("/api/packing/check", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ key: b.dataset.check, checked: !b.classList.contains("on") }),
    });
    loadPacking();
  }));
}

// Chat: demo stub by default; real AI when the visitor connects their own
// API key (BYOK). The key lives ONLY in this device's localStorage and the
// browser calls the provider directly — the portal server never sees it.
const BYOK_STORE = "trip-portal-byok";
const byokSettings = () => { try { return JSON.parse(localStorage.getItem(BYOK_STORE) || "{}"); } catch { return {}; } };
let CHAT_HISTORY = [];

function addMsg(cls, text) {
  $("#chat-log").insertAdjacentHTML("beforeend", `<div class="msg ${cls}"></div>`);
  $("#chat-log").lastChild.textContent = text;
  $("#chat-log").scrollTop = $("#chat-log").scrollHeight;
}
function tripContext() {
  if (!CFG) return "";
  const c = CFG;
  return [
    `旅行: ${c.trip.title}（${c.trip.destination}、${c.trip.dates.start}〜${c.trip.dates.end}）`,
    c.lodging ? `宿泊: ${c.lodging.name}（${c.lodging.area}）${c.lodging.note}` : "",
    ...(c.itinerary || []).map((d) => `Day${d.day} ${d.title}: ` + d.items.map((i) => `${i.time} ${i.text}`).join(" / ")),
    "スポット: " + (c.spots || []).map((s) => `${s.name}（${s.note}）`).join("、"),
    "メンバー: " + MEMBERS.map((m) => m.name).join("、"),
    `為替: 1 ${c.currency.local.code} = ${c.currency.fx_rate_to_home} ${c.currency.home.code}`,
  ].filter(Boolean).join("\n");
}
async function askByok(text) {
  const s = byokSettings();
  const base = (s.endpoint || "https://api.openai.com/v1").replace(/\/+$/, "");
  const res = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${s.key}` },
    body: JSON.stringify({
      model: s.model || "gpt-4o-mini",
      messages: [
        { role: "system", content: `あなたは旅行ポータルのアシスタントです。次の旅行データを踏まえて、簡潔に日本語で答えてください。\n${tripContext()}` },
        ...CHAT_HISTORY.slice(-10),
        { role: "user", content: text },
      ],
    }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const d = await res.json();
  return d.choices?.[0]?.message?.content ?? "（応答が空でした）";
}
function refreshChatMode() {
  const s = byokSettings();
  const el = $("#chat-mode-label");
  if (el) el.textContent = (s.enabled && s.key)
    ? `AIチャット接続中（BYOK: ${s.model || "gpt-4o-mini"}）`
    : "デモ用ダミー応答（設定から自分の API キーを接続できます）";
}
function initByokForm() {
  const s = byokSettings();
  if ($("#byok-endpoint")) $("#byok-endpoint").value = s.endpoint || "";
  if ($("#byok-model")) $("#byok-model").value = s.model || "";
  if ($("#byok-key")) $("#byok-key").value = s.key || "";
  if ($("#byok-enabled")) $("#byok-enabled").checked = !!s.enabled;
  refreshChatMode();
}
const byokSaveBtn = $("#byok-save");
if (byokSaveBtn) byokSaveBtn.addEventListener("click", () => {
  localStorage.setItem(BYOK_STORE, JSON.stringify({
    endpoint: $("#byok-endpoint").value.trim(),
    model: $("#byok-model").value.trim(),
    key: $("#byok-key").value.trim(),
    enabled: $("#byok-enabled").checked,
  }));
  $("#byok-status").textContent = "保存しました";
  refreshChatMode();
});
const byokClearBtn = $("#byok-clear");
if (byokClearBtn) byokClearBtn.addEventListener("click", () => {
  localStorage.removeItem(BYOK_STORE);
  initByokForm();
  $("#byok-status").textContent = "削除しました";
});

$("#chat-open").addEventListener("click", () => { $("#chat-panel").hidden = false; });
$("#chat-close").addEventListener("click", () => { $("#chat-panel").hidden = true; });
$("#chat-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const input = ev.target.message;
  const text = input.value.trim();
  if (!text) return;
  addMsg("user", text);
  input.value = "";
  const s = byokSettings();
  if (s.enabled && s.key) {
    try {
      const reply = await askByok(text);
      CHAT_HISTORY.push({ role: "user", content: text }, { role: "assistant", content: reply });
      addMsg("bot", reply);
    } catch (e) {
      addMsg("bot", `AIへの接続に失敗しました（${e.message}）。接続先・モデル・キーを設定で確認してください。`);
    }
  } else {
    const r = await api("/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ message: text }) });
    addMsg("bot", r.reply);
  }
});

loadInfo().then(() => {
  initByokForm();
  if (CFG && CFG.features && CFG.features.llm_chat === false) $("#chat-open").hidden = true;
  for (const [tab, fn] of [["packing", loadPacking], ["itinerary", loadItinerary], ["map", loadMapList]]) {
    if (CFG && CFG.features && CFG.features[tab] === false) {
      const btn = document.querySelector(`[data-tab="${tab}"]`);
      if (btn) btn.hidden = true;
    } else {
      fn();
    }
  }
  loadSettle();
});

// PWA: register the service worker (app-shell caching; API stays live).
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").catch(() => { /* non-fatal */ });
}
