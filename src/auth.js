import fs from "node:fs";
import path from "node:path";
import { AuthError, WallapopError } from "./errors.js";
import { loadCookiesFile, mergeSetCookie, parseCookieString, serializeCookieHeader } from "./cookies.js";
import { USER_AGENTS } from "./constants.js";

const EXPIRY_SKEW_MS = 60_000;

export class AuthManager {
  constructor(config) {
    this.config = config;
    this.accessToken = config.accessToken;
    this.refreshToken = config.refreshToken;
    this.cookies = {};
    this._pending = null;
    this._loadSession();

    if (config.sessionCookie) {
      this.cookies = { ...parseCookieString(config.sessionCookie), ...this.cookies };
    }
    if (config.cookiesFile) {
      try {
        this.cookies = { ...this.cookies, ...loadCookiesFile(config.cookiesFile) };
      } catch (error) {
        throw new WallapopError(
          `No se pudo leer WALLAPOP_COOKIES_FILE (${config.cookiesFile}): ${error.message}`,
          "COOKIES_FILE",
          { cause: error },
        );
      }
    }
  }

  hasAuth() {
    return Boolean(
      this.accessToken ||
        this.refreshToken ||
        Object.keys(this.cookies).length > 0 ||
        (this.config.email && this.config.password),
    );
  }

  headers() {
    const headers = {};
    if (this.accessToken) headers.authorization = `Bearer ${this.accessToken}`;
    const cookie = serializeCookieHeader(this.cookies);
    if (cookie) headers.cookie = cookie;
    return headers;
  }

  status() {
    const token = decodeJwt(this.accessToken);
    return {
      authenticated: this.hasAuth(),
      tokenPresent: Boolean(this.accessToken),
      tokenExpiresAt: token?.exp ? new Date(token.exp * 1000).toISOString() : null,
      tokenExpired: this.accessToken ? isTokenExpired(this.accessToken) : null,
      refreshTokenPresent: Boolean(this.refreshToken),
      sessionCookiePresent: Object.keys(this.cookies).length > 0,
      emailPasswordConfigured: Boolean(this.config.email && this.config.password),
      userHash: token?.hashed_sub ?? null,
      sessionFile: this.config.sessionFile,
    };
  }

  async ensure({ force = false } = {}) {
    if (this._pending) return this._pending;
    this._pending = this._ensureInternal(force).finally(() => {
      this._pending = null;
    });
    return this._pending;
  }

  async _ensureInternal(force) {
    if (!force && this.accessToken && !isTokenExpired(this.accessToken)) {
      return this.accessToken;
    }

    const failures = [];

    if (this.refreshToken) {
      try {
        if (await this.refresh()) return this.accessToken;
      } catch (error) {
        failures.push(`refresh: ${error.message}`);
      }
    }
    if (Object.keys(this.cookies).length > 0) {
      try {
        if (await this.mintFromWebSession()) return this.accessToken;
      } catch (error) {
        failures.push(`cookie: ${error.message}`);
      }
    }

    if (this.config.email && this.config.password) {
      try {
        if (await this.login()) return this.accessToken;
      } catch (error) {
        failures.push(`login: ${error.message}`);
      }
    }

    if (!force && this.accessToken && !isTokenExpired(this.accessToken)) {
      return this.accessToken;
    }

    throw new AuthError(
      [
        "No hay una sesión válida de Wallapop.",
        failures.length > 0 ? `Intentos: ${failures.join(" | ")}` : "",
        "Abre wallapop.com en el navegador, inicia sesión y copia la cookie __Secure-next-auth.session-token en WALLAPOP_SESSION_COOKIE.",
      ]
        .filter(Boolean)
        .join("\n"),
      "AUTH_REQUIRED",
    );
  }

  /** Convierte la cookie NextAuth del navegador en un JWT de API. */
  async mintFromWebSession() {
    const cookie = serializeCookieHeader(this.cookies);
    if (!cookie) throw new AuthError("No hay cookies de sesión configuradas.", "NO_COOKIE");

    const response = await fetch(`${this.config.webBase}/api/auth/session`, {
      headers: {
        Accept: "application/json",
        "Accept-Language": "es-ES,es;q=0.9,en;q=0.8",
        Cookie: cookie,
        "User-Agent": pickUserAgent(),
        "X-DeviceOS": "0",
      },
      signal: AbortSignal.timeout(this.config.timeoutMs),
      redirect: "follow",
    });

    const text = await response.text();
    let body = {};
    try {
      body = text ? JSON.parse(text) : {};
    } catch {
      body = {};
    }

    this.cookies = mergeSetCookie(response.headers, this.cookies);

    const token = extractToken(body);
    if (!token) {
      throw new AuthError(
        "La cookie de sesión no ha devuelto un token. Puede haber caducado o no ser la cookie correcta.",
        "SESSION_COOKIE_INVALID",
      );
    }

    this.accessToken = token;
    this.persist();
    return token;
  }

