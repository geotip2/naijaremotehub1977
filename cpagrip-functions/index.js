"use strict";

const crypto = require("crypto");
const admin = require("firebase-admin");
const { onRequest } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");

admin.initializeApp();
const db = admin.firestore();
const CPAGRIP_POSTBACK_PASSWORD = defineSecret("CPAGRIP_POSTBACK_PASSWORD");

function safeEqual(a, b) {
  const left = Buffer.from(String(a || ""), "utf8");
  const right = Buffer.from(String(b || ""), "utf8");
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function firstValue(query, names) {
  for (const name of names) {
    const value = query[name];
    if (value !== undefined && value !== null && String(value).trim() !== "") {
      return String(value).trim();
    }
  }
  return "";
}

function reply(res, status, message) {
  return res.status(status).type("text/plain").send(message);
}

function keyFor(conversionId) {
  return crypto.createHash("sha256").update(String(conversionId)).digest("hex");
}

// A reversed/charged-back conversion takes its points back. The balance may go
// below zero if the member already converted them; conversion is blocked until
// the balance is positive again.
async function reverseConversion(uid, conversionId) {
  const key = keyFor(conversionId);
  const conversionRef = db.collection("cpa_conversions").doc(key);
  const ledgerRef = db.collection("survey_earnings_ledger").doc(key);
  const earningsRef = db.collection("survey_earnings").doc(uid);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(conversionRef);
    if (!snap.exists) return "REVERSAL_UNKNOWN_CONVERSION";
    const c = snap.data();
    if (c.uid !== uid) return "REVERSAL_UID_MISMATCH";
    if (c.status === "reversed") return "REVERSAL_ALREADY_APPLIED";
    const now = admin.firestore.FieldValue.serverTimestamp();
    const pts = Number(c.points || 0);
    tx.update(conversionRef, { status: "reversed", reversedAt: now });
    tx.set(ledgerRef, { status: "reversed", reversedAt: now }, { merge: true });
    tx.set(earningsRef, {
      uid,
      availablePoints: admin.firestore.FieldValue.increment(-pts),
      totalEarnedPoints: admin.firestore.FieldValue.increment(-pts),
      updatedAt: now
    }, { merge: true });
    return "REVERSED";
  });
}

/**
 * CPAGrip Global Postback
 *
 * Expected CPAGrip parameters:
 * password={your password}
 * tracking_id={member Firebase UID}
 * payout={approved USD payout}
 * offer_id={offer ID}
 * transaction_id={unique conversion ID}
 *
 * The transaction_id field is required for safe retry/deduplication. If CPAGrip
 * does not expose this macro in the account's postback builder, do not enable
 * automatic crediting until CPAGrip confirms a unique conversion macro.
 */
