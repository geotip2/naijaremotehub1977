"use strict";
/*
  Admin analytics (Admin -> Analytics). Reads members, payments, withdrawals and commission
  records once (capped, see LIMITS), then works everything out in the browser. Press Refresh to
  reload. Charts are plain HTML bars so no extra library is needed.
*/
const AN_LIMITS = { users: 5000, payments: 3000, withdrawals: 2000, transactions: 5000 };
const an = { range: 30, data: null, loading: false, truncated: [] };

function anMs(t) { return t && t.toMillis ? t.toMillis() : 0; }
function anDay(ms) { return new Date(ms + 36e5).toISOString().slice(0, 10); } // Lagos is UTC+1
function anNaira(n) { return "₦" + Math.round(n).toLocaleString("en-NG"); }
function anPct(a, b) { return b > 0 ? (a / b * 100).toFixed(1) + "%" : "0%"; }

async function loadAnalytics() {
  const box = document.getElementById("analyticsBody");
  if (!box || !(userData && userData.is_admin === true) || an.loading) return;
  an.loading = true; box.innerHTML = '<p class="text-sm text-slate-500">Crunching numbers…</p>';
  try {
    const get = async function (coll, lim) { const s = await db.collection(coll).limit(lim).get(); if (s.size >= lim) an.truncated.push(coll); return s.docs.map(function (d) { return Object.assign({ id: d.id }, d.data() || {}); }); };
    an.truncated = [];
    const r = await Promise.all([get("users", AN_LIMITS.users), get("payment_requests", AN_LIMITS.payments), get("withdrawals", AN_LIMITS.withdrawals), get("transactions", AN_LIMITS.transactions)]);
    an.data = { users: r[0], payments: r[1], withdrawals: r[2], tx: r[3], at: Date.now() };
    renderAnalytics();
  } catch (e) { box.innerHTML = '<p class="text-sm text-red-600">Could not load analytics ("' + safeText((e && e.code) || "error") + '"). Check Firestore rules.</p>'; }
  finally { an.loading = false; }
}
function setAnRange(n) { an.range = n; renderAnalytics(); }

