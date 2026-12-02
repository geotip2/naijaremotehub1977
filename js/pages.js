"use strict";
(function () {
  var cfg = window.SITE_CONFIG || {};
  document.querySelectorAll("[data-year]").forEach(function (el) {
    el.textContent = new Date().getFullYear();
  });
  document.querySelectorAll("[data-updated]").forEach(function (el) {
    el.textContent = cfg.lastUpdated || "";
  });
  var list = document.getElementById("contactOptions");
  if (!list) return;
  var shown = 0;
  if (cfg.whatsapp) {
    var wa = document.createElement("a");
    wa.className = "btn";
    wa.href = "https://wa.me/" + String(cfg.whatsapp).replace(/\D/g, "");
    wa.target = "_blank";
    wa.rel = "noopener";
    wa.textContent = "Chat on WhatsApp";
    list.appendChild(wa);
    shown++;
  }
  if (cfg.supportEmail) {
    var em = document.createElement("a");
    em.className = "btn btn-outline";
    em.href = "mailto:" + cfg.supportEmail;
    em.textContent = "Email " + cfg.supportEmail;
    list.appendChild(em);
    shown++;
  }
  if (!shown) {
    var p = document.createElement("p");
    p.textContent = "Sign in to your member area and send us a message from there, or check the latest announcements on the home page.";
    list.appendChild(p);
  }
})();