  async refresh() {
    if (!this.refreshToken) {
      throw new AuthError("No hay refresh_token para renovar la sesión.", "NO_REFRESH");
    }

    const body = { refresh_token: this.refreshToken, client_id: "wallapop" };

    const response = await fetch(`${this.config.apiBase}/api/v3/access/refresh`, {
      method: "POST",
      headers: {
        Accept: "application/json, text/plain, */*",
        "Accept-Language": "es-ES,es;q=0.9,en;q=0.8",
        "Content-Type": "application/json",
        Origin: this.config.webBase,
        Referer: `${this.config.webBase}/`,
        "User-Agent": pickUserAgent(),
        "X-DeviceOS": "0",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.config.timeoutMs),
    });

    const text = await response.text();
    let payload = {};
    try {
      payload = text ? JSON.parse(text) : {};
    } catch {
      payload = {};
    }

    this.cookies = mergeSetCookie(response.headers, this.cookies);

    if (!response.ok) {
      throw new AuthError(
        `No se pudo renovar el token (HTTP ${response.status}).`,
        "REFRESH_FAILED",
      );
    }

    const data = payload.data ?? payload;
    const token = extractToken(data) ?? extractToken(payload);
    if (!token) throw new AuthError("La renovación no devolvió un token.", "REFRESH_EMPTY");

    this.accessToken = token;
    this.refreshToken = data.refresh_token ?? payload.refresh_token ?? this.refreshToken;
    this.persist();
    return token;
  }

  async login() {
    if (!this.config.email || !this.config.password) {
      throw new AuthError("Faltan WALLAPOP_EMAIL y WALLAPOP_PASSWORD.", "NO_CREDENTIALS");
    }

    const attempts = [
      {
        email: this.config.email,
        password: this.config.password,
        client_id: "wallapop",
      },
      {
        username: this.config.email,
        password: this.config.password,
      },
    ];

    let lastStatus = 0;
    let lastText = "";
    for (const credentials of attempts) {
      const response = await fetch(`${this.config.apiBase}/api/v3/access/login`, {
        method: "POST",
        headers: {
          Accept: "application/json, text/plain, */*",
          "Accept-Language": "es-ES,es;q=0.9,en;q=0.8",
          "Content-Type": "application/json",
          Origin: this.config.webBase,
          Referer: `${this.config.webBase}/`,
          "User-Agent": pickUserAgent(),
          "X-DeviceOS": "0",
        },
        body: JSON.stringify(credentials),
        signal: AbortSignal.timeout(this.config.timeoutMs),
      });

      lastStatus = response.status;
      lastText = await response.text();
      if (!response.ok) continue;

      let payload = {};
      try {
        payload = JSON.parse(lastText);
      } catch {
        payload = {};
      }

      this.cookies = mergeSetCookie(response.headers, this.cookies);
      const data = payload.data ?? payload;
      const token = extractToken(data) ?? extractToken(payload);
      if (!token) continue;

      this.accessToken = token;
      this.refreshToken = data.refresh_token ?? payload.refresh_token ?? this.refreshToken;
      this.persist();
      return token;
    }

    throw new AuthError(
      [
        `El login por email/contraseña no ha funcionado (HTTP ${lastStatus}).`,
        "Wallapop suele exigir CAPTCHA o verificación en el navegador para iniciar sesión desde la API.",
        "Usa WALLAPOP_SESSION_COOKIE con la cookie del navegador en su lugar.",
      ].join(" "),
      "LOGIN_FAILED",
    );
  }

  _loadSession() {
    if (!this.config.sessionFile || !fs.existsSync(this.config.sessionFile)) return;
    try {
      const raw = JSON.parse(fs.readFileSync(this.config.sessionFile, "utf8"));
      this.accessToken = this.accessToken ?? raw.accessToken ?? raw.access_token;
      this.refreshToken = this.refreshToken ?? raw.refreshToken ?? raw.refresh_token;
      if (raw.cookies && typeof raw.cookies === "object") {
        this.cookies = { ...raw.cookies, ...this.cookies };
      }
    } catch {
      // Un archivo de sesión corrupto no debe impedir arrancar el servidor.
    }
  }

  persist() {
    if (!this.config.persistSession) return;
    try {
      fs.mkdirSync(path.dirname(this.config.sessionFile), { recursive: true, mode: 0o700 });
      const payload = {
        accessToken: this.accessToken,
        refreshToken: this.refreshToken,
        cookies: this.cookies,
        savedAt: new Date().toISOString(),
      };
      const temp = `${this.config.sessionFile}.${process.pid}.tmp`;
      fs.writeFileSync(temp, JSON.stringify(payload, null, 2), { mode: 0o600 });
      fs.renameSync(temp, this.config.sessionFile);
      try {
        fs.chmodSync(this.config.sessionFile, 0o600);
      } catch {
        // En sistemas sin permisos POSIX puede fallar; el archivo ya existe.
      }
    } catch (error) {
      if (this.config.debug) {
        console.error(`[wallapop-mcp] No se pudo guardar la sesión: ${error.message}`);
      }
    }
  }
}

export function isTokenExpired(token) {
  const claims = decodeJwt(token);
  if (!claims?.exp) return false;
  return claims.exp * 1000 <= Date.now() + EXPIRY_SKEW_MS;
}

export function decodeJwt(token) {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    return payload && typeof payload === "object" ? payload : null;
  } catch {
    return null;
  }
}

export function userHashFromToken(token) {
  return decodeJwt(token)?.hashed_sub ?? null;
}

function extractToken(value) {
  if (!value || typeof value !== "object") return undefined;
  const candidates = [
    value.token,
    value.accessToken,
    value.access_token,
    value.data?.token,
    value.data?.accessToken,
    value.data?.access_token,
    value.token?.access_token,
    value.token?.accessToken,
  ];
  return candidates.find((candidate) => typeof candidate === "string" && candidate.length > 0);
}

function pickUserAgent() {
  return USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)];
}
