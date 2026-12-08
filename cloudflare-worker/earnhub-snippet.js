/* ===== NaijaRemoteHub Earn Hub + Sabi AI (paste this ONCE at the very bottom of your existing Worker file) =====
   Then add these 2 lines at the very top inside your existing fetch(request, env, ctx) { ... }:
       const earn = await handleEarnHub(request, env);
       if (earn) return earn;
   Secrets: CPAGRIP_POSTBACK_PASSWORD (+ your Firebase service account, found automatically).
   For Sabi EITHER add binding Workers AI named AI, OR add secrets CLOUDFLARE_AI_API (token) and CLOUDFLARE_ACCOUNT_ID */
const handleEarnHub = (function () {
/*
  NaijaRemoteHub Earn Hub API on Cloudflare Workers (free plan, no card needed).
  Replaces the Firebase Cloud Functions in cpagrip-functions/ for people on the Firebase Spark plan.

  Routes
    GET/POST /cpagrip-postback   CPAGrip server-to-server postback (credits survey points)
    POST     /sabi               Sabi AI assistant for members and admin (Workers AI binding named AI)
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

/* ---------- Sabi: the NaijaRemoteHub AI assistant (Cloudflare Workers AI, free tier) ---------- */
const SABI_MODEL = "@cf/meta/llama-3.1-8b-instruct";
const SABI_ADMIN_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast"; // stronger model for admin content work; falls back to SABI_MODEL
const SABI_KNOWLEDGE = `
About NaijaRemoteHub (naijaremotehub.com.ng): a Nigerian community to learn remote skills, find remote jobs and earn from referrals, tasks and surveys. Support email: naijaremotehub@gmail.com.
Member dashboard menu: Overview (balances, daily check-in with streak), Profile (badges, streaks, member stories), Leaderboard (top referrers), Membership (one-time plans, levels 1-5, paid with Paystack), News, Wallet (fund wallet, swap points and naira, send to members, withdraw, receipts), Courses (lessons with progress, completion rewards, certificates), Points Shop (spend points on downloads, you keep what you buy), Tasks (do tasks for points), Earn Hub (partner survey offers; rewards are survey points that convert to wallet naira), Referrals (share link, Level 1 and Level 2 network and commissions), Jobs (search, save and apply to remote jobs), Support (tickets answered by the admin team).
Rules: membership is a one-time payment, no monthly renewal; plans, prices and commission rates are set by the admin and shown on the Membership tab. Referral commission is paid on two levels when referred people become paid members. Minimum withdrawal is N5,000, the amount leaves the wallet when requested and returns if the request is rejected; the admin reviews withdrawals and gives a payment reference when approved. Members can save up to 5 bank accounts for withdrawals. Points exchange rate (naira per point) is set by the admin and shown in the Wallet. Daily check-in gives points based on membership level and keeps a streak. Survey points convert to naira at the rate shown in the Earn Hub (default N0.10 per point, minimum 1,000 points). Survey rewards are credited only after the survey partner confirms the offer, and can be reversed if the partner reverses it.
Earnings are never guaranteed; results depend on the member's effort. You do not give financial or legal advice.`;
const SABI_USER_RULES = `You are Sabi, the friendly assistant of NaijaRemoteHub for members. Help with how the site works, courses and remote-work career questions (virtual assistant work, freelancing, content, WhatsApp marketing, Canva, CV and proposal writing, interview tips, spotting job scams). Use simple clear English; a little Nigerian warmth is fine. Keep answers short (under 150 words unless asked for more) and practical, with steps where useful. Only use the facts below and the member details given; if you do not know a site-specific fact (a price, a pending payment, someone's balance beyond what is given), say so and point the member to the right menu or the Support tab. You cannot move money, approve anything, or see payments. Never ask for passwords, card details or OTPs; warn members never to share them. Never promise income.`;
const SABI_ADMIN_RULES = `You are Sabi, NaijaRemoteHub admin operations assistant. Reply with ONLY one valid JSON object, no markdown fences, no text outside it: {"reply":"short friendly message","actions":[]}. "actions" is empty for normal chat, or holds 1 to 5 proposed actions {"type":"ACTION_TYPE","payload":{...}} when the admin asks you to publish, create, edit or delete. Inside JSON strings write line breaks as \\n.
ACTIONS. Create: create_announcement {title,message}; create_material {title,category,description,content,content_type,is_free,min_level,points_cost,completion_points}; create_job {title,company,category,type,location,pay,description,apply_to,deadline,min_level,featured}. Manage: update_announcement {id|find_title,title?,message?}; delete_announcement {id|find_title}; update_material {id|find_title,title?,category?,description?,content?,is_free?,min_level?,points_cost?,completion_points?}; delete_material {id|find_title}; update_job {id|find_title,title?,company?,category?,type?,location?,pay?,description?,apply_to?,deadline?,min_level?,featured?,active?}; delete_job {id|find_title}. For editing or deleting use find_title with the exact existing title (or id if given); if unsure which record, ask and send no action. The admin always has to press Confirm, so say "Please review and press Confirm", never that something is already published or done. Never claim completion. Material and course creation goes to admin approval; never mark anything approved. Never propose wallet, withdrawal, payment, points, membership, user-account, financial or security actions, blog operations or arbitrary database operations.
JOBS. category must be one of: Customer Support, Virtual Assistant, Writing & Content, Design, Development, Marketing & Social Media, Data Entry, Sales, Other. type must be one of: Full-time, Part-time, Contract, Gig / Freelance, Internship. apply_to must be a real https link or email that the admin gave you; if it is missing, ask for it and send no action. Never invent an employer, salary, link, deadline or any fact. Use only details the admin supplied (for example a pasted job ad); otherwise ask for them. When the admin pastes a job ad, clean it into a clear description with short sections written as plain text: About the role, What you will do, Requirements, Pay and how to apply, using simple Nigerian-friendly English and the original pay currency. Several jobs in one request means several actions (maximum 5). Add a one-line scam check to your reply if a job asks applicants to pay money, buy equipment or share bank details. deadline is YYYY-MM-DD or empty. min_level is 0 unless told otherwise.
LEARNING CONTENT. content_type is "material" or "course". category must be one of: Virtual Assistant, Freelancing, Content Creation, WhatsApp Marketing, Canva Design, General. When asked to write a lesson, write original, practical, complete plain text for beginners in Nigeria: a short intro, numbered steps, a worked example, common mistakes, a mini exercise and a closing checklist. Use plain text only, no markdown symbols. For a course, make it 800 to 1500 words. description is one or two sentences. is_free true means free for everyone. completion_points is a small reward (0 to 100). Do not copy text from books or websites.
ANNOUNCEMENTS. Keep them warm, clear and short: a title under 80 characters and a message under 120 words, with one clear call to action.
If required details are missing, ask one concise question and send no actions.`;

function sabiCtx(user, isAdmin, body) {
  const first = String(user.full_name || "").trim().split(/\s+/)[0] || "Member";
  const lines = ["Member first name: " + first.slice(0, 30), "Membership level: " + Number(user.membershipLevel || 0) + " (" + String(user.membershipPlanName || "Free").slice(0, 40) + ")",
    "Wallet balance: N" + Number(user.balance || 0).toLocaleString("en-NG"), "Task points: " + Number(user.points_balance || 0).toLocaleString("en-NG"),
    "Daily streak: " + Number(user.dailyStreak || 0)];
  if (isAdmin && body.stats && typeof body.stats === "object") {
    const ks = Object.keys(body.stats).slice(0, 25);
    lines.push("Admin dashboard numbers right now: " + ks.map((k) => String(k).slice(0, 40) + "=" + String(body.stats[k]).slice(0, 40)).join("; "));
  }
  if (typeof body.page === "string" && body.page) lines.push("The user is currently on: " + body.page.slice(0, 40));
  return lines.join("\n");
}

/* Parses the model's JSON even when it has fences, text around it, or raw line breaks inside strings. */
function sabiParseJson(text) {
  let t = String(text || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const first = t.indexOf("{"), last = t.lastIndexOf("}");
  if (first === -1 || last <= first) return null;
  t = t.slice(first, last + 1);
  try { return JSON.parse(t); } catch (_) {}
  let fixed = "", inStr = false, esc = false;
  for (const ch of t) {
    if (inStr) {
      if (esc) { fixed += ch; esc = false; continue; }
      if (ch === "\\") { fixed += ch; esc = true; continue; }
      if (ch === '"') { inStr = false; fixed += ch; continue; }
      if (ch === "\n") { fixed += "\\n"; continue; }
      if (ch === "\r") continue;
      if (ch === "\t") { fixed += "\\t"; continue; }
      fixed += ch;
    } else { if (ch === '"') inStr = true; fixed += ch; }
  }
  try { return JSON.parse(fixed); } catch (_) { return null; }
}

async function sabi(req, env) {
  const h = req.headers.get("Authorization") || "";
  const uid = await verifyIdToken(h.startsWith("Bearer ") ? h.slice(7) : "");
  let body = {}; try { body = await req.json(); } catch (_) {}
  const msgs = (Array.isArray(body.messages) ? body.messages : []).slice(-8)
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .map((m) => ({ role: m.role, content: m.content.slice(0, 1000) }));
  while (msgs.length && msgs[0].role !== "user") msgs.shift();
  if (!msgs.length || msgs[msgs.length - 1].role !== "user") throw new Fail("EMPTY_MESSAGE", 400);
  let user = null;
  try { user = plain(await fs(env, "GET", DB + "/users/" + encodeURIComponent(uid))); } catch (e) { if (e.http !== 404) throw e; }
  if (!user) throw new Fail("MEMBER_NOT_FOUND", 404);
  const isAdmin = user.is_admin === true;
  const limit = isAdmin ? 200 : 30;
  const usagePath = "sabi_usage/" + uid + "_" + new Date().toISOString().slice(0, 10);
  const left = await transact(env, [usagePath], (get) => {
    const used = Number((get(usagePath) || {}).count || 0);
    if (used >= limit) throw new Fail("DAILY_LIMIT", 429);
    return { result: limit - used - 1, writes: [merge(usagePath, { uid }, [inc("count", 1), now()], false)] };
  });
  const apiToken = env.CLOUDFLARE_AI_API || env.Cloudflare_AI_API || env.CF_AI_TOKEN || "";
  const accountId = env.CLOUDFLARE_ACCOUNT_ID || env.CF_ACCOUNT_ID || "";
  if (!env.AI && !(apiToken && accountId)) throw new Fail("AI_NOT_CONFIGURED", 503);
  const adminMode = isAdmin;
  const system = (adminMode ? SABI_ADMIN_RULES : SABI_USER_RULES) + "\n" + SABI_KNOWLEDGE + "\n\nCurrent details:\n" + sabiCtx(user, adminMode, body);
  const aiInput = { messages: [{ role: "system", content: system }].concat(msgs), max_tokens: adminMode ? 3500 : 500, temperature: adminMode ? 0.4 : 0.5 };
  async function runModel(model, input) {
    if (env.AI) return env.AI.run(model, input);
    // No binding: call the Workers AI REST API with the API token and account id (both Worker secrets)
    const r = await fetch("https://api.cloudflare.com/client/v4/accounts/" + encodeURIComponent(accountId) + "/ai/run/" + model,
      { method: "POST", headers: { Authorization: "Bearer " + apiToken, "Content-Type": "application/json" }, body: JSON.stringify(input) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.success) { console.log("Workers AI REST failed", model, r.status, JSON.stringify(j.errors || "")); throw new Error("AI_HTTP_" + r.status); }
    return j.result;
  }
  let out;
  if (adminMode) {
    // Stronger model first (better JSON and long content); fall back to the small model if it is unavailable or out of quota.
    try { out = await runModel(SABI_ADMIN_MODEL, aiInput); }
    catch (e) { console.log("Admin model failed, using fallback:", e && e.message); out = null; }
  }
  if (!out) {
    try { out = await runModel(SABI_MODEL, adminMode ? Object.assign({}, aiInput, { max_tokens: 1800 }) : aiInput); }
    catch (e) { throw new Fail("AI_UNAVAILABLE", 502); }
  }
  function sabiExtractText(value, depth) {
    if (typeof value === "string") return value;
    if (typeof value === "number" || typeof value === "boolean") return String(value);
    if (!value || typeof value !== "object" || depth > 5) return "";
    if (Array.isArray(value)) return value.map((item) => sabiExtractText(item, depth + 1)).filter(Boolean).join("\\n");
    for (const key of ["response", "generated_text", "text", "content", "output_text", "result", "output"]) {
      if (value[key] != null) {
        const found = sabiExtractText(value[key], depth + 1);
        if (found) return found;
      }
    }
    if (Array.isArray(value.choices)) return sabiExtractText(value.choices, depth + 1);
    if (value.message) return sabiExtractText(value.message, depth + 1);
    return "";
  }
  let reply = sabiExtractText(out, 0).trim();
  if (!reply) {
    console.log("Workers AI returned an unsupported response shape", JSON.stringify(out).slice(0, 1200));
    throw new Fail("AI_EMPTY", 502);
  }
  let actionProposals = [];
  if (adminMode) {
    const ALLOWED = ["create_announcement", "create_material", "create_job", "update_announcement", "delete_announcement", "update_material", "delete_material", "update_job", "delete_job"];
    const parsed = sabiParseJson(reply);
    if (parsed && typeof parsed.reply === "string") {
      reply = parsed.reply.slice(0, 1500);
      const list = Array.isArray(parsed.actions) ? parsed.actions : (parsed.action ? [parsed.action] : []);
      actionProposals = list.filter((x) => x && typeof x === "object" && ALLOWED.includes(String(x.type)) && x.payload && typeof x.payload === "object")
        .slice(0, 5).map((x) => ({ type: String(x.type), payload: x.payload }));
    } else if (/^\s*[\[{]/.test(reply)) {
      reply = "I prepared an answer but it was not readable. Please send the request again, a little shorter or with fewer items.";
    }
  }
  const actionProposal = actionProposals[0] || null;
  return json({ ok: true, reply, left, actionProposal, actionProposals }, 200, req);
}


/* ---------- Sabi admin actions: allowlisted, admin-only, explicit confirmation ---------- */
function sabiActionText(v, max) { return String(v == null ? "" : v).trim().slice(0, max); }
function sabiSlug(v) { return sabiActionText(v, 120).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); }
async function sabiAction(req, env) {
  const h = req.headers.get("Authorization") || "";
  const uid = await verifyIdToken(h.startsWith("Bearer ") ? h.slice(7) : "");
  const user = plain(await fs(env, "GET", DB + "/users/" + encodeURIComponent(uid)));
  if (!user || user.is_admin !== true) throw new Fail("ADMIN_ONLY", 403);
  let body = {}; try { body = await req.json(); } catch (_) {}
  const list = (Array.isArray(body.actions) ? body.actions : (body.action ? [body.action] : [])).slice(0, 5);
  if (!list.length) throw new Fail("NO_ACTION", 400);
  const results = [];
  for (const a of list) {
    try { results.push(await sabiApply(env, uid, a && typeof a === "object" ? a : {})); }
    catch (e) {
      if (e instanceof Fail) return json({ ok: false, error: e.message, done: results.length, total: list.length, results }, e.status, req);
      throw e;
    }
  }
  const last = results[results.length - 1];
  return json({ ok: true, action: last.action, collection: last.collection, id: last.id, results,
    message: results.length > 1 ? results.length + " items completed: " + results.map((r) => r.message).join(" ") : last.message }, 200, req);
}

async function sabiApply(env, uid, a) {
  const p = a.payload && typeof a.payload === "object" ? a.payload : {};
  const type = String(a.type || "");
  let collection = "", data = {};
  if (type === "create_announcement") {
    const title = sabiActionText(p.title, 160), message = sabiActionText(p.message, 5000);
    if (!title || !message) throw new Fail("INVALID_ANNOUNCEMENT", 400);
    collection = "announcements";
    data = { title, message, createdBy: uid };
  } else if (type === "create_material") {
    const title = sabiActionText(p.title, 160), category = sabiActionText(p.category, 80);
    const description = sabiActionText(p.description, 600), content = sabiActionText(p.content, 20000);
    const categories = ["Virtual Assistant", "Freelancing", "Content Creation", "WhatsApp Marketing", "Canva Design", "General"];
    if (!title || !description || !content || !categories.includes(category)) throw new Fail("INVALID_MATERIAL", 400);
    const is_free = p.is_free === true;
    const min_level = is_free ? 0 : Math.max(1, Math.min(3, Number(p.min_level) || 1));
    const points_cost = Math.max(0, Math.min(1000000, Math.floor(Number(p.points_cost) || 0)));
    const completion_points = Math.max(0, Math.min(10000, Math.floor(Number(p.completion_points) || 0)));
    collection = "materials";
    data = { title, category, description, content, content_format: "plain_text",
      video_url: "", pdf_url: "", is_free, min_level, minLevel: min_level,
      points_cost, pointsCost: points_cost, completion_points, status: "pending", createdBy: uid,
      content_type: p.content_type === "course" ? "course" : "material" };
  } else if (type === "create_job") {
    const title = sabiActionText(p.title, 120), company = sabiActionText(p.company, 80);
    const category = sabiActionText(p.category, 80), jobType = sabiActionText(p.type, 40);
    const location = sabiActionText(p.location || "Remote - Nigeria", 80), pay = sabiActionText(p.pay || "Not stated", 80);
    const description = sabiActionText(p.description, 3000), apply_to = sabiActionText(p.apply_to, 300);
    const deadline = sabiActionText(p.deadline, 10), min_level = Math.max(0, Math.min(1, Number(p.min_level) || 0));
    const categories = ["Customer Support", "Virtual Assistant", "Writing & Content", "Design", "Development", "Marketing & Social Media", "Data Entry", "Sales", "Other"];
    const types = ["Full-time", "Part-time", "Contract", "Gig / Freelance", "Internship"];
    const validApply = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(apply_to) || /^https:\/\//i.test(apply_to);
    if (title.length < 3 || !validApply || !categories.includes(category) || !types.includes(jobType) || !description) throw new Fail("INVALID_JOB", 400);
    if (deadline && !/^\d{4}-\d{2}-\d{2}$/.test(deadline)) throw new Fail("INVALID_JOB_DEADLINE", 400);
    collection = "jobs";
    data = { title, company, category, type: jobType, location, pay, description, apply_to,
      deadline, min_level, featured: p.featured === true, active: true, createdBy: uid };
  } else if (["update_announcement", "delete_announcement", "update_material", "delete_material", "update_job", "delete_job"].includes(type)) {
    let id = sabiActionText(p.id, 128);
    const target = type.includes("announcement") ? "announcements" : type.includes("material") ? "materials" : "jobs";
    if (!id && p.find_title) {
      const wanted = sabiActionText(p.find_title, 160).toLocaleLowerCase();
      if (!wanted) throw new Fail("RECORD_ID_OR_TITLE_REQUIRED", 400);
      const listed = await fs(env, "GET", DB + "/" + target + "?pageSize=100");
      const matches = (listed.documents || []).filter(d => String(plain(d).title || "").trim().toLocaleLowerCase() === wanted);
      if (matches.length > 1) throw new Fail("TITLE_NOT_UNIQUE_USE_RECORD_ID", 409);
      if (!matches.length) throw new Fail("RECORD_NOT_FOUND", 404);
      id = matches[0].name.split("/").pop();
    }
    if (!id || id.includes("/")) throw new Fail("RECORD_ID_OR_TITLE_REQUIRED", 400);
    const deleting = type.startsWith("delete_");
    const allowed = target === "announcements" ? ["title", "message"] :
      target === "materials" ? ["title", "category", "description", "content", "is_free", "min_level", "points_cost", "completion_points"] :
      ["title", "company", "category", "type", "location", "pay", "description", "apply_to", "deadline", "min_level", "featured", "active"];
    const patch = {};
    if (!deleting) {
      for (const key of allowed) if (Object.prototype.hasOwnProperty.call(p, key)) patch[key] = p[key];
      if (!Object.keys(patch).length) throw new Fail("NO_UPDATE_FIELDS", 400);
      if (target === "materials" && Object.prototype.hasOwnProperty.call(patch, "category") &&
        !["Virtual Assistant", "Freelancing", "Content Creation", "WhatsApp Marketing", "Canva Design", "General"].includes(patch.category)) throw new Fail("INVALID_CATEGORY", 400);
      if (target === "materials") {
        if (Object.prototype.hasOwnProperty.call(patch, "min_level")) {
          patch.min_level = Math.max(0, Math.min(3, Number(patch.min_level) || 0));
          patch.minLevel = patch.min_level;
        }
        if (Object.prototype.hasOwnProperty.call(patch, "is_free") && patch.is_free === true) { patch.min_level = 0; patch.minLevel = 0; }
        if (Object.prototype.hasOwnProperty.call(patch, "points_cost")) { patch.points_cost = Math.max(0, Math.min(1000000, Math.floor(Number(patch.points_cost) || 0))); patch.pointsCost = patch.points_cost; }
        if (Object.prototype.hasOwnProperty.call(patch, "completion_points")) patch.completion_points = Math.max(0, Math.min(10000, Math.floor(Number(patch.completion_points) || 0)));
      }
      if (target === "jobs") {
        if (Object.prototype.hasOwnProperty.call(patch, "apply_to")) {
          const v = sabiActionText(patch.apply_to, 300);
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) && !/^https:\/\//i.test(v)) throw new Fail("INVALID_APPLICATION_LINK", 400);
          patch.apply_to = v;
        }
        if (Object.prototype.hasOwnProperty.call(patch, "min_level")) patch.min_level = Math.max(0, Math.min(1, Number(patch.min_level) || 0));
      }
    }
    const fullPath = target + "/" + id;
    let existing; try { existing = plain(await fs(env, "GET", DB + "/" + fullPath)); } catch (e) { if (e.http === 404) throw new Fail("RECORD_NOT_FOUND", 404); throw e; }
    if (!existing) throw new Fail("RECORD_NOT_FOUND", 404);
    const writes = deleting ? [{ delete: { name: path(fullPath), currentDocument: { exists: true } } }] :
      [merge(fullPath, Object.assign({}, patch, { updatedBy: uid }), [now()], true)];
    await fs(env, "POST", DB + ":commit", { writes });
    return { ok: true, action: type, collection: target, id,
      message: deleting ? "Record deleted." : "Record updated." };
  } else {
    throw new Fail("ACTION_NOT_ALLOWED", 400);
  }
  const id = rid();
  await fs(env, "POST", DB + ":commit", { writes: [create(collection + "/" + id, data)] });
  return { ok: true, action: type, collection, id,
    message: type === "create_material" ? "Material submitted for admin approval." :
      type === "create_job" ? "Job posted successfully." : "Announcement published successfully." };
}


/* Returns a Response for Earn Hub paths, or null for any other path (so another Worker can carry on). */
async function handleEarnHub(req, env) {
  const p = new URL(req.url).pathname.replace(/\/+$/, "");
  const isPb = p.endsWith("/cpagrip-postback"), isCv = p.endsWith("/cpagrip-convert"), isSb = p.endsWith("/sabi"), isSa = p.endsWith("/sabi-action");
  if (!isPb && !isCv && !isSb && !isSa) return null;
  try {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
    if (isPb && (req.method === "GET" || req.method === "POST")) return await postback(req, env);
    if (isCv && req.method === "POST") return await convert(req, env);
    if (isSb && req.method === "POST") return await sabi(req, env);
    if (isSa && req.method === "POST") return await sabiAction(req, env);
    return text("METHOD_NOT_ALLOWED", 405);
  } catch (e) {
    const wantsJson = isCv || isSb || isSa;
    if (e instanceof Fail) return wantsJson ? json({ ok: false, error: e.message }, e.status, req) : text(e.message, e.status);
    console.log("Earn Hub/Sabi error", e && e.message, JSON.stringify(e && e.detail || ""));
    return wantsJson ? json({ ok: false, error: isSb ? "SABI_FAILED" : isSa ? "SABI_ACTION_FAILED" : "CONVERT_FAILED", detail: String(e && e.message || "UNKNOWN_ERROR").slice(0, 180) }, 500, req) : text("POSTBACK_FAILED", 500);
  }
}


  return handleEarnHub;
})();
