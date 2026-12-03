import { USER_AGENTS } from "./constants.js";
import { ApiError, AuthError, BlockedError } from "./errors.js";
import { generateSignature, currentTimestamp } from "./signature.js";

const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);
const SIGNATURE_STAGES = ["none", "path", "full"];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class HttpClient {
  constructor({ config, auth }) {
    this.config = config;
    this.auth = auth;
    this._lastRequestAt = 0;
    this._throttleChain = Promise.resolve();
    this._uaIndex = 0;
  }

  async get(path, options = {}) {
    return this.request({ ...options, method: "GET", path });
  }

  async post(path, body, options = {}) {
    return this.request({ ...options, method: "POST", path, body });
  }

  async put(path, body, options = {}) {
    return this.request({ ...options, method: "PUT", path, body });
  }

  async patch(path, body, options = {}) {
    return this.request({ ...options, method: "PATCH", path, body });
  }

  async delete(path, options = {}) {
    return this.request({ ...options, method: "DELETE", path });
  }

  /**
   * Ejecuta una petición con reintentos, firma X-Signature bajo 403 y
   * renovación de token bajo 401.
   */
  async request(options) {
    const {
      method = "GET",
      path,
      query,
      body,
      baseUrl = this.config.apiBase,
      headers: extraHeaders,
      auth = "optional",
      timeoutMs = this.config.timeoutMs,
      maxAttempts,
      signature = true,
      followRedirects = true,
    } = options;

    const httpMethod = method.toUpperCase();
    const idempotent = httpMethod === "GET" || httpMethod === "HEAD";
    const attempts = maxAttempts ?? (idempotent ? 3 : 1);
    // Las escrituras nunca se reenvían: si un 403 las bloquea, se informa.
    const stages = signature && idempotent ? SIGNATURE_STAGES : ["none"];

    if (auth === "required") await this.auth.ensure();

    let allowAuth = auth !== "none";
    let authRetried = false;
    let lastError;

    stageLoop: for (const stage of stages) {
      for (let attempt = 0; attempt < attempts; attempt += 1) {
        let response;
        try {
          response = await this._fetch({
            method: httpMethod,
            path,
            query,
            body,
            baseUrl,
            headers: extraHeaders,
            allowAuth,
            signatureStage: stage,
            timeoutMs,
            followRedirects,
          });
        } catch (error) {
          lastError = error;
          if (idempotent && attempt < attempts - 1) {
            await sleep(backoff(attempt));
            continue;
          }
          throw new ApiError(
            `No se pudo contactar con ${baseUrl}${path}: ${error.message}`,
            { status: 0, code: "NETWORK_ERROR", cause: error },
          );
        }

        if (response.ok) return response;

        if (response.status === 401) {
          if (allowAuth && auth === "required" && !authRetried) {
            authRetried = true;
            await this.auth.ensure({ force: true });
            attempt -= 1;
            continue;
          }
          if (allowAuth && auth === "optional") {
            allowAuth = false;
            attempt -= 1;
            continue;
          }
          throw new AuthError(
            "Wallapop ha rechazado las credenciales (401). Renueva la cookie o el token de acceso.",
            "AUTH_REJECTED",
          );
        }

        if (response.status === 403 || response.status === 451) {
          lastError = new BlockedError(
            `Wallapop ha bloqueado la petición (HTTP ${response.status}).`,
            {
              status: response.status,
              url: response.url,
              body: response.text,
            },
          );
          if (stage !== stages[stages.length - 1]) {
            await sleep(600);
            continue stageLoop;
          }
          throw lastError;
        }

        if (response.status === 429 || response.status >= 500) {
          lastError = new ApiError(
            messageForStatus(response.status, response),
            {
              status: response.status,
              url: response.url,
              body: response.text,
              code: response.status === 429 ? "RATE_LIMITED" : "SERVER_ERROR",
            },
          );
          if (idempotent && attempt < attempts - 1) {
            const retryAfter = Number.parseFloat(response.headers.get("retry-after") ?? "");
            await sleep(
              Number.isFinite(retryAfter) && retryAfter > 0
                ? Math.min(retryAfter * 1000, 10_000)
                : backoff(attempt),
            );
            continue;
          }
          throw lastError;
        }

        throw new ApiError(messageForStatus(response.status, response), {
          status: response.status,
          url: response.url,
          body: response.text,
        });
      }
    }

    throw lastError ?? new ApiError("Petición agotada sin respuesta", { code: "EXHAUSTED" });
  }

  async _fetch({
    method,
    path,
    query,
    body,
    baseUrl,
    headers,
    allowAuth,
    signatureStage,
    timeoutMs,
    followRedirects,
  }) {
    await this._throttle();

    const url = buildUrl(baseUrl, path, query);
    const requestHeaders = {
      Accept: "application/json, text/plain, */*",
      "Accept-Language": "es-ES,es;q=0.9,en;q=0.8",
      "User-Agent": this._nextUserAgent(),
      "X-DeviceOS": "0",
      "X-AppVersion": "825980",
      Origin: this.config.webBase,
      Referer: `${this.config.webBase}/`,
    };

    if (allowAuth) {
      const authHeaders = this.auth.headers();
      if (authHeaders.authorization) requestHeaders.Authorization = authHeaders.authorization;
      if (authHeaders.cookie) requestHeaders.Cookie = authHeaders.cookie;
    }

    let requestBody;
    if (body !== undefined) {
      if (body instanceof FormData) {
        requestBody = body;
      } else if (typeof body === "string") {
        requestBody = body;
        requestHeaders["Content-Type"] ??= "application/json";
      } else {
        requestBody = JSON.stringify(body);
        requestHeaders["Content-Type"] = "application/json";
      }
    }

    if (signatureStage !== "none") {
      const timestamp = currentTimestamp();
      requestHeaders.Timestamp = timestamp;
      requestHeaders["X-Signature"] = generateSignature(url, method, timestamp, signatureStage);
    }

    Object.assign(requestHeaders, headers ?? {});

    const response = await fetch(url, {
      method,
      headers: requestHeaders,
      body: requestBody,
      redirect: followRedirects ? "follow" : "manual",
      signal: AbortSignal.timeout(timeoutMs),
    });

    const text = await response.text();
    const contentType = response.headers.get("content-type") ?? "";
    let json = null;
    if (text) {
      if (contentType.includes("json") || /^\s*[[{]/.test(text)) {
        try {
          json = JSON.parse(text);
        } catch {
          json = null;
        }
      }
    }

    const result = {
      status: response.status,
      ok: response.status >= 200 && response.status < 300,
      json,
      text,
      headers: response.headers,
      url,
      data: json ?? text,
    };

    if (result.ok && !json && looksLikeBlockPage(text)) {
      throw new BlockedError("Wallapop devolvió una página de bloqueo/CAPTCHA.", {
        status: response.status,
        url,
        body: text.slice(0, 500),
      });
    }

    return result;
  }

  async _throttle() {
    const run = async () => {
      const wait = this._lastRequestAt + this.config.rateLimitMs - Date.now();
      if (wait > 0) await sleep(wait);
      this._lastRequestAt = Date.now();
    };
    this._throttleChain = this._throttleChain.then(run, run);
    await this._throttleChain;
  }

  _nextUserAgent() {
    const agent = USER_AGENTS[this._uaIndex % USER_AGENTS.length];
    this._uaIndex += 1;
    return agent;
  }
}

export function buildUrl(baseUrl, path, query) {
  const url = new URL(path.startsWith("http") ? path : `${baseUrl}${path}`);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === undefined || value === null || value === "") continue;
    url.searchParams.set(key, Array.isArray(value) ? value.join(",") : String(value));
  }
  return url.toString();
}

function backoff(attempt) {
  return Math.min(1_000 * 2 ** attempt, 8_000);
}

function messageForStatus(status, response) {
  const message =
    (response.json && typeof response.json === "object"
      ? response.json.message || response.json.error || response.json.code
      : undefined) ??
    response.text?.slice(0, 300) ??
    "";
  return message ? `${message}` : `Wallapop respondió HTTP ${status}`;
}

function looksLikeBlockPage(text) {
  const head = String(text ?? "").slice(0, 3_000).toLowerCase();
  return (
    head.includes("request could not be satisfied") ||
    head.includes("access denied") ||
    head.includes("cf-chl-") ||
    (head.includes("<html") && head.includes("captcha"))
  );
}
