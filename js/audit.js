"use strict";
/*
  Admin audit log. Every important admin action (money, points, members, withdrawals, payments,
  settings) writes one entry to the "audit_logs" collection, AFTER the action succeeded.
  Logging is best effort: it never blocks or undoes the action itself.
  Admin -> Audit Log shows the entries with filters, search and CSV export.
*/
const AUDIT_ACTIONS = {
  member_level: { label: "Member level changed", group: "members", icon: "👤" },
  naira_credit: { label: "Naira credited", group: "money", icon: "💰" },
  points_give: { label: "Points given", group: "money", icon: "🪙" },
  points_burn_user: { label: "Points burned (member)", group: "money", icon: "🔥" },
  points_mint: { label: "Points minted", group: "money", icon: "🏭" },
  points_burn_pool: { label: "Points burned (pool)", group: "money", icon: "🔥" },
  points_burn_all_pct: { label: "Points burned (all members)", group: "money", icon: "🔥" },
  mass_transfer: { label: "Mass transfer", group: "money", icon: "📦" },
  withdrawal_approved: { label: "Withdrawal approved", group: "withdrawals", icon: "✅" },
  withdrawal_rejected: { label: "Withdrawal rejected", group: "withdrawals", icon: "❌" },
  payment_verified: { label: "Payment marked verified", group: "payments", icon: "💳" },
  payment_reversed: { label: "Payment rejected and reversed", group: "payments", icon: "↩️" },
  commissions_repaid: { label: "Missing commissions re-paid", group: "payments", icon: "🤝" },
  task_review: { label: "Task submission reviewed", group: "tasks", icon: "📝" },
  exchange_rate: { label: "Exchange rate changed", group: "settings", icon: "⚙️" },
  plan_saved: { label: "Membership plan added", group: "settings", icon: "👑" },
  plan_deleted: { label: "Membership plan deleted", group: "settings", icon: "🗑️" },
  job_posted: { label: "Job posted", group: "settings", icon: "💼" },
  job_deleted: { label: "Job deleted", group: "settings", icon: "🗑️" },
  testimonial_review: { label: "Member story reviewed", group: "tasks", icon: "⭐" },
  support_reply: { label: "Support ticket answered", group: "tasks", icon: "💬" },
  earnhub_settings: { label: "Earn Hub settings changed", group: "settings", icon: "🎯" },
  daily_rewards: { label: "Daily rewards changed", group: "settings", icon: "🎁" }
};
const auditView = { docs: [], group: "all", limit: 50, failed: false, loading: false };

