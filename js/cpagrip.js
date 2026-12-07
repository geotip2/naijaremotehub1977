"use strict";

// CPAGrip Earn Hub is isolated from the existing points and naira wallets.
// Only the server-side CPAGrip postback can create survey earnings.
const cpaState = { points: 0, rate: 0.1, min: 1000, api: "/api" };

async function loadCpaEarnHub() {
  const balanceEl = document.getElementById("cpaSurveyPoints");
  const wallEl = document.getElementById("cpaOfferWall");
  const statusEl = document.getElementById("cpaEarnStatus");
  if (!currentUser || !balanceEl || !wallEl) return;

  balanceEl.textContent = "Loading…";
  wallEl.innerHTML = '<p class="text-sm text-slate-500">Loading offer wall…</p>';
  try {
    const [earningsSnap, settingsSnap] = await Promise.all([
      db.collection("survey_earnings").doc(currentUser.uid).get(),
      db.collection("settings").doc("cpagrip").get()
    ]);
    const earnings = earningsSnap.exists ? earningsSnap.data() : {};
    const settings = settingsSnap.exists ? settingsSnap.data() : {};
    cpaState.points = Number(earnings.availablePoints || 0);
    cpaState.rate = Number(settings.nairaPerPoint || 0.1);
    cpaState.min = Math.max(1, Number(settings.minConvertPoints || 1000));
    cpaState.api = String(settings.apiBase || "/api").replace(/\/+$/, "");
    balanceEl.textContent = cpaState.points.toLocaleString("en-NG");
    const info = document.getElementById("cpaConvertInfo");
    if (info) info.textContent = "1 point = ₦" + cpaState.rate + " · minimum " + cpaState.min.toLocaleString("en-NG") + " points" + (cpaState.points < 0 ? " · your balance is negative after a reversed offer" : "") + ".";
    loadCpaHistory();
    const enabled = settings.enabled !== false;
    if (statusEl) statusEl.textContent = enabled
      ? "Complete eligible CPAGrip offers to earn survey rewards. Rewards are credited after CPAGrip confirms a conversion."
      : "The Earn Hub is temporarily unavailable.";

    if (!enabled) {
      wallEl.innerHTML = '<div class="rounded-xl bg-amber-50 border border-amber-200 p-4 text-sm">The offer wall is temporarily unavailable. Please check again later.</div>';
      return;
    }

    // This is the exact JavaScript embed supplied for the saved CPAGrip wall.
    // Keep it in a sandboxed frame so the provider's anti-adblock fallback
    // cannot navigate the main NaijaRemoteHub page.
    const scriptUrl = new URL("https://trianglerockers.com/script_include.php");
    scriptUrl.searchParams.set("id", "1923363");
    scriptUrl.searchParams.set("tracking_id", currentUser.uid);

    const frame = document.createElement("iframe");
    frame.title = "CPAGrip Offer Wall";
    frame.loading = "lazy";
    frame.referrerPolicy = "strict-origin-when-cross-origin";
    frame.setAttribute("sandbox", "allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox");
    frame.className = "w-full rounded-xl border bg-white";
    frame.style.minHeight = "720px";
    frame.style.width = "100%";
    frame.srcdoc = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;min-height:100%;font-family:system-ui,sans-serif}body{padding:8px;box-sizing:border-box}</style>
</head>
<body>
<script>var lck = false;<\/script>
<script src="${scriptUrl.toString()}"><\/script>
<script>if(!lck){document.body.innerHTML='<p style="padding:12px;color:#475569">The offer wall could not load. Please check your browser settings and try again.</p>'; }<\/script>
<noscript>Please enable JavaScript to access this page.</noscript>
</body>
</html>`;
    wallEl.replaceChildren(frame);
  } catch (error) {
    console.error("CPAGrip Earn Hub load failed:", error);
    wallEl.innerHTML = '<p class="text-sm text-red-600">The Earn Hub could not be loaded. Please refresh.</p>';
    if (statusEl) statusEl.textContent = "Unable to load CPA information.";
  }
}


function cpaAgo(ts) {
  try { return ts && ts.toDate ? ts.toDate().toLocaleString("en-NG", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Africa/Lagos" }) : ""; }
  catch (_) { return ""; }
}

async function loadCpaHistory() {
  const box = document.getElementById("cpaHistory");
  if (!box || !currentUser) return;
  try {
    const snap = await db.collection("survey_earnings_ledger").where("uid", "==", currentUser.uid).get();
    const rows = snap.docs.map(function (d) { return d.data() || {}; });
    rows.sort(function (a, b) { return (b.createdAt && b.createdAt.toMillis ? b.createdAt.toMillis() : 0) - (a.createdAt && a.createdAt.toMillis ? a.createdAt.toMillis() : 0); });
    if (!rows.length) { box.innerHTML = '<p class="text-sm text-slate-500">No survey earnings yet. Complete an offer above; rewards appear after CPAGrip confirms it.</p>'; return; }
    box.innerHTML = rows.slice(0, 15).map(function (r) {
      const conv = r.type === "conversion";
      const rev = r.status === "reversed";
      const label = conv ? "Converted to wallet" : (rev ? "Offer reversed" : "Offer completed");
      const amt = conv ? "−" + Number(r.points || 0).toLocaleString("en-NG") + " pts (+₦" + Number(r.naira || 0).toLocaleString("en-NG") + ")"
        : (rev ? "−" : "+") + Number(r.points || 0).toLocaleString("en-NG") + " pts";
      return '<div class="flex justify-between gap-2 border rounded-lg px-3 py-2 text-sm bg-white"><span>' + (conv ? "💰 " : rev ? "↩️ " : "🎯 ") + safeText(label) + '<br><span class="text-xs text-slate-500">' + safeText(cpaAgo(r.createdAt)) + '</span></span><b class="' + (rev ? "text-red-600" : "text-green-700") + ' text-right">' + safeText(amt) + '</b></div>';
    }).join("");
  } catch (e) {
    box.innerHTML = '<p class="text-sm text-slate-500">History is unavailable right now.</p>';
  }
}

function cpaConvertAll() {
  const el = document.getElementById("cpaConvertAmount");
  if (el) el.value = Math.max(0, Math.floor(cpaState.points));
}

async function convertSurveyPoints() {
  const msg = "cpaConvertMsg", btn = document.getElementById("cpaConvertBtn");
  const el = document.getElementById("cpaConvertAmount");
  const pts = Math.floor(Number(el && el.value));
  if (!currentUser) return;
  if (!pts || pts < 1) return showNotice(msg, "Enter the number of points to convert.");
  if (pts < cpaState.min) return showNotice(msg, "Minimum conversion is " + cpaState.min.toLocaleString("en-NG") + " points.");
  if (pts > cpaState.points) return showNotice(msg, "You only have " + Math.max(0, cpaState.points).toLocaleString("en-NG") + " survey points.");
  const naira = Math.floor(pts * cpaState.rate * 100) / 100;
  if (!confirm("Convert " + pts.toLocaleString("en-NG") + " survey points to ₦" + naira.toLocaleString("en-NG") + " in your wallet?")) return;
  if (btn) btn.disabled = true;
  try {
    const token = await currentUser.getIdToken();
    const res = await fetch(cpaState.api + "/cpagrip-convert", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify({ points: pts })
    });
    const data = await res.json().catch(function () { return {}; });
    if (!res.ok || !data.ok) {
      const e = String(data.error || "");
      const text = e === "INSUFFICIENT_POINTS" ? "Not enough survey points."
        : e.indexOf("BELOW_MINIMUM") === 0 ? "Below the minimum conversion."
        : e === "CPA_DISABLED" ? "The Earn Hub is temporarily unavailable."
        : "Conversion failed. Please try again.";
      return showNotice(msg, text);
    }
    showNotice(msg, "✅ ₦" + Number(data.naira).toLocaleString("en-NG") + " added to your wallet.", "success");
    if (el) el.value = "";
    try { const s = await db.collection("users").doc(currentUser.uid).get(); if (s.exists) { userData = s.data(); renderDashboard(); } } catch (_) {}
    loadCpaEarnHub();
  } catch (e) {
    showNotice(msg, "Network error. Please try again.");
  } finally { if (btn) btn.disabled = false; }
}

/* ---------- Admin: Earn Hub settings ---------- */
async function loadEarnHubSettings() {
  if (!(userData && userData.is_admin === true)) return;
  const set = function (id, v) { const el = document.getElementById(id); if (el) el.value = v; };
  try {
    const snap = await db.collection("settings").doc("cpagrip").get();
    const c = snap.exists ? snap.data() : {};
    const en = document.getElementById("ehEnabled"); if (en) en.checked = c.enabled !== false;
    set("ehPointsPerUsd", c.pointsPerUsd || 7000);
    set("ehNairaPerPoint", c.nairaPerPoint || 0.1);
    set("ehMinConvert", c.minConvertPoints || 1000);
    set("ehApiBase", c.apiBase || "");
    try { const sb = await db.collection("settings").doc("sabi").get(); const se = document.getElementById("ehSabiEnabled"); if (se) se.checked = !(sb.exists && sb.data().enabled === false); } catch (_) {}
  } catch (e) { showNotice("ehMsg", "Could not load settings."); }
  ehRefreshUrl();
}

function ehRefreshUrl() {
  const el = document.getElementById("ehApiBase");
  const base = ((el && el.value.trim()) || (location.origin + "/api")).replace(/\/+$/, "");
  const out = document.getElementById("ehPostbackUrl");
  if (out) out.value = base + "/cpagrip-postback?password=YOUR_PASSWORD&tracking_id={tracking_id}&payout={payout}&offer_id={offer_id}&transaction_id={transaction_id}&status={status}";
}

async function saveEarnHubSettings() {
  if (!(userData && userData.is_admin === true)) return;
  const n = function (id) { return Number(document.getElementById(id).value); };
  const data = {
    enabled: document.getElementById("ehEnabled").checked,
    pointsPerUsd: n("ehPointsPerUsd"), nairaPerPoint: n("ehNairaPerPoint"), minConvertPoints: n("ehMinConvert"),
    apiBase: document.getElementById("ehApiBase").value.trim().replace(/\/+$/, "")
  };
  if (data.apiBase && !/^https:\/\/[^\s]+$/.test(data.apiBase)) return showNotice("ehMsg", "API address must start with https://");
  if (!(data.pointsPerUsd > 0 && data.pointsPerUsd <= 1000000)) return showNotice("ehMsg", "Points per USD must be between 1 and 1,000,000.");
  if (!(data.nairaPerPoint > 0 && data.nairaPerPoint <= 100)) return showNotice("ehMsg", "Naira per point must be above 0 and at most 100.");
  if (!(data.minConvertPoints >= 1)) return showNotice("ehMsg", "Minimum must be at least 1.");
  try {
    await db.collection("settings").doc("cpagrip").set(data, { merge: true });
    await db.collection("settings").doc("sabi").set({ enabled: document.getElementById("ehSabiEnabled").checked }, { merge: true });
    logAudit("earnhub_settings", "Earn Hub " + (data.enabled ? "on" : "off") + ", " + data.pointsPerUsd + " pts/USD, ₦" + data.nairaPerPoint + "/pt, min " + data.minConvertPoints, data);
    showNotice("ehMsg", "✅ Saved.", "success");
  } catch (e) { showNotice("ehMsg", friendlyError(e)); }
}

function copyEarnHubUrl() {
  const el = document.getElementById("ehPostbackUrl");
  if (!el) return;
  el.select();
  try { navigator.clipboard.writeText(el.value); } catch (_) { document.execCommand("copy"); }
  showNotice("ehMsg", "Copied. Replace YOUR_PASSWORD before pasting into CPAGrip.", "success");
}
