"use strict";
/*
  Transaction history and receipts.
  - Lists wallet / points activity from the "transactions" collection plus Paystack payments from "payment_requests".
  - Opens a printable receipt (Print / Save as PDF, Share).
  - recordTransferReceipt() saves a record AFTER a transfer or swap has already succeeded (best effort, never blocks money).
*/
const txView = { items: [], limit: 10, byKey: {}, loading: false };
let currentReceipt = null;

const TX_TYPES = {
  wallet_funding: { label: "Wallet funding", dir: "in", icon: "➕" },
  membership: { label: "Membership payment", dir: "out", icon: "🎓" },
  buy_points: { label: "Points purchase", dir: "out", icon: "🪙" },
  points_shop_purchase: { label: "Points Shop purchase", dir: "out", icon: "🛍️" },
  points_unlock_course: { label: "Course unlocked with points", dir: "out", icon: "🔓" },
  course_completion: { label: "Course completion bonus", dir: "in", icon: "🏆" },
  survey_conversion: { label: "Survey rewards converted", dir: "in", icon: "🎯" },
  withdrawal_request: { label: "Withdrawal request", dir: "out", icon: "🏦" },
  withdrawal_refund: { label: "Withdrawal refund", dir: "in", icon: "↩️" },
  referral_level1: { label: "Referral commission (Level 1)", dir: "in", icon: "🤝" },
  referral_level2: { label: "Referral commission (Level 2)", dir: "in", icon: "🤝" },
  admin_manual_naira: { label: "Bonus / manual credit", dir: "in", icon: "🎁" },
  transfer_naira_sent: { label: "Naira sent", dir: "out", icon: "📤" },
  transfer_naira_received: { label: "Naira received", dir: "in", icon: "📥" },
  transfer_points_sent: { label: "Points sent", dir: "out", icon: "📤" },
  transfer_points_received: { label: "Points received", dir: "in", icon: "📥" },
  swap_points_naira: { label: "Points swapped to naira", dir: "swap", icon: "🔁" }
};

