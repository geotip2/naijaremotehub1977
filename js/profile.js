"use strict";
/*
  Member profile, daily streaks, badges, membership benefits and testimonials.
  - Profile details (phone, location, bio) are saved on the member's own user document.
  - Streak is stored as dailyStreak / bestStreak (updated by claimDailyBonus in dashboard.js).
  - Badges are worked out from existing data each time; nothing extra is stored for them.
  - Testimonials: one per member in "testimonials/<uid>", shown only after the admin approves.
*/
const BADGES = [
  { id: "welcome", ic: "🌱", name: "Welcome", how: "Create your account", test: function () { return true; } },
  { id: "member", ic: "✅", name: "Paid Member", how: "Join any paid plan", test: function (s) { return s.level >= 1; } },
  { id: "pro", ic: "🚀", name: "Pro Member", how: "Reach Level 2", test: function (s) { return s.level >= 2; } },
  { id: "elite", ic: "💎", name: "Elite Member", how: "Reach Level 3", test: function (s) { return s.level >= 3; } },
  { id: "task1", ic: "📝", name: "First Task", how: "Get 1 task approved", test: function (s) { return s.tasks >= 1; } },
  { id: "task10", ic: "🏅", name: "Task Pro", how: "Get 10 tasks approved", test: function (s) { return s.tasks >= 10; } },
  { id: "course1", ic: "🎓", name: "Learner", how: "Complete 1 course", test: function (s) { return s.courses >= 1; } },
  { id: "course5", ic: "📚", name: "Scholar", how: "Complete 5 courses", test: function (s) { return s.courses >= 5; } },
  { id: "ref1", ic: "🤝", name: "Connector", how: "Refer 1 person", test: function (s) { return s.refs >= 1; } },
  { id: "ref10", ic: "🌐", name: "Network Builder", how: "Refer 10 people", test: function (s) { return s.refs >= 10; } },
  { id: "streak3", ic: "🔥", name: "3-Day Streak", how: "Check in 3 days in a row", test: function (s) { return s.best >= 3; } },
  { id: "streak7", ic: "⚡", name: "7-Day Streak", how: "Check in 7 days in a row", test: function (s) { return s.best >= 7; } },
  { id: "streak30", ic: "🏆", name: "30-Day Streak", how: "Check in 30 days in a row", test: function (s) { return s.best >= 30; } },
  { id: "profile", ic: "✨", name: "Complete Profile", how: "Fill in your whole profile", test: function (s) { return s.complete >= 100; } }
];

function pfStats() {
  const u = userData || {};
  const refs = Number((document.getElementById("referralCount") || {}).textContent || 0) || 0;
  const today = new Date().toDateString(), yesterday = new Date(Date.now() - 864e5).toDateString();
  const alive = u.lastDailyBonus === today || u.lastDailyBonus === yesterday;
  return {
    level: getUserLevel(u), tasks: Number(typeof myApprovedTasksCount === "number" ? myApprovedTasksCount : 0),
    courses: Object.keys(u.courseProgress || {}).length, refs: refs,
    streak: alive ? Number(u.dailyStreak || 0) : 0, best: Math.max(Number(u.bestStreak || 0), Number(u.dailyStreak || 0)),
    claimedToday: u.lastDailyBonus === today, complete: pfCompleteness(u)
  };
}
function pfCompleteness(u) {
  const checks = [!!(u.full_name && String(u.full_name).trim().length > 1), !!u.phone, !!u.location, !!u.bio, getUserLevel(u) > 0];
  return Math.round(checks.filter(Boolean).length / checks.length * 100);
}
function pfDate(v) {
  const ms = v && v.toMillis ? v.toMillis() : (typeof v === "number" ? v : 0);
  if (!ms) return "";
  try { return new Date(ms).toLocaleDateString("en-NG", { month: "long", year: "numeric", timeZone: "Africa/Lagos" }); } catch (_) { return ""; }
}

