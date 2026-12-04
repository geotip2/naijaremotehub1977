"use strict";
/*
  Course progress: members mark an unlocked course as completed, see "X of Y completed",
  can print a certificate for each completed course, and earn an optional points reward
  (set per course by the admin as "completion_points"), paid once per course.

  Stored on the member's own user document (no new collection needed):
    courseProgress.<materialId>  = { at: <ms>, title }
    courseRewarded.<materialId>  = points paid (stays even if the member un-marks, so the reward is never paid twice)
*/
let materialDocsCache = [];
let courseSig = "";

function cpId(id) { return String(id || "").replace(/[^A-Za-z0-9_-]/g, ""); }
function cpDone(id) { const p = (userData && userData.courseProgress) || {}; return p[id] || null; }
function cpReward(m) { const n = Math.floor(Number(m && m.completion_points || 0)); return n > 0 ? n : 0; }
function cpDate(ms) {
  if (!ms) return "";
  try { return new Date(ms).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Lagos" }); }
  catch (_) { return new Date(ms).toLocaleDateString(); }
}
function cpUnlocked(doc) {
  const m = doc.data() || {};
  return getUserLevel(userData) >= getMaterialMinLevel(m) || !!myUnlocksMap[doc.id];
}
function cpSignature() {
  const keys = Object.keys((userData && userData.courseProgress) || {}).sort().join(",");
  return keys + "|" + getUserLevel(userData || {}) + "|" + Object.keys(myUnlocksMap || {}).sort().join(",");
}

/* Called by the live user listener; only redraws when progress or access really changed. */
function refreshCourses() {
  if (!materialDocsCache.length || !userData) return;
  if (cpSignature() !== courseSig) renderMaterials();
}

function renderCourseSummary() {
  const el = document.getElementById("courseProgressSummary");
  if (!el) return;
  const avail = materialDocsCache.filter(cpUnlocked);
  if (!avail.length) { el.innerHTML = ""; return; }
  const done = avail.filter(function (d) { return cpDone(d.id); }).length;
  const pct = Math.round(done / avail.length * 100);
  const earned = Object.keys((userData && userData.courseRewarded) || {}).reduce(function (s, k) { return s + Number(userData.courseRewarded[k] || 0); }, 0);
  const msg = done === avail.length ? "🎉 You have completed every course available to you." : "Keep going: finish a course, then tap “Mark as completed”.";
  el.innerHTML = '<div class="border rounded-2xl p-4 bg-green-50"><div class="flex justify-between items-center gap-2"><b>📈 Your learning progress</b><span class="font-black text-green-800">' + pct + '%</span></div>' +
    '<div class="w-full bg-white rounded-full h-3 mt-2 border"><div class="bg-green-600 h-3 rounded-full" style="width:' + pct + '%"></div></div>' +
    '<p class="text-sm mt-2"><b>' + done + '</b> of <b>' + avail.length + '</b> available course' + (avail.length === 1 ? "" : "s") + ' completed' + (earned > 0 ? ' · <b>' + earned.toLocaleString("en-NG") + '</b> points earned from courses' : "") + '</p>' +
    '<p class="text-xs text-slate-600 mt-1">' + msg + '</p></div>';
}

/* Replaces the old renderMaterials (which lived in admin.js). Same cards, plus completion. */
function renderMaterials(docs) {
  const c = document.getElementById("materialsGrid");
  if (!c) return;
  if (docs) materialDocsCache = docs.filter(function (doc) { return !((doc.data() || {}).is_text_lesson === true); });
  docs = materialDocsCache;
  courseSig = cpSignature();
  renderCourseSummary();
  if (!docs.length) { c.innerHTML = '<p>No learning materials yet.</p>'; return; }
  const myLevel = getUserLevel(userData);
  c.innerHTML = docs.map(function (doc) {
    const m = doc.data() || {}, minL = getMaterialMinLevel(m), free = minL === 0, hasUnlock = !!myUnlocksMap[doc.id], unlocked = myLevel >= minL || hasUnlock;
    const pc = getMaterialPointsCost(m);
    const needLabel = minL === 0 ? "FREE" : minL === 1 ? "PAID - Level 1+" : minL === 2 ? "PRO - Level 2+" : "PREMIUM - Level 3+";
    const done = cpDone(doc.id), reward = cpReward(m), id = cpId(doc.id);
    const rewardPaid = Number(((userData && userData.courseRewarded) || {})[doc.id] || 0);
    let actions = "";
    if (unlocked) {
      actions = '<button type="button" class="btn btn-green w-full" onclick="openCourseMaterial(\\'' + id + '\\')">📖 Open Course</button><div id="courseContent_' + id + '" class="mt-2 space-y-2"></div>' +
        (hasUnlock ? '<p class="text-xs text-green-700 font-bold mt-2">✅ Unlocked with Points - 7 days</p>' : "");
      if (done) {
        actions += '<div class="rounded-xl bg-green-50 border border-green-200 p-3 text-sm mt-2"><b>✅ Completed</b>' + (done.at ? " on " + safeText(cpDate(done.at)) : "") + (rewardPaid > 0 ? " · +" + rewardPaid.toLocaleString("en-NG") + " points earned" : "") + '</div>' +
          '<div class="flex gap-2 mt-2"><button type="button" class="btn btn-light flex-1 !py-2 text-sm" onclick="courseCertificate(\'' + id + '\')">🏆 Certificate</button>' +
          '<button type="button" class="btn btn-light !py-2 text-sm" onclick="undoCourseComplete(\'' + id + '\')">Undo</button></div>';
      } else {
        actions += '<button type="button" class="btn btn-yellow w-full mt-2" onclick="markCourseComplete(\'' + id + '\')">✔ Mark as completed' + (reward > 0 && !rewardPaid ? " (+" + reward.toLocaleString("en-NG") + " pts)" : "") + '</button>';
      }
    } else {
      actions = '<div class="rounded-xl p-4 text-center text-sm bg-slate-100">🔒 ' + needLabel + ' only.</div>' +
        (pc > 0 ? '<button class="btn btn-yellow w-full mt-2" onclick="unlockMaterialWithPoints(\'' + id + '\',' + pc + ',\'' + safeText(m.title || "Course").replace(/'/g, "") + '\')">🔓 Unlock with ' + pc + ' Points - 7 days</button>'
          : '<p class="text-xs text-slate-500 mt-2">Upgrade to Level ' + minL + ' to unlock.</p>');
    }
    return '<article class="bg-white rounded-2xl p-5 shadow-soft flex flex-col"><div class="flex gap-2 flex-wrap"><span class="pill ' + (free ? "bg-green-100 text-green-800" : "bg-amber-100 text-amber-900") + '">' + needLabel + ' - ' + safeText(m.category || "General") + '</span>' +
      (unlocked && done ? '<span class="pill bg-green-700 text-white">✅ Completed</span>' : "") + '</div>' +
      '<h3 class="font-extrabold text-lg mt-3">' + safeText(m.title || "Material") + '</h3><p class="text-sm text-slate-600 mt-2 whitespace-pre-wrap flex-1">' + safeText(m.description || "") + '</p>' +
      (pc > 0 && !unlocked ? '<p class="text-xs font-bold text-amber-700 mt-2">Or unlock with ' + pc + ' Points</p>' : "") +
      '<div class="mt-4 space-y-2">' + actions + '</div></article>';
  }).join("");
}

async function markCourseComplete(id) {
  if (!currentUser || !userData) return openAuth("login");
  const doc = materialDocsCache.find(function (d) { return d.id === id; });
  if (!doc) return alert("Course not found. Please refresh the page.");
  if (!cpUnlocked(doc)) return alert("Unlock this course first.");
  const m = doc.data() || {}, title = m.title || "Course", reward = cpReward(m);
  const ref = db.collection("users").doc(currentUser.uid);
  let paid = 0, already = false;
  try {
    await db.runTransaction(async function (tx) {
      const s = await tx.get(ref);
      const u = s.data() || {};
      paid = 0;
      if (u.courseProgress && u.courseProgress[id]) { already = true; return; }
      const upd = {};
      upd["courseProgress." + id] = { at: Date.now(), title: title };
      if (reward > 0 && !(u.courseRewarded && u.courseRewarded[id])) {
        upd.points_balance = Number(u.points_balance || 0) + reward;
        upd["courseRewarded." + id] = reward;
        paid = reward;
      }
      tx.update(ref, upd);
    });
  } catch (e) { return alert(friendlyError(e)); }
  if (already) { renderMaterials(); return; }
  // keep the screen in step right away (the live listener will confirm it)
  userData.courseProgress = Object.assign({}, userData.courseProgress || {}); userData.courseProgress[id] = { at: Date.now(), title: title };
  if (paid > 0) {
    userData.points_balance = Number(userData.points_balance || 0) + paid;
    userData.courseRewarded = Object.assign({}, userData.courseRewarded || {}); userData.courseRewarded[id] = paid;
    db.collection("transactions").add({ uid: currentUser.uid, email: cleanEmail(currentUser.email), type: "course_completion", amountNaira: 0, points: paid, material_id: id, material_title: title, createdAt: serverTimestamp() })
      .then(function () { if (typeof loadMyTransactions === "function") loadMyTransactions(); }).catch(function () {});
  }
  renderMaterials();
  alert(paid > 0 ? "🎉 Course completed! +" + paid.toLocaleString("en-NG") + " points added to your balance." : "✅ Course marked as completed.");
}

async function undoCourseComplete(id) {
  if (!currentUser || !userData || !cpDone(id)) return;
  if (!confirm("Remove the completed mark from this course? Points already earned from it stay with you, and you will not earn them again.")) return;
  try {
    await db.collection("users").doc(currentUser.uid).update({ ["courseProgress." + id]: firebase.firestore.FieldValue.delete() });
    const p = Object.assign({}, userData.courseProgress || {}); delete p[id]; userData.courseProgress = p;
    renderMaterials();
  } catch (e) { alert(friendlyError(e)); }
}

function courseCertificate(id) {
  const done = cpDone(id);
  if (!userData || !done) return alert("Mark the course as completed first.");
  const doc = materialDocsCache.find(function (d) { return d.id === id; });
  const title = safeText((doc && (doc.data() || {}).title) || done.title || "Course");
  const name = safeText(userData.full_name || "Member");
  const date = safeText(new Date(done.at || Date.now()).toLocaleDateString("en-NG", { day: "numeric", month: "long", year: "numeric" }));
  const w = window.open("", "_blank");
  if (!w) return alert("Please allow pop-ups to open your certificate.");
  w.document.write('<html><head><title>Certificate</title><style>body{font-family:Arial;text-align:center;padding:60px}.box{border:8px double #15803d;padding:50px}h1{color:#15803d}</style></head><body><div class="box"><h2>🏆 NaijaRemoteHub</h2><h1>Certificate of Completion</h1><p>This certifies that</p><h2>' + name + '</h2><p>has successfully completed the course</p><h3>' + title + '</h3><p>' + date + '</p><button onclick="window.print()">Print Certificate</button></div></body></html>');
  w.document.close();
}

async function openCourseMaterial(id) {
  const box = document.getElementById("courseContent_" + id);
  const doc = materialDocsCache.find(function (d) { return d.id === id; });
  if (!box || !doc) return;
  if (!cpUnlocked(doc)) { box.textContent = "Upgrade or unlock this course to access its materials."; return; }
  box.textContent = "Loading course materials…";
  try {
    const snap = await db.collection("materials").doc(id).get();
    if (!snap.exists) throw new Error("Course materials are not available.");
    const m = snap.data() || {};
    const links = [];
    if (m.video_url && safeUrl(m.video_url) !== "#") links.push('<a class="btn btn-green block text-center" href="' + safeText(safeUrl(m.video_url)) + '" target="_blank" rel="noopener noreferrer">▶ Watch Video</a>');
    if (m.pdf_url && safeUrl(m.pdf_url) !== "#") links.push('<a class="btn btn-light block text-center" href="' + safeText(safeUrl(m.pdf_url)) + '" target="_blank" rel="noopener noreferrer">📄 Download PDF</a>');
    if (m.content) links.push('<div class="rounded-xl bg-slate-50 p-3 text-sm whitespace-pre-wrap">' + safeText(m.content) + '</div>');
    box.innerHTML = links.length ? links.join("") : '<p class="text-sm text-slate-500">No course files have been added yet.</p>';
  } catch (e) {
    box.textContent = friendlyError(e);
  }
}
