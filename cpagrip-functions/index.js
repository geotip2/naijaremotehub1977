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
      if (!["approved", "complete", "completed", "success", "1"].includes(status)) {
        return reply(res, 200, "IGNORED_NON_APPROVED_CONVERSION");
      }

      const payoutUsd = Number(payoutRaw);
      if (payoutUsd <= 0 || payoutUsd > 1000) return reply(res, 400, "PAYOUT_OUT_OF_RANGE");

      const userRef = db.collection("users").doc(uid);
      const settingsRef = db.collection("settings").doc("cpagrip");
      const conversionKey = crypto.createHash("sha256").update(conversionId).digest("hex");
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
