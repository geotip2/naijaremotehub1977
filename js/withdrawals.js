"use strict";
/*
  Withdrawals: member status tracker and admin review (approve / reject with note).
  The money rules are the same as before: the amount is deducted when the member requests,
  approve only finalises, reject refunds once (a request that is no longer "pending" cannot be handled twice).
*/
const myWithdrawalsById = {};
const wdAdmin = { docs: [], filter: "pending", loading: false };
let wdMemberLimit = 10;
let wdActionState = null;

function wdMs(ts) { return ts && ts.toMillis ? ts.toMillis() : 0; }
function wdDate(ts) { return typeof rcDateTime === "function" ? rcDateTime(wdMs(ts)) : ""; }
function wdId(id) { return String(id || "").replace(/[^A-Za-z0-9_-]/g, ""); }
function wdMask(a) { const s = String(a || ""); return s.length > 4 ? "******" + s.slice(-4) : s; }
function wdIsPermissionError(e) { return !!e && (e.code === "permission-denied" || /permission|insufficient/i.test(String(e.message || ""))); }

/* ---------- member: status tracker ---------- */
function wdTracker(st) {
  const dot = function (cls, mark) { return '<span class="w-6 h-6 rounded-full grid place-items-center text-xs font-black text-white ' + cls + '">' + mark + '</span>'; };
  const line = function (cls) { return '<span class="flex-1 h-0.5 ' + cls + '"></span>'; };
  const label = function (t) { return '<span class="text-[11px] text-slate-600">' + t + '</span>'; };
  const reviewed = st !== "pending";
  const finalDot = st === "approved" ? dot("bg-green-600", "✓") : st === "rejected" ? dot("bg-red-500", "✕") : dot("bg-slate-300", "3");
  const finalLabel = st === "approved" ? "Paid" : st === "rejected" ? "Rejected" : "Payout";
  return '<div class="mt-3"><div class="flex items-center">' + dot("bg-green-600", "✓") + line(reviewed ? "bg-green-600" : "bg-slate-300") + dot(reviewed ? "bg-green-600" : "bg-amber-500", reviewed ? "✓" : "2") + line(st === "approved" ? "bg-green-600" : st === "rejected" ? "bg-red-400" : "bg-slate-300") + finalDot + '</div>' +
    '<div class="flex justify-between mt-1">' + label("Requested") + label(reviewed ? "Reviewed" : "Under review") + label(finalLabel) + '</div></div>';
}

function wdMemberMessage(w, st) {
  if (st === "approved") {
    return '<p class="text-sm mt-2 text-green-800">Paid' + (w.approvedAt ? " on " + safeText(wdDate(w.approvedAt)) : "") + '.' +
      (w.payoutReference ? ' Reference: <b>' + safeText(w.payoutReference) + '</b>.' : "") + (w.adminNote ? ' Note: ' + safeText(w.adminNote) : "") + '</p>';
  }
  if (st === "rejected") {
    const why = w.rejectionReason || w.adminNote || "";
    return '<p class="text-sm mt-2 text-red-700">Rejected' + (w.rejectedAt ? " on " + safeText(wdDate(w.rejectedAt)) : "") + '.' +
      (why ? ' Reason: ' + safeText(why) + '.' : "") + (w.debited ? ' ' + safeText(money(w.amount)) + ' was returned to your wallet.' : "") + '</p>';
  }
  return '<p class="text-sm mt-2 text-slate-600">We are reviewing your request. Requests are handled in the order received, usually within 3 working days.</p>';
}

function wdShowMoreMine() { wdMemberLimit += 10; renderMyWithdrawals(); }