function anCompute() {
  const d = an.data, now = Date.now(), from = an.range > 0 ? now - an.range * 864e5 : 0;
  const inR = function (ms) { return ms >= from; };
  const users = d.users, paidUsers = users.filter(function (u) { return getUserLevel(u) > 0; });
  const newUsers = users.filter(function (u) { return inR(anMs(u.createdAt)); });
  const newPaid = newUsers.filter(function (u) { return getUserLevel(u) > 0; });
  const okPay = d.payments.filter(function (p) { return p.status === "verified" && inR(anMs(p.createdAt)); });
  const memRev = okPay.filter(function (p) { return p.type === "membership"; }), walRev = okPay.filter(function (p) { return p.type === "wallet_funding"; });
  const sum = function (a, f) { return a.reduce(function (s, x) { return s + Number(f(x) || 0); }, 0); };
  const comm = d.tx.filter(function (t) { return (t.type === "referral_level1" || t.type === "referral_level2") && inR(anMs(t.createdAt)); });
  const wd = d.withdrawals.filter(function (w) { return inR(anMs(w.createdAt)); });
  const wdBy = function (s) { return wd.filter(function (w) { return (w.status || "pending") === s; }); };
  // daily series (last up to 30 days shown)
  const days = Math.min(an.range > 0 ? an.range : 30, 30), series = [];
  for (let i = days - 1; i >= 0; i--) series.push({ day: anDay(now - i * 864e5), signups: 0, revenue: 0 });
  const idx = {}; series.forEach(function (s, i) { idx[s.day] = i; });
  users.forEach(function (u) { const k = anDay(anMs(u.createdAt)); if (k in idx) series[idx[k]].signups++; });
  d.payments.forEach(function (p) { if (p.status !== "verified") return; const k = anDay(anMs(p.createdAt)); if (k in idx) series[idx[k]].revenue += Number(p.amountNaira || 0); });
  // plans
  const plans = {}; memRev.forEach(function (p) { const n = p.planName || "Membership"; plans[n] = plans[n] || { n: 0, amt: 0 }; plans[n].n++; plans[n].amt += Number(p.amountNaira || 0); });
  // top referrers (by new members in range)
  const byCode = {}; users.forEach(function (u) { if (u.ref_code) byCode[u.ref_code] = u; });
  const refs = {}; newUsers.forEach(function (u) { if (u.referred_by) { const r = refs[u.referred_by] = refs[u.referred_by] || { code: u.referred_by, joined: 0, paid: 0 }; r.joined++; if (getUserLevel(u) > 0) r.paid++; } });
  const top = Object.keys(refs).map(function (k) { return refs[k]; }).sort(function (a, b) { return b.paid - a.paid || b.joined - a.joined; }).slice(0, 5).map(function (r) { const u = byCode[r.code]; return Object.assign(r, { name: u ? (u.full_name || "Member") : r.code }); });
  return {
    members: users.length, paid: paidUsers.length, newUsers: newUsers.length, newPaid: newPaid.length,
    memRevenue: sum(memRev, function (p) { return p.amountNaira; }), memCount: memRev.length, walletFunded: sum(walRev, function (p) { return p.amountNaira; }),
    commissions: sum(comm, function (t) { return t.amountNaira; }), commCount: comm.length,
    wdPaid: sum(wdBy("approved"), function (w) { return w.amount; }), wdPaidN: wdBy("approved").length,
    wdPending: sum(wdBy("pending"), function (w) { return w.amount; }), wdPendingN: wdBy("pending").length, wdRejectedN: wdBy("rejected").length,
    awaiting: d.payments.filter(function (p) { return p.status === "awaiting_verification"; }).length,
    walletTotal: sum(users, function (u) { return u.balance; }), pointsTotal: sum(users, function (u) { return u.points_balance; }),
    series: series, plans: plans, top: top, noDate: users.filter(function (u) { return !anMs(u.createdAt); }).length
  };
}
function anCard(ic, label, value, sub) { return '<div class="rounded-xl border bg-white p-3"><div class="text-xs text-slate-500">' + ic + ' ' + label + '</div><div class="text-xl font-black mt-1 break-words">' + value + '</div>' + (sub ? '<div class="text-xs text-slate-500 mt-1">' + sub + '</div>' : "") + '</div>'; }
function anBars(series, key, color, fmt) {
  const max = Math.max.apply(null, series.map(function (s) { return s[key]; }).concat([1]));
  return '<div class="flex items-end gap-[2px] h-28 mt-2" role="img" aria-label="Daily ' + key + ' chart">' + series.map(function (s) {
    const h = Math.max(s[key] > 0 ? 4 : 1, Math.round(s[key] / max * 100));
    return '<div class="flex-1 rounded-t ' + color + '" style="height:' + h + '%" title="' + safeText(s.day + ": " + fmt(s[key])) + '"></div>';
  }).join("") + '</div><div class="flex justify-between text-[10px] text-slate-400 mt-1"><span>' + safeText(series[0].day.slice(5)) + '</span><span>' + safeText(series[series.length - 1].day.slice(5)) + '</span></div>';
}
function renderAnalytics() {
  const box = document.getElementById("analyticsBody"), bar = document.getElementById("analyticsRange");
  if (!box || !an.data) return;
  const R = [[7, "7 days"], [30, "30 days"], [90, "90 days"], [0, "All time"]];
  if (bar) bar.innerHTML = R.map(function (r) { return '<button type="button" class="pill ' + (an.range === r[0] ? "bg-green-700 text-white" : "bg-slate-100") + '" onclick="setAnRange(' + r[0] + ')">' + r[1] + '</button>'; }).join("");
  const c = anCompute(), label = an.range > 0 ? "last " + an.range + " days" : "all time";
  const planRows = Object.keys(c.plans).map(function (k) { return '<div class="flex justify-between text-sm py-1 border-b last:border-0"><span>' + safeText(k) + ' <span class="text-slate-500">× ' + c.plans[k].n + '</span></span><b>' + anNaira(c.plans[k].amt) + '</b></div>'; }).join("") || '<p class="text-sm text-slate-500">No membership sales in this period.</p>';
  const topRows = c.top.map(function (t, i) { return '<div class="flex justify-between text-sm py-1 border-b last:border-0"><span>' + (i + 1) + '. ' + safeText(t.name) + '</span><span><b>' + t.paid + '</b> paid · ' + t.joined + ' joined</span></div>'; }).join("") || '<p class="text-sm text-slate-500">No referred signups in this period.</p>';
  box.innerHTML =
    (an.truncated.length ? '<p class="text-xs bg-amber-50 border border-amber-200 rounded-lg p-2 mb-3">⚠️ Very large collections were cut at their limit (' + safeText(an.truncated.join(", ")) + '), so totals may be a little low.</p>' : "") +
    '<p class="text-xs text-slate-500 mb-2">Showing ' + label + '. Updated ' + safeText(new Date(an.data.at).toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit", timeZone: "Africa/Lagos" })) + '.</p>' +
    '<div class="grid grid-cols-2 lg:grid-cols-4 gap-2">' +
    anCard("👥", "Members (all)", c.members.toLocaleString("en-NG"), "+" + c.newUsers + " in period") +
    anCard("✅", "Paid members (all)", c.paid.toLocaleString("en-NG"), anPct(c.paid, c.members) + " of all members") +
    anCard("📈", "Signup → paid", anPct(c.newPaid, c.newUsers), c.newPaid + " of " + c.newUsers + " new members") +
    anCard("💳", "Membership revenue", anNaira(c.memRevenue), c.memCount + " sale(s)") +
    anCard("💰", "Wallet funding", anNaira(c.walletFunded), "verified top-ups") +
    anCard("🤝", "Commissions paid", anNaira(c.commissions), c.commCount + " payment(s) · " + anPct(c.commissions, c.memRevenue) + " of sales") +
    anCard("🏦", "Withdrawals paid", anNaira(c.wdPaid), c.wdPaidN + " approved · " + c.wdRejectedN + " rejected") +
    anCard("⏳", "Withdrawals pending", anNaira(c.wdPending), c.wdPendingN + " waiting · " + c.awaiting + " payment(s) to verify") + '</div>' +
    '<div class="grid md:grid-cols-2 gap-3 mt-4"><div class="rounded-xl border bg-white p-3"><b class="text-sm">New members per day</b>' + anBars(c.series, "signups", "bg-green-600", function (v) { return v + " signups"; }) + '</div>' +
    '<div class="rounded-xl border bg-white p-3"><b class="text-sm">Verified payments per day</b>' + anBars(c.series, "revenue", "bg-amber-500", anNaira) + '</div></div>' +
    '<div class="grid md:grid-cols-2 gap-3 mt-3"><div class="rounded-xl border bg-white p-3"><b class="text-sm">Sales by plan</b><div class="mt-2">' + planRows + '</div></div>' +
    '<div class="rounded-xl border bg-white p-3"><b class="text-sm">Top referrers (' + label + ')</b><div class="mt-2">' + topRows + '</div></div></div>' +
    '<div class="rounded-xl border bg-white p-3 mt-3"><b class="text-sm">Money held by members right now</b><p class="text-sm mt-1">Wallets: <b>' + anNaira(c.walletTotal) + '</b> · Points: <b>' + Math.round(c.pointsTotal).toLocaleString("en-NG") + '</b></p></div>' +
    (c.noDate ? '<p class="text-xs text-slate-400 mt-2">' + c.noDate + ' older member(s) have no signup date, so they are not counted in the daily signup chart.</p>' : "");
}
function exportAnalyticsCSV() {
  if (!an.data) return alert("Open the analytics first.");
  const c = anCompute();
  const rows = [["Date", "New members", "Verified payments (NGN)"]].concat(c.series.map(function (s) { return [s.day, s.signups, s.revenue]; }));
  rows.push([], ["Period", an.range > 0 ? "last " + an.range + " days" : "all time"], ["Members", c.members], ["Paid members", c.paid], ["Membership revenue", c.memRevenue], ["Wallet funding", c.walletFunded], ["Commissions paid", c.commissions], ["Withdrawals paid", c.wdPaid], ["Withdrawals pending", c.wdPending]);
  const csv = "﻿" + rows.map(function (r) { return r.map(csvCell).join(","); }).join("\r\n") + "\r\n";
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a"); a.href = url; a.download = "analytics_" + new Date().toISOString().slice(0, 10) + ".csv";
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
}