function rcMillis(ts) { return ts && ts.toMillis ? ts.toMillis() : 0; }
function rcDateTime(ms) {
  if (!ms) return "";
  try { return new Date(ms).toLocaleString("en-NG", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Africa/Lagos" }); }
  catch (_) { return new Date(ms).toLocaleString(); }
}
function rcShortDate(ms) {
  if (!ms) return "";
  try { return new Date(ms).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Lagos" }); }
  catch (_) { return new Date(ms).toLocaleDateString(); }
}
function rcMaskEmail(e) { const s = String(e || ""); const at = s.indexOf("@"); return at < 1 ? s : s.slice(0, 2) + "***" + s.slice(at); }
function rcMaskAcct(a) { const s = String(a || ""); return s.length > 4 ? "******" + s.slice(-4) : s; }
function rcPretty(t) { return String(t || "Transaction").replace(/_/g, " ").replace(/^\w/, function (c) { return c.toUpperCase(); }); }
function rcNum(n) { return Number(n || 0).toLocaleString("en-NG"); }
function rcReceiptNo(id) { return "NRH-" + String(id || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 10).toUpperCase(); }

function txMeta(item) {
  const m = TX_TYPES[item.type];
  if (m) return m;
  return { label: rcPretty(item.type), dir: "in", icon: "💳" };
}

function txAmountParts(item) {
  const naira = Number(item.amountNaira || 0), pts = Number(item.points || 0), type = item.type;
  if (type === "buy_points") return { main: "−" + money(naira), sub: "+" + rcNum(pts) + " pts", cls: "text-slate-800" };
  if (type === "swap_points_naira") return { main: "+" + money(naira), sub: "−" + rcNum(pts) + " pts", cls: "text-green-700" };
  if (type === "survey_conversion") return { main: "+" + money(naira), sub: "−" + rcNum(pts) + " survey pts", cls: "text-green-700" };
  const dir = txMeta(item).dir;
  const sign = dir === "in" ? "+" : "−";
  const cls = dir === "in" ? "text-green-700" : "text-slate-800";
  if (naira > 0 && pts > 0) return { main: sign + money(naira), sub: sign + rcNum(pts) + " pts", cls: cls };
  if (naira > 0) return { main: sign + money(naira), sub: "", cls: cls };
  if (pts > 0) return { main: sign + rcNum(pts) + " pts", sub: "", cls: cls };
  return { main: money(0), sub: "", cls: "text-slate-500" };
}

function txStatusOf(item) {
  if (item.source === "pay") {
    const s = String(item.status || "");
    if (s === "verified") return { text: "Successful", tone: "bg-green-100", ok: true };
    if (s === "awaiting_verification") return { text: "Payment received", tone: "bg-amber-100", ok: true };
    if (s === "rejected_reversed") return { text: "Reversed", tone: "bg-red-100", ok: false };
    return { text: "Not completed", tone: "bg-slate-100", ok: false };
  }
  if (item.type === "withdrawal_request") {
    const w = (typeof myWithdrawalsById !== "undefined" && myWithdrawalsById[item.withdrawalId]) || null;
    const s = w ? String(w.status || "pending") : "pending";
    if (s === "approved") return { text: "Paid", tone: "bg-green-100", ok: true };
    if (s === "rejected") return { text: "Rejected, refunded", tone: "bg-red-100", ok: true };
    return { text: "Pending review", tone: "bg-amber-100", ok: true };
  }
  return { text: "Successful", tone: "bg-green-100", ok: true };
}

/* ---------- loading and list ---------- */
async function loadMyTransactions() {
  const box = document.getElementById("myTransactions");
  if (!box || !currentUser) return;
  if (txView.loading) return;
  txView.loading = true;
  const uid = currentUser.uid;
  try {
    const items = [];
    const snap = await db.collection("transactions").where("uid", "==", uid).limit(100).get();
    snap.docs.forEach(function (d) {
      const t = d.data() || {};
      items.push(Object.assign({ key: "t_" + d.id, id: d.id, source: "tx" }, t, { ms: rcMillis(t.createdAt) }));
    });
    try {
      const ps = await db.collection("payment_requests").where("uid", "==", uid).limit(50).get();
      ps.docs.forEach(function (d) {
        const p = d.data() || {};
        items.push(Object.assign({ key: "p_" + d.id, id: d.id, source: "pay" }, p, { ms: rcMillis(p.createdAt) }));
      });
    } catch (_) { /* payment records may not be readable; transactions still show */ }
    if (!currentUser || currentUser.uid !== uid) return;
    items.sort(function (a, b) { return b.ms - a.ms; });
    txView.items = items;
    txView.byKey = {};
    items.forEach(function (i) { txView.byKey[i.key] = i; });
    renderMyTransactions();
  } catch (e) {
    box.innerHTML = '<p>Transactions will appear here.</p>';
  } finally {
    txView.loading = false;
  }
}

function txShowMore() { txView.limit += 10; renderMyTransactions(); }

function renderMyTransactions() {
  const box = document.getElementById("myTransactions");
  if (!box) return;
  const items = txView.items;
  if (!items.length) { box.innerHTML = '<p>No transactions yet.</p>'; return; }
  const shown = items.slice(0, txView.limit);
  let html = shown.map(function (it) {
    const m = txMeta(it), a = txAmountParts(it), st = txStatusOf(it);
    const detail = it.planName || it.title || it.material_title || "";
    // A payment that never completed is shown muted, without a +/- sign and without a receipt.
    const live = st.ok;
    const amount = live ? a.main : money(Number(it.amountNaira || 0));
    const tag = live ? "button" : "div";
    const click = live ? ' type="button" onclick="openReceipt(\'' + safeText(it.key) + '\')"' : "";
    return '<' + tag + click + ' class="w-full text-left border rounded-xl p-3 flex items-center justify-between gap-3 ' + (live ? "bg-white hover:bg-slate-50" : "bg-slate-50 opacity-80") + '">' +
      '<span class="flex items-center gap-3 min-w-0"><span class="text-xl shrink-0">' + m.icon + '</span><span class="min-w-0"><span class="block font-bold truncate">' + safeText(m.label) + (detail ? " · " + safeText(detail) : "") + '</span>' +
      '<span class="block text-xs text-slate-500">' + safeText(rcShortDate(it.ms)) + ' · <span class="pill ' + st.tone + '">' + safeText(st.text) + '</span></span></span></span>' +
      '<span class="text-right shrink-0"><span class="block font-black ' + (live ? a.cls : "text-slate-400") + '">' + safeText(amount) + '</span>' + (live && a.sub ? '<span class="block text-xs text-slate-500">' + safeText(a.sub) + '</span>' : "") + (live ? '<span class="block text-xs text-green-700 underline">Receipt</span>' : "") + '</span></' + tag + '>';
  }).join("");
  if (items.length > shown.length) html += '<button type="button" class="btn btn-light w-full !py-2 text-sm" onclick="txShowMore()">Show more (' + (items.length - shown.length) + ' left)</button>';
  box.innerHTML = '<div class="space-y-2">' + html + '</div>';
}

/* ---------- building a receipt ---------- */
function receiptFromItem(it) {
  const m = txMeta(it), a = txAmountParts(it), st = txStatusOf(it);
  const rows = [];
  const add = function (k, v) { if (v !== "" && v != null) rows.push([k, String(v)]); };
  const detailTitle = it.planName || it.title || it.material_title || "";
  if (it.source === "pay") {
    add("Payment method", "Paystack");
    add("Reference", it.paystack_reference || it.reference || it.id);
    if (it.type === "membership") { add("Plan", it.planName); }
  } else {
    switch (it.type) {
      case "withdrawal_request": {
        const w = (typeof myWithdrawalsById !== "undefined" && myWithdrawalsById[it.withdrawalId]) || null;
        if (w) { add("Bank", w.bank_name); add("Account", rcMaskAcct(w.account_number)); }
        add("Withdrawal ID", rcReceiptNo(it.withdrawalId));
        break;
      }
      case "withdrawal_refund": add("Withdrawal ID", rcReceiptNo(it.withdrawalId)); add("Reason", "Withdrawal request was rejected"); break;
      case "referral_level1": case "referral_level2":
        add("Referred member", rcMaskEmail(it.fromEmail)); add("Their plan", it.planName); break;
      case "admin_manual_naira": add("Reason", it.reason); break;
      case "transfer_naira_sent": case "transfer_points_sent": {
        const isPts = it.type === "transfer_points_sent";
        add("Recipient", [it.counterpartyName, rcMaskEmail(it.counterpartyEmail)].filter(Boolean).join(" · "));
        add("Amount sent", isPts ? rcNum(it.points) + " pts" : money(it.amountNaira));
        const fee = Number(it.fee || 0);
        add("Transfer fee", isPts ? rcNum(fee) + " pts" : money(fee));
        add("Recipient received", isPts ? rcNum(it.net) + " pts" : money(it.net));
        break;
      }
      case "transfer_naira_received": case "transfer_points_received": {
        const isPts = it.type === "transfer_points_received";
        add("Sender", [it.fromName, rcMaskEmail(it.fromEmail)].filter(Boolean).join(" · "));
        add("Amount received", isPts ? rcNum(it.points) + " pts" : money(it.amountNaira));
        break;
      }
      case "swap_points_naira": add("Points swapped", rcNum(it.points) + " pts"); add("Naira received", money(it.amountNaira)); break;
      case "buy_points": add("Points received", rcNum(it.points) + " pts"); add("Paid from wallet", money(it.amountNaira)); break;
      case "points_shop_purchase": add("Item", it.title); break;
      case "points_unlock_course": add("Course", it.material_title); break;
      case "course_completion": add("Course", it.material_title); break;
      case "survey_conversion": add("Survey points converted", Number(it.points || 0).toLocaleString("en-NG")); break;
      default: break;
    }
  }
  return { no: rcReceiptNo(it.id), ms: it.ms, title: m.label + (detailTitle && !rows.some(function (r) { return r[1] === detailTitle; }) ? " · " + detailTitle : ""), main: a.main, sub: a.sub, status: st.text, tone: st.tone, rows: rows };
}

function openReceipt(key) {
  const it = txView.byKey[key];
  if (!it) return;
  showReceipt(receiptFromItem(it));
}

function showReceipt(r) {
  currentReceipt = r;
  const holder = [(userData && userData.full_name) || "", (currentUser && currentUser.email) || ""].filter(Boolean);
  const cfg = window.SITE_CONFIG || {};
  const base = [["Receipt no.", r.no], ["Date", rcDateTime(r.ms)], ["Account", holder.join(" · ")]].concat(r.rows);
  const rowsHtml = base.map(function (row) {
    return '<div class="flex justify-between gap-4 py-2 border-b border-dashed text-sm"><dt class="text-slate-500 shrink-0">' + safeText(row[0]) + '</dt><dd class="font-bold text-right break-words min-w-0">' + safeText(row[1]) + '</dd></div>';
  }).join("");
  const body = document.getElementById("receiptBody");
  if (!body) return;
  body.innerHTML =
    '<div class="text-center"><div class="w-12 h-12 mx-auto rounded-xl bg-green-700 text-white grid place-items-center font-black text-xl">N</div><p class="font-extrabold text-green-900 mt-2">NaijaRemoteHub</p><p class="text-xs text-slate-500">Transaction receipt</p></div>' +
    '<div class="text-center mt-4"><p class="text-sm text-slate-600">' + safeText(r.title) + '</p><p class="text-3xl font-black mt-1">' + safeText(r.main) + '</p>' + (r.sub ? '<p class="text-sm text-slate-500">' + safeText(r.sub) + '</p>' : "") + '<span class="pill ' + r.tone + ' mt-2 inline-block">' + safeText(r.status) + '</span></div>' +
    '<dl class="mt-4">' + rowsHtml + '</dl>' +
    '<p class="text-[11px] text-slate-400 text-center mt-4">Issued by NaijaRemoteHub' + (cfg.supportEmail ? " · " + safeText(cfg.supportEmail) : "") + ' · ' + safeText(location.host) + '<br>This receipt is computer generated and reflects records on your NaijaRemoteHub account.</p>';
  const modal = document.getElementById("receiptModal");
  if (modal) modal.classList.remove("hidden");
}

function closeReceipt() { const m = document.getElementById("receiptModal"); if (m) m.classList.add("hidden"); currentReceipt = null; }
function printReceipt() { if (currentReceipt) window.print(); }

async function shareReceipt() {
  const r = currentReceipt;
  if (!r) return;
  const lines = ["NaijaRemoteHub receipt " + r.no, r.title, "Amount: " + r.main + (r.sub ? " (" + r.sub + ")" : ""), "Status: " + r.status, "Date: " + rcDateTime(r.ms)].concat(r.rows.map(function (x) { return x[0] + ": " + x[1]; }));
  const text = lines.join("\n");
  if (navigator.share) { try { await navigator.share({ title: "Receipt " + r.no, text: text }); return; } catch (e) { if (e && e.name === "AbortError") return; } }
  try { await navigator.clipboard.writeText(text); alert("Receipt details copied."); } catch (_) { prompt("Copy receipt details:", text); }
}

document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeReceipt(); });

/* ---------- saving a record for transfers and swaps (after success; never blocks money) ---------- */
function recordTransferReceipt(info) {
  try {
    if (!currentUser) return;
    const base = { uid: currentUser.uid, email: cleanEmail(currentUser.email), createdAt: serverTimestamp() };
    let doc;
    if (info.kind === "naira") {
      doc = Object.assign(base, { type: "transfer_naira_sent", amountNaira: Number(info.amount), fee: Number(info.fee || 0), net: Number(info.net || 0), counterpartyUid: info.toUid || "", counterpartyEmail: info.to || "", counterpartyName: info.toName || "" });
    } else if (info.kind === "points") {
      doc = Object.assign(base, { type: "transfer_points_sent", amountNaira: 0, points: Number(info.amount), fee: Number(info.fee || 0), net: Number(info.net || 0), counterpartyUid: info.toUid || "", counterpartyEmail: info.to || "", counterpartyName: info.toName || "" });
    } else if (info.kind === "swap") {
      doc = Object.assign(base, { type: "swap_points_naira", amountNaira: Number(info.naira), points: Number(info.points) });
    }
    if (!doc) return;
    db.collection("transactions").add(doc).then(function () { loadMyTransactions(); }).catch(function (e) { console.log("Receipt record not saved", e); });
  } catch (e) { console.log("Receipt record error", e); }
}
