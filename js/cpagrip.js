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
