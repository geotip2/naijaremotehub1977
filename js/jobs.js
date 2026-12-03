"use strict";
/*
  Job board. Admin posts remote jobs (Admin -> Jobs); members browse, search, save and apply
  (Dashboard -> Jobs). Collection "jobs":
    title, company, category, type, location, pay, description, apply_to (link or email),
    deadline ("YYYY-MM-DD", optional), min_level (0 = everyone, 1 = paid members),
    featured, active, createdAt
  A member's saved and applied jobs are kept on their own user document:
    savedJobs.<jobId> = true, appliedJobs.<jobId> = <ms>
*/
const JOB_CATEGORIES = ["Customer Support", "Virtual Assistant", "Writing & Content", "Design", "Development", "Marketing & Social Media", "Data Entry", "Sales", "Other"];
const JOB_TYPES = ["Full-time", "Part-time", "Contract", "Gig / Freelance", "Internship"];
const jobState = { all: [], q: "", cat: "all", type: "all", saved: false, limit: 12, adminAll: [], loaded: false };

function jbToday() { return new Date().toISOString().slice(0, 10); }
function jbMs(t) { return t && t.toMillis ? t.toMillis() : 0; }
function jbOpen(j) { return j.active !== false && (!j.deadline || String(j.deadline) >= jbToday()); }
function jbSort(a, b) { return (b.featured === true) - (a.featured === true) || jbMs(b.createdAt) - jbMs(a.createdAt); }
function jbDate(ms) {
  if (!ms) return "";
  try { return new Date(ms).toLocaleDateString("en-NG", { day: "numeric", month: "short", timeZone: "Africa/Lagos" }); } catch (_) { return ""; }
}
function jbTarget(v) {
  v = String(v || "").trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return "mailto:" + v;
  const u = safeUrl(v);
  return u && u !== "#" ? u : "";
}

/* ---------- member ---------- */
async function loadJobs() {
  const box = document.getElementById("jobsList");
  if (!box || !currentUser) return;
  try {
    const snap = await db.collection("jobs").get();
    jobState.all = snap.docs.map(function (d) { return Object.assign({ id: d.id }, d.data() || {}); }).filter(jbOpen).sort(jbSort);
    jobState.loaded = true;
    renderJobs();
  } catch (e) {
    box.innerHTML = '<div class="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700">Jobs could not be loaded ("' + safeText((e && e.code) || "error") + '"). <button type="button" class="underline font-bold" onclick="loadJobs()">Try again</button></div>';
  }
}
function setJobFilter(key, val) { jobState[key] = val; jobState.limit = 12; renderJobs(); }
function jobsMore() { jobState.limit += 12; renderJobs(); }

