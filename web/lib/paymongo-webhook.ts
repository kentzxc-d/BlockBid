import crypto from "node:crypto";

export interface PaymongoSignatureResult {
  valid: boolean;
  reason?: string;
}

const MAX_SIGNATURE_AGE_SECONDS = 300;
const HEX_SHA256_RE = /^[a-fA-F0-9]{64}$/;

/**
 * Verifies a PayMongo `paymongo-signature` header (`t=<ts>,te=<hex>,li=<hex>`)
 * using HMAC-SHA256 over `${t}.${rawBody}` with constant-time comparison and
 * a +/- 300 second replay window.
 */
export function verifyPaymongoSignature(
  rawBody: string,
  signatureHeader: string | null,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): PaymongoSignatureResult {
  if (!secret) {
    return { valid: false, reason: "Missing webhook secret" };
  }
  if (!signatureHeader || typeof signatureHeader !== "string") {
    return { valid: false, reason: "Missing paymongo-signature header" };
  }

  const pairs: Record<string, string> = {};
  for (const segment of signatureHeader.split(",")) {
    const eqIndex = segment.indexOf("=");
    if (eqIndex === -1) continue;
    const key = segment.slice(0, eqIndex).trim();
    const val = segment.slice(eqIndex + 1).trim();
    if (key) {
      pairs[key] = val;
    }
  }

  const rawTimestamp = pairs.t;
  if (!rawTimestamp || !/^\d+$/.test(rawTimestamp)) {
    return { valid: false, reason: "Malformed signature timestamp" };
  }

  const timestamp = Number(rawTimestamp);
  if (!Number.isSafeInteger(timestamp) || Math.abs(nowSeconds - timestamp) > MAX_SIGNATURE_AGE_SECONDS) {
    return { valid: false, reason: "Signature timestamp expired" };
  }

  const candidate = pairs.li && pairs.li.length > 0 ? pairs.li : pairs.te;
  if (!candidate || !HEX_SHA256_RE.test(candidate)) {
    return { valid: false, reason: "Malformed signature digest" };
  }

  const expected = crypto
    .createHmac("sha256", secret)
    .update(`${rawTimestamp}.${rawBody}`)
    .digest("hex");

  const candidateBuf = Buffer.from(candidate, "hex");
  const expectedBuf = Buffer.from(expected, "hex");

  if (
    candidateBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(candidateBuf, expectedBuf)
  ) {
    return { valid: false, reason: "Signature mismatch" };
  }

  return { valid: true };
}
