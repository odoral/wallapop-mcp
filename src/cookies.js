import fs from "node:fs";

/** Convierte "a=1; b=2" en {a:"1", b:"2"}. */
export function parseCookieString(value) {
  const cookies = {};
  if (!value) return cookies;
  for (const part of String(value).split(/;\s*/)) {
    if (!part) continue;
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const name = part.slice(0, eq).trim();
    const cookieValue = part.slice(eq + 1).trim();
    if (name) cookies[name] = cookieValue;
  }
  return cookies;
}

/** Convierte [{name,value}] u {name: value} en un objeto simple. */
export function parseCookiesJson(value) {
  const cookies = {};
  if (!value) return cookies;
  if (Array.isArray(value)) {
    for (const item of value) {
      if (!item || typeof item !== "object") continue;
      const name = item.name ?? item.key;
      if (typeof name === "string" && item.value !== undefined) {
        cookies[name] = String(item.value);
      }
    }
    return cookies;
  }
  if (typeof value === "object") {
    for (const [name, cookieValue] of Object.entries(value)) {
      if (cookieValue !== undefined && cookieValue !== null) {
        cookies[name] = String(cookieValue);
      }
    }
  }
  return cookies;
}

/** Lee un cookies.txt en formato Netscape. */
export function parseNetscapeCookies(text) {
  const cookies = {};
  for (const rawLine of String(text).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const fields = line.split("\t");
    if (fields.length < 7) continue;
    const name = fields[5]?.trim();
    const value = fields[6]?.trim();
    if (name) cookies[name] = value;
  }
  return cookies;
}

/** Carga cookies desde un archivo JSON, Netscape o una cabecera Cookie. */
export function loadCookiesFile(file) {
  const text = fs.readFileSync(file, "utf8").trim();
  if (!text) return {};

  if (text.startsWith("[") || text.startsWith("{")) {
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      return parseCookieString(text);
    }
    if (parsed && typeof parsed === "object" && parsed.cookies && typeof parsed.cookies === "object" && !Array.isArray(parsed.cookies)) {
      return parseCookiesJson(parsed.cookies);
    }
    return parseCookiesJson(parsed);
  }

  if (text.includes("\t")) return parseNetscapeCookies(text);
  return parseCookieString(text);
}

export function serializeCookieHeader(cookies) {
  return Object.entries(cookies ?? {})
    .filter(([, value]) => value !== undefined && value !== null && value !== "")
    .map(([name, value]) => `${name}=${value}`)
    .join("; ");
}

/** Incorpora las cabeceras Set-Cookie de una respuesta a un cookie jar. */
export function mergeSetCookie(headers, jar) {
  const merged = { ...(jar ?? {}) };
  const lines =
    typeof headers.getSetCookie === "function"
      ? headers.getSetCookie()
      : splitSetCookieHeader(headers.get("set-cookie"));

  for (const line of lines) {
    if (!line) continue;
    const [pair, ...attributes] = line.split(";");
    const eq = pair.indexOf("=");
    if (eq <= 0) continue;
    const name = pair.slice(0, eq).trim();
    const value = pair.slice(eq + 1).trim();
    if (!name) continue;

    const expired = attributes.some((attribute) => {
      const [key, attributeValue = ""] = attribute.split("=");
      if (key.trim().toLowerCase() !== "max-age") return false;
      return Number.parseInt(attributeValue, 10) <= 0;
    });

    if (expired || value === "") {
      delete merged[name];
    } else {
      merged[name] = value;
    }
  }
  return merged;
}

function splitSetCookieHeader(value) {
  if (!value) return [];
  // Node 20 expone getSetCookie(); este fallback cubre runtimes antiguos.
  return value.split(/,(?=\s*[^;,=\s]+=)/g);
}
