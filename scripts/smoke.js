#!/usr/bin/env node
/**
 * Smoke test contra la API pública real de Wallapop.
 * No usa credenciales ni escribe nada: solo búsqueda, detalle, vendedor,
 * categorías y sugerencias.
 *
 * Uso: npm run smoke
 */
import { createServer } from "../src/server.js";
import { describeError } from "../src/errors.js";

const started = Date.now();
const checks = [];

function record(name, detail) {
  checks.push({ name, ok: true, detail });
  console.log(`✓ ${name}${detail ? ` — ${detail}` : ""}`);
}

async function check(name, fn) {
  try {
    const detail = await fn();
    record(name, detail);
    return true;
  } catch (error) {
    checks.push({ name, ok: false, error: describeError(error) });
    console.error(`✗ ${name}`);
    console.error(describeError(error));
    return false;
  }
}

async function main() {
  const { client } = createServer();
  let ok = true;

  let firstItem;
  ok =
    (await check("búsqueda pública", async () => {
      const result = await client.search({ keywords: "iphone 12 mini", max_results: 5 });
      if (result.items.length === 0) throw new Error("La búsqueda no devolvió resultados");
      firstItem = result.items[0];
      return `${result.count} resultados, primero: ${firstItem.title}`;
    })) && ok;

  ok =
    (await check("paginación", async () => {
      const first = await client.search({ keywords: "bicicleta", max_results: 2 });
      if (!first.next_page) return "sin segunda página disponible";
      const second = await client.search({ next_page: first.next_page, max_results: 2 });
      if (second.items.length === 0) throw new Error("La segunda página está vacía");
      return `${second.items.length} resultados en página 2`;
    })) && ok;

  ok =
    (await check("detalle de anuncio", async () => {
      if (!firstItem) throw new Error("No hay anuncio de la búsqueda para probar");
      const { item, source } = await client.getItem(firstItem.id);
      if (!item.title) throw new Error("El anuncio no tiene título");
      return `${item.title} (${item.price} ${item.currency}, fuente ${source})`;
    })) && ok;

  ok =
    (await check("vendedor", async () => {
      if (!firstItem?.sellerId) return "el anuncio no expone sellerId";
      const { seller } = await client.getSeller(firstItem.sellerId);
      if (!seller.id) throw new Error("El vendedor no tiene id");
      return `${seller.name ?? seller.id}${seller.city ? ` (${seller.city})` : ""}`;
    })) && ok;

  ok =
    (await check("categorías", async () => {
      const top = await client.listCategories({});
      if (top.categories.length === 0) throw new Error("No se devolvieron categorías");
      return `${top.count} categorías raíz`;
    })) && ok;

  ok =
    (await check("sugerencias", async () => {
      const result = await client.autocomplete("iphone");
      if (result.suggestions.length === 0) throw new Error("No se devolvieron sugerencias");
      return result.suggestions.map((suggestion) => suggestion.text).slice(0, 3).join(", ");
    })) && ok;

  const failed = checks.filter((entry) => !entry.ok);
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  console.log("");
  if (failed.length === 0) {
    console.log(`Smoke test OK: ${checks.length} comprobaciones en ${seconds}s.`);
    process.exit(0);
  }
  console.error(`Smoke test FAIL: ${failed.length}/${checks.length} comprobaciones fallidas en ${seconds}s.`);
  process.exit(1);
}

main().catch((error) => {
  console.error(`Smoke test FAIL: ${describeError(error)}`);
  process.exit(1);
});