exports.cpagripPostback = onRequest(
  {
    region: "us-central1",
    secrets: [CPAGRIP_POSTBACK_PASSWORD],
    maxInstances: 10,
    timeoutSeconds: 30
  },
  async (req, res) => {
    if (req.method !== "GET" && req.method !== "POST") {
      return reply(res, 405, "METHOD_NOT_ALLOWED");
    }

    try {
      const input = req.method === "GET" ? req.query : { ...req.query, ...req.body };
      const suppliedPassword = firstValue(input, ["password"]);
      if (!safeEqual(suppliedPassword, CPAGRIP_POSTBACK_PASSWORD.value())) {
        return reply(res, 403, "INVALID_PASSWORD");
      }

      const uid = firstValue(input, ["tracking_id"]);
      const payoutRaw = firstValue(input, ["payout", "amount"]);
      const offerId = firstValue(input, ["offer_id", "offerid", "id"]);
      const conversionId = firstValue(input, ["transaction_id", "conversion_id", "conversionid", "txn_id"]);
      const currency = (firstValue(input, ["currency"]) || "USD").toUpperCase();
      const status = (firstValue(input, ["status", "conversion_status"]) || "approved").toLowerCase();

      if (!uid || uid.length > 128 || uid.includes("/")) return reply(res, 400, "INVALID_TRACKING_ID");
      if (!conversionId || conversionId.length > 200) return reply(res, 400, "UNIQUE_CONVERSION_ID_REQUIRED");
      if (!payoutRaw || !Number.isFinite(Number(payoutRaw))) return reply(res, 400, "INVALID_PAYOUT");
      if (currency !== "USD") return reply(res, 400, "UNSUPPORTED_CURRENCY");
      const REVERSED = ["reversed", "reversal", "chargeback", "rejected", "declined", "cancelled", "canceled", "fraud", "-1"];
      if (REVERSED.includes(status)) {
        const outcome = await reverseConversion(uid, conversionId);
        return reply(res, 200, outcome);
      }
      if (!["approved", "complete", "completed", "success", "1"].includes(status)) {
        return reply(res, 200, "IGNORED_NON_APPROVED_CONVERSION");
      }

      const payoutUsd = Number(payoutRaw);
      if (payoutUsd <= 0 || payoutUsd > 1000) return reply(res, 400, "PAYOUT_OUT_OF_RANGE");

      const userRef = db.collection("users").doc(uid);
      const settingsRef = db.collection("settings").doc("cpagrip");
      const conversionKey = keyFor(conversionId);
      const conversionRef = db.collection("cpa_conversions").doc(conversionKey);
      const ledgerRef = db.collection("survey_earnings_ledger").doc(conversionKey);
      const earningsRef = db.collection("survey_earnings").doc(uid);

      const result = await db.runTransaction(async (tx) => {
        const [userSnap, settingsSnap, existingSnap] = await Promise.all([
          tx.get(userRef),
          tx.get(settingsRef),
          tx.get(conversionRef)
        ]);

        if (!userSnap.exists) throw new Error("MEMBER_NOT_FOUND");
        if (existingSnap.exists) return { duplicate: true };

        const config = settingsSnap.exists ? settingsSnap.data() : {};
        if (config.enabled === false) throw new Error("CPA_DISABLED");
        const pointsPerUsd = Number(config.pointsPerUsd || 7000);
        if (!Number.isFinite(pointsPerUsd) || pointsPerUsd <= 0 || pointsPerUsd > 1000000) {
          throw new Error("INVALID_CPA_REWARD_RATE");
        }
        const points = Math.floor(payoutUsd * pointsPerUsd);
        if (!Number.isSafeInteger(points) || points < 1) throw new Error("REWARD_TOO_SMALL");

        const now = admin.firestore.FieldValue.serverTimestamp();
        tx.create(conversionRef, {
          provider: "cpagrip",
          conversionId,
          uid,
          offerId: offerId || null,
          payoutUsd,
          points,
          pointsPerUsd,
          status: "approved",
          createdAt: now
        });
        tx.create(ledgerRef, {
          provider: "cpagrip",
          conversionId,
          uid,
          offerId: offerId || null,
          payoutUsd,
          points,
          status: "approved",
          createdAt: now
        });
        tx.set(earningsRef, {
          uid,
          availablePoints: admin.firestore.FieldValue.increment(points),
          totalEarnedPoints: admin.firestore.FieldValue.increment(points),
          updatedAt: now
        }, { merge: true });

        return { duplicate: false, points };
      });

      if (result.duplicate) return reply(res, 200, "DUPLICATE_IGNORED");
      return reply(res, 200, "OK");
    } catch (error) {
      const code = String(error && error.message || "UNKNOWN_ERROR");
      if (code === "MEMBER_NOT_FOUND") return reply(res, 404, code);
      if (code === "CPA_DISABLED") return reply(res, 503, code);
      if (code === "INVALID_CPA_REWARD_RATE" || code === "REWARD_TOO_SMALL") return reply(res, 500, code);
      console.error("CPAGrip postback failed:", code);
      return reply(res, 500, "POSTBACK_FAILED");
    }
  }
);