function renderProfile() {
  const box = document.getElementById("profileSummary");
  if (!box || !userData) return;
  const s = pfStats(), u = userData, lvl = s.level;
  const since = pfDate(u.createdAt);
  const earned = BADGES.filter(function (b) { return b.test(s); });
  const initial = safeText(String(u.full_name || "M").trim().charAt(0).toUpperCase() || "M");
  box.innerHTML =
    '<div class="flex items-center gap-4"><div class="w-16 h-16 rounded-full bg-green-700 text-white flex items-center justify-center text-3xl font-black" aria-hidden="true">' + initial + '</div><div class="min-w-0"><h2 class="text-2xl font-black break-words">' + safeText(u.full_name || "Member") + '</h2><p class="text-sm text-slate-600 break-all">' + safeText(u.email || (currentUser && currentUser.email) || "") + '</p><div class="flex gap-2 flex-wrap mt-1"><span class="pill bg-green-100 text-green-800">' + (lvl > 0 ? safeText(cleanPlanName(u.membershipPlanName, lvl)) + " · " + levelLabel(lvl) : "FREE ACCOUNT") + '</span>' + (since ? '<span class="pill bg-slate-100">Member since ' + safeText(since) + '</span>' : "") + (u.location ? '<span class="pill bg-slate-100">📍 ' + safeText(u.location) + '</span>' : "") + '</div></div></div>' +
    (u.bio ? '<p class="text-sm mt-3 whitespace-pre-wrap break-words">' + safeText(u.bio) + '</p>' : "") +
    '<div class="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4 text-center">' +
    pfStat("🔥", s.streak, "Day streak") + pfStat("⭐", s.best, "Best streak") + pfStat("🎓", s.courses, "Courses done") + pfStat("🤝", s.refs, "Referrals") + '</div>' +
    '<div class="mt-4"><div class="flex justify-between text-sm"><b>Profile completeness</b><span class="font-black text-green-800">' + s.complete + '%</span></div><div class="w-full bg-slate-200 rounded-full h-3 mt-1"><div class="bg-green-600 h-3 rounded-full" style="width:' + s.complete + '%"></div></div>' + (s.complete < 100 ? '<p class="text-xs text-slate-500 mt-1">Add your phone, location and a short bio to complete your profile.</p>' : "") + '</div>' +
    '<h3 class="font-extrabold mt-5">🏅 Badges (' + earned.length + ' of ' + BADGES.length + ')</h3><div class="grid grid-cols-2 sm:grid-cols-3 gap-2 mt-2">' +
    BADGES.map(function (b) {
      const ok = b.test(s);
      return '<div class="border rounded-xl p-3 text-center ' + (ok ? "bg-amber-50 border-amber-300" : "bg-slate-50 opacity-60") + '"><div class="text-2xl" aria-hidden="true">' + (ok ? b.ic : "🔒") + '</div><p class="text-sm font-bold leading-tight">' + safeText(b.name) + '</p><p class="text-xs text-slate-500">' + safeText(b.how) + '</p></div>';
    }).join("") + '</div>';
  const f = function (id, v) { const el = document.getElementById(id); if (el && document.activeElement !== el) el.value = v || ""; };
  f("pfName", u.full_name); f("pfPhone", u.phone); f("pfLocation", u.location); f("pfBio", u.bio);
  renderStreakCard();
}
function pfStat(ic, n, lb) { return '<div class="rounded-xl bg-slate-50 border p-3"><div class="text-xl" aria-hidden="true">' + ic + '</div><div class="text-2xl font-black">' + Number(n).toLocaleString("en-NG") + '</div><div class="text-xs text-slate-500">' + lb + '</div></div>'; }

function renderStreakCard() {
  const el = document.getElementById("streakCard");
  if (!el || !userData) return;
  const s = pfStats();
  const next = [3, 7, 30, 100].find(function (n) { return n > s.streak; });
  el.innerHTML = '<b>🔥 Daily streak: ' + s.streak + ' day' + (s.streak === 1 ? "" : "s") + '</b>' +
    '<p class="text-xs text-slate-600">' + (s.claimedToday ? "You have checked in today. Come back tomorrow to keep it going." : (s.streak > 0 ? "Check in today to keep your streak alive." : "Check in today to start a streak.")) + (next ? " Next badge at " + next + " days." : "") + '</p>';
}

