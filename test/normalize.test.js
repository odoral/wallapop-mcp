import test from "node:test";
import assert from "node:assert/strict";
import {
  asFlag,
  flattenCategories,
  normalizeConversation,
  normalizeInbox,
  normalizeItem,
  normalizeSavedSearch,
  normalizeSeller,
  normalizeSellerStats,
  normalizeSuggestion,
  pickText,
  toIsoDate,
} from "../src/normalize.js";

test("pickText entiende cadenas y objetos localizados", () => {
  assert.equal(pickText("hola"), "hola");
  assert.equal(pickText({ original: "iPhone" }), "iPhone");
  assert.equal(pickText({ text: "Bici" }), "Bici");
  assert.equal(pickText(12), "12");
  assert.equal(pickText(null), "");
});

test("asFlag interpreta los objetos flag de Wallapop", () => {
  assert.equal(asFlag(true), true);
  assert.equal(asFlag({ flag: true }), true);
  assert.equal(asFlag({ flag: false }), false);
  assert.equal(asFlag(undefined), false);
});

test("toIsoDate acepta segundos y milisegundos", () => {
  assert.equal(toIsoDate(1_700_000_000), "2023-11-14T22:13:20.000Z");
  assert.equal(toIsoDate(1_700_000_000_000), "2023-11-14T22:13:20.000Z");
  assert.equal(toIsoDate("x"), null);
});

test("normalizeItem normaliza un resultado de búsqueda", () => {
  const item = normalizeItem({
    id: "pzpkvykne4j3",
    title: "iPhone 12 mini",
    description: "Como nuevo",
    price: { amount: 129, currency: "EUR" },
    location: { city: "Madrid", country_code: "ES" },
    images: [{ urls: { small: "s", medium: "m", big: "b" } }],
    web_slug: "iphone-12-mini-123",
    reserved: { flag: true },
    shipping: { item_is_shippable: true },
    user_id: "p61o4mvqdxj5",
    taxonomy: [{ id: 24200, name: "Tecnología" }],
    type_attributes: { condition: { value: "good", text: "Good" } },
  });

  assert.equal(item.id, "pzpkvykne4j3");
  assert.equal(item.price, 129);
  assert.equal(item.currency, "EUR");
  assert.equal(item.reserved, true);
  assert.equal(item.shippable, true);
  assert.equal(item.image, "m");
  assert.equal(item.url, "https://es.wallapop.com/item/iphone-12-mini-123");
  assert.equal(item.sellerId, "p61o4mvqdxj5");
  assert.equal(item.condition, "good");
  assert.equal(item.description, "Como nuevo");
  assert.equal(item.images, undefined);
});

test("normalizeItem normaliza el detalle con price.cash", () => {
  const item = normalizeItem(
    {
      id: "pzpkvykne4j3",
      title: { original: "iPhone 12 mini" },
      description: { original: "Descripción larga" },
      price: { cash: { amount: 129, currency: "EUR" } },
      reserved: null,
      images: [{ id: "1", urls: { medium: "https://cdn/m.jpg" } }],
      counters: { views: 174, favorites: 14, conversations: 9 },
      user: { id: "p61o4mvqdxj5", micro_name: "Matias" },
      shipping: { item_is_shippable: true, user_allows_shipping: true },
      characteristics_details: [{ attribute: "Color", value: "Blanco" }],
    },
    { detail: true },
  );

  assert.equal(item.title, "iPhone 12 mini");
  assert.equal(item.description, "Descripción larga");
  assert.equal(item.price, 129);
  assert.equal(item.reserved, false);
  assert.equal(item.views, 174);
  assert.equal(item.favorites, 14);
  assert.equal(item.sellerName, "Matias");
  assert.equal(item.attributes.Color, "Blanco");
  assert.equal(item.images[0].url, "https://cdn/m.jpg");
  assert.equal(item.shipping.itemIsShippable, true);
});