function renderMyWithdrawals(docs) {
  const c = document.getElementById("myWithdrawals");
  if (!c) return;
  if (docs) {
    Object.keys(myWithdrawalsById).forEach(function (k) { delete myWithdrawalsById[k]; });
    docs.forEach(function (d) { myWithdrawalsById[d.id] = Object.assign({ id: d.id }, d.data() || {}); });
    if (typeof txView !== "undefined" && txView.items.length && typeof renderMyTransactions === "function") renderMyTransactions();
  }
  const list = Object.keys(myWithdrawalsById).map(function (k) { return myWithdrawalsById[k]; }).sort(function (a, b) { return wdMs(b.createdAt) - wdMs(a.createdAt); });
  if (!list.length) { c.innerHTML = '<p class="text-slate-500">No requests yet.</p>'; return; }
  const pending = list.filter(function (w) { return String(w.status || "pending") === "pending"; });
  const pendingTotal = pending.reduce(function (s, w) { return s + Number(w.amount || 0); }, 0);
  let html = pending.length ? '<div class="bg-amber-50 border border-amber-200 rounded-xl p-3 text-sm"><b>' + pending.length + '</b> request' + (pending.length === 1 ? "" : "s") + ' waiting for review, total <b>' + safeText(money(pendingTotal)) + '</b>.</div>' : "";
  html += list.slice(0, wdMemberLimit).map(function (w) {
    const st = String(w.status || "pending");
    const tone = st === "approved" ? "bg-green-100" : st === "rejected" ? "bg-red-100" : "bg-amber-100";
    const word = st === "approved" ? "PAID" : st === "rejected" ? "REJECTED" : "PENDING";
    return '<div class="border rounded-xl p-3 bg-white"><div class="flex justify-between gap-2 items-start"><div class="min-w-0"><p class="font-black text-lg">' + safeText(money(w.amount)) + '</p>' +
      '<p class="text-xs text-slate-500">' + safeText(w.bank_name || "") + ' · ' + safeText(wdMask(w.account_number)) + '</p>' +
      '<p class="text-xs text-slate-500">Requested ' + safeText(wdDate(w.createdAt)) + '</p></div><span class="pill ' + tone + '">' + word + '</span></div>' +
      wdTracker(st) + wdMemberMessage(w, st) +
      '<button type="button" class="btn btn-light !py-1 text-xs mt-2" onclick="openWithdrawalReceipt(\'' + wdId(w.id) + '\')">View receipt</button></div>';
  }).join("");
  if (list.length > wdMemberLimit) html += '<button type="button" class="btn btn-light w-full !py-2 text-sm" onclick="wdShowMoreMine()">Show more (' + (list.length - wdMemberLimit) + ' left)</button>';
  c.innerHTML = html;
}

function openWithdrawalReceipt(id) {
  const w = myWithdrawalsById[id];
  if (!w || typeof showReceipt !== "function") return;
  const st = String(w.status || "pending");
  const rows = [["Bank", w.bank_name || ""], ["Account name", w.full_name || ""], ["Account number", wdMask(w.account_number)], ["Requested", wdDate(w.createdAt)]];
  if (st === "approved") { if (w.approvedAt) rows.push(["Paid on", wdDate(w.approvedAt)]); if (w.payoutReference) rows.push(["Payment reference", w.payoutReference]); }
  if (st === "rejected") { if (w.rejectedAt) rows.push(["Rejected on", wdDate(w.rejectedAt)]); const why = w.rejectionReason || w.adminNote; if (why) rows.push(["Reason", why]); if (w.debited) rows.push(["Refund", money(w.amount) + " returned to wallet"]); }
  showReceipt({
    no: rcReceiptNo(id), ms: wdMs(w.createdAt), title: "Withdrawal to bank", main: "−" + money(w.amount), sub: "",
    status: st === "approved" ? "Paid" : st === "rejected" ? "Rejected, refunded" : "Pending review",
    tone: st === "approved" ? "bg-green-100" : st === "rejected" ? "bg-red-100" : "bg-amber-100",
    rows: rows.filter(function (r) { return r[1]; })
  });
}

/* ---------- admin: list ---------- */
async function loadAdminWithdrawals() {
  const tb = document.getElementById("withdrawalsTable");
  if (!tb) return;
  if (wdAdmin.loading) return;
  wdAdmin.loading = true;
  try {
    const snap = await db.collection("withdrawals").limit(300).get();
    wdAdmin.docs = snap.docs.map(function (d) { return Object.assign({ id: d.id }, d.data() || {}); });
    renderAdminWithdrawals();
  } catch (e) {
    tb.innerHTML = '<tr><td class="p-2" colspan="7">Could not load.</td></tr>';
  } finally {
    wdAdmin.loading = false;
  }
}

