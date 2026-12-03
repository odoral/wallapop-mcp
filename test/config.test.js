import test from "node:test";
import assert from "node:assert/strict";
import { loadConfig, publicConfig } from "../src/config.js";

test("loadConfig aplica valores por defecto sin variables", () => {
  const config = loadConfig({});
  assert.equal(config.apiBase, "https://api.wallapop.com");
  assert.equal(config.webBase, "https://es.wallapop.com");
  assert.equal(config.defaultLatitude, 40);
  assert.equal(config.defaultLongitude, -3.5);
  assert.equal(config.searchCountry, "ES");
  assert.equal(config.readOnly, false);
  assert.equal(config.persistSession, true);
});

test("loadConfig lee variables de entorno y trimea bases", () => {
  const config = loadConfig({
    WALLAPOP_API_BASE: "https://api.example.com/",
    WALLAPOP_WEB_BASE: "https://example.com/",
    WALLAPOP_DEFAULT_CITY: "barcelona",
    WALLAPOP_ACCESS_TOKEN: "token",
    WALLAPOP_SESSION_COOKIE: "a=1",
    WALLAPOP_READONLY: "true",
    WALLAPOP_RATE_LIMIT_MS: "10",
    WALLAPOP_PERSIST_SESSION: "false",
  });
  assert.equal(config.apiBase, "https://api.example.com");
  assert.equal(config.webBase, "https://example.com");
  assert.equal(config.defaultCity, "Barcelona");
  assert.equal(config.defaultLatitude, 41.3874);
  assert.equal(config.accessToken, "token");
  assert.equal(config.sessionCookie, "a=1");
  assert.equal(config.readOnly, true);
  assert.equal(config.rateLimitMs, 10);
  assert.equal(config.persistSession, false);
});

test("loadConfig acepta cookies genéricas como sesión", () => {
  const config = loadConfig({ WALLAPOP_COOKIES: "session=abc" });
  assert.equal(config.sessionCookie, "session=abc");
});

test("publicConfig no expone secretos", () => {
  const config = loadConfig({
    WALLAPOP_ACCESS_TOKEN: "secreto",
    WALLAPOP_REFRESH_TOKEN: "refresh-secreto",
    WALLAPOP_SESSION_COOKIE: "cookie=secreta",
    WALLAPOP_EMAIL: "a@b.c",
    WALLAPOP_PASSWORD: "pw",
  });
  const publicValue = publicConfig(config);
  const serialized = JSON.stringify(publicValue);
  assert.doesNotMatch(serialized, /secreto/);
  assert.doesNotMatch(serialized, /refresh-secreto/);
  assert.doesNotMatch(serialized, /a@b\.c/);
  assert.deepEqual(publicValue.authInputs, {
    accessToken: true,
    refreshToken: true,
    sessionCookie: true,
    cookiesFile: null,
    emailPassword: true,
  });
});