test("normalizeSeller incluye avatar, ubicación y fechas", () => {
  const seller = normalizeSeller({
    id: "p61o4mvqdxj5",
    micro_name: "Matias F.",
    type: "normal",
    web_slug: "matiasf-426351455",
    image: { urls_by_size: { medium: "https://cdn/a.jpg" } },
    location: { city: "Madrid", approximated_location: true },
    register_date: 1_661_929_681_000,
    featured: true,
    badge_type: "pro",
  });
  assert.equal(seller.name, "Matias F.");
  assert.equal(seller.url, "https://es.wallapop.com/user/matiasf-426351455");
  assert.equal(seller.avatar, "https://cdn/a.jpg");
  assert.equal(seller.city, "Madrid");
  assert.equal(seller.location.approximated, true);
  assert.equal(seller.registerDate, "2022-08-31T07:08:01.000Z");
  assert.equal(seller.badgeType, "pro");
});

test("normalizeSellerStats extrae media y contadores", () => {
  const stats = normalizeSellerStats({
    ratings: [{ type: "reviews", value: 98 }],
    counters: [{ type: "reviews", value: 323 }, { type: "sells", value: 304 }],
    rating_average: 4.9,
  });
  assert.deepEqual(stats.counters, { reviews: 323, sells: 304 });
  assert.equal(stats.ratings.reviews, 98);
  assert.equal(stats.ratingAverage, 4.9);
  assert.equal(stats.reviewsCount, 323);
});

test("normalizeSuggestion soporta el formato anidado", () => {
  assert.deepEqual(
    normalizeSuggestion({ regular_suggestion: { suggestion: { text: "iphone 13" } } }),
    { text: "iphone 13", subtitle: undefined },
  );
  assert.deepEqual(normalizeSuggestion("bici"), { text: "bici" });
});

test("flattenCategories aplana el árbol con rutas", () => {
  const flat = flattenCategories([
    {
      id: 24200,
      name: "Tecnología",
      subcategories: [{ id: 9447, name: "Smartphones", subcategories: [] }],
    },
  ]);
  assert.equal(flat.length, 2);
  assert.equal(flat[0].path, "Tecnología");
  assert.equal(flat[1].path, "Tecnología > Smartphones");
  assert.equal(flat[1].hasChildren, false);
});

test("normalizeConversation ordena mensajes y extrae último", () => {
  const conversation = normalizeConversation({
    hash: "conv-1",
    unread_messages: 2,
    channel: "channel-1",
    with_user: { hash: "user-2", name: "Ana" },
    item: { hash: "item-1", title: "Bici", price: { amount: 50, currency: "EUR" } },
    messages: {
      messages: [
        { id: "2", text: "segundo", timestamp: 1_700_000_100 },
        { id: "1", text: "primero", timestamp: 1_700_000_000 },
      ],
    },
  });
  assert.equal(conversation.id, "conv-1");
  assert.equal(conversation.unread, 2);
  assert.equal(conversation.user.name, "Ana");
  assert.equal(conversation.item.price, 50);
  assert.deepEqual(conversation.messages.map((message) => message.id), ["1", "2"]);
  assert.equal(conversation.lastMessage.text, "segundo");
});

test("normalizeInbox normaliza conversaciones", () => {
  const inbox = normalizeInbox(
    {
      user_hash: "me",
      unread_messages: 3,
      conversations: [{ hash: "c1", with_user: { hash: "u1" } }],
    },
    { includeMessages: false },
  );
  assert.equal(inbox.userHash, "me");
  assert.equal(inbox.unread, 3);
  assert.equal(inbox.conversations.length, 1);
  assert.equal(inbox.conversations[0].messages, undefined);
});

test("normalizeSavedSearch extrae filtros de query", () => {
  const saved = normalizeSavedSearch({
    id: "uuid-1",
    query: {
      keywords: "iphone",
      category_id: "24200",
      min_sale_price: "100",
      max_sale_price: 300,
      latitude: 40,
      longitude: -3.5,
      distance_in_km: 20,
    },
    alert: { enabled: true },
  });
  assert.equal(saved.keywords, "iphone");
  assert.equal(saved.categoryId, 24200);
  assert.equal(saved.minPrice, 100);
  assert.equal(saved.maxPrice, 300);
  assert.equal(saved.distanceKm, 20);
  assert.equal(saved.active, true);
});
