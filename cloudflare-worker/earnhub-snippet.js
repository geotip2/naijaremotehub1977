/* ===== NaijaRemoteHub Earn Hub (paste this ONCE at the very bottom of your existing Worker file) =====
   Then add these 2 lines at the very top inside your existing fetch(request, env, ctx) { ... }:
       const earn = await handleEarnHub(request, env);
       if (earn) return earn;
   Needs one extra secret on the Worker: CPAGRIP_POSTBACK_PASSWORD. The Firebase service account secret
   you already have is found automatically. */
const handleEarnHub = (function () {
/*
  NaijaRemoteHub Earn Hub API on Cloudflare Workers (free plan, no card needed).
  Replaces the Firebase Cloud Functions in cpagrip-functions/ for people on the Firebase Spark plan.

  Routes
    GET/POST /cpagrip-postback   CPAGrip server-to-server postback (credits survey points)
    POST     /cpagrip-convert    Member converts survey points to wallet naira (needs Firebase login token)
  Worker settings (Cloudflare dashboard -> Worker -> Settings -> Variables and Secrets)
    SERVICE_ACCOUNT            (Secret) full JSON key of the Firebase service account (any secret name works if it holds that JSON)
    CPAGRIP_POSTBACK_PASSWORD  (Secret) password also used inside the CPAGrip postback URL
*/
const PROJECT = "naijaremotehub-6f584";
const DB = "projects/" + PROJECT + "/databases/(default)/documents";
const FS = "https://firestore.googleapis.com/v1/";
const ORIGINS = ["https://naijaremotehub.com.ng", "https://www.naijaremotehub.com.ng", "https://" + PROJECT + ".web.app", "https://" + PROJECT + ".firebaseapp.com"];

/* ---------- small helpers ---------- */
const enc = new TextEncoder();
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64urlJson = (obj) => b64url(enc.encode(JSON.stringify(obj)));
const unb64url = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
async function sha256Hex(text) {
  const d = await crypto.subtle.digest("SHA-256", enc.encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function safeEqual(a, b) {
  const [x, y] = await Promise.all([sha256Hex(String(a || "")), sha256Hex(String(b || ""))]);
  return x === y;
}
function cors(req) {
  const o = req.headers.get("Origin") || "";
  return {
    "Access-Control-Allow-Origin": ORIGINS.includes(o) ? o : ORIGINS[0],
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin"
  };
}
const text = (msg, status) => new Response(msg, { status: status || 200, headers: { "Content-Type": "text/plain" } });
const json = (obj, status, req) => new Response(JSON.stringify(obj), { status: status || 200, headers: Object.assign({ "Content-Type": "application/json" }, cors(req)) });
class Fail extends Error { constructor(code, status) { super(code); this.status = status || 400; } }

/* ---------- Firestore value encoding ---------- */
function val(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === "boolean") return { booleanValue: v };
  if (typeof v === "number") return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  return { stringValue: String(v) };
}
function fieldsOf(o) { const f = {}; Object.keys(o).forEach((k) => { f[k] = val(o[k]); }); return f; }
function readVal(v) {
  if (!v) return undefined;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return Number(v.doubleValue);
  if ("stringValue" in v) return v.stringValue;
  if ("booleanValue" in v) return v.booleanValue;
  return null;
}
function plain(doc) {
  if (!doc) return null;
  const o = {}; Object.keys(doc.fields || {}).forEach((k) => { o[k] = readVal(doc.fields[k]); }); return o;
}
const path = (p) => DB + "/" + p;
const inc = (field, n) => ({ fieldPath: field, increment: val(n) });
const now = () => ({ fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" });
function create(p, obj) {
  return { update: { name: path(p), fields: fieldsOf(Object.assign({}, obj)) }, currentDocument: { exists: false },
    updateTransforms: [{ fieldPath: "createdAt", setToServerValue: "REQUEST_TIME" }] };
}
function merge(p, obj, transforms, mustExist) {
  const w = { update: { name: path(p), fields: fieldsOf(obj) }, updateMask: { fieldPaths: Object.keys(obj) } };
  if (transforms && transforms.length) w.updateTransforms = transforms;
  if (mustExist) w.currentDocument = { exists: true };
  return w;
}
function rid() { return [...crypto.getRandomValues(new Uint8Array(10))].map((b) => b.toString(16).padStart(2, "0")).join(""); }

/* ---------- Google auth for the service account ---------- */
/* Finds the service account key whatever you named the secret (JSON text or base64 of it). */
function findServiceAccount(env) {
  const names = ["SERVICE_ACCOUNT", "FIREBASE_SERVICE_ACCOUNT", "GOOGLE_SERVICE_ACCOUNT", "SERVICE_ACCOUNT_JSON", "FIREBASE_SERVICE_ACCOUNT_JSON"];
  const all = names.concat(Object.keys(env).filter((k) => names.indexOf(k) === -1));
  for (const k of all) {
    const v = env[k];
    if (typeof v !== "string" || v.length < 50) continue;
    for (const raw of [v, (() => { try { return atob(v); } catch (_) { return ""; } })()]) {
      try { const o = JSON.parse(raw); if (o && o.private_key && o.client_email) return o; } catch (_) {}
    }
  }
  throw new Error("SERVICE_ACCOUNT_NOT_FOUND");
}
let tokenCache = { value: "", exp: 0 };
async function accessToken(env) {
  if (tokenCache.value && Date.now() < tokenCache.exp - 60000) return tokenCache.value;
  const sa = findServiceAccount(env);
  const t = Math.floor(Date.now() / 1000);
  const head = b64urlJson({ alg: "RS256", typ: "JWT" });
  const claim = b64urlJson({ iss: sa.client_email, scope: "https://www.googleapis.com/auth/datastore", aud: "https://oauth2.googleapis.com/token", iat: t, exp: t + 3600 });
  const pem = sa.private_key.replace(/-----[A-Z ]+-----/g, "").replace(/\s+/g, "");
  const key = await crypto.subtle.importKey("pkcs8", Uint8Array.from(atob(pem), (c) => c.charCodeAt(0)), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = b64url(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, enc.encode(head + "." + claim)));
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=" + encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer") + "&assertion=" + head + "." + claim + "." + sig });
  const j = await r.json();
  if (!j.access_token) throw new Error("GOOGLE_AUTH_FAILED");
  tokenCache = { value: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return tokenCache.value;
}
async function fs(env, method, url, body) {
  const r = await fetch(FS + url, { method, headers: { Authorization: "Bearer " + (await accessToken(env)), "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error("FIRESTORE_" + r.status); e.http = r.status; e.detail = j; throw e; }
  return j;
}
/* Run read-then-write logic atomically. work(get) -> returns {writes, result}. Retries on contention. */
async function transact(env, docs, work) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const { transaction } = await fs(env, "POST", DB + ":beginTransaction", { options: { readWrite: {} } });
    try {
      const got = await fs(env, "POST", DB + ":batchGet", { documents: docs.map(path), transaction });
      const byName = {}; got.forEach((g) => { if (g.found) byName[g.found.name] = plain(g.found); });
      const out = work((p) => byName[path(p)] || null);
      if (out.writes && out.writes.length) await fs(env, "POST", DB + ":commit", { writes: out.writes, transaction });
      else await fs(env, "POST", DB + ":rollback", { transaction }).catch(() => {});
      return out.result;
    } catch (e) {
      if (e.http === 409 && attempt < 3) continue;
      throw e;
    }
  }
}

/* ---------- Firebase login token check ---------- */
let jwks = { keys: null, exp: 0 };
async function verifyIdToken(token) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) throw new Fail("SIGN_IN_REQUIRED", 401);
  let header, payload;
  try { header = JSON.parse(new TextDecoder().decode(unb64url(parts[0]))); payload = JSON.parse(new TextDecoder().decode(unb64url(parts[1]))); }
  catch (_) { throw new Fail("SIGN_IN_REQUIRED", 401); }
  if (header.alg !== "RS256") throw new Fail("SIGN_IN_REQUIRED", 401);
  if (!jwks.keys || Date.now() > jwks.exp) {
    const r = await fetch("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com");
    jwks = { keys: (await r.json()).keys || [], exp: Date.now() + 3600000 };
  }
  const jwk = jwks.keys.find((k) => k.kid === header.kid);
  if (!jwk) throw new Fail("SIGN_IN_REQUIRED", 401);
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, unb64url(parts[2]), enc.encode(parts[0] + "." + parts[1]));
  const t = Math.floor(Date.now() / 1000);
  if (!ok || payload.aud !== PROJECT || payload.iss !== "https://securetoken.google.com/" + PROJECT || !payload.sub || payload.exp < t || payload.iat > t + 300) throw new Fail("SIGN_IN_REQUIRED", 401);
  return payload.sub;
}

/* ---------- CPAGrip postback ---------- */
const first = (q, names) => { for (const n of names) { const v = q[n]; if (v != null && String(v).trim() !== "") return String(v).trim(); } return ""; };
async function postback(req, env) {
  const url = new URL(req.url);
  let input = Object.fromEntries(url.searchParams);
  if (req.method === "POST") { try { Object.assign(input, Object.fromEntries(new URLSearchParams(await req.text()))); } catch (_) {} }
  if (!(await safeEqual(first(input, ["password"]), env.CPAGRIP_POSTBACK_PASSWORD || "\0"))) return text("INVALID_PASSWORD", 403);

  const uid = first(input, ["tracking_id"]);
  const payoutRaw = first(input, ["payout", "amount"]);
  const offerId = first(input, ["offer_id", "offerid", "id"]);
  const convId = first(input, ["transaction_id", "conversion_id", "conversionid", "txn_id"]);
  const currency = (first(input, ["currency"]) || "USD").toUpperCase();
  const status = (first(input, ["status", "conversion_status"]) || "approved").toLowerCase();
  if (!uid || uid.length > 128 || uid.includes("/")) return text("INVALID_TRACKING_ID", 400);
  if (!convId || convId.length > 200) return text("UNIQUE_CONVERSION_ID_REQUIRED", 400);
  const REVERSED = ["reversed", "reversal", "chargeback", "rejected", "declined", "cancelled", "canceled", "fraud", "-1"];
  const key = await sha256Hex(convId);
  const convPath = "cpa_conversions/" + key, ledgerPath = "survey_earnings_ledger/" + key, earnPath = "survey_earnings/" + uid;

  if (REVERSED.includes(status)) {
    return transact(env, [convPath], (get) => {
      const c = get(convPath);
      if (!c) return { result: text("REVERSAL_UNKNOWN_CONVERSION") };
      if (c.uid !== uid) return { result: text("REVERSAL_UID_MISMATCH") };
      if (c.status === "reversed") return { result: text("REVERSAL_ALREADY_APPLIED") };
      const pts = Number(c.points || 0);
      const stamp = { fieldPath: "reversedAt", setToServerValue: "REQUEST_TIME" };
      return { result: text("REVERSED"), writes: [
        merge(convPath, { status: "reversed" }, [stamp], true),
        merge(ledgerPath, { status: "reversed" }, [stamp], false),
        merge(earnPath, { uid }, [inc("availablePoints", -pts), inc("totalEarnedPoints", -pts), now()], false)
      ] };
    });
  }
  if (!["approved", "complete", "completed", "success", "1"].includes(status)) return text("IGNORED_NON_APPROVED_CONVERSION");
  const payoutUsd = Number(payoutRaw);
  if (!payoutRaw || !Number.isFinite(payoutUsd)) return text("INVALID_PAYOUT", 400);
  if (currency !== "USD") return text("UNSUPPORTED_CURRENCY", 400);
  if (payoutUsd <= 0 || payoutUsd > 1000) return text("PAYOUT_OUT_OF_RANGE", 400);

  return transact(env, ["users/" + uid, "settings/cpagrip", convPath], (get) => {
    if (!get("users/" + uid)) throw new Fail("MEMBER_NOT_FOUND", 404);
    if (get(convPath)) return { result: text("DUPLICATE_IGNORED") };
    const cfg = get("settings/cpagrip") || {};
    if (cfg.enabled === false) throw new Fail("CPA_DISABLED", 503);
    const rate = Number(cfg.pointsPerUsd || 7000);
    if (!Number.isFinite(rate) || rate <= 0 || rate > 1000000) throw new Fail("INVALID_CPA_REWARD_RATE", 500);
    const points = Math.floor(payoutUsd * rate);
    if (!Number.isSafeInteger(points) || points < 1) throw new Fail("REWARD_TOO_SMALL", 500);
    const rec = { provider: "cpagrip", conversionId: convId, uid, offerId: offerId || null, payoutUsd, points, status: "approved" };
    return { result: text("OK"), writes: [
      create(convPath, Object.assign({ pointsPerUsd: rate }, rec)),
      create(ledgerPath, rec),
      merge(earnPath, { uid }, [inc("availablePoints", points), inc("totalEarnedPoints", points), now()], false)
    ] };
  });
}

/* ---------- Member converts survey points to naira ---------- */
async function convert(req, env) {
  const h = req.headers.get("Authorization") || "";
  const uid = await verifyIdToken(h.startsWith("Bearer ") ? h.slice(7) : "");
  let body = {}; try { body = await req.json(); } catch (_) {}
  const points = Number(body.points);
  if (!Number.isSafeInteger(points) || points < 1) throw new Fail("INVALID_POINTS", 400);
  const out = await transact(env, ["users/" + uid, "settings/cpagrip", "survey_earnings/" + uid], (get) => {
    const user = get("users/" + uid);
    if (!user) throw new Fail("MEMBER_NOT_FOUND", 404);
    const cfg = get("settings/cpagrip") || {};
    if (cfg.enabled === false) throw new Fail("CPA_DISABLED", 503);
    const rate = Number(cfg.nairaPerPoint || 0.1);
    const min = Math.max(1, Number(cfg.minConvertPoints || 1000));
    if (!Number.isFinite(rate) || rate <= 0 || rate > 100) throw new Fail("INVALID_RATE", 500);
    if (points < min) throw new Fail("BELOW_MINIMUM:" + min, 400);
    const earn = get("survey_earnings/" + uid);
    const available = earn ? Number(earn.availablePoints || 0) : 0;
    if (available < points) throw new Fail("INSUFFICIENT_POINTS", 400);
    const naira = Math.floor(points * rate * 100) / 100;
    if (naira <= 0) throw new Fail("INVALID_RATE", 500);
    return { result: { ok: true, naira, pointsLeft: available - points }, writes: [
      merge("survey_earnings/" + uid, { uid }, [inc("availablePoints", -points), inc("convertedPoints", points), now()], false),
      merge("users/" + uid, {}, [inc("balance", naira)], true),
      create("survey_earnings_ledger/" + rid(), { provider: "cpagrip", type: "conversion", uid, points, naira, rate, status: "converted" }),
      create("transactions/" + rid(), { uid, email: user.email || "", type: "survey_conversion", amountNaira: naira, points })
    ] };
  });
  return json(out, 200, req);
}


/* Returns a Response for Earn Hub paths, or null for any other path (so another Worker can carry on). */
async function handleEarnHub(req, env) {
  const p = new URL(req.url).pathname.replace(/\/+$/, "");
  const isPb = p.endsWith("/cpagrip-postback"), isCv = p.endsWith("/cpagrip-convert");
  if (!isPb && !isCv) return null;
  try {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
    if (isPb && (req.method === "GET" || req.method === "POST")) return await postback(req, env);
    if (isCv && req.method === "POST") return await convert(req, env);
    return text("METHOD_NOT_ALLOWED", 405);
  } catch (e) {
    if (e instanceof Fail) return isCv ? json({ ok: false, error: e.message }, e.status, req) : text(e.message, e.status);
    console.log("Earn Hub error", e && e.message, JSON.stringify(e && e.detail || ""));
    return isCv ? json({ ok: false, error: "CONVERT_FAILED" }, 500, req) : text("POSTBACK_FAILED", 500);
  }
}


  return handleEarnHub;
})();
