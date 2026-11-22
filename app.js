const LS = {
  sorts: "amazonRefundTracker.sorts.v1",
  mode: "amazonRefundTracker.sortMode.v1",
  view: "amazonRefundTracker.view.v1",
  tab: "amazonRefundTracker.tab.v1",
};

const STATUS_META = {
  Posted: { pill: "posted", color: "#12875A" },
  "Gift card balance": { pill: "gift", color: "#6b21a8" },
  Pending: { pill: "pending", color: "#b45309" },
  Missing: { pill: "missing", color: "#b91c1c" },
  Unverified: { pill: "unverified", color: "#c05621" },
};

const TABS = [
  { id: "all", label: "All refunds", source: "refunds" },
  { id: "Posted", label: "Posted", source: "refunds", status: "Posted" },
  { id: "Gift card balance", label: "Gift card", source: "refunds", status: "Gift card balance" },
  { id: "Pending", label: "Pending", source: "refunds", status: "Pending" },
  { id: "Missing", label: "Missing", source: "refunds", status: "Missing" },
  { id: "Unverified", label: "Unverified", source: "refunds", status: "Unverified" },
  { id: "flags", label: "Returns to chase", source: "flags" },
  { id: "credits", label: "Unmatched card credits", source: "credits" },
];

const REFUND_COLS = [
  ["status", "Status", "text"],
  ["refund_date", "Refund date", "date"],
  ["amount", "Amount", "num"],
  ["item", "Item", "text"],
  ["order_id", "Order #", "text"],
  ["destination", "Stated method", "text"],
  ["posted_date", "Posted date", "date"],
  ["posted_card", "Posted to", "text"],
  ["pending_until", "Pending until", "date"],
  ["reason", "Notes", "text"],
];
const FLAG_COLS = [
  ["kind", "Type", "text"],
  ["date", "Date", "date"],
  ["item", "Item", "text"],
  ["order_id", "Order #", "text"],
  ["days_since", "Days open", "num"],
  ["status", "Status", "text"],
];
const CREDIT_COLS = [
  ["date", "Date", "date"],
  ["amount", "Amount", "num"],
  ["name", "Transaction", "text"],
  ["card_name", "Card", "text"],
  ["card_last4", "Last 4", "text"],
  ["kind", "Kind", "text"],
];

let DATA = null;
let sorts = [];
let sortMode = "multi";
let view = "table";
let tab = "all";

function loadJSON(key, fallback) {
  try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; }
  catch { return fallback; }
}
function saveJSON(key, val) { localStorage.setItem(key, JSON.stringify(val)); }
function esc(s) {
  return String(s == null ? "" : s)
    .replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
}
function money(n) {
  if (n == null || n === "") return "—";
  return "$" + Number(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

async function unlock() {
  const pw = document.getElementById("pw").value;
  const err = document.getElementById("err");
  err.textContent = "";
  try {
    const e = await (await fetch("data.enc.json", { cache: "no-store" })).json();
    const km = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveKey"]);
    const key = await crypto.subtle.deriveKey(
      { name: "PBKDF2", salt: b64(e.salt), iterations: e.iter, hash: "SHA-256" },
      km, { name: "AES-GCM", length: 256 }, false, ["decrypt"]
    );
    const D = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64(e.iv) }, key, b64(e.ct))));
    start(D);
  } catch (x) {
    err.textContent = "Incorrect code";
  }
}

function start(D) {
  DATA = D;
  document.getElementById("gate").style.display = "none";
  const app = document.getElementById("app");
  app.classList.add("on");
  sorts = loadJSON(LS.sorts, [{ key: "refund_date", dir: "desc" }]);
  sortMode = loadJSON(LS.mode, "multi");
  view = loadJSON(LS.view, "table");
  tab = loadJSON(LS.tab, "all");
  bind();
  render();
}

function bind() {
  document.getElementById("q").addEventListener("input", render);
  document.getElementById("method").addEventListener("change", render);
  document.getElementById("viewCards").onclick = () => { view = "cards"; saveJSON(LS.view, view); render(); };
  document.getElementById("viewTable").onclick = () => { view = "table"; saveJSON(LS.view, view); render(); };
  document.getElementById("modeMulti").onclick = () => setSortMode("multi");
  document.getElementById("modeSingle").onclick = () => setSortMode("single");
  document.getElementById("clearSorts").onclick = clearSorts;
  document.getElementById("pw").addEventListener("keydown", ev => { if (ev.key === "Enter") unlock(); });
}

function currentTab() { return TABS.find(t => t.id === tab) || TABS[0]; }
function currentCols() {
  const t = currentTab();
  if (t.source === "flags") return FLAG_COLS;
  if (t.source === "credits") return CREDIT_COLS;
  return REFUND_COLS;
}