function setWdFilter(f) { wdAdmin.filter = f; renderAdminWithdrawals(); }

function wdCopy(text) {
  return navigator.clipboard.writeText(text).then(function () { alert("Copied."); }, function () { prompt("Copy:", text); });
}
function wdCopyAccount(id) {
  const w = wdAdmin.docs.find(function (x) { return x.id === id; });
  if (!w) return;
  wdCopy([w.full_name || "", w.bank_name || "", w.account_number || "", Number(w.amount || 0)].join(" | "));
}

function renderAdminWithdrawals() {
  const tb = document.getElementById("withdrawalsTable");
  if (!tb) return;
  const all = wdAdmin.docs.slice();
  const stOf = function (w) { return String(w.status || "pending"); };
  const count = function (s) { return all.filter(function (w) { return stOf(w) === s; }).length; };
  const pend = all.filter(function (w) { return stOf(w) === "pending"; });
  const pendTotal = pend.reduce(function (s, w) { return s + Number(w.amount || 0); }, 0);

  const bar = document.getElementById("wdAdminFilters");
  if (bar) {
    const chip = function (f, label, n) { return '<button type="button" class="pill ' + (wdAdmin.filter === f ? "bg-green-700 text-white" : "bg-slate-100") + '" onclick="setWdFilter(\'' + f + '\')">' + label + (n != null ? " (" + n + ")" : "") + '</button>'; };
    bar.innerHTML = '<div class="flex gap-2 flex-wrap items-center">' + chip("pending", "Pending", pend.length) + chip("approved", "Approved", count("approved")) + chip("rejected", "Rejected", count("rejected")) + chip("all", "All", all.length) + '</div>' +
      (pend.length ? '<p class="text-sm mt-2 text-amber-800"><b>' + pend.length + '</b> waiting, total <b>' + safeText(money(pendTotal)) + '</b></p>' : '<p class="text-sm mt-2 text-slate-500">No pending requests.</p>');
  }

  const qEl = document.getElementById("wdSearch");
  const q = qEl ? qEl.value.trim().toLowerCase() : "";
  let rows = all.filter(function (w) { return wdAdmin.filter === "all" || stOf(w) === wdAdmin.filter; });
  if (q) rows = rows.filter(function (w) { return [w.full_name, w.email, w.account_number, w.bank_name].join(" ").toLowerCase().indexOf(q) !== -1; });
  rows.sort(function (a, b) { return wdAdmin.filter === "pending" ? wdMs(a.createdAt) - wdMs(b.createdAt) : wdMs(b.createdAt) - wdMs(a.createdAt); });

  if (!rows.length) { tb.innerHTML = '<tr><td class="p-2 text-slate-500" colspan="7">No withdrawals match.</td></tr>'; return; }
  tb.innerHTML = rows.map(function (w) {
    const st = stOf(w), id = wdId(w.id);
    const tone = st === "approved" ? "bg-green-100" : st === "rejected" ? "bg-red-100" : "bg-amber-100";
    const note = st === "approved" ? [w.payoutReference ? "Ref: " + w.payoutReference : "", w.adminNote || ""].filter(Boolean).join(" · ")
      : st === "rejected" ? (w.rejectionReason || w.adminNote || "") : "";
    const reviewed = st === "approved" ? wdDate(w.approvedAt) : st === "rejected" ? wdDate(w.rejectedAt) : "";
    const actions = st === "pending"
      ? '<button class="btn btn-green !py-1 text-xs" onclick="openWdAction(\'' + id + '\',\'approve\')">Approve ✅</button> <button class="btn btn-light !py-1 text-xs" onclick="openWdAction(\'' + id + '\',\'reject\')">Reject ❌</button>'
      : '<span class="text-xs text-slate-500">' + (reviewed ? safeText(reviewed) : "—") + '</span>';
    return '<tr class="border-b align-top"><td class="p-2 text-xs whitespace-nowrap">' + safeText(wdDate(w.createdAt)) + '</td>' +
      '<td class="p-2"><b>' + safeText(w.full_name || "") + '</b><br><span class="text-xs text-slate-500">' + safeText(w.email || "") + '</span></td>' +
      '<td class="p-2 font-bold">' + safeText(money(w.amount)) + '</td>' +
      '<td class="p-2">' + safeText(w.bank_name || "") + '<br><span class="font-mono">' + safeText(w.account_number || "") + '</span> <button type="button" class="text-xs underline text-green-700" onclick="wdCopyAccount(\'' + id + '\')">copy</button></td>' +
      '<td class="p-2"><span class="pill ' + tone + '">' + safeText(st.toUpperCase()) + '</span>' + (st === "pending" && w.debited ? '<br><span class="text-xs text-slate-500">already debited</span>' : "") + '</td>' +
      '<td class="p-2 text-xs max-w-[220px] break-words">' + safeText(note) + '</td>' +
      '<td class="p-2 whitespace-nowrap">' + actions + '</td></tr>';
  }).join("");
}

