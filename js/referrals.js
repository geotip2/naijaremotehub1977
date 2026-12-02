"use strict";
/*
  Referral dashboard: share buttons, level 1 / level 2 network, what each person earned you,
  monthly earnings and reminders. Read-only: it never changes balances or commissions.
  Commissions themselves are still paid by creditReferralCommissions() in membership.js.
*/
const referralNet = { l1: [], l2: [], tx: [], l2Error: false, level: 1, filter: "all", limit: 50, loading: false, loadedAt: 0, loadedFor: "" };

function refChunk(arr, n) { const out = []; for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n)); return out; }
function refMaskEmail(e) { const s = String(e || ""); const at = s.indexOf("@"); if (at < 1) return ""; return s.slice(0, 2) + "***" + s.slice(at); }
function refMillis(ts) { return ts && ts.toMillis ? ts.toMillis() : 0; }
function refDate(ts) { return ts && ts.toDate ? ts.toDate().toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" }) : ""; }
function refSet(id, html) { const el = document.getElementById(id); if (el) el.innerHTML = html; }

/* ---------- sharing ---------- */
function referralShareInfo() {
  const el = document.getElementById("referralLink2") || document.getElementById("referralLink");
  const link = el ? el.value : "";
  const code = userData && userData.ref_code ? userData.ref_code : "";
  const text = "Learn remote skills with me on NaijaRemoteHub. Sign up with my referral code " + code + ": " + link;
  return { link: link, code: code, text: text };
}

async function copyReferralMessage() {
  const i = referralShareInfo();
  if (!i.link) return alert("Your referral link is not ready yet. Please try again in a moment.");
  try { await navigator.clipboard.writeText(i.text); alert("Message copied. Paste it anywhere you like."); }
  catch (_) { prompt("Copy this message:", i.text); }
}

async function copyReferralReminder() {
  const i = referralShareInfo();
  if (!i.link) return alert("Your referral link is not ready yet. Please try again in a moment.");
  const msg = "Hi! Just a reminder that you can upgrade your NaijaRemoteHub membership and unlock the full learning materials. Use my referral code " + i.code + ": " + i.link;
  try { await navigator.clipboard.writeText(msg); alert("Reminder copied. Send it to the people who have not upgraded yet."); }
  catch (_) { prompt("Copy this reminder:", msg); }
}

function shareReferral(channel) {
  const i = referralShareInfo();
  if (!i.link) return alert("Your referral link is not ready yet. Please try again in a moment.");
  const t = encodeURIComponent(i.text), l = encodeURIComponent(i.link);
  const urls = {
    whatsapp: "https://wa.me/?text=" + t,
    telegram: "https://t.me/share/url?url=" + l + "&text=" + encodeURIComponent("Learn remote skills with me on NaijaRemoteHub. Use my referral code " + i.code),
    facebook: "https://www.facebook.com/sharer/sharer.php?u=" + l,
    x: "https://twitter.com/intent/tweet?text=" + t,
    email: "mailto:?subject=" + encodeURIComponent("Join me on NaijaRemoteHub") + "&body=" + t,
    sms: "sms:?&body=" + t
  };
  if (channel === "native") {
    if (navigator.share) { navigator.share({ title: "NaijaRemoteHub", text: i.text }).catch(function () {}); return; }
    return copyReferralMessage();
  }
  if (channel === "copy") return copyReferralMessage();
  const u = urls[channel];
  if (!u) return;
  if (channel === "email" || channel === "sms") location.href = u; else window.open(u, "_blank", "noopener");
}

/* ---------- loading ---------- */
async function loadReferralNetwork(force) {
  if (!currentUser) return;
  if (referralNet.loadedFor !== currentUser.uid) {
    Object.assign(referralNet, { l1: [], l2: [], tx: [], l2Error: false, level: 1, filter: "all", limit: 50, loadedAt: 0, loadedFor: currentUser.uid });
  }
  if (referralNet.loading) return;
  if (!force && Date.now() - referralNet.loadedAt < 8000) return;
  referralNet.loading = true;
  try {
    const uid = currentUser.uid;
    const l1Snap = await db.collection("users").where("referred_by", "==", uid).get();
    const l1 = l1Snap.docs.map(function (d) { return Object.assign({ uid: d.id }, d.data() || {}); });
    let l2 = [], l2Error = false;
    if (l1.length) {
      try {
        const chunks = refChunk(l1.map(function (u) { return u.uid; }), 10);
        const snaps = await Promise.all(chunks.map(function (c) { return db.collection("users").where("referred_by", "in", c).get(); }));
        snaps.forEach(function (s) { s.forEach(function (d) { l2.push(Object.assign({ uid: d.id }, d.data() || {})); }); });
      } catch (e) { l2Error = true; console.log("Level 2 load error", e); }
    }
    const results = await Promise.all([
      db.collection("transactions").where("uid", "==", uid).where("type", "==", "referral_level1").get(),
      db.collection("transactions").where("uid", "==", uid).where("type", "==", "referral_level2").get()
    ]);
    const tx = [];
    results.forEach(function (s) { s.forEach(function (d) { tx.push(d.data() || {}); }); });
    if (!currentUser || currentUser.uid !== uid) return;
    Object.assign(referralNet, { l1: l1, l2: l2, tx: tx, l2Error: l2Error, loadedAt: Date.now() });
    renderReferralNetwork();
  } catch (e) {
    console.log("Referral network error", e);
    refSet("referralNetworkList", '<p class="text-sm text-red-600">Could not load your referral network. Check your connection and tap Refresh.</p>');
  } finally {
    referralNet.loading = false;
  }
}

/* ---------- rendering ---------- */
function refMonthlyBars(tx) {
  const now = new Date(), months = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push({ key: d.getFullYear() + "-" + d.getMonth(), label: d.toLocaleDateString("en-NG", { month: "short" }), total: 0 });
  }
  tx.forEach(function (t) {
    const ms = refMillis(t.createdAt); if (!ms) return;
    const d = new Date(ms), key = d.getFullYear() + "-" + d.getMonth();
    const m = months.find(function (x) { return x.key === key; });
    if (m) m.total += Number(t.amountNaira || 0);
  });
  const max = Math.max.apply(null, months.map(function (m) { return m.total; }));
  if (!max) return '<p class="text-sm text-slate-500">No commissions in the last 6 months yet. Share your link to get started.</p>';
  return '<div class="flex items-end gap-2">' + months.map(function (m) {
    const h = m.total ? Math.max(6, Math.round(m.total / max * 100)) : 2;
    return '<div class="flex-1 min-w-0 text-center"><p class="text-[10px] font-bold text-green-800 h-4">' + (m.total ? safeText(money(m.total)) : "") + '</p>' +
      '<div class="flex items-end" style="height:100px"><div class="w-full rounded-t-lg ' + (m.total ? "bg-green-600" : "bg-slate-200") + '" style="height:' + h + '%"></div></div>' +
      '<p class="text-xs text-slate-500 mt-1">' + safeText(m.label) + '</p></div>';
  }).join("") + '</div>';
}

