"use strict";
/*
  Sabi - the NaijaRemoteHub AI assistant. A floating chat for signed-in members and for the admin.
  The AI runs on the Cloudflare Worker (route /api/sabi, Workers AI binding "AI"); the browser never sees a key.
  The Worker decides from the Firebase login who is admin. Settings: settings/sabi { enabled }.
  API address: settings/cpagrip.apiBase (empty = this website's /api).
*/
const sabiState = { open: false, busy: false, msgs: [], pendingAction: null, pendingActions: [], enabled: true, api: "/api", loadedCfg: false };
const SABI_USER_TIPS = ["How do I withdraw my money?", "How do referrals pay me?", "Give me tips to get my first remote client", "Help me write a short proposal"];
const SABI_ADMIN_TIPS = ["Draft an announcement for new members", "Write a polite reply to a late-payment ticket", "What should I check before approving a withdrawal?", "Suggest 5 tasks members can do for points"];

function sbIsAdmin() { return !!(userData && userData.is_admin === true); }
function sbEsc(t) { return safeText(String(t)).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/\n/g, "<br>"); }

function sbBuild() {
  if (document.getElementById("sabiRoot")) return;
  const root = document.createElement("div");
  root.id = "sabiRoot"; root.className = "sabi-root hidden";
  root.innerHTML =
    '<button type="button" id="sabiFab" class="sabi-fab" aria-label="Chat with Sabi, the NaijaRemoteHub assistant" onclick="sabiToggle()"><span aria-hidden="true">🤖</span><span class="sabi-fab-txt">Ask Sabi</span></button>' +
    '<section id="sabiPanel" class="sabi-panel hidden" role="dialog" aria-label="Sabi assistant">' +
    '<header class="sabi-head"><div><b>🤖 Sabi</b><div id="sabiSub" class="sabi-sub">Your NaijaRemoteHub assistant</div></div><div><button type="button" class="sabi-x" onclick="sabiClear()" aria-label="Clear chat" title="New chat">↺</button><button type="button" class="sabi-x" onclick="sabiToggle()" aria-label="Close">✕</button></div></header>' +
    '<div id="sabiLog" class="sabi-log" aria-live="polite"></div>' +
    '<div id="sabiTips" class="sabi-tips"></div>' +
    '<form class="sabi-form" onsubmit="return sabiSend(event)"><textarea id="sabiInput" rows="1" maxlength="800" placeholder="Ask Sabi anything…" aria-label="Message Sabi"></textarea><button id="sabiSendBtn" type="submit" class="btn btn-green !py-2 !px-4 text-sm">Send</button></form>' +
    '<p class="sabi-note">Sabi is an AI and can make mistakes. Never share passwords or OTPs.</p></section>';
  document.body.appendChild(root);
  const ta = document.getElementById("sabiInput");
  ta.addEventListener("keydown", function (e) { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sabiSend(e); } });
}

async function sbLoadCfg() {
  if (sabiState.loadedCfg) return;
  sabiState.loadedCfg = true;
  try {
    const [a, b] = await Promise.all([db.collection("settings").doc("sabi").get(), db.collection("settings").doc("cpagrip").get()]);
    if (a.exists && a.data().enabled === false) sabiState.enabled = false;
    if (b.exists && b.data().apiBase) sabiState.api = String(b.data().apiBase).replace(/\/+$/, "");
  } catch (_) {}
}

function sbShowHide(authUser) {
  sbBuild();
  const root = document.getElementById("sabiRoot");
  if (!root) return;
  // Use Firebase's auth callback user directly; boot.js may not have assigned
  // the shared currentUser global yet because this script loads first.
  const signedIn = authUser !== undefined ? !!authUser : !!currentUser;
  const on = signedIn && sabiState.enabled;
  root.classList.toggle("hidden", !on);
  if (!on) { sabiState.open = false; document.getElementById("sabiPanel").classList.add("hidden"); }
  const sub = document.getElementById("sabiSub");
  if (sub) sub.textContent = sbIsAdmin() ? "Admin assistant" : "Your NaijaRemoteHub assistant";
}