function renderJobs() {
  const box = document.getElementById("jobsList");
  if (!box || !userData) return;
  const saved = userData.savedJobs || {}, applied = userData.appliedJobs || {}, lvl = getUserLevel(userData);
  const cats = Array.from(new Set(jobState.all.map(function (j) { return j.category || "Other"; }))).sort();
  const catSel = document.getElementById("jobCat");
  if (catSel) { catSel.innerHTML = '<option value="all">All categories</option>' + cats.map(function (c) { return '<option value="' + safeText(c) + '"' + (jobState.cat === c ? " selected" : "") + '>' + safeText(c) + '</option>'; }).join(""); }
  const savedBtn = document.getElementById("jobSavedBtn");
  if (savedBtn) { savedBtn.className = "pill " + (jobState.saved ? "bg-green-700 text-white" : "bg-slate-100"); savedBtn.textContent = "★ Saved (" + Object.keys(saved).filter(function (k) { return jobState.all.some(function (j) { return j.id === k; }); }).length + ")"; }
  const q = jobState.q.toLowerCase();
  const rows = jobState.all.filter(function (j) {
    if (jobState.saved && !saved[j.id]) return false;
    if (jobState.cat !== "all" && (j.category || "Other") !== jobState.cat) return false;
    if (jobState.type !== "all" && j.type !== jobState.type) return false;
    return !q || [j.title, j.company, j.category, j.location, j.description].join(" ").toLowerCase().indexOf(q) !== -1;
  });
  if (!jobState.all.length) { box.innerHTML = '<p class="text-sm text-slate-500">No jobs posted yet. Check back soon.</p>'; return; }
  if (!rows.length) { box.innerHTML = '<p class="text-sm text-slate-500">No jobs match your search.</p>'; return; }
  const shown = rows.slice(0, jobState.limit);
  box.innerHTML = '<div class="grid md:grid-cols-2 gap-3">' + shown.map(function (j) {
    const id = safeText(j.id), locked = Number(j.min_level || 0) > lvl, isSaved = !!saved[j.id], done = applied[j.id];
    const apply = locked
      ? '<div class="rounded-xl bg-slate-100 p-3 text-center text-sm">🔒 For paid members. <button type="button" class="underline font-bold" onclick="showDashTab(\'dashMembership\')">Upgrade to apply</button></div>'
      : '<button type="button" class="btn btn-green flex-1 !py-2" onclick="applyJob(\'' + id + '\')">' + (done ? "Open again" : "Apply now") + '</button>';
    return '<article class="bg-white rounded-2xl p-4 shadow-soft border flex flex-col ' + (j.featured ? "border-amber-300" : "") + '"><div class="flex gap-1 flex-wrap">' +
      (j.featured ? '<span class="pill bg-amber-100 text-amber-900">⭐ Featured</span>' : "") + '<span class="pill bg-green-100 text-green-800">' + safeText(j.type || "Remote") + '</span><span class="pill bg-slate-100">' + safeText(j.category || "Other") + '</span>' + (done ? '<span class="pill bg-blue-100 text-blue-800">Applied</span>' : "") + '</div>' +
      '<h3 class="font-extrabold mt-2 break-words">' + safeText(j.title) + '</h3><p class="text-sm text-slate-600">' + safeText(j.company || "") + (j.location ? " · 📍 " + safeText(j.location) : "") + '</p>' +
      (j.pay ? '<p class="text-sm font-bold text-green-800 mt-1">💰 ' + safeText(j.pay) + '</p>' : "") +
      '<details class="mt-2 text-sm flex-1"><summary class="cursor-pointer text-green-700 font-bold">Details</summary><p class="mt-1 whitespace-pre-wrap break-words text-slate-700">' + safeText(j.description || "No description.") + '</p></details>' +
      '<p class="text-xs text-slate-400 mt-2">Posted ' + safeText(jbDate(jbMs(j.createdAt))) + (j.deadline ? " · Closes " + safeText(j.deadline) : "") + '</p>' +
      '<div class="flex gap-2 mt-3">' + apply + '<button type="button" class="btn btn-light !py-2" aria-label="' + (isSaved ? "Remove from saved" : "Save job") + '" onclick="toggleSaveJob(\'' + id + '\')">' + (isSaved ? "★" : "☆") + '</button></div></article>';
  }).join("") + '</div>' + (rows.length > shown.length ? '<button type="button" class="btn btn-light w-full !py-2 text-sm mt-3" onclick="jobsMore()">Show more (' + (rows.length - shown.length) + ')</button>' : "");
}

async function toggleSaveJob(id) {
  if (!currentUser || !userData) return;
  const on = !(userData.savedJobs && userData.savedJobs[id]);
  try {
    await db.collection("users").doc(currentUser.uid).update({ ["savedJobs." + id]: on ? true : firebase.firestore.FieldValue.delete() });
    const m = Object.assign({}, userData.savedJobs || {}); if (on) m[id] = true; else delete m[id]; userData.savedJobs = m;
    renderJobs();
  } catch (e) { alert(friendlyError(e)); }
}
async function applyJob(id) {
  if (!currentUser || !userData) return openAuth("login");
  const j = jobState.all.find(function (x) { return x.id === id; });
  if (!j) return;
  if (Number(j.min_level || 0) > getUserLevel(userData)) return alert("This job is for paid members.");
  const t = jbTarget(j.apply_to);
  if (!t) return alert("This job has no valid application link. Please contact support.");
  window.open(t, "_blank", "noopener");
  if (!(userData.appliedJobs && userData.appliedJobs[id])) {
    try {
      await db.collection("users").doc(currentUser.uid).update({ ["appliedJobs." + id]: Date.now() });
      userData.appliedJobs = Object.assign({}, userData.appliedJobs || {}); userData.appliedJobs[id] = Date.now();
      renderJobs();
    } catch (_) {}
  }
}

