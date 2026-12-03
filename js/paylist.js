"use strict";
/*
  Compact payment lists.
  - Members: Membership -> "Payment history" is collapsed by default, one short line per payment,
    5 shown at a time, tap a verified payment's receipt.
  - Admin: Payments tab has filters (Needs action / All / Verified / Rejected), search, one line per
    payment that opens to show reference and Verify / Reject buttons, and "Show more".
*/
const PAY_STATUS = {
  verified: ["Verified", "bg-green-100 text-green-800"],
  awaiting_verification: ["Awaiting check", "bg-amber-100 text-amber-900"],
  initiated: ["Not completed", "bg-slate-100 text-slate-600"],
  rejected_reversed: ["Rejected", "bg-red-100 text-red-800"]
};
const payView = { mine: [], mineLimit: 5, admin: [], filter: "action", adminLimit: 15 };

function payPill(s) { const x = PAY_STATUS[s] || [String(s || "unknown").replace(/_/g, " "), "bg-slate-100 text-slate-700"]; return '<span class="pill ' + x[1] + '">' + safeText(x[0]) + '</span>'; }
function payMs(p) { return p.createdAt && p.createdAt.toMillis ? p.createdAt.toMillis() : 0; }
function payDate(ms) {
  if (!ms) return "";
  try { return new Date(ms).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "2-digit", timeZone: "Africa/Lagos" }); } catch (_) { return ""; }
}
function payLabel(p) { return p.type === "membership" ? (p.planName ? p.planName + " membership" : "Membership") : p.type === "wallet_funding" ? "Wallet funding" : String(p.type || "Payment").replace(/_/g, " "); }

/* ---------- member ---------- */
async function loadMyPayments() {
  const box = document.getElementById("myPayments");
  if (!box || !currentUser) return;
  try {
    const snap = await db.collection("payment_requests").where("uid", "==", currentUser.uid).limit(50).get();
    payView.mine = (snap.docs || []).map(function (d) { return Object.assign({ id: d.id }, d.data() || {}); }).sort(function (a, b) { return payMs(b) - payMs(a); });
    renderMyPayments();
  } catch (e) { box.innerHTML = '<p class="text-sm text-slate-500">Payments will appear here.</p>'; }
}
function payMore() { payView.mineLimit += 10; renderMyPayments(); }
function renderMyPayments() {
  const box = document.getElementById("myPayments");
  if (!box) return;
  const all = payView.mine;
  const sum = document.getElementById("myPaymentsCount");
  if (sum) {
    const pending = all.filter(function (p) { return p.status === "awaiting_verification"; }).length;
    sum.textContent = all.length ? "(" + all.length + (pending ? " · " + pending + " awaiting check" : "") + ")" : "";
  }
  if (!all.length) { box.innerHTML = '<p class="text-sm text-slate-500">No payments yet.</p>'; return; }
  const shown = all.slice(0, payView.mineLimit);
  box.innerHTML = '<div class="divide-y">' + shown.map(function (p) {
    const canReceipt = p.status === "verified" && typeof openReceipt === "function";
    return '<div class="py-2 flex items-center justify-between gap-2"><div class="min-w-0"><p class="text-sm font-bold truncate">' + safeText(payLabel(p)) + ' · ' + money(p.amountNaira || 0) + '</p><p class="text-xs text-slate-500">' + safeText(payDate(payMs(p))) + '</p></div><div class="flex items-center gap-2 shrink-0">' + payPill(p.status) +
      (canReceipt ? '<button type="button" class="text-xs font-bold text-green-700 underline" onclick="openReceipt(\'p_' + safeText(p.id) + '\')">Receipt</button>' : "") + '</div></div>';
  }).join("") + '</div>' + (all.length > shown.length ? '<button type="button" class="btn btn-light w-full !py-2 text-sm mt-2" onclick="payMore()">Show more (' + (all.length - shown.length) + ')</button>' : "");
}