function sabiToggle() {
  sabiState.open = !sabiState.open;
  document.getElementById("sabiPanel").classList.toggle("hidden", !sabiState.open);
  document.getElementById("sabiFab").classList.toggle("hidden", sabiState.open && window.innerWidth < 640);
  if (sabiState.open) { sbRender(); setTimeout(function () { const i = document.getElementById("sabiInput"); if (i) i.focus(); }, 50); }
}

function sabiClear() { sabiState.msgs = []; sbSave(); sbRender(); }
function sbSave() { try { sessionStorage.setItem("sabi_chat_" + (currentUser ? currentUser.uid : ""), JSON.stringify(sabiState.msgs.slice(-20))); } catch (_) {} }
function sbRestore() { try { const r = sessionStorage.getItem("sabi_chat_" + (currentUser ? currentUser.uid : "")); if (r) sabiState.msgs = JSON.parse(r) || []; } catch (_) {} }

function sabiActionTitle(a) {
  return ({ create_announcement: "Publish announcement", create_material: "Submit learning material for approval", create_job: "Publish remote job", update_announcement: "Update announcement", delete_announcement: "Delete announcement", update_material: "Update learning material", delete_material: "Delete learning material", update_job: "Update job listing", delete_job: "Delete job listing" })[a && a.type] || "Admin action";
}
function sabiCancelAction() { sabiState.pendingAction = null; sabiState.pendingActions = []; sbRender(); }
async function sabiConfirmAction() {
  if (!sabiState.pendingActions.length || sabiState.busy || !currentUser || !sbIsAdmin()) return;
  sabiState.busy = true; sbRender();
  try {
    const token = await currentUser.getIdToken();
    const res = await fetch(sabiState.api + "/sabi-action", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify({ actions: sabiState.pendingActions })
    });
    const data = await res.json().catch(function () { return {}; });
    if (!res.ok || !data.ok) { const detail = data.detail ? " — " + String(data.detail).slice(0, 180) : ""; throw new Error(String(data.error || "ACTION_FAILED") + " (HTTP " + res.status + ")" + detail); }
    sabiState.pendingAction = null;
    sabiState.msgs.push({ role: "assistant", content: "✅ " + (data.message || "The action was completed.") });
  } catch (e) {
    sabiState.msgs.push({ role: "assistant", content: "I couldn't complete that action: " + String(e.message || "Please try again.") });
  }
  sabiState.busy = false; sbSave(); sbRender();
}

function sbRender() {
  const log = document.getElementById("sabiLog"), tips = document.getElementById("sabiTips");
  if (!log) return;
  const name = (userData && userData.full_name ? String(userData.full_name).split(/\s+/)[0] : "") || "there";
  let html = '<div class="sabi-msg bot">Hi ' + safeText(name) + '! I\'m <b>Sabi</b> 👋 ' + (sbIsAdmin() ? "I can help you run the site: draft announcements, job posts and support replies, or explain the admin menus." : "Ask me how the site works, about courses and referrals, or for remote-work tips.") + '</div>';
  sabiState.msgs.forEach(function (m) { html += '<div class="sabi-msg ' + (m.role === "user" ? "me" : "bot") + '">' + sbEsc(m.content) + '</div>'; });
  if (sabiState.pendingActions.length) {
    const n = sabiState.pendingActions.length;
    html += '<div class="sabi-msg bot" style="border:2px solid #16a34a"><b>Review before I proceed' + (n > 1 ? " (" + n + " items)" : "") + '</b>' +
      sabiState.pendingActions.map(function (a, i) {
        return '<p class="text-sm mt-2"><b>' + (n > 1 ? (i + 1) + ". " : "") + safeText(sabiActionTitle(a)) + '</b></p><pre style="white-space:pre-wrap;max-height:180px;overflow:auto;font-size:12px;margin-top:4px">' + safeText(JSON.stringify(a.payload || {}, null, 2)) + '</pre>';
      }).join("") +
      '<div style="display:flex;gap:8px;margin-top:10px"><button type="button" class="btn btn-green !py-2" onclick="sabiConfirmAction()" ' + (sabiState.busy ? "disabled" : "") + '>' + (n > 1 ? "Confirm all " + n : "Confirm") + '</button><button type="button" class="btn btn-light !py-2" onclick="sabiCancelAction()">Cancel</button></div></div>';
  }
  if (sabiState.busy) html += '<div class="sabi-msg bot sabi-typing">Sabi is thinking…</div>';
  log.innerHTML = html;
  log.scrollTop = log.scrollHeight;
  if (tips) tips.innerHTML = sabiState.msgs.length ? "" : (sbIsAdmin() ? SABI_ADMIN_TIPS : SABI_USER_TIPS).map(function (t) { return '<button type="button" class="sabi-tip" onclick="sabiAsk(this.textContent)">' + safeText(t) + '</button>'; }).join("");
}