function rowReason(r) {
  return r.missing_reason || r.unverified_reason || (r.notes && r.notes.join(" ")) || "";
}
function sortValue(row, key) {
  if (key === "reason") return rowReason(row);
  if (key === "amount" || key === "days_since") {
    const n = row[key];
    return n == null || n === "" ? null : Number(n);
  }
  return row[key] == null ? "" : row[key];
}
function defaultDir(key) {
  return (key === "amount" || key === "refund_date" || key === "date" || key === "posted_date" || key === "days_since") ? "desc" : "asc";
}
function cmp(a, b, key, dir) {
  let va = sortValue(a, key), vb = sortValue(b, key);
  const aNull = va == null || va === "";
  const bNull = vb == null || vb === "";
  if (aNull && bNull) return 0;
  if (aNull) return 1;
  if (bNull) return -1;
  let c;
  if (typeof va === "number" && typeof vb === "number") c = va - vb;
  else c = String(va).localeCompare(String(vb), undefined, { numeric: true, sensitivity: "base" });
  return dir === "desc" ? -c : c;
}
function sortList(list) {
  const keys = sorts.length ? sorts : [{ key: currentCols()[0][0], dir: "desc" }];
  return list.slice().sort((a, b) => {
    for (const s of keys) {
      const c = cmp(a, b, s.key, s.dir);
      if (c) return c;
    }
    return 0;
  });
}
function onHeaderClick(key) {
  if (sortMode === "single") {
    if (sorts.length === 1 && sorts[0].key === key) {
      sorts[0].dir = sorts[0].dir === "asc" ? "desc" : "asc";
    } else {
      sorts = [{ key, dir: defaultDir(key) }];
    }
  } else {
    const i = sorts.findIndex(s => s.key === key);
    if (i >= 0) sorts[i].dir = sorts[i].dir === "asc" ? "desc" : "asc";
    else sorts.push({ key, dir: defaultDir(key) });
  }
  saveJSON(LS.sorts, sorts);
  render();
}
function clearSorts() { sorts = []; saveJSON(LS.sorts, sorts); render(); }
function setSortMode(mode) {
  sortMode = mode;
  saveJSON(LS.mode, mode);
  if (mode === "single" && sorts.length > 1) {
    sorts = [sorts[0]];
    saveJSON(LS.sorts, sorts);
  }
  render();
}
function headerIndicator(key) {
  const i = sorts.findIndex(s => s.key === key);
  if (i < 0) return "";
  const arrow = sorts[i].dir === "asc" ? "▲" : "▼";
  return `<span class="ind">${i + 1}${arrow}</span>`;
}

function sourceRows() {
  const t = currentTab();
  if (t.source === "flags") return DATA.unrefunded_returns || [];
  if (t.source === "credits") return DATA.unmatched_credits || [];
  let rows = DATA.refunds || [];
  if (t.status) rows = rows.filter(r => r.status === t.status);
  return rows;
}
function filtered() {
  const q = (document.getElementById("q").value || "").trim().toLowerCase();
  const method = document.getElementById("method").value;
  const t = currentTab();
  return sourceRows().filter(r => {
    if (t.source === "refunds" && method && r.method !== method) return false;
    if (!q) return true;
    const blob = [
      r.item, r.order_id, r.status, r.destination, r.posted_card, r.posted_name,
      r.card_name, r.card_last4, r.name, r.kind, r.reason, rowReason(r), r.last4_stated
    ].map(x => x == null ? "" : String(x)).join(" ").toLowerCase();
    return blob.includes(q);
  });
}

function renderSummary() {
  const c = DATA.summary.counts;
  const boxes = [
    ["Total refunded", c.refunds, c.total_amount, ""],
    ["Posted to card", c.posted, c.posted_amount, "posted"],
    ["Gift card / Amazon balance", c.gift_card, c.gift_card_amount, "gift"],
    ["Pending", c.pending, c.pending_amount, "pending"],
    ["Missing", c.missing, c.missing_amount, "missing"],
    ["Unverified (card not in Finance)", c.unverified, c.unverified_amount, "unverified"],
  ];
  document.getElementById("summary").innerHTML = boxes.map(([l,n,a,cls]) =>
    `<div class="sum ${cls}"><div class="l">${esc(l)}</div><div class="v">${money(a)}</div><div class="s">${n} refund${n===1?"":"s"}</div></div>`
  ).join("");
  document.getElementById("asof").textContent = "As of " + DATA.summary.as_of;
  document.getElementById("hdr-counts").innerHTML =
    `<span>${c.refunds} issued in 2026</span><span>${money(c.missing_amount)} missing</span>`;
  document.getElementById("coverage").textContent = DATA.summary.finance_coverage.note;
}

function renderTabs() {
  const c = DATA.summary.counts;
  const counts = {
    all: c.refunds,
    Posted: c.posted,
    "Gift card balance": c.gift_card,
    Pending: c.pending,
    Missing: c.missing,
    Unverified: c.unverified,
    flags: c.unrefunded_returns,
    credits: c.unmatched_card_credits,
  };
  document.getElementById("tabs").innerHTML = TABS.map(t =>
    `<button type="button" class="tab${tab===t.id?" active":""}" data-tab="${esc(t.id)}">${esc(t.label)} <span class="n">${counts[t.id]||0}</span></button>`
  ).join("");
  document.querySelectorAll("#tabs .tab").forEach(btn => {
    btn.onclick = () => { tab = btn.getAttribute("data-tab"); saveJSON(LS.tab, tab); render(); };
  });
}

