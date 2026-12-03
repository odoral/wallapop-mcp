import { ApiError, NotFoundError } from "./errors.js";
import { USER_AGENTS } from "./constants.js";

const INTERNAL_ID_RE = /^[a-z0-9]{12}$/i;
const NEXT_DATA_RE = /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/;

/** IDs internos de Wallapop: 12 caracteres alfanuméricos con al menos una letra. */
export function looksLikeInternalId(value) {
  return INTERNAL_ID_RE.test(value ?? "") && /[a-z]/i.test(value);
}

/** Extrae el último segmento de una URL o deja intacta la referencia. */
export function refToSlug(ref) {
  const value = String(ref ?? "").trim();
  if (!value) return "";
  try {
    if (/^https?:\/\//i.test(value)) {
      const segments = new URL(value).pathname.split("/").filter(Boolean);
      return decodeURIComponent(segments.at(-1) ?? "");
    }
  } catch {
    // Si no es una URL válida, se trata como slug.
  }
  return decodeURIComponent(value.replace(/^\/+|\/+$/g, "").split("/").filter(Boolean).at(-1) ?? "");
}

/**
 * Resuelve un ID de anuncio desde un ID interno, una URL o un slug web.
 * Para slugs carga la página Next.js y lee props.pageProps.item.id.
 */
export async function resolveItemId(config, ref) {
  const slug = refToSlug(ref);
  if (!slug) throw new ApiError("Referencia de anuncio vacía.", { code: "INVALID_REF" });
  if (looksLikeInternalId(slug)) return slug.toLowerCase();

  if (/^\d+$/.test(slug)) {
    throw new ApiError(
      "El ID numérico público no basta: usa el ID interno de 12 caracteres, el slug completo o la URL del anuncio.",
      { code: "NUMERIC_ID" },
    );
  }

  const page = await fetchNextData(config, `/item/${encodeURIComponent(slug)}`);
  const id = page.data?.props?.pageProps?.item?.id;
  if (typeof id === "string" && id) return id;

  const fallback = page.html.match(/"id":"([a-z0-9]{12})"/i);
  if (fallback) return fallback[1];

  throw new NotFoundError(
    `No se pudo resolver el anuncio «${slug}». Puede haber sido eliminado o vendido.`,
    { url: page.url },
  );
}

/** Resuelve un ID de vendedor desde un ID interno, URL /user/... o slug web. */
export async function resolveUserId(config, ref) {
  const slug = refToSlug(ref);
  if (!slug) throw new ApiError("Referencia de vendedor vacía.", { code: "INVALID_REF" });
  if (looksLikeInternalId(slug)) return slug.toLowerCase();

  const page = await fetchNextData(config, `/user/${encodeURIComponent(slug)}`);
  const id = page.data?.props?.pageProps?.user?.id;
  if (typeof id === "string" && id) return id;

  throw new NotFoundError(`No se pudo resolver el vendedor «${slug}».`, { url: page.url });
}

export async function fetchNextData(config, pathname) {
  const url = `${config.webBase}${pathname}`;
  let lastError;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: {
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "es-ES,es;q=0.9,en;q=0.8",
          "User-Agent": USER_AGENTS[(Date.now() + attempt) % USER_AGENTS.length],
          "X-DeviceOS": "0",
        },
        signal: AbortSignal.timeout(config.timeoutMs),
        redirect: "follow",
      });

      const html = await response.text();
      if (!response.ok) {
        throw new ApiError(`La página web de Wallapop respondió HTTP ${response.status}.`, {
          status: response.status,
          url,
          body: html.slice(0, 300),
        });
      }

      const match = html.match(NEXT_DATA_RE);
      if (!match) {
        throw new ApiError("La página no contiene datos __NEXT_DATA__ (¿bloqueo o cambio de web?).", {
          status: response.status,
          url,
          body: html.slice(0, 300),
        });
      }

      return {
        data: JSON.parse(match[1]),
        html,
        url: response.url || url,
      };
    } catch (error) {
      lastError = error;
      if (attempt === 0 && (!(error instanceof ApiError) || error.status >= 500)) {
        await new Promise((resolve) => setTimeout(resolve, 800));
        continue;
      }
      throw error;
    }
  }

  throw lastError;
}
