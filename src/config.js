import os from "node:os";
import path from "node:path";
import { findLocation } from "./cities.js";
import { VERSION } from "./constants.js";

function asBool(value, fallback = false) {
  if (value === undefined || value === null || value === "") return fallback;
  return ["1", "true", "yes", "on", "si", "sí"].includes(String(value).toLowerCase());
}

function asInt(value, fallback) {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function asFloat(value, fallback) {
  const parsed = Number.parseFloat(value ?? "");
  return Number.isFinite(parsed) ? parsed : fallback;
}

function firstDefined(...values) {
  return values.find((value) => value !== undefined && value !== null && value !== "");
}

/**
 * Carga la configuración desde variables de entorno.
 * No lanza si falta autenticación: las herramientas públicas funcionan sin ella.
 */
export function loadConfig(env = process.env) {
  const configDir = path.resolve(
    env.WALLAPOP_CONFIG_DIR || path.join(os.homedir(), ".config", "wallapop-mcp"),
  );

  const defaultCityName = env.WALLAPOP_DEFAULT_CITY || "spain";
  const defaultCity = findLocation(defaultCityName) ?? findLocation("spain");

  const defaultLatitude = asFloat(
    firstDefined(env.WALLAPOP_DEFAULT_LATITUDE, env.WALLAPOP_LATITUDE),
    defaultCity.latitude,
  );
  const defaultLongitude = asFloat(
    firstDefined(env.WALLAPOP_DEFAULT_LONGITUDE, env.WALLAPOP_LONGITUDE),
    defaultCity.longitude,
  );

  return {
    version: VERSION,
    apiBase: (env.WALLAPOP_API_BASE || "https://api.wallapop.com").replace(/\/+$/, ""),
    webBase: (env.WALLAPOP_WEB_BASE || "https://es.wallapop.com").replace(/\/+$/, ""),
    pubnubBase: (env.WALLAPOP_PUBNUB_BASE || "https://ps7.pndsn.com").replace(/\/+$/, ""),
    timeoutMs: asInt(env.WALLAPOP_TIMEOUT_MS, 20_000),
    rateLimitMs: asInt(env.WALLAPOP_RATE_LIMIT_MS, 300),
    defaultCity: defaultCity.name,
    defaultLatitude,
    defaultLongitude,
    searchCountry: (env.WALLAPOP_SEARCH_COUNTRY || defaultCity.country || "ES").toUpperCase(),
    accessToken: firstDefined(env.WALLAPOP_ACCESS_TOKEN),
    refreshToken: firstDefined(env.WALLAPOP_REFRESH_TOKEN),
    sessionCookie: firstDefined(
      env.WALLAPOP_SESSION_COOKIE,
      env.WALLAPOP_COOKIE,
      env.WALLAPOP_COOKIES,
    ),
    cookiesFile: firstDefined(env.WALLAPOP_COOKIES_FILE),
    email: firstDefined(env.WALLAPOP_EMAIL),
    password: firstDefined(env.WALLAPOP_PASSWORD),
    configDir,
    sessionFile: path.resolve(
      env.WALLAPOP_SESSION_FILE || path.join(configDir, "session.json"),
    ),
    persistSession: asBool(env.WALLAPOP_PERSIST_SESSION, true),
    readOnly: asBool(env.WALLAPOP_READONLY, false),
    debug: asBool(env.WALLAPOP_DEBUG, false),
  };
}

/** Configuración resumida y sin secretos, útil para diagnóstico. */
export function publicConfig(config) {
  return {
    apiBase: config.apiBase,
    webBase: config.webBase,
    defaultCity: config.defaultCity,
    defaultLatitude: config.defaultLatitude,
    defaultLongitude: config.defaultLongitude,
    searchCountry: config.searchCountry,
    rateLimitMs: config.rateLimitMs,
    timeoutMs: config.timeoutMs,
    readOnly: config.readOnly,
    sessionFile: config.sessionFile,
    authInputs: {
      accessToken: Boolean(config.accessToken),
      refreshToken: Boolean(config.refreshToken),
      sessionCookie: Boolean(config.sessionCookie),
      cookiesFile: config.cookiesFile ?? null,
      emailPassword: Boolean(config.email && config.password),
    },
  };
}