function auMs(ts) { return ts && ts.toMillis ? ts.toMillis() : 0; }
function auDate(ms) {
  if (!ms) return "";
  try { return new Date(ms).toLocaleString("en-NG", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Africa/Lagos" }); }
  catch (_) { return new Date(ms).toLocaleString(); }
}

/* Call this right after an admin action has succeeded. Never throws. */
function logAudit(action, summary, details) {
  try {
    if (!(userData && userData.is_admin === true) || !currentUser) return;
    const clean = {};
    Object.keys(details || {}).forEach(function (k) {
      const v = details[k];
      if (v == null || typeof v === "function") return;
      clean[k] = (typeof v === "number" || typeof v === "boolean") ? v : String(v).slice(0, 200);
    });
    db.collection("audit_logs").add({
      action: String(action), summary: String(summary || "").slice(0, 300), details: clean,
      actorUid: currentUser.uid, actorEmail: cleanEmail(currentUser.email), actorName: userData.full_name || "",
      createdAt: serverTimestamp()
    }).catch(function (e) { auditView.failed = true; console.log("Audit log not saved", e); });
  } catch (e) { auditView.failed = true; console.log("Audit log error", e); }
}

async function loadAuditLog() {
  const box = document.getElementById("auditList");
  if (!box || !(userData && userData.is_admin === true)) return;
  if (auditView.loading) return;
  auditView.loading = true;
  try {
    const snap = await db.collection("audit_logs").orderBy("createdAt", "desc").limit(300).get();
    auditView.docs = snap.docs.map(function (d) { return Object.assign({ id: d.id }, d.data() || {}); });
    auditView.docs.sort(function (a, b) { return auMs(b.createdAt) - auMs(a.createdAt); });
    renderAuditLog();
  } catch (e) {
    box.innerHTML = '<p class="text-sm text-red-600">Could not load the audit log. Your Firestore rules must let admins read and create the <b>audit_logs</b> collection (see the README).</p>';
  } finally { auditView.loading = false; }
}

function setAuditGroup(g) { auditView.group = g; auditView.limit = 50; renderAuditLog(); }
function auditShowMore() { auditView.limit += 50; renderAuditLog(); }

function auditFiltered() {
  const qEl = document.getElementById("auditSearch");
  const q = qEl ? qEl.value.trim().toLowerCase() : "";
  return auditView.docs.filter(function (r) {
    const meta = AUDIT_ACTIONS[r.action] || { group: "other" };
    if (auditView.group !== "all" && meta.group !== auditView.group) return false;
    if (!q) return true;
    return [r.summary, r.actorEmail, r.actorName, r.action, Object.keys(r.details || {}).map(function (k) { return r.details[k]; }).join(" ")].join(" ").toLowerCase().indexOf(q) !== -1;
  });
}

function renderAuditLog() {
  const box = document.getElementById("auditList");
  if (!box) return;
  const bar = document.getElementById("auditFilters");
  const groups = [["all", "All"], ["money", "Money & points"], ["withdrawals", "Withdrawals"], ["payments", "Payments"], ["members", "Members"], ["tasks", "Tasks & support"], ["settings", "Settings"]];
  if (bar) {
    bar.innerHTML = groups.map(function (g) {
      return '<button type="button" class="pill ' + (auditView.group === g[0] ? "bg-green-700 text-white" : "bg-slate-100") + '" onclick="setAuditGroup(\'' + g[0] + '\')">' + g[1] + '</button>';
    }).join("") + (auditView.failed ? '<p class="text-sm text-red-600 w-full mt-2">⚠️ Some actions could not be logged this session. Check that your Firestore rules let admins create <b>audit_logs</b> entries.</p>' : "");
  }
  const rows = auditFiltered();
  if (!auditView.docs.length) { box.innerHTML = '<p class="text-sm text-slate-500">No entries yet. Entries appear here after you approve a withdrawal, give points, change a plan or do any other admin action.</p>'; return; }
  if (!rows.length) { box.innerHTML = '<p class="text-sm text-slate-500">No entries match.</p>'; return; }
  const shown = rows.slice(0, auditView.limit);
  let html = shown.map(function (r) {
    const meta = AUDIT_ACTIONS[r.action] || { label: String(r.action || "Action"), icon: "•" };
    const det = Object.keys(r.details || {}).map(function (k) { return k + ": " + r.details[k]; }).join(" · ");
    return '<div class="border rounded-xl p-3 bg-white"><div class="flex justify-between gap-2 flex-wrap"><b>' + meta.icon + " " + safeText(meta.label) + '</b><span class="text-xs text-slate-500">' + safeText(auDate(auMs(r.createdAt))) + '</span></div>' +
      '<p class="text-sm mt-1">' + safeText(r.summary || "") + '</p>' +
      (det ? '<p class="text-xs text-slate-500 mt-1 break-words">' + safeText(det) + '</p>' : "") +
      '<p class="text-xs text-slate-400 mt-1">By ' + safeText(r.actorName || r.actorEmail || "admin") + (r.actorName && r.actorEmail ? " · " + safeText(r.actorEmail) : "") + '</p></div>';
  }).join("");
  if (rows.length > shown.length) html += '<button type="button" class="btn btn-light w-full !py-2 text-sm" onclick="auditShowMore()">Show more (' + (rows.length - shown.length) + ' left)</button>';
  box.innerHTML = '<div class="space-y-2">' + html + '</div><p class="text-xs text-slate-400 mt-3">Showing the latest ' + auditView.docs.length + ' entries.</p>';
}

function exportAuditCSV() {
  if (!(userData && userData.is_admin === true)) return;
  const rows = auditFiltered();
  if (!rows.length) return alert("Nothing to export.");
  const head = ["Date (Lagos)", "Action", "Summary", "Details", "Admin name", "Admin email"];
  const body = rows.map(function (r) {
    const meta = AUDIT_ACTIONS[r.action] || { label: r.action };
    return [auDate(auMs(r.createdAt)), meta.label, r.summary || "", Object.keys(r.details || {}).map(function (k) { return k + ": " + r.details[k]; }).join("; "), r.actorName || "", r.actorEmail || ""];
  });
  const csv = "﻿" + [head].concat(body).map(function (r) { return r.map(csvCell).join(","); }).join("\r\n") + "\r\n";
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url; a.download = "audit_log_" + new Date().toISOString().slice(0, 10) + ".csv";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
}
