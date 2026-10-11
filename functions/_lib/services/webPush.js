// Browser push delivery — WebCrypto-native (the `web-push` npm package is
// Node-crypto bound and fails on Workers with "crypto.createECDH is not a
// function"). @pushforge/builder builds the VAPID JWT + encrypts the payload
// entirely with the standard WebCrypto API, so it runs unchanged here.
//
// NOTE: VAPID_PRIVATE_KEY changed format when moving off the `web-push`
// package — it must now be the PRIVATE KEY in JWK form (VAPID_PRIVATE_KEY_JWK),
// not the old base64url string. Generate a new pair with:
//   npx @pushforge/builder vapid
// and set VAPID_PUBLIC_KEY (unchanged — same raw base64url string, still read
// by the browser via GET /notifications/vapid-public-key) and
// VAPID_PRIVATE_KEY_JWK (the new JSON private key) in the Cloudflare Pages
// environment. See README.md.
import { buildPushHTTPRequest } from "@pushforge/builder";

// Sends one push to one subscription. Returns { ok, status } — never throws;
// callers decide what to do with a dead subscription (404/410).
export async function sendWebPush(subscription, payload, env) {
  const jwkStr = env.VAPID_PRIVATE_KEY_JWK;
  if (!jwkStr) return { ok: false, skipped: true };
  let privateJWK;
  try { privateJWK = JSON.parse(jwkStr); } catch { return { ok: false, skipped: true }; }

  try {
    const { endpoint, headers, body } = await buildPushHTTPRequest({
      privateJWK,
      subscription,
      message: {
        payload,
        adminContact: env.VAPID_SUBJECT || "mailto:admin@campaign.tool",
        options: { ttl: 3600, urgency: "normal" },
      },
    });
    const res = await fetch(endpoint, { method: "POST", headers, body });
    return { ok: res.ok, status: res.status };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}