function pfClean(v, max) { return String(v || "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max); }
async function saveProfile() {
  if (!currentUser || !userData) return openAuth("login");
  const name = pfClean(document.getElementById("pfName").value, 60);
  const phone = String(document.getElementById("pfPhone").value || "").replace(/[\s()-]/g, "");
  const location = pfClean(document.getElementById("pfLocation").value, 60);
  const bio = String(document.getElementById("pfBio").value || "").replace(/[\u0000-\u0008<>]/g, "").trim().slice(0, 200);
  if (name.length < 2) return showNotice("pfMsg", "Please enter your full name.");
  if (phone && !/^\+?\d{10,15}$/.test(phone)) return showNotice("pfMsg", "Enter a valid phone number, for example 08012345678 or +2348012345678.");
  const btn = document.getElementById("pfSaveBtn");
  if (btn) btn.disabled = true;
  try {
    const upd = { full_name: name, phone: phone, location: location, bio: bio, profileUpdatedAt: serverTimestamp() };
    await db.collection("users").doc(currentUser.uid).update(upd);
    Object.assign(userData, { full_name: name, phone: phone, location: location, bio: bio });
    const g = document.getElementById("memberGreeting");
    if (g) g.textContent = name + " · " + (userData.email || currentUser.email || "");
    showNotice("pfMsg", "Profile saved.", "success");
    renderProfile();
  } catch (e) { showNotice("pfMsg", friendlyError(e)); }
  finally { if (btn) btn.disabled = false; }
}

/* ---------- membership benefits ---------- */
async function renderMembershipBenefits() {
  const el = document.getElementById("membershipBenefits");
  if (!el || !userData) return;
  if (!membershipPlans.length) { try { await loadMembershipPlans(); } catch (_) {} }
  let rewards = null; try { rewards = await getDailyRewardConfig(); } catch (_) {}
  const lvl = getUserLevel(userData), maxL = Math.min(5, lvl);
  const mats = (typeof materialDocsCache !== "undefined" ? materialDocsCache : []);
  const countFor = function (l) { return mats.filter(function (d) { return getMaterialMinLevel(d.data() || {}) <= l; }).length; };
  const plan = membershipPlans.find(function (p) { return getPlanLevel(p) === lvl; });
  const nextPlan = membershipPlans.find(function (p) { return getPlanLevel(p) > lvl; });
  const row = function (a, b) { return '<div class="flex justify-between gap-3 text-sm py-1 border-b last:border-0"><span class="text-slate-600">' + a + '</span><b class="text-right">' + b + '</b></div>'; };
  const paidAt = pfDate(userData.membershipPaidAt) || pfDate(userData.createdAt);
  let html = '<div class="border-2 border-green-200 rounded-2xl p-4 bg-green-50"><b>🎁 What you get now</b><div class="mt-2">' +
    row("Plan", safeText(cleanPlanName(userData.membershipPlanName, lvl)) + " (" + levelLabel(lvl) + ")") +
    (paidAt ? row(lvl > 0 ? "Member since" : "Joined", safeText(paidAt)) : "") +
    (rewards ? row("Daily check-in reward", rewards[maxL] + " points") : "") +
    (mats.length ? row("Courses unlocked", countFor(lvl) + " of " + mats.length) : "") +
    (lvl > 0 && plan ? row("Referral commission", "L1 " + money(getPlanCommission(plan).l1) + " · L2 " + money(getPlanCommission(plan).l2)) : row("Referral commission", "Upgrade to earn")) + '</div></div>';
  if (nextPlan) {
    const nl = getPlanLevel(nextPlan), nc = getPlanCommission(nextPlan);
    html += '<div class="border-2 border-amber-300 rounded-2xl p-4 bg-amber-50 mt-3"><b>⬆️ Next: ' + safeText(nextPlan.name) + ' · ' + money(nextPlan.priceNaira) + '</b><div class="mt-2">' +
      (rewards ? row("Daily check-in reward", rewards[Math.min(5, lvl)] + " → <span class='text-green-700'>" + rewards[Math.min(5, nl)] + " points</span>") : "") +
      (mats.length ? row("Courses unlocked", countFor(lvl) + " → <span class='text-green-700'>" + countFor(nl) + " of " + mats.length + "</span>") : "") +
      row("Referral commission", "L1 " + money(nc.l1) + " · L2 " + money(nc.l2)) + '</div>' +
      '<button type="button" class="btn btn-green w-full mt-3" onclick="payMembership(\'' + safeText(nextPlan.id) + '\')">Upgrade to ' + safeText(nextPlan.name) + '</button></div>';
  } else if (membershipPlans.length) html += '<p class="text-sm text-green-800 font-bold mt-3">🎉 You are on the highest plan.</p>';
  el.innerHTML = html;
  loadTestimonials();
}

/* ---------- testimonials ---------- */
function tsName(u) {
  const parts = String(u.full_name || "Member").trim().split(/\s+/);
  return parts[0] + (parts.length > 1 ? " " + parts[parts.length - 1].charAt(0).toUpperCase() + "." : "");
}
function tsStars(n) { n = Math.max(1, Math.min(5, Number(n) || 5)); return "★★★★★".slice(0, n) + "☆☆☆☆☆".slice(0, 5 - n); }

async function loadTestimonials() {
  const list = document.getElementById("testimonialList"), mine = document.getElementById("myTestimonial");
  if (!list || !currentUser) return;
  try {
    const snap = await db.collection("testimonials").where("status", "==", "approved").get();
    const rows = snap.docs.map(function (d) { return Object.assign({ id: d.id }, d.data() || {}); }).sort(function (a, b) { return (b.createdAt && b.createdAt.toMillis ? b.createdAt.toMillis() : 0) - (a.createdAt && a.createdAt.toMillis ? a.createdAt.toMillis() : 0); }).slice(0, 12);
    list.innerHTML = rows.length ? rows.map(function (t) {
      return '<figure class="border rounded-xl p-3 bg-white"><div class="text-amber-500" aria-label="' + (Number(t.rating) || 5) + ' out of 5 stars">' + tsStars(t.rating) + '</div><blockquote class="text-sm mt-1 whitespace-pre-wrap break-words">“' + safeText(t.text) + '”</blockquote><figcaption class="text-xs text-slate-500 mt-1">— ' + safeText(t.name || "Member") + (t.plan ? " · " + safeText(t.plan) : "") + '</figcaption></figure>';
    }).join("") : '<p class="text-sm text-slate-500">No member stories yet. Be the first to share yours.</p>';
  } catch (e) { list.innerHTML = '<p class="text-sm text-slate-500">Member stories are not available right now.</p>'; }
  try {
    const own = await db.collection("testimonials").doc(currentUser.uid).get();
    const t = own.exists ? own.data() : null;
    if (mine) mine.innerHTML = t ? '<p class="text-sm rounded-xl p-3 ' + (t.status === "approved" ? "bg-green-50" : t.status === "rejected" ? "bg-red-50" : "bg-amber-50") + '">Your story is <b>' + (t.status === "approved" ? "published" : t.status === "rejected" ? "not published" : "waiting for review") + '</b>. You can edit it below and send it again.</p>' : "";
    if (t && document.getElementById("tsText") && !document.getElementById("tsText").value) { document.getElementById("tsText").value = t.text || ""; document.getElementById("tsRating").value = String(t.rating || 5); }
  } catch (_) {}
}
async function submitTestimonial() {
  if (!currentUser || !userData) return openAuth("login");
  const text = pfClean(document.getElementById("tsText").value, 400);
  const rating = Math.max(1, Math.min(5, Number(document.getElementById("tsRating").value) || 5));
  if (getUserLevel(userData) < 1) return showNotice("tsMsg", "Stories can be shared by paid members.");
  if (text.length < 20) return showNotice("tsMsg", "Please write at least 20 characters.");
  try {
    await db.collection("testimonials").doc(currentUser.uid).set({
      uid: currentUser.uid, name: tsName(userData), plan: cleanPlanName(userData.membershipPlanName, getUserLevel(userData)),
      text: text, rating: rating, status: "pending", createdAt: serverTimestamp()
    });
    showNotice("tsMsg", "Thank you! Your story will appear after the admin reviews it.", "success");
    loadTestimonials();
  } catch (e) { showNotice("tsMsg", friendlyError(e)); }
}

/* ---------- admin moderation ---------- */
const tsAdmin = { rows: [], filter: "pending" };
async function loadAdminTestimonials() {
  const box = document.getElementById("adminTestimonials");
  if (!box || !(userData && userData.is_admin === true)) return;
  try {
    const snap = await db.collection("testimonials").get();
    tsAdmin.rows = snap.docs.map(function (d) { return Object.assign({ id: d.id }, d.data() || {}); }).sort(function (a, b) { return (b.createdAt && b.createdAt.toMillis ? b.createdAt.toMillis() : 0) - (a.createdAt && a.createdAt.toMillis ? a.createdAt.toMillis() : 0); });
    renderAdminTestimonials();
  } catch (e) { box.innerHTML = '<p class="text-sm text-red-600">Could not load stories. Check the Firestore rules for <b>testimonials</b> (see the README).</p>'; }
}
function setTsFilter(f) { tsAdmin.filter = f; renderAdminTestimonials(); }
function renderAdminTestimonials() {
  const box = document.getElementById("adminTestimonials"), bar = document.getElementById("tsFilters");
  if (!box) return;
  const cnt = function (s) { return tsAdmin.rows.filter(function (t) { return (t.status || "pending") === s; }).length; };
  const tabs = [["pending", "Pending (" + cnt("pending") + ")"], ["approved", "Published (" + cnt("approved") + ")"], ["rejected", "Rejected (" + cnt("rejected") + ")"]];
  if (bar) bar.innerHTML = tabs.map(function (x) { return '<button type="button" class="pill ' + (tsAdmin.filter === x[0] ? "bg-green-700 text-white" : "bg-slate-100") + '" onclick="setTsFilter(\'' + x[0] + '\')">' + x[1] + '</button>'; }).join("");
  const rows = tsAdmin.rows.filter(function (t) { return (t.status || "pending") === tsAdmin.filter; });
  if (!rows.length) { box.innerHTML = '<p class="text-sm text-slate-500">Nothing here.</p>'; return; }
  box.innerHTML = rows.map(function (t) {
    const id = safeText(t.id);
    return '<div class="border rounded-xl p-3 bg-white"><div class="flex justify-between gap-2 flex-wrap"><b>' + safeText(t.name || "Member") + (t.plan ? " · " + safeText(t.plan) : "") + '</b><span class="text-amber-500">' + tsStars(t.rating) + '</span></div><p class="text-sm mt-1 whitespace-pre-wrap break-words">' + safeText(t.text) + '</p><div class="flex gap-2 mt-2 flex-wrap">' +
      (t.status !== "approved" ? '<button type="button" class="btn btn-green !py-2 text-sm" onclick="reviewTestimonial(\'' + id + '\',\'approved\')">Publish</button>' : "") +
      (t.status !== "rejected" ? '<button type="button" class="btn btn-light !py-2 text-sm" onclick="reviewTestimonial(\'' + id + '\',\'rejected\')">Reject</button>' : "") +
      '<button type="button" class="btn btn-light !py-2 text-sm" onclick="deleteTestimonial(\'' + id + '\')">Delete</button></div></div>';
  }).join("");
}
async function reviewTestimonial(id, status) {
  if (!(userData && userData.is_admin === true)) return;
  try {
    await db.collection("testimonials").doc(id).update({ status: status, reviewedAt: serverTimestamp(), reviewedBy: currentUser.uid });
    const t = tsAdmin.rows.find(function (r) { return r.id === id; });
    logAudit("testimonial_review", "Member story " + (status === "approved" ? "published" : "rejected") + ": " + (t ? t.name : id), { story: id, status: status });
    if (t && t.uid && status === "approved") sendNotification(t.uid, "⭐ Your story is live", "Thank you for sharing your story. It is now visible to members.");
    loadAdminTestimonials();
  } catch (e) { alert(friendlyError(e)); }
}
async function deleteTestimonial(id) {
  if (!(userData && userData.is_admin === true) || !confirm("Delete this story permanently?")) return;
  try { await db.collection("testimonials").doc(id).delete(); logAudit("testimonial_review", "Member story deleted", { story: id, status: "deleted" }); loadAdminTestimonials(); } catch (e) { alert(friendlyError(e)); }
}