function setReferralLevel(l) { referralNet.level = l === 2 ? 2 : 1; referralNet.limit = 50; renderReferralNetwork(); }
function setReferralFilter(f) { referralNet.filter = f; referralNet.limit = 50; renderReferralNetwork(); }
function showMoreReferrals() { referralNet.limit += 50; renderReferralNetwork(); }

function renderReferralNetwork() {
  const n = referralNet;
  const isPaid = function (u) { return getUserLevel(u) > 0; };
  const paid1 = n.l1.filter(isPaid).length, paid2 = n.l2.filter(isPaid).length;
  const free1 = n.l1.length - paid1;

  const earned = {};
  let total = 0;
  n.tx.forEach(function (t) {
    const a = Number(t.amountNaira || 0);
    total += a;
    const k = t.type + ":" + t.fromUid;
    earned[k] = (earned[k] || 0) + a;
  });
  const rate = n.l1.length ? Math.round(paid1 / n.l1.length * 100) + "%" : "-";

  refSet("referralStats",
    '<div class="bg-green-800 text-white rounded-2xl p-4"><p class="text-xs">Total earned</p><p class="text-2xl font-black">' + safeText(money(total)) + '</p></div>' +
    '<div class="bg-green-50 border rounded-2xl p-4"><p class="text-xs font-bold text-green-800">Level 1 (direct)</p><p class="text-2xl font-black">' + n.l1.length + '</p><p class="text-xs">' + paid1 + ' paid</p></div>' +
    '<div class="bg-amber-50 border rounded-2xl p-4"><p class="text-xs font-bold">Level 2 (indirect)</p><p class="text-2xl font-black">' + n.l2.length + '</p><p class="text-xs">' + paid2 + ' paid</p></div>' +
    '<div class="bg-slate-50 border rounded-2xl p-4"><p class="text-xs font-bold">Upgrade rate</p><p class="text-2xl font-black">' + rate + '</p><p class="text-xs">of direct referrals</p></div>');

  refSet("referralMonthly", refMonthlyBars(n.tx));

  const reminder = document.getElementById("referralReminder");
  if (reminder) {
    if (free1 > 0) {
      reminder.classList.remove("hidden");
      reminder.innerHTML = '<p class="font-bold text-amber-900">' + free1 + ' of your direct referrals ' + (free1 === 1 ? "has" : "have") + ' not upgraded yet.</p>' +
        '<p class="text-sm mt-1">A friendly reminder can help. Copy the message and send it to them on WhatsApp or SMS.</p>' +
        '<button class="btn btn-yellow mt-2" onclick="copyReferralReminder()">Copy reminder message</button>';
    } else { reminder.classList.add("hidden"); reminder.innerHTML = ""; }
  }

  const tab = function (lvl, label, count) {
    return '<button class="btn ' + (n.level === lvl ? "btn-green" : "btn-light") + ' !py-2 text-sm" onclick="setReferralLevel(' + lvl + ')">' + label + ' (' + count + ')</button>';
  };
  const chip = function (f, label) {
    return '<button class="pill ' + (n.filter === f ? "bg-green-700 text-white" : "bg-slate-100") + '" onclick="setReferralFilter(\'' + f + '\')">' + label + '</button>';
  };
  refSet("referralNetworkTabs",
    '<div class="flex gap-2 flex-wrap">' + tab(1, "Level 1", n.l1.length) + tab(2, "Level 2", n.l2.length) + '</div>' +
    '<div class="flex gap-2 flex-wrap mt-2">' + chip("all", "All") + chip("paid", "Paid") + chip("free", "Not upgraded") + '</div>');

  const nameOf = {};
  n.l1.forEach(function (u) { nameOf[u.uid] = u.full_name || "Member"; });

  let list = (n.level === 1 ? n.l1 : n.l2).slice();
  if (n.filter === "paid") list = list.filter(isPaid);
  if (n.filter === "free") list = list.filter(function (u) { return !isPaid(u); });
  list.sort(function (a, b) { return refMillis(b.createdAt) - refMillis(a.createdAt); });
  const shown = list.slice(0, n.limit);

  let html = "";
  if (n.level === 2 && n.l2Error) {
    html = '<p class="text-sm text-slate-500">Your Level 2 list is not available right now. Please try again later.</p>';
  } else if (!list.length) {
    html = (n.level === 1 && !n.l1.length)
      ? '<p class="text-sm text-slate-500">No one has joined with your link yet. Use the share buttons above to invite your first friend.</p>'
      : (n.level === 2 && !n.l2.length)
        ? '<p class="text-sm text-slate-500">Level 2 members are people invited by your direct referrals. None yet.</p>'
        : '<p class="text-sm text-slate-500">No members match this filter.</p>';
  } else {
    html = shown.map(function (u) {
      const paid = isPaid(u);
      const name = u.full_name || "Member";
      const got = earned[(n.level === 1 ? "referral_level1:" : "referral_level2:") + u.uid] || 0;
      const via = n.level === 2 ? '<p class="text-xs text-slate-500 truncate">via ' + safeText(nameOf[u.referred_by] || "a direct referral") + '</p>' : "";
      const right = got > 0 ? '<p class="text-sm font-bold text-green-700 mt-1">+' + safeText(money(got)) + '</p>'
        : paid ? '<p class="text-xs text-slate-400 mt-1">No commission yet</p>'
          : '<p class="text-xs text-slate-400 mt-1">Not upgraded yet</p>';
      return '<div class="border rounded-xl p-3 flex items-center justify-between gap-3">' +
        '<div class="flex items-center gap-3 min-w-0"><div class="w-10 h-10 rounded-full bg-green-100 text-green-800 font-black grid place-items-center shrink-0">' + safeText(name.trim().charAt(0).toUpperCase() || "M") + '</div>' +
        '<div class="min-w-0"><p class="font-bold truncate">' + safeText(name) + '</p>' +
        '<p class="text-xs text-slate-500 truncate">' + safeText([refDate(u.createdAt) ? "Joined " + refDate(u.createdAt) : "", refMaskEmail(u.email)].filter(Boolean).join(" · ")) + '</p>' + via + '</div></div>' +
        '<div class="text-right shrink-0"><span class="pill ' + (paid ? "bg-green-100" : "bg-slate-100") + '">' + (paid ? "PAID " + safeText(cleanPlanName(u.membershipPlanName, getUserLevel(u))) : "FREE") + '</span>' + right + '</div></div>';
    }).join("");
    if (list.length > shown.length) html += '<button class="btn btn-light w-full" onclick="showMoreReferrals()">Show more (' + (list.length - shown.length) + ' left)</button>';
  }
  refSet("referralNetworkList", html);
}
