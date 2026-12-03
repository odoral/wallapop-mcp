/** Normalizadores tolerantes a los distintos formatos que devuelve Wallapop. */

export function get(object, path, fallback) {
  let current = object;
  for (const key of path) {
    if (current === null || current === undefined) return fallback;
    if (Array.isArray(current)) {
      current = current[Number(key)];
    } else if (typeof current === "object") {
      current = current[key];
    } else {
      return fallback;
    }
  }
  return current === undefined || current === null ? fallback : current;
}

export function pickText(value) {
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  if (value && typeof value === "object") {
    const candidate = value.original ?? value.text ?? value.value ?? value.title ?? value.name;
    if (typeof candidate === "string") return candidate;
  }
  return "";
}

export function asBool(value) {
  if (value === true || value === 1) return true;
  if (typeof value === "string") return ["true", "1", "yes"].includes(value.toLowerCase());
  return false;
}

export function asFlag(value) {
  if (value && typeof value === "object") {
    return asBool(value.flag ?? value.value ?? value.enabled ?? value.reserved ?? value.sold);
  }
  return asBool(value);
}

export function toIsoDate(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const milliseconds = value < 100_000_000_000 ? value * 1000 : value;
  const date = new Date(milliseconds);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function toNumber(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value.replace(",", "."));
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

export function pickPrice(raw) {
  const price = get(raw, ["price"], raw?.price);
  const cash = get(price, ["cash"], price);
  const amount =
    toNumber(get(cash, ["amount"])) ??
    toNumber(get(price, ["amount"])) ??
    toNumber(get(price, ["value"])) ??
    toNumber(price) ??
    0;
  const currency =
    get(cash, ["currency"]) ?? get(price, ["currency"]) ?? get(raw, ["currency"], "EUR");
  return { amount, currency };
}

export function pickImages(images) {
  if (!Array.isArray(images)) return [];
  return images
    .map((image) => {
      if (typeof image === "string") return image ? { url: image } : null;
      if (!image || typeof image !== "object") return null;
      const urls = image.urls && typeof image.urls === "object" ? image.urls : {};
      const normalized = {
        id: typeof image.id === "string" ? image.id : undefined,
        small: typeof urls.small === "string" ? urls.small : undefined,
        medium: typeof urls.medium === "string" ? urls.medium : undefined,
        big: typeof urls.big === "string" ? urls.big : undefined,
        url:
          typeof image.url === "string"
            ? image.url
            : typeof urls.medium === "string"
              ? urls.medium
              : typeof urls.big === "string"
                ? urls.big
                : typeof urls.small === "string"
                  ? urls.small
                  : undefined,
      };
      return Object.values(normalized).some(Boolean) ? normalized : null;
    })
    .filter(Boolean);
}

export function pickLocation(raw) {
  const location = get(raw, ["location"]) ?? get(raw, ["item_location"]);
  if (!location || typeof location !== "object") return undefined;
  const normalized = {
    city: typeof location.city === "string" ? location.city : undefined,
    region: typeof location.region === "string" ? location.region : undefined,
    countryCode:
      typeof location.country_code === "string"
        ? location.country_code
        : typeof location.countryCode === "string"
          ? location.countryCode
          : undefined,
    postalCode:
      typeof location.postal_code === "string"
        ? location.postal_code
        : typeof location.postalCode === "string"
          ? location.postalCode
          : undefined,
    latitude: toNumber(location.latitude ?? location.approximated_latitude),
    longitude: toNumber(location.longitude ?? location.approximated_longitude),
    approximated: asBool(location.approximated ?? location.approximated_location),
  };
  return Object.values(normalized).some((value) => value !== undefined) ? normalized : undefined;
}

export function pickTaxonomy(raw) {
  const taxonomy = get(raw, ["taxonomy"]) ?? get(raw, ["taxonomies"]);
  if (!Array.isArray(taxonomy)) return undefined;
  const result = taxonomy
    .filter((node) => node && typeof node === "object")
    .map((node) => ({
      id: node.id !== undefined && node.id !== null ? String(node.id) : undefined,
      name: pickText(node.name),
    }))
    .filter((node) => node.id || node.name);
  return result.length > 0 ? result : undefined;
}

export function pickAttributes(raw) {
  const attributes = get(raw, ["type_attributes"]) ?? get(raw, ["attributes"]);
  const result = {};
  if (attributes && typeof attributes === "object" && !Array.isArray(attributes)) {
    for (const [key, value] of Object.entries(attributes)) {
      if (value === null || value === undefined) continue;
      if (typeof value === "object") {
        const text = pickText(value.text ?? value.value ?? value);
        if (text) result[key] = text;
      } else {
        result[key] = String(value);
      }
    }
  }

  const characteristics = get(raw, ["characteristics_details"]) ?? get(raw, ["characteristics"]);
  if (Array.isArray(characteristics)) {
    for (const characteristic of characteristics) {
      if (!characteristic || typeof characteristic !== "object") continue;
      const key = pickText(characteristic.attribute);
      const value = pickText(characteristic.value);
      if (key && value) result[key] = value;
    }
  }

  return Object.keys(result).length > 0 ? result : undefined;
}

export function normalizeItem(raw, { detail = false, webBase = "https://es.wallapop.com" } = {}) {
  if (!raw || typeof raw !== "object") return null;
  const price = pickPrice(raw);
  const webSlug = pickText(raw.web_slug ?? raw.slug ?? raw.webSlug);
  const location = pickLocation(raw);
  const images = pickImages(raw.images);
  const attributes = pickAttributes(raw);
  const shipping = get(raw, ["shipping"]);
  const taxonomy = pickTaxonomy(raw);

  const item = {
    id: raw.id !== undefined ? String(raw.id) : undefined,
    title: pickText(raw.title) || "(sin título)",
    price: price.amount,
    currency: price.currency,
    url:
      pickText(raw.share_url) ||
      (webSlug ? `${webBase}/item/${webSlug}` : undefined),
    webSlug: webSlug || undefined,
    image: images[0]?.url ?? undefined,
    location,
    city: location?.city,
    reserved: asFlag(raw.reserved) || asFlag(get(raw, ["flags", "reserved"])),
    sold: asFlag(raw.sold) || asFlag(get(raw, ["flags", "sold"])),
    expired: asFlag(raw.expired) || asFlag(get(raw, ["flags", "expired"])),
    favorited: asFlag(raw.favorited),
    shippable:
      asBool(get(shipping, ["item_is_shippable"])) ||
      asBool(get(shipping, ["isItemShippable"])) ||
      asBool(raw.supports_shipping),
    sellerId: get(raw, ["user", "id"]) ?? (raw.user_id ? String(raw.user_id) : undefined),
    categoryId: toNumber(raw.category_id),
    taxonomy,
    condition:
      pickText(raw.condition) ||
      pickText(get(raw, ["type_attributes", "condition", "value"])) ||
      attributes?.condition,
    brand: attributes?.brand,
    model: attributes?.model,
    color: attributes?.color,
    isRefurbished: asBool(raw.is_refurbished ?? raw.isRefurbished),
    hasWarranty: asBool(raw.has_warranty ?? attributes?.warranty),
    createdAt: toIsoDate(raw.created_at ?? raw.createdAt ?? raw.creation_date),
    modifiedAt: toIsoDate(raw.modified_date ?? raw.modifiedAt),
  };

  if (detail) {
    item.description = pickText(raw.description);
    item.images = images;
    item.attributes = attributes;
    item.shipping = shipping
      ? {
          itemIsShippable:
            asBool(get(shipping, ["item_is_shippable"])) || asBool(get(shipping, ["isItemShippable"])),
          userAllowsShipping:
            asBool(get(shipping, ["user_allows_shipping"])) ||
            asBool(get(shipping, ["isShippingAllowedByUser"])),
          costConfigurationId: get(shipping, ["cost_configuration_id"]) ?? undefined,
        }
      : undefined;
    const counters = get(raw, ["counters"]) ?? {};
    item.views = toNumber(counters.views ?? raw.views);
    item.favorites = toNumber(counters.favorites ?? raw.favorites);
    item.conversations = toNumber(counters.conversations);
    item.sellerName = pickText(get(raw, ["user", "micro_name"]));
  } else {
    const description = pickText(raw.description);
    if (description) item.description = truncate(description, 500);
  }

  for (const key of Object.keys(item)) {
    if (item[key] === undefined) delete item[key];
  }
  return item;
}

export function normalizeSeller(raw, { webBase = "https://es.wallapop.com" } = {}) {
  if (!raw || typeof raw !== "object") return null;
  const avatar = raw.avatarImage ?? raw.avatar_image ?? raw.image;
  const avatarUrl =
    typeof avatar === "string"
      ? avatar
      : pickText(
          avatar?.urls_by_size?.medium ??
            avatar?.urls_by_size?.large ??
            avatar?.urls?.medium ??
            avatar?.urls?.big,
        );
  const webSlug = pickText(raw.web_slug ?? raw.webSlug);
  const location = pickLocation(raw);
  const seller = {
    id: raw.id !== undefined ? String(raw.id) : undefined,
    name: pickText(raw.micro_name ?? raw.microName) || undefined,
    type: raw.type ?? raw.seller_type ?? undefined,
    webSlug: webSlug || undefined,
    url: webSlug ? `${webBase}/user/${webSlug}` : undefined,
    avatar: avatarUrl || undefined,
    featured: asBool(raw.featured),
    verified: asBool(raw.verified),
    isTopProfile: asBool(raw.is_top_profile ?? raw.isTopProfile),
    badgeType: raw.badge_type ?? raw.badgeType ?? undefined,
    registerDate: toIsoDate(raw.register_date ?? raw.registerDate),
    location,
    city: location?.city,
    ratings: normalizeRatings(raw.ratings),
    counters: normalizeCounters(raw.counters),
    ratingAverage: toNumber(raw.rating_average ?? raw.ratingAverage),
    reviewsCount: toNumber(raw.reviews_count ?? raw.reviewsCount),
    stats: normalizeSellerStats(raw.stats),
  };
  for (const key of Object.keys(seller)) {
    if (seller[key] === undefined) delete seller[key];
  }
  return seller;
}

export function normalizeSellerStats(raw) {
  if (!raw || typeof raw !== "object") return undefined;
  const counters = normalizeCounters(raw.counters);
  const ratingAverage = toNumber(raw.rating_average ?? raw.ratingAverage);
  return {
    ratings: normalizeRatings(raw.ratings),
    counters,
    ratingAverage,
    reviewsCount: counters?.reviews,
    shipping: raw.shipping ?? undefined,
    deliveriesOnTimeInDays: toNumber(raw.deliveries_on_time_in_days),
  };
}

export function normalizeRatings(value) {
  if (!value) return undefined;
  if (!Array.isArray(value)) {
    if (typeof value === "object") {
      const result = {};
      for (const [key, item] of Object.entries(value)) {
        const number = toNumber(item?.value ?? item);
        if (number !== undefined) result[key] = number;
      }
      return Object.keys(result).length > 0 ? result : undefined;
    }
    return undefined;
  }
  const result = {};
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const key = item.type ?? item.name;
    const number = toNumber(item.value ?? item.count);
    if (key && number !== undefined) result[key] = number;
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

export function normalizeCounters(value) {
  return normalizeRatings(value);
}

export function normalizeCategory(raw) {
  if (!raw || typeof raw !== "object") return null;
  const children = Array.isArray(raw.subcategories) ? raw.subcategories : [];
  return {
    id: raw.id !== undefined ? Number(raw.id) : undefined,
    name: pickText(raw.name ?? raw.title),
    parentId: raw.parent_id !== undefined ? Number(raw.parent_id) : undefined,
    path: typeof raw.path === "string" && raw.path ? raw.path : undefined,
    vertical: raw.vertical_id ?? undefined,
    icon: raw.icon ?? undefined,
    hasChildren: children.length > 0,
    subcategoryCount: children.length,
  };
}

/** Recorre el árbol de categorías en profundidad y devuelve una lista plana. */
export function flattenCategories(tree, parentPath = []) {
  if (!Array.isArray(tree)) return [];
  const result = [];
  for (const raw of tree) {
    if (!raw || typeof raw !== "object") continue;
    const category = normalizeCategory(raw);
    if (!category) continue;
    category.path = [...parentPath, category.name].filter(Boolean).join(" > ");
    result.push(category);
    if (Array.isArray(raw.subcategories) && raw.subcategories.length > 0) {
      result.push(...flattenCategories(raw.subcategories, [...parentPath, category.name]));
    }
  }
  return result;
}

export function normalizeSuggestion(raw) {
  if (typeof raw === "string") return { text: raw };
  const suggestion = raw?.regular_suggestion?.suggestion ?? raw?.suggestion ?? raw;
  if (!suggestion || typeof suggestion !== "object") return null;
  const text = pickText(suggestion.text ?? suggestion.value);
  if (!text) return null;
  return {
    text,
    subtitle: pickText(suggestion.subtitle) || undefined,
  };
}

export function normalizeMessage(raw) {
  if (!raw || typeof raw !== "object") return null;
  let payload = raw.payload;
  if (typeof payload === "string" && /^\s*[[{]/.test(payload)) {
    try {
      payload = JSON.parse(payload);
    } catch {
      // Se conserva como texto si no es JSON válido.
    }
  }
  return {
    id: raw.id !== undefined ? String(raw.id) : undefined,
    fromSelf: asBool(raw.from_self ?? raw.fromSelf),
    text: pickText(raw.text ?? raw.message),
    timestamp: toIsoDate(raw.timestamp ?? raw.date),
    type: raw.type ?? undefined,
    status: raw.status ?? undefined,
    payload,
  };
}

export function normalizeConversation(raw, { includeMessages = true } = {}) {
  if (!raw || typeof raw !== "object") return null;
  const user = get(raw, ["with_user"]) ?? {};
  const item = get(raw, ["item"]);
  const messagesRaw = get(raw, ["messages", "messages"]) ?? get(raw, ["messages"]) ?? [];
  const messages = (Array.isArray(messagesRaw) ? messagesRaw : [])
    .map(normalizeMessage)
    .filter(Boolean)
    .sort((a, b) => String(a.timestamp ?? "").localeCompare(String(b.timestamp ?? "")));

  const conversation = {
    id: raw.hash !== undefined ? String(raw.hash) : undefined,
    unread: toNumber(raw.unread_messages) ?? 0,
    channel: raw.channel ?? undefined,
    topicId: raw.topic_id ?? undefined,
    user: user && typeof user === "object"
      ? {
          id: user.hash !== undefined ? String(user.hash) : undefined,
          name: pickText(user.name ?? user.micro_name) || undefined,
          slug: user.slug ?? undefined,
          score: toNumber(user.score),
          ratingAverage: toNumber(user.rating_average),
          reviewsCount: toNumber(user.reviews_count),
        }
      : undefined,
    item: item && typeof item === "object"
      ? {
          id: item.hash !== undefined ? String(item.hash) : undefined,
          title: pickText(item.title) || undefined,
          slug: item.slug ?? undefined,
          price:
            toNumber(item.price?.amount ?? item.price) ??
            undefined,
          currency: item.price?.currency ?? undefined,
          status: item.status ?? undefined,
          image: item.image_url ?? undefined,
        }
      : undefined,
    lastMessage: messages.at(-1) ?? undefined,
    sale: get(raw, ["sale"])
      ? {
          sellerId: get(raw, ["sale", "seller", "hash"]) ?? undefined,
          buyerId: get(raw, ["sale", "buyer", "hash"]) ?? undefined,
        }
      : undefined,
  };

  if (includeMessages) conversation.messages = messages;

  for (const key of Object.keys(conversation)) {
    if (conversation[key] === undefined) delete conversation[key];
  }
  return conversation;
}

export function normalizeInbox(payload, { includeMessages = true } = {}) {
  const conversations = Array.isArray(payload?.conversations) ? payload.conversations : [];
  return {
    userHash: payload?.user_hash ?? undefined,
    unread: toNumber(payload?.unread_messages) ?? 0,
    conversations: conversations
      .map((conversation) => normalizeConversation(conversation, { includeMessages }))
      .filter(Boolean),
  };
}

export function normalizeSavedSearch(raw) {
  if (!raw || typeof raw !== "object") return null;
  const query = raw.query && typeof raw.query === "object" ? raw.query : {};
  const alert = raw.alert && typeof raw.alert === "object" ? raw.alert : {};
  return {
    id: raw.id ?? raw.saved_search_id ?? query.saved_search_id ?? undefined,
    keywords: query.keywords ?? raw.keywords ?? undefined,
    categoryId: toNumber(query.category_id ?? raw.category_id),
    minPrice: toNumber(query.min_sale_price ?? raw.min_sale_price),
    maxPrice: toNumber(query.max_sale_price ?? raw.max_sale_price),
    orderBy: query.order_by ?? raw.order_by ?? undefined,
    latitude: toNumber(query.latitude),
    longitude: toNumber(query.longitude),
    distanceKm: toNumber(query.distance_in_km),
    active: alert.enabled === true || raw.active === true,
    createdAt: toIsoDate(raw.created_at ?? raw.createdAt),
    raw,
  };
}

function truncate(value, max) {
  return value.length > max ? `${value.slice(0, max)}…` : value;
}
