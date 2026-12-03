import test from "node:test";
import assert from "node:assert/strict";
import { generateSignature, currentTimestamp } from "../src/signature.js";

test("la firma es determinista para la misma petición", () => {
  const a = generateSignature(
    "https://api.wallapop.com/api/v3/search/section?keywords=iphone",
    "GET",
    "1700000000000",
    "path",
  );
  const b = generateSignature(
    "https://api.wallapop.com/api/v3/search/section?keywords=iphone",
    "GET",
    "1700000000000",
    "path",
  );
  assert.equal(a, b);
  assert.match(a, /^[A-Za-z0-9+/]+=*$/);
});

test("path y full producen firmas distintas", () => {
  const url = "https://api.wallapop.com/api/v3/items/abc123abc123?x=1";
  assert.notEqual(
    generateSignature(url, "GET", "1", "path"),
    generateSignature(url, "GET", "1", "full"),
  );
});

test("el método forma parte de la firma", () => {
  const url = "/api/v3/items/abc123abc123";
  assert.notEqual(
    generateSignature(url, "GET", "1", "path"),
    generateSignature(url, "PUT", "1", "path"),
  );
});

test("currentTimestamp devuelve milisegundos como texto", () => {
  const value = currentTimestamp();
  assert.match(value, /^\d{13}$/);
  assert.ok(Math.abs(Number(value) - Date.now()) < 5_000);
});