function cell(row, key) {
  if (key === "amount") return `<span class="p">${money(row.amount)}</span>`;
  if (key === "status") {
    const m = STATUS_META[row.status] || {};
    return `<span class="pill ${m.pill||""}">${esc(row.status||"")}</span>`;
  }
  if (key === "reason") return esc(rowReason(row));
  if (key === "destination") {
    const last = row.last4_stated ? ` ending ${row.last4_stated}` : "";
    return esc((row.destination || row.method || "") + (row.last4_stated && !(row.destination||"").includes(row.last4_stated) ? last : ""));
  }
  if (key === "kind") return esc((row.kind || "").replace(/_/g, " "));
  return esc(row[key] == null || row[key] === "" ? "—" : row[key]);
}

function cardHTML(row) {
  const t = currentTab();
  if (t.source === "flags") {
    return `<div class="card g-Missing">
      <div class="pills"><span class="pill miss">${esc((row.kind||"").replace(/_/g," "))}</span></div>
      <h3>${esc(row.item||"Return")}</h3>
      <div class="meta">${esc(row.date)} · ${row.days_since} days open${row.order_id?" · "+esc(row.order_id):""}</div>
      <div class="note-warn">${esc(row.status)}</div>
    </div>`;
  }
  if (t.source === "credits") {
    return `<div class="card">
      <div class="price">${money(row.amount)}</div>
      <h3>${esc(row.name)}</h3>
      <div class="meta">${esc(row.date)} · ${esc(row.card_name)} ending ${esc(row.card_last4)}</div>
      <div class="note">No matching 2026 refund email for this Amazon credit.</div>
    </div>`;
  }
  const st = row.status || "";
  const cls = st.startsWith("Gift") ? "Gift" : st;
  const m = STATUS_META[st] || {};
  const bits = [];
  if (row.order_id) bits.push(row.order_id);
  if (row.destination) bits.push(row.destination);
  if (row.posted_card) bits.push("Posted " + row.posted_date + " · " + row.posted_card);
  if (row.pending_until) bits.push("Wait until " + row.pending_until);
  const reason = rowReason(row);
  return `<div class="card g-${esc(cls)}">
    <div class="pills"><span class="pill ${m.pill||""}">${esc(st)}</span></div>
    <div class="price">${money(row.amount)}</div>
    <h3>${esc(row.item || "Amazon refund")}</h3>
    <div class="meta">${esc(row.refund_date || "")}${bits.length ? " · " + bits.map(esc).join(" · ") : ""}</div>
    ${reason ? `<div class="note-warn">${esc(reason)}</div>` : ""}
  </div>`;
}

function renderList() {
  const rows = sortList(filtered());
  document.getElementById("shown").textContent = `${rows.length} shown`;
  const sortBits = sorts.map((s,i) => `${i+1}. ${s.key} ${s.dir}`).join(" · ");
  document.getElementById("sortState").textContent = sorts.length
    ? (sortMode === "multi" ? "Multi-sort (each click stacks): " : "Single-column sort: ") + sortBits
    : "No sorts applied — click a column header to sort. Multi-sort keeps prior columns until you switch to single sort or clear.";
  document.getElementById("viewCards").classList.toggle("active", view === "cards");
  document.getElementById("viewTable").classList.toggle("active", view === "table");
  document.getElementById("modeMulti").classList.toggle("active", sortMode === "multi");
  document.getElementById("modeSingle").classList.toggle("active", sortMode === "single");
  document.getElementById("method").style.display = currentTab().source === "refunds" ? "" : "none";

  const list = document.getElementById("list");
  if (!rows.length) {
    list.innerHTML = `<div class="empty">No rows match these filters.</div>`;
    return;
  }
  if (view === "cards") {
    list.innerHTML = `<div class="cards">${rows.map(cardHTML).join("")}</div>`;
    return;
  }
  const cols = currentCols();
  const thead = cols.map(([k, label]) =>
    `<th data-key="${esc(k)}">${esc(label)}${headerIndicator(k)}</th>`
  ).join("");
  const body = rows.map(r =>
    `<tr>${cols.map(([k]) => `<td>${cell(r,k)}</td>`).join("")}</tr>`
  ).join("");
  list.innerHTML = `<div class="table-wrap"><table class="grid"><thead><tr>${thead}</tr></thead><tbody>${body}</tbody></table></div>`;
  list.querySelectorAll("th[data-key]").forEach(th => {
    th.addEventListener("click", () => onHeaderClick(th.getAttribute("data-key")));
  });
}

function render() {
  renderSummary();
  renderTabs();
  renderList();
}

document.getElementById("go").onclick = unlock;
document.getElementById("pw").addEventListener("keydown", ev => { if (ev.key === "Enter") unlock(); });