/**
 * Member converts survey reward points into wallet naira.
 * POST /api/cpagrip-convert  (Authorization: Bearer <Firebase ID token>)  body: { points }
 * Rate comes from settings/cpagrip.nairaPerPoint (default 0.1, same as the site's points rate).
 * Minimum from settings/cpagrip.minConvertPoints (default 1000).
 */
exports.cpagripConvert = onRequest(
  { region: "us-central1", maxInstances: 10, timeoutSeconds: 30 },
  async (req, res) => {
    if (req.method !== "POST") return reply(res, 405, "METHOD_NOT_ALLOWED");
    try {
      const header = String(req.get("authorization") || "");
      const token = header.startsWith("Bearer ") ? header.slice(7) : "";
      if (!token) return reply(res, 401, "SIGN_IN_REQUIRED");
      let uid;
      try { uid = (await admin.auth().verifyIdToken(token)).uid; }
      catch (_) { return reply(res, 401, "SIGN_IN_REQUIRED"); }

      const body = typeof req.body === "object" && req.body ? req.body : {};
      const points = Number(body.points);
      if (!Number.isSafeInteger(points) || points < 1) return reply(res, 400, "INVALID_POINTS");

      const userRef = db.collection("users").doc(uid);
      const settingsRef = db.collection("settings").doc("cpagrip");
      const earningsRef = db.collection("survey_earnings").doc(uid);
      const ledgerRef = db.collection("survey_earnings_ledger").doc();
      const txRef = db.collection("transactions").doc();

      const out = await db.runTransaction(async (tx) => {
        const [userSnap, settingsSnap, earnSnap] = await Promise.all([tx.get(userRef), tx.get(settingsRef), tx.get(earningsRef)]);
        if (!userSnap.exists) throw new Error("MEMBER_NOT_FOUND");
        const cfg = settingsSnap.exists ? settingsSnap.data() : {};
        if (cfg.enabled === false) throw new Error("CPA_DISABLED");
        const rate = Number(cfg.nairaPerPoint || 0.1);
        const min = Math.max(1, Number(cfg.minConvertPoints || 1000));
        if (!Number.isFinite(rate) || rate <= 0 || rate > 100) throw new Error("INVALID_RATE");
        if (points < min) throw new Error("BELOW_MINIMUM:" + min);
        const available = earnSnap.exists ? Number(earnSnap.data().availablePoints || 0) : 0;
        if (available < points) throw new Error("INSUFFICIENT_POINTS");
        const naira = Math.floor(points * rate * 100) / 100;
        if (naira <= 0) throw new Error("INVALID_RATE");
        const now = admin.firestore.FieldValue.serverTimestamp();
        const inc = admin.firestore.FieldValue.increment;
        tx.update(earningsRef, { availablePoints: inc(-points), convertedPoints: inc(points), updatedAt: now });
        tx.update(userRef, { balance: inc(naira) });
        tx.create(ledgerRef, { provider: "cpagrip", type: "conversion", uid, points, naira, rate, status: "converted", createdAt: now });
        tx.create(txRef, {
          uid, email: userSnap.data().email || "", type: "survey_conversion",
          amountNaira: naira, points, createdAt: now
        });
        return { naira, left: available - points };
      });
      return res.status(200).json({ ok: true, naira: out.naira, pointsLeft: out.left });
    } catch (error) {
      const code = String(error && error.message || "UNKNOWN_ERROR");
      const known = {
        MEMBER_NOT_FOUND: 404, CPA_DISABLED: 503, INSUFFICIENT_POINTS: 400, INVALID_RATE: 500
      };
      if (code.startsWith("BELOW_MINIMUM")) return res.status(400).json({ ok: false, error: code });
      if (known[code]) return res.status(known[code]).json({ ok: false, error: code });
      console.error("CPAGrip convert failed:", code);
      return res.status(500).json({ ok: false, error: "CONVERT_FAILED" });
    }
  }
);