/* ---------- admin: approve / reject dialog ---------- */
function openWdAction(id, mode) {
  if (!(userData && userData.is_admin === true)) return;
  const w = wdAdmin.docs.find(function (x) { return x.id === id; });
  if (!w || String(w.status || "pending") !== "pending") return alert("This request has already been handled. Refresh the list.");
  wdActionState = { id: id, mode: mode };
  const modal = document.getElementById("wdActionModal");
  if (!modal) return;
  document.getElementById("wdActionTitle").textContent = mode === "approve" ? "Approve withdrawal" : "Reject withdrawal";
  document.getElementById("wdActionInfo").innerHTML =
    '<p><b>' + safeText(w.full_name || w.email || "") + '</b> · ' + safeText(w.email || "") + '</p>' +
    '<p class="mt-1">Amount: <b>' + safeText(money(w.amount)) + '</b></p>' +
    '<p>' + safeText(w.bank_name || "") + ' · <span class="font-mono">' + safeText(w.account_number || "") + '</span></p>';
  const body = document.getElementById("wdActionBody");
  const btn = document.getElementById("wdActionConfirm");
  clearNotice("wdActionMsg");
  btn.disabled = false;
  if (mode === "approve") {
    body.innerHTML =
      '<label class="text-sm font-bold">Payment reference or note (optional, shown to the member)</label><input id="wdRef" class="field mt-1" maxlength="80" placeholder="e.g. bank transfer reference">' +
      '<label class="flex items-start gap-2 text-sm mt-3"><input id="wdPaidCheck" type="checkbox" class="mt-1" onchange="document.getElementById(\'wdActionConfirm\').disabled=!this.checked"><span>I have paid <b>' + safeText(money(w.amount)) + '</b> to this account.</span></label>';
    btn.disabled = true;
    btn.className = "btn btn-green flex-1";
    btn.textContent = "Approve";
  } else {
    const quick = ["Wrong or unverified account details", "Account name does not match your registered name", "Request under review for suspicious activity", "Please contact support"];
    body.innerHTML =
      '<label class="text-sm font-bold">Reason (required, shown to the member)</label><textarea id="wdReason" class="field mt-1" rows="3" maxlength="200" placeholder="Tell the member why"></textarea>' +
      '<div class="flex gap-1 flex-wrap mt-2">' + quick.map(function (q) { return '<button type="button" class="pill bg-slate-100 text-left" onclick="document.getElementById(\'wdReason\').value=this.textContent">' + safeText(q) + '</button>'; }).join("") + '</div>' +
      '<p class="text-xs text-slate-500 mt-2">The amount will be refunded to the member\'s wallet.</p>';
    btn.className = "btn btn-yellow flex-1";
    btn.textContent = "Reject and refund";
  }
  btn.onclick = submitWdAction;
  modal.classList.remove("hidden");
}

function closeWdAction() { const m = document.getElementById("wdActionModal"); if (m) m.classList.add("hidden"); wdActionState = null; }