function sabiAsk(text) { const i = document.getElementById("sabiInput"); if (i) i.value = text; sabiSend(); }

function sbPage() {
  const el = document.querySelector(".dash-section.active, .admin-section.active");
  return el ? el.id : "";
}
function sbStats() {
  if (!sbIsAdmin()) return {};
  const map = { users: "statUsers", paid_members: "statPaidUsers", pending_withdrawals: "statPendingW", points_supply: "statSupply", treasury: "statTreasury", circulating: "statCirculating", commissions: "statCommissions" };
  const o = {};
  Object.keys(map).forEach(function (k) { const e = document.getElementById(map[k]); if (e && e.textContent.trim()) o[k] = e.textContent.trim(); });
  return o;
}

async function sabiSend(ev) {
  if (ev && ev.preventDefault) ev.preventDefault();
  if (sabiState.busy || !currentUser) return false;
  const input = document.getElementById("sabiInput");
  const text = (input.value || "").trim().slice(0, 800);
  if (!text) return false;
  input.value = "";
  sabiState.pendingAction = null; sabiState.pendingActions = [];
  sabiState.msgs.push({ role: "user", content: text });
  sabiState.busy = true; sbRender();
  try {
    const token = await currentUser.getIdToken();
    const res = await fetch(sabiState.api + "/sabi", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify({ messages: sabiState.msgs.slice(-8), mode: sbIsAdmin() ? "admin" : "user", page: sbPage(), stats: sbStats() })
    });
    const data = await res.json().catch(function () { return {}; });
    if (res.ok && data.ok && data.reply) {
      const replyText = typeof data.reply === "string" ? data.reply :
        (data.reply.reply || data.reply.text || data.reply.content || data.reply.response ||
          (data.reply.message && (data.reply.message.content || data.reply.message)) || "");
      if (replyText) sabiState.msgs.push({ role: "assistant", content: String(replyText) });
      else sabiState.msgs.push({ role: "assistant", content: "I received an unreadable response. Please try again." });
      if (sbIsAdmin()) {
        const props = Array.isArray(data.actionProposals) && data.actionProposals.length ? data.actionProposals : (data.actionProposal && typeof data.actionProposal === "object" ? [data.actionProposal] : []);
        sabiState.pendingActions = props.filter(function (x) { return x && typeof x === "object"; }).slice(0, 5);
      }
    }
    else {
      const e = String(data.error || "");
      sabiState.msgs.push({ role: "assistant", content: e === "DAILY_LIMIT" ? "You have reached today's chat limit. Please come back tomorrow, or use the Support tab for urgent help."
        : e === "AI_NOT_CONFIGURED" ? "I'm not switched on yet. The admin needs to connect the AI service."
        : e === "SIGN_IN_REQUIRED" ? "Please log in again to chat with me."
        : "Sorry, I couldn't answer just now. Please try again in a moment." });
    }
  } catch (_) {
    sabiState.msgs.push({ role: "assistant", content: "I can't reach the server right now. Check your internet and try again." });
  }
  sabiState.busy = false; sbSave(); sbRender();
  return false;
}

(function sabiInit() {
  function go(u) { if (u) { sbRestore(); sbLoadCfg().then(function () { sbShowHide(u); }); } else { sabiState.msgs = []; sbShowHide(null); } }
  try { auth.onAuthStateChanged(go); } catch (_) {}
  setInterval(function () { if (currentUser) sbShowHide(); }, 3000);
})();
