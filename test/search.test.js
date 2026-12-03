import test from "node:test";
import assert from "node:assert/strict";
import {
  buildSearchQuery,
  decodeCursor,
  decodeSellerCursor,
  encodeCursor,
  encodeSellerCursor,
  extractNextPage,
  extractSearchId,
  extractSearchItems,
} from "../src/search.js";

const config = {
  defaultLatitude: 40,
  defaultLongitude: -3.5,
  defaultCity: "España",
  searchCountry: "ES",
};

test("el cursor conserva búsqueda, search_id y página", () => {
  const query = { keywords: "iphone", latitude: 40, longitude: -3.5 };
  const cursor = encodeCursor({ searchId: "sid-1", nextPage: "page-2", query });
  assert.equal(typeof cursor, "string");
  assert.deepEqual(decodeCursor(cursor), {
    sid: "sid-1",
    np: "page-2",
    q: query,
    off: 0,
    ir: false,
  });
});

test("el cursor conserva el filtro de anuncios reservados", () => {
  const query = { keywords: "iphone" };
  const cursor = encodeCursor({
    searchId: "sid-1",
    nextPage: "page-2",
    query,
    includeReserved: true,
  });
  assert.equal(decodeCursor(cursor).ir, true);
});

test("el cursor conserva el desplazamiento dentro de la página", () => {
  const query = { keywords: "iphone" };
  const cursor = encodeCursor({
    searchId: "sid-1",
    nextPage: undefined,
    query,
    offset: 7,
  });
  assert.deepEqual(decodeCursor(cursor), {
    sid: "sid-1",
    np: undefined,
    q: query,
    off: 7,
    ir: false,
  });
});

test("el cursor de vendedor conserva since y offset", () => {
  const cursor = encodeSellerCursor({ since: "abc", offset: 3 });
  assert.deepEqual(decodeSellerCursor(cursor), { since: "abc", offset: 3 });
  assert.deepEqual(decodeSellerCursor(undefined), { since: undefined, offset: 0 });
  assert.deepEqual(decodeSellerCursor("cursor-antiguo"), {
    since: "cursor-antiguo",
    offset: 0,
  });
  assert.throws(() => decodeSellerCursor(123), /cursor válido/);
});

test("un cursor inválido lanza un error claro", () => {
  assert.throws(() => decodeCursor("no-es-un-cursor"), /cursor válido/);
  assert.equal(decodeCursor(undefined), null);
});

test("buildSearchQuery usa la ubicación por defecto", () => {
  const { query, location } = buildSearchQuery({ keywords: " bici " }, config);
  assert.equal(query.keywords, "bici");
  assert.equal(query.latitude, 40);
  assert.equal(query.longitude, -3.5);
  assert.equal(query.search_country, "ES");
  assert.equal(location.name, "España");
});

test("buildSearchQuery resuelve ciudad y país", () => {
  const { query } = buildSearchQuery({ keywords: "moto", city: "Lisboa" }, config);
  assert.equal(query.latitude, 38.7223);
  assert.equal(query.longitude, -9.1393);
  assert.equal(query.search_country, "PT");
});

test("buildSearchQuery acepta país explícito con coordenadas", () => {
  const { query } = buildSearchQuery(
    { keywords: "moto", latitude: 41.9, longitude: 12.5, country: "it" },
    config,
  );
  assert.equal(query.search_country, "IT");
});

test("buildSearchQuery junta condiciones y descarta valores vacíos", () => {
  const { query } = buildSearchQuery(
    {
      keywords: "",
      category_id: 24200,
      condition: ["new", "good"],
      shippable: false,
      min_price: 10,
    },
    config,
  );
  assert.equal(query.keywords, undefined);
  assert.equal(query.condition, "new,good");
  assert.equal(query.is_shippable, undefined);
  assert.equal(query.min_sale_price, 10);
});

test("buildSearchQuery exige latitud y longitud juntas", () => {
  assert.throws(
    () => buildSearchQuery({ keywords: "x", latitude: 40 }, config),
    /latitude y longitude/,
  );
});

test("extrae search_id de componentes anidados", () => {
  const payload = {
    components: [
      { type: "filters" },
      {
        type: "wrapper",
        components: [
          {
            type: "search_results",
            type_data: { query_params: { search_id: "abc-123" } },
          },
        ],
      },
    ],
  };
  assert.equal(extractSearchId(payload), "abc-123");
  assert.equal(extractSearchId({}), undefined);
});

test("extrae items y next_page de una sección", () => {
  const payload = {
    data: { section: { items: [{ id: "a" }, { id: "b" }] } },
    meta: { next_page: "cursor" },
  };
  assert.deepEqual(extractSearchItems(payload), [{ id: "a" }, { id: "b" }]);
  assert.equal(extractNextPage(payload), "cursor");
  assert.deepEqual(extractSearchItems({ search_objects: [{ content: { id: "c" } }] }), [
    { id: "c" },
  ]);
});
