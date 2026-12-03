"use strict";
/*
  Support tickets. Members open a ticket (Dashboard -> Support) and chat with the admin;
  admins answer from Admin -> Support Inbox. One document per ticket in "support_tickets":
    uid, email, full_name, subject, category, status ("open" | "answered" | "closed"),
    replies: [{ by: "member"|"admin", name, text, at }], createdAt, updatedAt
*/
const SUPPORT_CATS = ["Payment", "Withdrawal", "Account", "Courses", "Tasks", "Other"];
const SUPPORT_STATUS = { open: ["Open", "bg-amber-100 text-amber-900"], answered: ["Answered", "bg-green-100 text-green-800"], closed: ["Closed", "bg-slate-200 text-slate-700"] };
const supportState = { mine: [], inbox: [], openMine: null, openInbox: null, filter: "open", loading: false };

function spDate(ms) {
  if (!ms) return "";
  try { return new Date(ms).toLocaleString("en-NG", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Africa/Lagos" }); }
  catch (_) { return new Date(ms).toLocaleString(); }
}
function spMs(t) { return t && t.toMillis ? t.toMillis() : 0; }
function spPill(s) { const x = SUPPORT_STATUS[s] || SUPPORT_STATUS.open; return '<span class="pill ' + x[1] + '">' + x[0] + '</span>'; }
function spLast(t) { const r = t.replies || []; return r.length ? r[r.length - 1].at || 0 : spMs(t.createdAt); }

function spThread(t) {
  return '<div class="space-y-2 mt-3">' + (t.replies || []).map(function (r) {
    const admin = r.by === "admin";
    return '<div class="rounded-xl p-3 text-sm ' + (admin ? "bg-green-50 border border-green-200" : "bg-slate-50 border") + '"><div class="flex justify-between gap-2 text-xs text-slate-500"><b>' + (admin ? "🛟 Support team" : "👤 " + safeText(r.name || "Member")) + '</b><span>' + safeText(spDate(r.at)) + '</span></div><p class="mt-1 whitespace-pre-wrap break-words">' + safeText(r.text) + '</p></div>';
  }).join("") + '</div>';
}

/* ---------- member side ---------- */
async function loadMyTickets() {
  const box = document.getElementById("myTickets");
  if (!box || !currentUser) return;
  try {
    const snap = await db.collection("support_tickets").where("uid", "==", currentUser.uid).get();
    supportState.mine = snap.docs.map(function (d) { return Object.assign({ id: d.id }, d.data() || {}); }).sort(function (a, b) { return spLast(b) - spLast(a); });
    renderMyTickets();
  } catch (e) { box.innerHTML = '<p class="text-sm text-red-600">Could not load your tickets. ' + safeText(friendlyError(e)) + '</p>'; }
}

function renderMyTickets() {
  const box = document.getElementById("myTickets");
  if (!box) return;
  const list = supportState.mine;
  if (!list.length) { box.innerHTML = '<p class="text-sm text-slate-500">You have no tickets yet.</p>'; return; }
  box.innerHTML = list.map(function (t) {
    const open = supportState.openMine === t.id;
    let body = "";
    if (open) {
      body = spThread(t) + (t.status === "closed"
        ? '<p class="text-xs text-slate-500 mt-3">This ticket is closed. Open a new ticket if you still need help.</p>'
        : '<textarea id="spReply_' + safeText(t.id) + '" class="field mt-3" rows="3" maxlength="2000" placeholder="Write a reply…"></textarea><div class="flex gap-2 mt-2"><button type="button" class="btn btn-green flex-1 !py-2" onclick="memberReplyTicket(\'' + safeText(t.id) + '\')">Send reply</button><button type="button" class="btn btn-light !py-2" onclick="closeMyTicket(\'' + safeText(t.id) + '\')">Close ticket</button></div>');
    }
    return '<div class="border rounded-xl p-3 bg-white"><button type="button" class="w-full text-left" onclick="toggleMyTicket(\'' + safeText(t.id) + '\')"><div class="flex justify-between gap-2 flex-wrap"><b>' + safeText(t.subject || "Ticket") + '</b>' + spPill(t.status) + '</div><p class="text-xs text-slate-500 mt-1">' + safeText(t.category || "Other") + ' · ' + safeText(spDate(spLast(t))) + ' · ' + (t.replies || []).length + ' message(s)</p></button>' + body + '</div>';
  }).join("");
}
function toggleMyTicket(id) { supportState.openMine = supportState.openMine === id ? null : id; renderMyTickets(); }

async function submitTicket() {
  if (!currentUser || !userData) return openAuth("login");
  const subject = (document.getElementById("spSubject").value || "").trim();
  const message = (document.getElementById("spMessage").value || "").trim();
  const category = document.getElementById("spCategory").value || "Other";
  if (subject.length < 4) return showNotice("spMsg", "Please enter a short subject (at least 4 characters).");
  if (message.length < 10) return showNotice("spMsg", "Please describe the problem (at least 10 characters).");
  const btn = document.getElementById("spSubmitBtn");
  if (btn) btn.disabled = true;
  try {
    const now = Date.now();
    await db.collection("support_tickets").add({
      uid: currentUser.uid, email: cleanEmail(currentUser.email), full_name: userData.full_name || "",
      subject: subject.slice(0, 120), category: SUPPORT_CATS.indexOf(category) >= 0 ? category : "Other", status: "open",
      replies: [{ by: "member", name: userData.full_name || "Member", text: message.slice(0, 2000), at: now }],
      createdAt: serverTimestamp(), updatedAt: serverTimestamp()
    });
    document.getElementById("spSubject").value = ""; document.getElementById("spMessage").value = "";
    showNotice("spMsg", "Ticket sent. We will reply here and you will get a notification.", "success");
    loadMyTickets();
  } catch (e) { showNotice("spMsg", friendlyError(e)); }
  finally { if (btn) btn.disabled = false; }
}

async function spAppend(id, by, text, newStatus) {
  const ref = db.collection("support_tickets").doc(id);
  let ticket = null;
  await db.runTransaction(async function (tx) {
    const s = await tx.get(ref);
    if (!s.exists) throw new Error("Ticket not found.");
    const t = s.data() || {};
    if (t.status === "closed" && by === "member") throw new Error("This ticket is closed.");
    const replies = (t.replies || []).concat([{ by: by, name: by === "admin" ? "Support team" : (userData.full_name || "Member"), text: text.slice(0, 2000), at: Date.now() }]);
    tx.update(ref, { replies: replies, status: newStatus, updatedAt: serverTimestamp() });
    ticket = t;
  });
  return ticket;
}

async function memberReplyTicket(id) {
  const el = document.getElementById("spReply_" + id);
  const text = el ? el.value.trim() : "";
  if (!text) return alert("Write your reply first.");
  try { await spAppend(id, "member", text, "open"); await loadMyTickets(); } catch (e) { alert(friendlyError(e)); }
}
async function closeMyTicket(id) {
  if (!confirm("Close this ticket?")) return;
  try { await db.collection("support_tickets").doc(id).update({ status: "closed", updatedAt: serverTimestamp() }); await loadMyTickets(); } catch (e) { alert(friendlyError(e)); }
}

/* ---------- admin side ---------- */
async function loadSupportInbox() {
  const box = document.getElementById("supportInbox");
  if (!box || !(userData && userData.is_admin === true)) return;
  try {
    const snap = await db.collection("support_tickets").orderBy("createdAt", "desc").limit(200).get();
    supportState.inbox = snap.docs.map(function (d) { return Object.assign({ id: d.id }, d.data() || {}); }).sort(function (a, b) { return spLast(b) - spLast(a); });
    renderSupportInbox();
  } catch (e) { box.innerHTML = '<p class="text-sm text-red-600">Could not load tickets. Check the Firestore rules for <b>support_tickets</b> (see the README).</p>'; }
}
function setSupportFilter(f) { supportState.filter = f; renderSupportInbox(); }
function toggleInboxTicket(id) { supportState.openInbox = supportState.openInbox === id ? null : id; renderSupportInbox(); }

function renderSupportInbox() {
  const box = document.getElementById("supportInbox");
  if (!box) return;
  const all = supportState.inbox, f = supportState.filter;
  const count = function (s) { return all.filter(function (t) { return t.status === s; }).length; };
  const tabs = [["open", "Needs reply (" + count("open") + ")"], ["answered", "Answered (" + count("answered") + ")"], ["closed", "Closed (" + count("closed") + ")"], ["all", "All"]];
  const bar = document.getElementById("supportFilters");
  if (bar) bar.innerHTML = tabs.map(function (x) { return '<button type="button" class="pill ' + (f === x[0] ? "bg-green-700 text-white" : "bg-slate-100") + '" onclick="setSupportFilter(\'' + x[0] + '\')">' + x[1] + '</button>'; }).join("");
  const rows = all.filter(function (t) { return f === "all" || (t.status || "open") === f; });
  if (!rows.length) { box.innerHTML = '<p class="text-sm text-slate-500">No tickets here.</p>'; return; }
  box.innerHTML = rows.map(function (t) {
    const open = supportState.openInbox === t.id, sid = safeText(t.id);
    let body = "";
    if (open) {
      body = '<p class="text-xs text-slate-500 mt-2">' + safeText(t.full_name || "") + ' · ' + safeText(t.email || "") + '</p>' + spThread(t) +
        (t.status === "closed" ? '<button type="button" class="btn btn-light mt-3 !py-2" onclick="adminSetTicketStatus(\'' + sid + '\',\'open\')">Reopen</button>'
          : '<textarea id="spAdminReply_' + sid + '" class="field mt-3" rows="3" maxlength="2000" placeholder="Write your answer…"></textarea><div class="flex gap-2 mt-2"><button type="button" class="btn btn-green flex-1 !py-2" onclick="adminReplyTicket(\'' + sid + '\')">Send answer</button><button type="button" class="btn btn-light !py-2" onclick="adminSetTicketStatus(\'' + sid + '\',\'closed\')">Close</button></div>');
    }
    return '<div class="border rounded-xl p-3 bg-white"><button type="button" class="w-full text-left" onclick="toggleInboxTicket(\'' + sid + '\')"><div class="flex justify-between gap-2 flex-wrap"><b>' + safeText(t.subject || "Ticket") + '</b>' + spPill(t.status) + '</div><p class="text-xs text-slate-500 mt-1">' + safeText(t.full_name || t.email || "") + ' · ' + safeText(t.category || "Other") + ' · ' + safeText(spDate(spLast(t))) + '</p></button>' + body + '</div>';
  }).join("");
}

async function adminReplyTicket(id) {
  if (!(userData && userData.is_admin === true)) return;
  const el = document.getElementById("spAdminReply_" + id);
  const text = el ? el.value.trim() : "";
  if (!text) return alert("Write your answer first.");
  try {
    const t = await spAppend(id, "admin", text, "answered");
    if (t && t.uid) sendNotification(t.uid, "Support replied", 'We answered your ticket "' + String(t.subject || "").slice(0, 60) + '". Open Dashboard → Support to read it.');
    logAudit("support_reply", "Replied to ticket: " + String(t && t.subject || "").slice(0, 80), { ticket: id, member: t && t.email });
    await loadSupportInbox();
  } catch (e) { alert(friendlyError(e)); }
}
async function adminSetTicketStatus(id, status) {
  if (!(userData && userData.is_admin === true)) return;
  try { await db.collection("support_tickets").doc(id).update({ status: status, updatedAt: serverTimestamp() }); await loadSupportInbox(); } catch (e) { alert(friendlyError(e)); }
}
