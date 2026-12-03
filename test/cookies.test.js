import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  loadCookiesFile,
  mergeSetCookie,
  parseCookieString,
  parseCookiesJson,
  parseNetscapeCookies,
  serializeCookieHeader,
} from "../src/cookies.js";

test("parseCookieString tolera espacios y valores con =", () => {
  const cookies = parseCookieString(
    "  __Secure-next-auth.session-token=abc.def.ghi ; device_id=xyz=1 ; vacia=  ",
  );
  assert.equal(cookies["__Secure-next-auth.session-token"], "abc.def.ghi");
  assert.equal(cookies.device_id, "xyz=1");
  assert.equal(cookies.vacia, "");
});

test("parseCookiesJson acepta arrays y objetos", () => {
  assert.deepEqual(parseCookiesJson([{ name: "a", value: 1 }, { key: "b", value: "2" }]), {
    a: "1",
    b: "2",
  });
  assert.deepEqual(parseCookiesJson({ a: "1", b: 2 }), { a: "1", b: "2" });
});

test("parseNetscapeCookies lee el formato cookies.txt", () => {
  const text = [
    "# Netscape HTTP Cookie File",
    ".wallapop.com\tTRUE\t/\tTRUE\t0\tdevice_id\tabc",
    ".wallapop.com\tTRUE\t/\tTRUE\t0\t__Secure-next-auth.session-token\txyz",
  ].join("\n");
  assert.deepEqual(parseNetscapeCookies(text), {
    device_id: "abc",
    "__Secure-next-auth.session-token": "xyz",
  });
});

test("serializeCookieHeader omite valores vacíos", () => {
  assert.equal(serializeCookieHeader({ a: "1", b: "", c: null, d: 2 }), "a=1; d=2");
});

test("mergeSetCookie añade, actualiza y elimina cookies", () => {
  const headers = new Headers();
  headers.append("set-cookie", "a=1; Path=/; HttpOnly");
  headers.append("set-cookie", "b=2; Path=/");
  headers.append("set-cookie", "c=3; Max-Age=0");
  const merged = mergeSetCookie(headers, { c: "old", d: "4" });
  assert.deepEqual(merged, { a: "1", b: "2", d: "4" });
});

test("loadCookiesFile detecta JSON, Netscape y Cookie header", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wallapop-cookies-"));
  const json = path.join(dir, "cookies.json");
  fs.writeFileSync(json, JSON.stringify({ cookies: { a: "1" } }));

  const netscape = path.join(dir, "cookies.txt");
  fs.writeFileSync(netscape, ".wallapop.com\tTRUE\t/\tFALSE\t0\tb\t2\n");

  const header = path.join(dir, "header.txt");
  fs.writeFileSync(header, "c=3; d=4");

  assert.deepEqual(loadCookiesFile(json), { a: "1" });
  assert.deepEqual(loadCookiesFile(netscape), { b: "2" });
  assert.deepEqual(loadCookiesFile(header), { c: "3", d: "4" });

  fs.rmSync(dir, { recursive: true, force: true });
});
