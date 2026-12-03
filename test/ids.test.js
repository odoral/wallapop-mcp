import test from "node:test";
import assert from "node:assert/strict";
import { looksLikeInternalId, refToSlug } from "../src/ids.js";
import { decodeJwt, isTokenExpired, userHashFromToken } from "../src/auth.js";

function fakeJwt(payload) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${encode({ alg: "HS256" })}.${encode(payload)}.firma`;
}

test("looksLikeInternalId reconoce IDs internos", () => {
  assert.equal(looksLikeInternalId("pzpkvykne4j3"), true);
  assert.equal(looksLikeInternalId("PZPKVYKNE4J3"), true);
  assert.equal(looksLikeInternalId("1330185450"), false);
  assert.equal(looksLikeInternalId("iphone-12-mini"), false);
  assert.equal(looksLikeInternalId("123456789012"), false);
});

test("refToSlug acepta IDs, slugs y URLs", () => {
  assert.equal(refToSlug("pzpkvykne4j3"), "pzpkvykne4j3");
  assert.equal(refToSlug("/item/iphone-12-mini-123/"), "iphone-12-mini-123");
  assert.equal(
    refToSlug("https://es.wallapop.com/item/iphone-12-mini-123?foo=1"),
    "iphone-12-mini-123",
  );
  assert.equal(
    refToSlug("https://es.wallapop.com/user/matiasf-426351455"),
    "matiasf-426351455",
  );
});

test("decodeJwt lee el payload sin validar la firma", () => {
  const token = fakeJwt({ sub: "x", exp: 1_700_000_000, hashed_sub: "hash-1" });
  assert.deepEqual(decodeJwt(token), {
    sub: "x",
    exp: 1_700_000_000,
    hashed_sub: "hash-1",
  });
  assert.equal(userHashFromToken(token), "hash-1");
  assert.equal(decodeJwt("no-es-un-jwt"), null);
});

test("isTokenExpired considera el margen de renovación", () => {
  assert.equal(isTokenExpired(fakeJwt({ exp: Math.floor(Date.now() / 1000) + 3_600 })), false);
  assert.equal(isTokenExpired(fakeJwt({ exp: Math.floor(Date.now() / 1000) - 10 })), true);
  assert.equal(isTokenExpired(fakeJwt({ exp: Math.floor(Date.now() / 1000) + 10 })), true);
  assert.equal(isTokenExpired(fakeJwt({})), false);
});
