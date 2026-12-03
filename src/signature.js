import { createHmac } from "node:crypto";
import { SIGNATURE_KEY } from "./constants.js";

/**
 * Firma que la web de Wallapop envía en X-Signature.
 * payload = METHOD|URL|TIMESTAMP|
 */
export function generateSignature(url, method, timestamp, form = "path") {
  let normalized = url;
  try {
    const parsed = new URL(url);
    normalized = form === "full" ? url : `${parsed.pathname}${parsed.search}`;
  } catch {
    normalized = String(url).split("?")[0];
  }
  const payload = [String(method).toUpperCase(), normalized, String(timestamp)].join("|") + "|";
  return createHmac("sha256", SIGNATURE_KEY).update(payload).digest("base64");
}

export function currentTimestamp() {
  return String(Date.now());
}