/* ---------- admin ---------- */
async function loadAdminPayments() {
  const box = document.getElementById("adminPaymentsList");
  if (!box) return;
  try {
    const snap = await db.collection("payment_requests").limit(200).get();
    payView.admin = (snap.docs || []).map(function (d) { return Object.assign({ id: d.id }, d.data() || {}); }).sort(function (a, b) { return payMs(b) - payMs(a); });
    renderAdminPayments();
  } catch (e) { box.innerHTML = '<p class="text-sm text-red-600">Could not load payments.</p>'; }
}
function setPayFilter(f) { payView.filter = f; payView.adminLimit = 15; renderAdminPayments(); }
function payAdminMore() { payView.adminLimit += 15; renderAdminPayments(); }
function payAdminRows() {
  const qEl = document.getElementById("payAdminSearch"), q = qEl ? qEl.value.trim().toLowerCase() : "";
  return payView.admin.filter(function (p) {
    const s = p.status || "";
    if (payView.filter === "action" && s !== "awaiting_verification") return false;
    if (payView.filter === "verified" && s !== "verified") return false;
    if (payView.filter === "rejected" && s !== "rejected_reversed") return false;
    if (!q) return true;
    return [p.email, p.reference, p.paystack_reference, p.planName, p.type].join(" ").toLowerCase().indexOf(q) !== -1;
  });
}
function renderAdminPayments() {
  const box = document.getElementById("adminPaymentsList"), bar = document.getElementById("payAdminFilters");
  if (!box) return;
  const cnt = function (s) { return payView.admin.filter(function (p) { return p.status === s; }).length; };
  const tabs = [["action", "Needs action (" + cnt("awaiting_verification") + ")"], ["all", "All (" + payView.admin.length + ")"], ["verified", "Verified (" + cnt("verified") + ")"], ["rejected", "Rejected (" + cnt("rejected_reversed") + ")"]];
  if (bar) bar.innerHTML = tabs.map(function (t) { return '<button type="button" class="pill ' + (payView.filter === t[0] ? "bg-green-700 text-white" : "bg-slate-100") + '" onclick="setPayFilter(\'' + t[0] + '\')">' + t[1] + '</button>'; }).join("");
  const rows = payAdminRows();
  if (!payView.admin.length) { box.innerHTML = '<p class="text-sm text-slate-500">No payments yet.</p>'; return; }
  if (!rows.length) { box.innerHTML = '<p class="text-sm text-slate-500">' + (payView.filter === "action" ? "Nothing is waiting for you. 🎉" : "No payments match.") + '</p>'; return; }
  const shown = rows.slice(0, payView.adminLimit);
  box.innerHTML = '<div class="space-y-1">' + shown.map(function (p) {
    const id = safeText(p.id), s = p.status || "";
    const verifyBtn = s !== "verified" && s !== "rejected_reversed" ? '<button type="button" class="btn btn-green !py-1 text-xs" onclick="verifyPayment(\'' + id + '\')">Verify ✅</button>' : "";
    const rejectBtn = s !== "rejected_reversed" ? '<button type="button" class="btn btn-light !py-1 text-xs" onclick="rejectPayment(\'' + id + '\')">Reject ❌</button>' : "";
    return '<details class="border rounded-xl bg-white"><summary class="cursor-pointer list-none p-2 flex items-center justify-between gap-2"><span class="min-w-0"><span class="block text-sm font-bold truncate">' + safeText(p.email || "") + '</span><span class="block text-xs text-slate-500 truncate">' + safeText(payLabel(p)) + ' · ' + safeText(payDate(payMs(p))) + '</span></span><span class="flex items-center gap-2 shrink-0"><b class="text-sm">' + money(p.amountNaira || 0) + '</b>' + payPill(s) + '</span></summary>' +
      '<div class="px-3 pb-3 text-xs text-slate-600 border-t pt-2"><p>Ref: <span class="break-all">' + safeText(p.reference || p.id) + '</span></p>' + (p.paystack_reference ? '<p>Paystack: <span class="break-all">' + safeText(p.paystack_reference) + '</span></p>' : "") +
      ((verifyBtn || rejectBtn) ? '<div class="flex gap-2 mt-2">' + verifyBtn + rejectBtn + '</div>' : "") + '</div></details>';
  }).join("") + '</div>' + (rows.length > shown.length ? '<button type="button" class="btn btn-light w-full !py-2 text-sm mt-2" onclick="payAdminMore()">Show more (' + (rows.length - shown.length) + ')</button>' : "");
}