async function wdReview(id, mode, extra) {
  const run = async function (fields) {
    const out = { uid: "", amount: 0, refunded: false };
    await db.runTransaction(async function (tx) {
      const ref = db.collection("withdrawals").doc(id);
      const s = await tx.get(ref);
      if (!s.exists) throw new Error("Not found");
      const w = s.data() || {};
      if (w.status !== "pending") throw new Error("Already handled");
      out.uid = w.uid; out.amount = Number(w.amount || 0); out.refunded = false;
      if (mode === "approve") {
        if (w.debited !== true) {
          const uRef = db.collection("users").doc(w.uid);
          const u = await tx.get(uRef);
          if (!u.exists) throw new Error("User not found");
          if (Number(u.data().balance || 0) < Number(w.amount || 0)) throw new Error("User balance too low");
          tx.update(uRef, { balance: Number(u.data().balance || 0) - Number(w.amount || 0) });
        }
        tx.update(ref, Object.assign({ status: "approved", approvedAt: serverTimestamp(), approvedBy: currentUser.uid }, fields));
      } else {
        if (w.debited === true) {
          const uRef = db.collection("users").doc(w.uid);
          const u = await tx.get(uRef);
          if (!u.exists) throw new Error("User not found");
          tx.update(uRef, { balance: Number(u.data().balance || 0) + out.amount });
          tx.set(db.collection("transactions").doc(), { uid: w.uid, email: w.email || "", type: "withdrawal_refund", amountNaira: out.amount, withdrawalId: id, createdAt: serverTimestamp() });
          out.refunded = true;
        }
        tx.update(ref, Object.assign({ status: "rejected", rejectedAt: serverTimestamp(), rejectedBy: currentUser.uid }, fields));
      }
    });
    return out;
  };
  const hasExtra = Object.keys(extra).length > 0;
  try {
    const out = await run(extra);
    out.noteSaved = hasExtra;
    return out;
  } catch (e) {
    // If the rules reject the extra note fields, retry once with the original fields only.
    if (hasExtra && wdIsPermissionError(e)) {
      const out = await run({});
      out.noteSaved = false;
      return out;
    }
    throw e;
  }
}

async function submitWdAction() {
  if (!(userData && userData.is_admin === true) || !wdActionState) return;
  const id = wdActionState.id, mode = wdActionState.mode;
  const btn = document.getElementById("wdActionConfirm");
  const extra = {};
  if (mode === "approve") {
    if (!document.getElementById("wdPaidCheck").checked) return;
    const ref = document.getElementById("wdRef").value.trim();
    if (ref) extra.payoutReference = ref;
  } else {
    const why = document.getElementById("wdReason").value.trim();
    if (why.length < 5) return showNotice("wdActionMsg", "Please give a reason of at least 5 characters.");
    extra.rejectionReason = why;
  }
  btn.disabled = true;
  try {
    const out = await wdReview(id, mode, extra);
    closeWdAction();
    if (mode === "approve") {
      await sendNotification(out.uid, "✅ Withdrawal Approved", "Your withdrawal of " + money(out.amount) + " has been approved and paid." + (extra.payoutReference && out.noteSaved ? " Reference: " + extra.payoutReference + "." : ""));
    } else {
      await sendNotification(out.uid, "❌ Withdrawal Rejected", "Your withdrawal of " + money(out.amount) + " was rejected." + (extra.rejectionReason ? " Reason: " + extra.rejectionReason + "." : "") + (out.refunded ? " The amount has been refunded to your wallet." : ""));
    }
    logAudit(mode === "approve" ? "withdrawal_approved" : "withdrawal_rejected", (mode === "approve" ? "Approved " : "Rejected ") + money(out.amount) + " withdrawal", { withdrawal: id, amountNaira: out.amount, reference: extra.payoutReference, reason: extra.rejectionReason });
    showNotice("withdrawExportMsg", (mode === "approve" ? "Approved." : out.refunded ? "Rejected and refunded to the member's wallet." : "Rejected.") + (out.noteSaved === false && Object.keys(extra).length ? " The note could not be saved (check your Firestore rules for the withdrawals collection), but the member was told." : ""), "success");
    loadAdminWithdrawals();
  } catch (e) {
    showNotice("wdActionMsg", friendlyError(e));
    btn.disabled = false;
  }
}

function approveWithdrawal(id) { openWdAction(id, "approve"); }
function rejectWithdrawal(id) { openWdAction(id, "reject"); }
document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeWdAction(); });
