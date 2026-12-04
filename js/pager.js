"use strict";
/*
  Shared paging helper: 10 items per page with Previous / numbered pages / Next, plus a
  "Read more" toggle for long descriptions. Used by Tasks, Points Shop and Jobs.
*/
const PAGE_SIZE = 10;
const pgState = {};
const pgCfg = {
  tasks: { grid: "tasksGrid", render: function () { renderTasks(); } },
  shop: { grid: "shopGrid", render: function () { renderShopPage(); } },
  jobs: { grid: "jobsList", render: function () { renderJobs(); } }
};

/* Returns the items for the current page of `key` (and fixes the page if the list shrank). */
function pgSlice(key, arr) {
  const pages = Math.max(1, Math.ceil(arr.length / PAGE_SIZE));
  let p = Number(pgState[key]) || 1;
  if (p > pages) p = pages; if (p < 1) p = 1;
  pgState[key] = p;
  return { items: arr.slice((p - 1) * PAGE_SIZE, p * PAGE_SIZE), page: p, pages: pages, total: arr.length };
}
function pgReset(key) { pgState[key] = 1; }

function pgNumbers(page, pages) {
  const out = [], add = function (n) { if (out.indexOf(n) === -1) out.push(n); };
  add(1); for (let i = page - 1; i <= page + 1; i++) if (i > 1 && i < pages) add(i); if (pages > 1) add(pages);
  out.sort(function (a, b) { return a - b; });
  const res = []; out.forEach(function (n, i) { if (i && n - out[i - 1] > 1) res.push("…"); res.push(n); });
  return res;
}

/* Draws (or clears) the pager under the list for `key`. */
function pgMount(key, total) {
  const cfg = pgCfg[key], grid = cfg && document.getElementById(cfg.grid);
  if (!grid) return;
  let box = document.getElementById(key + "Pager");
  if (!box) { box = document.createElement("div"); box.id = key + "Pager"; grid.insertAdjacentElement("afterend", box); }
  const pages = Math.ceil(total / PAGE_SIZE), page = Number(pgState[key]) || 1;
  if (pages <= 1) { box.innerHTML = ""; return; }
  const btn = function (label, n, on, extra) { return '<button type="button" class="px-3 py-2 rounded-lg text-sm font-bold border ' + (on ? "bg-green-700 text-white border-green-700" : "bg-white") + (extra || "") + '" ' + (on === null ? "disabled" : "") + ' onclick="pgGo(\'' + key + '\',' + n + ')">' + label + '</button>'; };
  box.innerHTML = '<nav class="mt-4 flex flex-wrap items-center justify-center gap-1" aria-label="Pages">' +
    '<button type="button" class="px-3 py-2 rounded-lg text-sm font-bold border bg-white' + (page <= 1 ? " opacity-40" : "") + '" ' + (page <= 1 ? "disabled" : "") + ' onclick="pgGo(\'' + key + '\',' + (page - 1) + ')">‹ Prev</button>' +
    pgNumbers(page, pages).map(function (n) { return n === "…" ? '<span class="px-1 text-slate-400">…</span>' : btn(n, n, n === page); }).join("") +
    '<button type="button" class="px-3 py-2 rounded-lg text-sm font-bold border bg-white' + (page >= pages ? " opacity-40" : "") + '" ' + (page >= pages ? "disabled" : "") + ' onclick="pgGo(\'' + key + '\',' + (page + 1) + ')">Next ›</button></nav>' +
    '<p class="text-center text-xs text-slate-500 mt-2">Page ' + page + ' of ' + pages + ' · ' + total + ' items</p>';
}
function pgGo(key, n) {
  pgState[key] = Math.max(1, Number(n) || 1);
  if (pgCfg[key]) pgCfg[key].render();
  const g = document.getElementById(pgCfg[key].grid);
  if (g) { const top = g.getBoundingClientRect().top + window.scrollY - 90; window.scrollTo({ top: Math.max(0, top), behavior: "smooth" }); }
}

/* Long text clamped to 3 lines with a Read more / Show less button. */
function moreText(text, cls) {
  const t = String(text || "");
  const long = t.length > 130 || t.split("\n").length > 3;
  return '<div class="flex-1"><p class="' + (cls || "text-sm text-slate-600 mt-1") + ' whitespace-pre-wrap break-words' + (long ? " clamp3" : "") + '">' + safeText(t) + '</p>' +
    (long ? '<button type="button" class="text-xs font-bold text-green-700 underline mt-1" onclick="toggleMore(this)">Read more</button>' : "") + '</div>';
}
function toggleMore(b) {
  const p = b.previousElementSibling; if (!p) return;
  const open = p.classList.toggle("clamp3");
  b.textContent = open ? "Read more" : "Show less";
}
