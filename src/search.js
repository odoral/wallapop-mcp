import { resolveLocation } from "./cities.js";
import { ApiError } from "./errors.js";

/**
 * Cursor de búsqueda. `np` es el next_page que hay que pedir y `off` cuántos
 * resultados de esa página ya se devolvieron (para no perder elementos cuando
 * max_results es menor que el tamaño de página de Wallapop).
 */
export function encodeCursor({ searchId, nextPage, query, offset = 0, includeReserved = false }) {
  const payload = { v: 1, sid: searchId, np: nextPage ?? null, q: query, ir: Boolean(includeReserved) };
  if (offset > 0) payload.off = offset;
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

export function decodeCursor(value) {
  if (!value) return null;
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    const offset =
      Number.isInteger(parsed?.off) && parsed.off > 0 ? parsed.off : 0;
    const page = parsed?.np;
    const validPage = typeof page === "string" && page.length > 0;
    if (
      parsed &&
      parsed.v === 1 &&
      typeof parsed.sid === "string" &&
      parsed.q &&
      typeof parsed.q === "object" &&
      (validPage || (page === null && offset > 0))
    ) {
      return {
        sid: parsed.sid,
        np: validPage ? page : undefined,
        q: parsed.q,
        off: offset,
        ir: parsed.ir === true,
      };
    }
  } catch {
    // Cae al error de abajo.
  }
  throw new ApiError(
    "next_page no es un cursor válido de este servidor. Usa el valor devuelto por una búsqueda anterior.",
    { code: "INVALID_CURSOR" },
  );
}

/** Cursor para el listado de anuncios de un vendedor (since + offset). */
export function encodeSellerCursor({ since, offset = 0 }) {
  const payload = { v: 1, s: since ?? null, o: offset };
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

export function decodeSellerCursor(value) {
  if (!value) return { since: undefined, offset: 0 };
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (parsed && parsed.v === 1 && (typeof parsed.s === "string" || parsed.s === null)) {
      return {
        since: typeof parsed.s === "string" ? parsed.s : undefined,
        offset: Number.isInteger(parsed.o) && parsed.o > 0 ? parsed.o : 0,
      };
    }
  } catch {
    // Compatibilidad: un cursor antiguo era directamente el valor `since`.
  }
  if (typeof value === "string" && value !== "") {
    return { since: value, offset: 0 };
  }
  throw new ApiError(
    "next_cursor no es un cursor válido de este servidor. Usa el valor devuelto por una llamada anterior.",
    { code: "INVALID_CURSOR" },
  );
}

export function buildSearchQuery(options, config) {
  const location = resolveLocation(
    {
      latitude: options.latitude,
      longitude: options.longitude,
      city: options.city,
      country: options.country,
    },
    config,
  );

  const conditions = Array.isArray(options.condition)
    ? options.condition
    : options.condition
      ? String(options.condition).split(",").map((value) => value.trim()).filter(Boolean)
      : [];

  const query = {
    keywords: options.keywords?.trim() || undefined,
    category_id: options.category_id,
    subcategory_ids: options.subcategory_ids,
    min_sale_price: options.min_price,
    max_sale_price: options.max_price,
    order_by: options.order_by,
    latitude: location.latitude,
    longitude: location.longitude,
    distance_in_km: options.distance_km,
    search_country: (options.country || location.country || config.searchCountry || "ES").toUpperCase(),
    condition: conditions.length > 0 ? conditions.join(",") : undefined,
    time_filter: options.time_filter,
    is_shippable: options.shippable === true ? true : undefined,
  };

  for (const key of Object.keys(query)) {
    if (query[key] === undefined || query[key] === null || query[key] === "") delete query[key];
  }

  return { query, location };
}

export function extractSearchId(payload) {
  const components = Array.isArray(payload?.components) ? payload.components : [];
  return findSearchId(components);
}

function findSearchId(components) {
  for (const component of components) {
    if (!component || typeof component !== "object") continue;
    if (component.type === "search_results") {
      const searchId = component.type_data?.query_params?.search_id;
      if (typeof searchId === "string" && searchId) return searchId;
    }
    if (Array.isArray(component.components)) {
      const nested = findSearchId(component.components);
      if (nested) return nested;
    }
  }
  return undefined;
}

export function extractSearchItems(payload) {
  const sectionItems = payload?.data?.section?.items;
  if (Array.isArray(sectionItems)) return sectionItems;
  if (Array.isArray(payload?.search_objects)) {
    return payload.search_objects
      .map((entry) => entry?.content ?? entry)
      .filter((entry) => entry && typeof entry === "object");
  }
  if (Array.isArray(payload?.items)) return payload.items;
  return [];
}

export function extractNextPage(payload) {
  const next = payload?.meta?.next_page;
  return typeof next === "string" && next.length > 0 ? next : undefined;
}
