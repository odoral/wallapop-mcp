import { createRequire } from "node:module";

/** Constantes compartidas por el servidor. */

const require = createRequire(import.meta.url);
const { version } = require("../package.json");

export const VERSION = version;

export const USER_AGENTS = [
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
];

/** Clave pública que usa la web de Wallapop para firmar peticiones (HMAC-SHA256). */
export const SIGNATURE_KEY =
  "Tm93IHRoYXQgeW91J3ZlIGZvdW5kIHRoaXMsIGFyZSB5b3UgcmVhZHkgdG8gam9pbiB1cz8gam9ic0B3YWxsYXBvcC5jb20==";

/** Claves públicas de PubNub que usa el chat web de Wallapop. */
export const PUBNUB = {
  publishKey: "pub-c-255dc549-86f5-4abd-8b9e-921d5a02fde7",
  subscribeKey: "sub-c-89405e27-d4df-4d87-aca1-d6e9118f0a0d",
  appVersion: "8.2656.0",
};

export const ORDER_BY_VALUES = [
  "most_relevance",
  "newest",
  "closest",
  "price_low_to_high",
  "price_high_to_low",
];

export const CONDITION_VALUES = [
  "un_opened",
  "in_box",
  "new",
  "as_good_as_new",
  "good",
  "fair",
  "has_given_it_all",
];

export const TIME_FILTER_VALUES = ["today", "lastWeek", "lastMonth"];
