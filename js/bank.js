"use strict";
/*
  Saved bank accounts. Up to 3 payout accounts are kept on the member's own user document:
    bankAccounts.<id> = { bank_name, account_number, account_name, createdAt }
    defaultBankId     = <id>
  The withdrawal form can fill itself from a saved account; accounts are shown masked.
*/
const MAX_BANKS = 3;
const NG_BANKS = ["Access Bank", "Citibank Nigeria", "Ecobank Nigeria", "Fidelity Bank", "First Bank of Nigeria", "First City Monument Bank (FCMB)", "Globus Bank", "Guaranty Trust Bank (GTBank)", "Heritage Bank", "Jaiz Bank", "Keystone Bank", "Kuda Bank", "Moniepoint MFB", "OPay", "PalmPay", "Polaris Bank", "Providus Bank", "Stanbic IBTC Bank", "Standard Chartered Bank", "Sterling Bank", "SunTrust Bank", "Taj Bank", "Titan Trust Bank", "Union Bank", "United Bank for Africa (UBA)", "Unity Bank", "VFD Microfinance Bank", "Wema Bank", "Zenith Bank"];

function bkList() {
  const m = (userData && userData.bankAccounts) || {};
  return Object.keys(m).map(function (id) { return Object.assign({ id: id }, m[id]); }).sort(function (a, b) { return (a.createdAt || 0) - (b.createdAt || 0); });
}
function bkMask(n) { n = String(n || ""); return "••••" + n.slice(-4); }
function bkId() { return "b" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5); }

function renderBankPicker() {
  const form = document.getElementById("withdrawForm");
  if (!form || !userData) return;
  const dl = document.getElementById("ngBanks");
  if (dl && !dl.options.length) dl.innerHTML = NG_BANKS.map(function (b) { return '<option value="' + safeText(b) + '"></option>'; }).join("");
  const list = bkList(), def = userData.defaultBankId;
  const pick = document.getElementById("bankPick");
  if (pick) {
    const cur = pick.value;
    pick.innerHTML = '<option value="">Enter a new account</option>' + list.map(function (b) { return '<option value="' + safeText(b.id) + '">' + safeText(b.bank_name) + " " + bkMask(b.account_number) + (b.id === def ? " (default)" : "") + '</option>'; }).join("");
    pick.value = list.some(function (b) { return b.id === cur; }) ? cur : "";
    const wrap = document.getElementById("bankPickWrap"); if (wrap) wrap.classList.toggle("hidden", !list.length);
  }
  const mg = document.getElementById("bankManage");
  if (mg) {
    mg.innerHTML = list.length ? '<h3 class="font-bold text-sm">My saved accounts (' + list.length + '/' + MAX_BANKS + ')</h3><div class="space-y-1 mt-2">' + list.map(function (b) {
      const id = safeText(b.id);
      return '<div class="border rounded-xl p-2 flex items-center justify-between gap-2 text-sm"><span class="min-w-0"><b class="block truncate">' + safeText(b.bank_name) + " " + bkMask(b.account_number) + (b.id === def ? ' <span class="pill bg-green-100 text-green-800">Default</span>' : "") + '</b>' + (b.account_name ? '<span class="text-xs text-slate-500 block truncate">' + safeText(b.account_name) + '</span>' : "") + '</span><span class="flex gap-2 shrink-0">' +
        (b.id !== def ? '<button type="button" class="text-xs font-bold text-green-700 underline" onclick="setDefaultBank(\'' + id + '\')">Make default</button>' : "") + '<button type="button" class="text-xs font-bold text-red-600 underline" onclick="removeBank(\'' + id + '\')">Remove</button></span></div>';
    }).join("") + '</div>' : "";
  }
  const sv = document.getElementById("saveBankWrap");
  if (sv) sv.classList.toggle("hidden", list.length >= MAX_BANKS);
}

function useSavedBank(id) {
  const b = bkList().find(function (x) { return x.id === id; });
  const bn = document.getElementById("bankName"), an = document.getElementById("accountNumber");
  if (!b) { if (bn) bn.value = ""; if (an) an.value = ""; return; }
  bn.value = b.bank_name; an.value = b.account_number;
  const nm = document.getElementById("accountName"); if (nm) nm.value = b.account_name || "";
}

/* Called by requestWithdrawal after the request succeeded. */
async function saveBankFromForm(bank, acct) {
  try {
    const cb = document.getElementById("saveBankCheck");
    if (!cb || !cb.checked || !currentUser || !userData) return;
    const list = bkList();
    if (list.length >= MAX_BANKS || list.some(function (b) { return b.account_number === acct && b.bank_name.toLowerCase() === bank.toLowerCase(); })) return;
    const nmEl = document.getElementById("accountName");
    const entry = { bank_name: bank.slice(0, 60), account_number: acct, account_name: nmEl ? String(nmEl.value || "").replace(/[<>]/g, "").trim().slice(0, 60) : "", createdAt: Date.now() };
    const id = bkId(), upd = { ["bankAccounts." + id]: entry };
    if (!userData.defaultBankId) upd.defaultBankId = id;
    await db.collection("users").doc(currentUser.uid).update(upd);
    userData.bankAccounts = Object.assign({}, userData.bankAccounts || {}); userData.bankAccounts[id] = entry;
    if (!userData.defaultBankId) userData.defaultBankId = id;
  } catch (e) { console.log("Bank not saved", e); }
}

async function addBankOnly() {
  if (!currentUser || !userData) return openAuth("login");
  const bank = (document.getElementById("bankName").value || "").trim(), acct = (document.getElementById("accountNumber").value || "").trim();
  if (!bank || !/^[0-9]{10}$/.test(acct)) return showNotice("withdrawMessage", "Enter the bank name and a valid 10-digit account number first.");
  if (bkList().length >= MAX_BANKS) return showNotice("withdrawMessage", "You can save up to " + MAX_BANKS + " accounts. Remove one first.");
  if (bkList().some(function (b) { return b.account_number === acct && b.bank_name.toLowerCase() === bank.toLowerCase(); })) return showNotice("withdrawMessage", "This account is already saved.");
  const cb = document.getElementById("saveBankCheck"); const prev = cb ? cb.checked : false; if (cb) cb.checked = true;
  await saveBankFromForm(bank, acct);
  if (cb) cb.checked = prev;
  renderBankPicker();
  showNotice("withdrawMessage", "Account saved.", "success");
}
async function setDefaultBank(id) {
  try { await db.collection("users").doc(currentUser.uid).update({ defaultBankId: id }); userData.defaultBankId = id; renderBankPicker(); } catch (e) { alert(friendlyError(e)); }
}
async function removeBank(id) {
  if (!confirm("Remove this saved account?")) return;
  try {
    const upd = { ["bankAccounts." + id]: firebase.firestore.FieldValue.delete() };
    const rest = bkList().filter(function (b) { return b.id !== id; });
    if (userData.defaultBankId === id) upd.defaultBankId = rest.length ? rest[0].id : firebase.firestore.FieldValue.delete();
    await db.collection("users").doc(currentUser.uid).update(upd);
    const m = Object.assign({}, userData.bankAccounts || {}); delete m[id]; userData.bankAccounts = m;
    if (userData.defaultBankId === id) { if (rest.length) userData.defaultBankId = rest[0].id; else delete userData.defaultBankId; }
    renderBankPicker();
  } catch (e) { alert(friendlyError(e)); }
}
