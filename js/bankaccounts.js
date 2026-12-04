"use strict";
/*
  Saved bank accounts for withdrawals. Up to 5 accounts are kept on the member's own user
  document as  bankAccounts.<id> = { bank, number, added, last_used }.  Picking one fills the
  withdrawal form; the most recently used account is pre-selected.
*/
const MAX_BANKS = 5;
const NG_BANKS = ["Access Bank", "Citibank Nigeria", "Ecobank Nigeria", "Fidelity Bank", "First Bank of Nigeria", "First City Monument Bank (FCMB)", "Globus Bank", "Guaranty Trust Bank (GTBank)", "Heritage Bank", "Keystone Bank", "Kuda Bank", "Moniepoint MFB", "OPay", "PalmPay", "Polaris Bank", "Providus Bank", "Stanbic IBTC Bank", "Standard Chartered Bank", "Sterling Bank", "SunTrust Bank", "Titan Trust Bank", "Union Bank", "United Bank for Africa (UBA)", "Unity Bank", "VFD Microfinance Bank", "Wema Bank", "Zenith Bank"];

function bkId(bank, number) { return "b" + String(number).replace(/\D/g, "") + "_" + String(bank).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 12); }
function bkMask(n) { n = String(n || ""); return "••••" + n.slice(-4); }
function bkList() {
  const m = (userData && userData.bankAccounts) || {};
  return Object.keys(m).map(function (k) { return Object.assign({ id: k }, m[k]); }).filter(function (b) { return b && b.bank && /^\d{10}$/.test(String(b.number)); })
    .sort(function (a, b) { return Number(b.last_used || b.added || 0) - Number(a.last_used || a.added || 0); });
}

function initBankList() {
  if (!document.getElementById("bankList")) {
    const dl = document.createElement("datalist"); dl.id = "bankList";
    dl.innerHTML = NG_BANKS.map(function (b) { return '<option value="' + safeText(b) + '"></option>'; }).join("");
    document.body.appendChild(dl);
  }
  const bn = document.getElementById("bankName");
  if (bn && !bn.getAttribute("list")) { bn.setAttribute("list", "bankList"); bn.setAttribute("autocomplete", "off"); }
}

function renderSavedBanks() {
  const box = document.getElementById("savedBanksBox");
  if (!box || !userData) return;
  initBankList();
  const list = bkList();
  if (!list.length) { box.innerHTML = ""; return; }
  const bankEl = document.getElementById("bankName"), acctEl = document.getElementById("accountNumber");
  const empty = bankEl && acctEl && !bankEl.value && !acctEl.value;
  box.innerHTML = '<div class="sm:col-span-2"><p class="text-sm font-bold">💾 Saved accounts</p><div class="flex flex-wrap gap-2 mt-1">' + list.map(function (b) {
    return '<span class="inline-flex items-center border rounded-full bg-slate-50 overflow-hidden"><button type="button" class="px-3 py-1 text-sm font-bold" onclick="useSavedBank(\'' + safeText(b.id) + '\')">' + safeText(b.bank) + ' · ' + bkMask(b.number) + '</button><button type="button" class="px-2 py-1 text-slate-500" aria-label="Remove saved account" onclick="removeSavedBank(\'' + safeText(b.id) + '\')">✕</button></span>';
  }).join("") + '</div></div>';
  if (empty) useSavedBank(list[0].id);
}
function useSavedBank(id) {
  const b = bkList().find(function (x) { return x.id === id; });
  if (!b) return;
  document.getElementById("bankName").value = b.bank;
  document.getElementById("accountNumber").value = b.number;
  const amt = document.getElementById("withdrawAmount"); if (amt) amt.focus();
}
async function removeSavedBank(id) {
  if (!currentUser || !userData || !confirm("Remove this saved account?")) return;
  try {
    await db.collection("users").doc(currentUser.uid).update({ ["bankAccounts." + id]: firebase.firestore.FieldValue.delete() });
    const m = Object.assign({}, userData.bankAccounts || {}); delete m[id]; userData.bankAccounts = m;
    const b = document.getElementById("bankName"), a = document.getElementById("accountNumber"); if (b) b.value = ""; if (a) a.value = "";
    renderSavedBanks();
  } catch (e) { alert(friendlyError(e)); }
}

/* Called after a withdrawal request succeeds. Best effort: never blocks the withdrawal. */
async function rememberBank(bank, number) {
  try {
    const chk = document.getElementById("saveBankChk");
    if (!currentUser || !userData || (chk && !chk.checked)) return;
    const id = bkId(bank, number), have = (userData.bankAccounts || {});
    const now = Date.now();
    if (!have[id] && Object.keys(have).length >= MAX_BANKS) {
      const oldest = bkList().slice(-1)[0];
      if (oldest) { await db.collection("users").doc(currentUser.uid).update({ ["bankAccounts." + oldest.id]: firebase.firestore.FieldValue.delete() }); delete have[oldest.id]; }
    }
    const entry = { bank: String(bank).slice(0, 60), number: String(number), added: have[id] ? have[id].added : now, last_used: now };
    await db.collection("users").doc(currentUser.uid).update({ ["bankAccounts." + id]: entry });
    userData.bankAccounts = Object.assign({}, have); userData.bankAccounts[id] = entry;
    renderSavedBanks();
  } catch (e) { console.log("Bank not saved", e); }
}
