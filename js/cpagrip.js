"use strict";

// CPAGrip Earn Hub is isolated from the existing points and naira wallets.
// Only the server-side CPAGrip postback can create survey earnings.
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
    balanceEl.textContent = Number(earnings.availablePoints || 0).toLocaleString("en-NG");
    const rate = Number(settings.pointsPerUsd || 7000);
    const enabled = settings.enabled !== false;
    if (statusEl) statusEl.textContent = enabled
      ? "Earn points by completing eligible CPAGrip offers. Rewards are credited after CPAGrip confirms a conversion."
      : "The Earn Hub is temporarily unavailable.";

    const wallUrl = String(settings.wallUrl || "").trim();
    if (!enabled) {
      wallEl.innerHTML = '<div class="rounded-xl bg-amber-50 border border-amber-200 p-4 text-sm">The offer wall is temporarily unavailable. Please check again later.</div>';
      return;
    }
    if (!wallUrl) {
      wallEl.innerHTML = '<div class="rounded-xl bg-blue-50 border border-blue-200 p-4 text-sm">The CPAGrip offer wall is being connected. Please check back shortly.</div>';
      return;
    }
    let url;
    try { url = new URL(wallUrl); } catch (_) { throw new Error("The CPAGrip offer wall URL is invalid."); }
    if (url.protocol !== "https:" || !(url.hostname === "cpagrip.com" || url.hostname.endsWith(".cpagrip.com"))) {
      throw new Error("The offer wall URL must be an official HTTPS CPAGrip URL.");
    }
    url.searchParams.set("tracking_id", currentUser.uid);
    wallEl.innerHTML = "";
    const frame = document.createElement("iframe");
    frame.src = url.toString();
    frame.title = "CPAGrip Offer Wall";
    frame.loading = "lazy";
    frame.referrerPolicy = "strict-origin-when-cross-origin";
    frame.className = "w-full rounded-xl border bg-white";
    frame.style.minHeight = "720px";
    frame.setAttribute("allow", "clipboard-read; clipboard-write");
    wallEl.appendChild(frame);
  } catch (error) {
    console.error("CPAGrip Earn Hub load failed:", error);
    wallEl.innerHTML = '<p class="text-sm text-red-600">The Earn Hub could not be loaded. Please refresh.</p>';
    if (statusEl) statusEl.textContent = "Unable to load CPA information.";
  }
}