/* ---------- admin ---------- */
function initJobForm() {
  const c = document.getElementById("jobFormCategory"), t = document.getElementById("jobFormType");
  if (c && !c.options.length) c.innerHTML = JOB_CATEGORIES.map(function (x) { return "<option>" + safeText(x) + "</option>"; }).join("");
  if (t && !t.options.length) t.innerHTML = JOB_TYPES.map(function (x) { return "<option>" + safeText(x) + "</option>"; }).join("");
}
async function postJob(e) {
  if (e && e.preventDefault) e.preventDefault();
  if (!(userData && userData.is_admin === true)) return showNotice("jobMsg", "Admin only.");
  const g = function (id) { return (document.getElementById(id).value || "").trim(); };
  const title = g("jobFormTitle"), apply_to = g("jobFormApply");
  if (title.length < 3) return showNotice("jobMsg", "Enter the job title.");
  if (!jbTarget(apply_to)) return showNotice("jobMsg", "Enter a valid application link (https://…) or email address.");
  const deadline = g("jobFormDeadline");
  const data = {
    title: title.slice(0, 120), company: g("jobFormCompany").slice(0, 80), category: g("jobFormCategory"), type: g("jobFormType"),
    location: g("jobFormLocation").slice(0, 80), pay: g("jobFormPay").slice(0, 80), description: g("jobFormDesc").slice(0, 3000),
    apply_to: apply_to.slice(0, 300), deadline: deadline, min_level: Number(document.getElementById("jobFormLevel").value) || 0,
    featured: document.getElementById("jobFormFeatured").checked, active: true, createdAt: serverTimestamp(), createdBy: currentUser.uid
  };
  try {
    await db.collection("jobs").add(data);
    logAudit("job_posted", "Job posted: " + data.title, { company: data.company, category: data.category });
    document.getElementById("jobForm").reset();
    showNotice("jobMsg", "Job posted.", "success");
    loadAdminJobs();
  } catch (err) { showNotice("jobMsg", friendlyError(err)); }
}
async function loadAdminJobs() {
  const box = document.getElementById("adminJobsList");
  if (!box || !(userData && userData.is_admin === true)) return;
  initJobForm();
  try {
    const snap = await db.collection("jobs").get();
    jobState.adminAll = snap.docs.map(function (d) { return Object.assign({ id: d.id }, d.data() || {}); }).sort(jbSort);
    renderAdminJobs();
  } catch (e) { box.innerHTML = '<p class="text-sm text-red-600">Could not load jobs. Check the Firestore rules for <b>jobs</b>.</p>'; }
}
function renderAdminJobs() {
  const box = document.getElementById("adminJobsList");
  if (!box) return;
  const rows = jobState.adminAll;
  if (!rows.length) { box.innerHTML = '<p class="text-sm text-slate-500">No jobs yet.</p>'; return; }
  box.innerHTML = rows.map(function (j) {
    const id = safeText(j.id), open = jbOpen(j);
    return '<div class="border rounded-xl p-3 bg-white"><div class="flex justify-between gap-2 flex-wrap"><b class="break-words">' + safeText(j.title) + '</b><span class="pill ' + (open ? "bg-green-100 text-green-800" : "bg-slate-200 text-slate-700") + '">' + (j.active === false ? "Hidden" : open ? "Live" : "Expired") + '</span></div><p class="text-xs text-slate-500">' + safeText(j.company || "") + ' · ' + safeText(j.category || "") + ' · ' + safeText(j.type || "") + (j.deadline ? " · closes " + safeText(j.deadline) : "") + (Number(j.min_level) > 0 ? " · paid only" : "") + '</p>' +
      '<div class="flex gap-2 flex-wrap mt-2"><button type="button" class="btn btn-light !py-1 text-xs" onclick="adminJobToggle(\'' + id + '\',\'active\')">' + (j.active === false ? "Show" : "Hide") + '</button><button type="button" class="btn btn-light !py-1 text-xs" onclick="adminJobToggle(\'' + id + '\',\'featured\')">' + (j.featured ? "Unfeature" : "⭐ Feature") + '</button><button type="button" class="btn btn-light !py-1 text-xs" onclick="adminJobDelete(\'' + id + '\')">Delete</button></div></div>';
  }).join("");
}
async function adminJobToggle(id, field) {
  if (!(userData && userData.is_admin === true)) return;
  const j = jobState.adminAll.find(function (x) { return x.id === id; });
  if (!j) return;
  const val = field === "active" ? (j.active === false) : !j.featured;
  try { await db.collection("jobs").doc(id).update({ [field]: val }); loadAdminJobs(); } catch (e) { alert(friendlyError(e)); }
}
async function adminJobDelete(id) {
  if (!(userData && userData.is_admin === true) || !confirm("Delete this job permanently?")) return;
  const j = jobState.adminAll.find(function (x) { return x.id === id; });
  try { await db.collection("jobs").doc(id).delete(); logAudit("job_deleted", "Job deleted: " + (j ? j.title : id), { job: id }); loadAdminJobs(); } catch (e) { alert(friendlyError(e)); }
}
