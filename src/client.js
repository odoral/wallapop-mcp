import { randomUUID } from "node:crypto";
import { ApiError, NotFoundError, WallapopError } from "./errors.js";
import { resolveItemId, resolveUserId, looksLikeInternalId, fetchNextData } from "./ids.js";
import { userHashFromToken } from "./auth.js";
import { PUBNUB } from "./constants.js";
import {
  flattenCategories,
  normalizeCategory,
  normalizeConversation,
  normalizeInbox,
  normalizeItem,
  normalizeSavedSearch,
  normalizeSeller,
  normalizeSellerStats,
  normalizeSuggestion,
  toIsoDate,
  toNumber,
} from "./normalize.js";
import {
  buildSearchQuery,
  decodeCursor,
  decodeSellerCursor,
  encodeCursor,
  encodeSellerCursor,
  extractNextPage,
  extractSearchId,
  extractSearchItems,
} from "./search.js";

const PAGE_SIZE = 40;
const MAX_RESULTS = 200;

export class WallapopClient {
  constructor({ config, http, auth }) {
    this.config = config;
    this.http = http;
    this.auth = auth;
    this._categoryTree = null;
    this._categoryTreeAt = 0;
  }

  /**
   * La API de búsqueda espera una categoría raíz. Si el usuario pasa una
   * subcategoría, se envía la raíz + subcategory_ids para no obtener 0 resultados.
   */
  async _normalizeCategoryFilter(options) {
    const raw = options.category_id;
    if (raw === undefined || raw === null || raw === "") return options;
    const id = Number(raw);
    if (!Number.isFinite(id)) return options;

    try {
      const path = findCategoryPath(await this._loadCategoryTree(), id);
      if (!path || path.length <= 1) return options;
      return { ...options, category_id: path[0].id, subcategory_ids: id };
    } catch {
      return options;
    }
  }

  async _loadCategoryTree() {
    const now = Date.now();
    if (this._categoryTree && now - this._categoryTreeAt < 3_600_000) {
      return this._categoryTree;
    }
    const response = await this.http.get("/api/v3/categories", {
      query: { context: "search" },
    });
    const tree = response.json?.categories ?? response.json?.data ?? response.json;
    if (!Array.isArray(tree)) {
      throw new ApiError("Respuesta de categorías inesperada.", { code: "CATEGORIES_SHAPE" });
    }
    this._categoryTree = tree;
    this._categoryTreeAt = now;
    return tree;
  }

  // ---------------------------------------------------------------- búsqueda

  async search(options = {}) {
    const maxResults = clamp(options.max_results ?? PAGE_SIZE, 1, MAX_RESULTS);
    const cursor = options.next_page ? decodeCursor(options.next_page) : null;
    // Al reanudar, el filtro de reservados viaja en el propio cursor para que
    // las páginas sigan siendo coherentes aunque el cliente no lo repita.
    const includeReserved = cursor ? cursor.ir : options.include_reserved === true;

    let query;
    let searchId;
    let nextPage;
    let location;

    if (cursor) {
      query = cursor.q;
      searchId = cursor.sid;
      nextPage = cursor.np;
    } else {
      const normalizedOptions = await this._normalizeCategoryFilter(options);
      const built = buildSearchQuery(normalizedOptions, this.config);
      query = built.query;
      location = built.location;

      if (!query.keywords && !query.category_id) {
        throw new ApiError("Indica al menos keywords o category_id para buscar.", {
          code: "EMPTY_SEARCH",
        });
      }

      const components = await this.http.get("/api/v3/search/components", {
        query: { ...query, source: "search_box", filters_source: "search_box" },
      });
      searchId = extractSearchId(components.json);
      if (!searchId) {
        throw new ApiError(
          "Wallapop no devolvió search_id en /search/components.",
          { status: components.status, url: components.url, body: components.text },
        );
      }
    }

    const collected = [];
    const seen = new Set();
    // Tope de seguridad: la API puede devolver páginas vacías con next_page.
    const MAX_PAGE_HOPS = 20;
    let skip = cursor?.off ?? 0;
    let pages = 0;
    let resume;

    while (pages < MAX_PAGE_HOPS) {
      const requestCursor = nextPage;
      const section = await this.http.get("/api/v3/search/section", {
        query: {
          ...query,
          search_id: searchId,
          section_type: "organic_search_results",
          source: "deep_link",
          filters_source: "search_box",
          next_page: requestCursor,
        },
      });

      const pageItems = [];
      for (const raw of extractSearchItems(section.json)) {
        const item = normalizeItem(raw, { webBase: this.config.webBase });
        if (!item?.id || seen.has(item.id)) continue;
        if (!includeReserved && item.reserved) continue;
        seen.add(item.id);
        pageItems.push(item);
      }

      // `skip` solo es distinto de 0 al reanudar una página ya pedida.
      const available = pageItems.slice(skip);
      const needed = maxResults - collected.length;
      const taken = available.slice(0, needed);
      collected.push(...taken);
      skip = 0;
      pages += 1;

      const following = extractNextPage(section.json);

      if (collected.length >= maxResults) {
        const consumed = taken.length;
        if (available.length > consumed) {
          resume = { nextPage: requestCursor, offset: consumed };
        } else if (following) {
          resume = { nextPage: following, offset: 0 };
        }
        break;
      }

      if (!following) break;
      nextPage = following;

      if (pages >= MAX_PAGE_HOPS) {
        resume = { nextPage: following, offset: 0 };
      }
    }

    return {
      count: Math.min(collected.length, maxResults),
      items: collected.slice(0, maxResults),
      search_id: searchId,
      query,
      location,
      next_page:
        resume && searchId
          ? encodeCursor({
              searchId,
              nextPage: resume.nextPage,
              query,
              offset: resume.offset,
              includeReserved,
            })
          : undefined,
    };
  }

  // ---------------------------------------------------------------- anuncios

  async getItem(ref) {
    const requested = refToSlugSafe(ref);
    const itemId = await resolveItemId(this.config, ref);

    try {
      const response = await this.http.get(`/api/v3/items/${encodeURIComponent(itemId)}`);
      const raw = response.json?.data ?? response.json?.item ?? response.json;
      const item = normalizeItem(raw, { detail: true, webBase: this.config.webBase });
      if (!item) throw new ApiError("Respuesta de anuncio vacía.", { code: "EMPTY_ITEM" });
      return { source: "api", item };
    } catch (error) {
      const canFallback =
        looksLikeInternalId(requested) === false &&
        error instanceof ApiError &&
        (error.status === 403 || error.status === 451);
      if (!canFallback) throw error;

      const page = await fetchNextData(this.config, `/item/${encodeURIComponent(requested)}`);
      const raw = page.data?.props?.pageProps?.item;
      const item = normalizeItem(raw, { detail: true, webBase: this.config.webBase });
      if (!item) throw error;
      item.seller = normalizeSeller(page.data?.props?.pageProps?.itemSeller, {
        webBase: this.config.webBase,
      });
      return { source: "web", item };
    }
  }

  async listSellerItems(ref, { limit = 20, cursor } = {}) {
    const sellerId = await resolveUserId(this.config, ref);
    const target = clamp(limit, 1, 100);
    const collected = [];
    const seen = new Set();
    const initial = decodeSellerCursor(cursor);
    let since = initial.since;
    let skip = initial.offset;
    let resume;

    while (collected.length < target) {
      const requestSince = since;
      const query = {
        max_items: Math.min(PAGE_SIZE, target - collected.length),
        since: requestSince,
      };
      if (!requestSince) query.page = 0;
      const response = await this.http.get(
        `/api/v3/users/${encodeURIComponent(sellerId)}/items`,
        { query },
      );
      const rawItems = Array.isArray(response.json?.data)
        ? response.json.data
        : Array.isArray(response.json?.items)
          ? response.json.items
          : [];

      const pageItems = [];
      for (const raw of rawItems) {
        const item = normalizeItem(raw, { webBase: this.config.webBase });
        if (!item?.id || seen.has(item.id)) continue;
        seen.add(item.id);
        pageItems.push(item);
      }

      const pageSkip = skip;
      const available = pageItems.slice(pageSkip);
      const needed = target - collected.length;
      const taken = available.slice(0, needed);
      collected.push(...taken);
      skip = 0;

      const next = response.json?.meta?.next;
      if (collected.length >= target) {
        if (available.length > taken.length) {
          resume = { since: requestSince, offset: pageSkip + taken.length };
        } else if (next) {
          resume = { since: next, offset: 0 };
        }
        break;
      }

      if (!next || rawItems.length === 0) break;
      since = next;
    }

    return {
      seller_id: sellerId,
      count: Math.min(collected.length, target),
      items: collected.slice(0, target),
      next_cursor: resume ? encodeSellerCursor(resume) : undefined,
    };
  }

  async getSeller(ref, { includeExtra = false } = {}) {
    const sellerId = await resolveUserId(this.config, ref);
    const response = await this.http.get(`/api/v3/users/${encodeURIComponent(sellerId)}`);
    const raw = response.json?.data ?? response.json?.user ?? response.json;
    const seller = normalizeSeller(raw, { webBase: this.config.webBase });
    if (!seller) throw new ApiError("Respuesta de vendedor vacía.", { code: "EMPTY_SELLER" });

    const [stats, extraInfo] = await Promise.all([
      this.http
        .get(`/api/v3/users/${encodeURIComponent(sellerId)}/stats`)
        .then((result) => normalizeSellerStats(result.json?.data ?? result.json))
        .catch(() => undefined),
      includeExtra
        ? this.http
            .get(`/api/v3/users/${encodeURIComponent(sellerId)}/extra-info`)
            .then((result) => result.json?.data ?? result.json)
            .catch(() => undefined)
        : Promise.resolve(undefined),
    ]);

    return {
      seller: {
        ...seller,
        ...(stats ? { stats } : {}),
        ...(extraInfo ? { extraInfo } : {}),
      },
    };
  }

  async listSellerReviews(ref, { limit = 10 } = {}) {
    const sellerId = await resolveUserId(this.config, ref);
    const response = await this.http.get(
      `/api/v3/users/${encodeURIComponent(sellerId)}/reviews`,
    );
    const rows = Array.isArray(response.json)
      ? response.json
      : Array.isArray(response.json?.data)
        ? response.json.data
        : [];
    const reviews = rows
      .filter((row) => row && typeof row === "object")
      .map((row) => {
        const review = row.review ?? row;
        return {
          id: review.id ?? undefined,
          date: toIsoDate(review.date),
          score: toNumber(review.scoring),
          rating: toNumber(review.rating_over_five ?? review.rating),
          comments: review.comments ?? review.comment ?? undefined,
          itemTitle: row.item?.title ?? undefined,
        };
      })
      .slice(0, clamp(limit, 1, 50));
    return { seller_id: sellerId, count: reviews.length, reviews };
  }

  // --------------------------------------------------------------- categorías

  async listCategories({ parentId, query } = {}) {
    const response = await this.http.get("/api/v3/categories", {
      query: { context: "search" },
    });
    const tree = response.json?.categories ?? response.json?.data ?? response.json;
    if (!Array.isArray(tree)) {
      throw new ApiError("Respuesta de categorías inesperada.", {
        body: response.text,
        code: "CATEGORIES_SHAPE",
      });
    }

    if (query) {
      const needle = normalizeText(query);
      const matches = flattenCategories(tree)
        .filter((category) => normalizeText(`${category.name} ${category.path}`).includes(needle))
        .slice(0, 100);
      return { mode: "search", count: matches.length, categories: matches };
    }

    if (parentId !== undefined && parentId !== null) {
      const node = findCategoryNode(tree, Number(parentId));
      if (!node) throw new NotFoundError(`No existe la categoría ${parentId}.`);
      const children = (node.subcategories ?? []).map(normalizeCategory).filter(Boolean);
      return {
        mode: "children",
        parent: normalizeCategory(node),
        count: children.length,
        categories: children,
      };
    }

    const categories = tree.map(normalizeCategory).filter(Boolean);
    return { mode: "top", count: categories.length, categories };
  }

  async autocomplete(keyword, { limit = 10 } = {}) {
    const response = await this.http.get("/api/v3/suggesters/nonlocated", {
      query: { keyword },
    });
    const rows = response.json?.suggestions ?? response.json?.data ?? [];
    const seen = new Set();
    const suggestions = [];
    for (const row of Array.isArray(rows) ? rows : []) {
      const suggestion = normalizeSuggestion(row);
      if (!suggestion || seen.has(suggestion.text)) continue;
      seen.add(suggestion.text);
      suggestions.push(suggestion);
      if (suggestions.length >= clamp(limit, 1, 20)) break;
    }
    return { keyword, count: suggestions.length, suggestions };
  }

  // -------------------------------------------------------------- favoritos

  async listFavorites({ limit = 40, query } = {}) {
    const target = clamp(limit, 1, 100);
    const needle = query?.trim() ? normalizeText(query) : null;
    const collected = [];
    const seen = new Set();
    let since;
    let next;

    while (collected.length < target) {
      let response;
      try {
        response = await this.http.get("/api/v3/favorite-lists", {
          query: { since },
          auth: "required",
        });
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 404) throw error;
        return this._listFavoritesLegacy({ target, query });
      }

      const rows = response.json?.data ?? response.json?.items ?? response.json ?? [];
      for (const raw of Array.isArray(rows) ? rows : []) {
        const item = normalizeItem(raw, { webBase: this.config.webBase });
        if (!item?.id || seen.has(item.id)) continue;
        seen.add(item.id);
        if (
          needle &&
          !normalizeText(`${item.title ?? ""} ${item.description ?? ""}`).includes(needle)
        ) {
          continue;
        }
        collected.push(item);
      }
      next = response.json?.meta?.next;
      if (!next || rows.length === 0) break;
      since = next;
    }

    return {
      count: Math.min(collected.length, target),
      items: collected.slice(0, target),
      next_cursor: next,
    };
  }

  async _listFavoritesLegacy({ target, query }) {
    const response = await this.http.get("/api/v3/user/items/favorited", {
      query: { query: query ?? "", order_by: "newest", page_size: target },
      auth: "required",
    });
    const rows = response.json?.data ?? response.json?.items ?? response.json ?? [];
    const items = (Array.isArray(rows) ? rows : [])
      .map((raw) => normalizeItem(raw, { webBase: this.config.webBase }))
      .filter(Boolean)
      .slice(0, target);
    return { count: items.length, items };
  }

  async setFavorite(ref, favorited = true) {
    const itemId = await resolveItemId(this.config, ref);
    const response = await this.http.put(
      `/api/v3/items/${encodeURIComponent(itemId)}/favorite`,
      { favorited: Boolean(favorited) },
      { auth: "required" },
    );
    return { item_id: itemId, favorited: Boolean(favorited), status: response.status };
  }

  // ------------------------------------------------------- búsquedas guardadas

  async listSavedSearches() {
    const response = await this.http.get("/api/v3/searchalerts/savedsearch/", {
      auth: "required",
    });
    const rows = Array.isArray(response.json)
      ? response.json
      : Array.isArray(response.json?.data)
        ? response.json.data
        : Array.isArray(response.json?.saved_searches)
          ? response.json.saved_searches
          : [];
    const searches = rows.map(normalizeSavedSearch).filter(Boolean);
    return { count: searches.length, searches };
  }

  async createSavedSearch(options = {}) {
    if (!options.keywords?.trim()) {
      throw new ApiError("keywords es obligatorio para guardar una búsqueda.", {
        code: "EMPTY_SEARCH",
      });
    }
    const normalizedOptions = await this._normalizeCategoryFilter(options);
    const { query } = buildSearchQuery(normalizedOptions, this.config);
    if (query.distance_in_km !== undefined) {
      query.max_radius_kms = query.distance_in_km;
      delete query.distance_in_km;
    }
    query.filters_source = "search_box";
    const response = await this.http.post("/api/v3/searchalerts/savedsearch", undefined, {
      query,
      auth: "required",
    });

    const location = response.headers.get("location") ?? "";
    const id =
      lastPathSegment(location) ??
      response.json?.id ??
      response.json?.data?.id ??
      response.json?.saved_search_id ??
      undefined;

    return {
      id,
      created: response.status < 300,
      status: response.status,
      saved_search: response.json ? normalizeSavedSearch(response.json.data ?? response.json) : undefined,
    };
  }

  async deleteSavedSearch(id) {
    if (!id) throw new ApiError("Falta el id de la búsqueda guardada.", { code: "MISSING_ID" });
    try {
      const response = await this.http.delete(
        `/api/v3/searchalerts/savedsearch/${encodeURIComponent(id)}`,
        { auth: "required" },
      );
      return { id, deleted: response.status < 300, status: response.status };
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        return { id, deleted: false, status: 404, note: "La búsqueda ya no existía." };
      }
      throw error;
    }
  }

  async savedSearchHits() {
    const response = await this.http.get(
      "/api/v3/searchalerts/savedsearch/alerts/total-hits",
      { auth: "required" },
    );
    return {
      hits: toNumber(response.json?.hits) ?? 0,
      savedSearchCount: toNumber(response.json?.savedSearchCount) ?? 0,
    };
  }

  // --------------------------------------------------------------------- chat

  async listConversations({ limit = 20, includeMessages = false, unreadOnly = false } = {}) {
    const inbox = await this.getInbox({
      pageSize: clamp(limit, 1, 30),
      maxMessages: includeMessages ? 30 : 1,
    });
    const normalized = normalizeInbox(inbox, { includeMessages });
    const conversations = unreadOnly
      ? normalized.conversations.filter((conversation) => conversation.unread > 0)
      : normalized.conversations;
    return {
      user_id: normalized.userHash,
      unread: normalized.unread,
      count: Math.min(conversations.length, limit),
      conversations: conversations.slice(0, limit),
    };
  }

  async getConversation(conversationId, { limit = 50 } = {}) {
    let raw;
    try {
      const response = await this.http.get(
        `/bff/messaging/conversation/${encodeURIComponent(conversationId)}`,
        { auth: "required" },
      );
      raw = response.json?.data ?? response.json?.conversation ?? response.json;
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 404) throw error;
      const inbox = await this.getInbox({ pageSize: 30, maxMessages: 50 });
      raw = (inbox.conversations ?? []).find(
        (conversation) => String(conversation.hash) === String(conversationId),
      );
      if (!raw) throw new NotFoundError(`No existe la conversación ${conversationId}.`);
    }

    const conversation = normalizeConversation(raw, { includeMessages: true });
    if (!conversation) throw new NotFoundError(`No existe la conversación ${conversationId}.`);
    if (conversation.messages && limit > 0) {
      conversation.messages = conversation.messages.slice(-clamp(limit, 1, 200));
      conversation.lastMessage = conversation.messages.at(-1);
    }
    return conversation;
  }

  async getInbox({ pageSize = 30, maxMessages = 30 } = {}) {
    const response = await this.http.get("/bff/messaging/inbox", {
      query: {
        page_size: clamp(pageSize, 1, 30),
        max_messages: clamp(maxMessages, 0, 50),
        t: Date.now(),
      },
      auth: "required",
    });
    return response.json?.data ?? response.json;
  }

  async sendMessage({ conversationId, item, text }) {
    let targetConversation = conversationId;

    if (!targetConversation) {
      if (!item) {
        throw new ApiError("Indica conversation_id o item.", { code: "MISSING_TARGET" });
      }
      const itemId = await resolveItemId(this.config, item);
      const created = await this.http.post(
        "/api/v3/instant-messaging/conversation",
        { item_hash_id: itemId },
        { auth: "required" },
      );
      targetConversation =
        created.json?.conversation_id ??
        created.json?.data?.conversation_id ??
        created.json?.data?.id ??
        created.json?.id;
      if (!targetConversation) {
        throw new ApiError("No se pudo crear/obtener la conversación para el anuncio.", {
          body: created.text,
          code: "CONVERSATION_ID",
        });
      }
    }

    const thread = await this.getConversationRaw(targetConversation);
    const channel = thread?.channel;
    const toUser = thread?.with_user?.hash;
    if (!channel) {
      throw new WallapopError("La conversación no tiene canal de mensajería.", "NO_CHANNEL");
    }

    // Evita duplicados si el cliente reintenta la misma llamada.
    const normalizedThread = normalizeConversation(thread);
    const lastMessage = normalizedThread?.messages?.at(-1);
    if (lastMessage?.fromSelf && lastMessage.text === text) {
      return {
        sent: true,
        skipped: true,
        reason: "El último mensaje de la conversación ya tiene este mismo texto.",
        conversation_id: String(targetConversation),
        channel,
        to_user: toUser,
      };
    }

    const tokenResponse = await this.http.get("/api/v3/instant-messaging/token", {
      auth: "required",
    });
    const pnToken = tokenResponse.json?.token ?? tokenResponse.json?.data?.token;
    if (!pnToken) {
      throw new ApiError("Wallapop no devolvió el token de mensajería.", {
        body: tokenResponse.text,
        code: "NO_PUBNUB_TOKEN",
      });
    }

    let fromUser = userHashFromToken(this.auth.accessToken);
    if (!fromUser) {
      const inbox = await this.getInbox({ pageSize: 1, maxMessages: 0 });
      fromUser = inbox?.user_hash;
    }
    if (!fromUser || !toUser) {
      throw new WallapopError("Faltan identificadores de usuario para enviar el mensaje.", "NO_USER_HASH");
    }

    const ack = await this.publishPubNub({
      channel,
      text,
      fromUser,
      toUser,
      conversationHash: String(targetConversation),
      pnToken,
    });

    return {
      sent: true,
      conversation_id: String(targetConversation),
      channel,
      to_user: toUser,
      ack,
    };
  }

  async getConversationRaw(conversationId) {
    const response = await this.http.get(
      `/bff/messaging/conversation/${encodeURIComponent(conversationId)}`,
      { auth: "required" },
    );
    return response.json?.data ?? response.json?.conversation ?? response.json;
  }

  async publishPubNub({ channel, text, fromUser, toUser, conversationHash, pnToken }) {
    const id = randomUUID();
    const payload = JSON.stringify({ id, payload: { text } });
    const meta = JSON.stringify({
      type: "text",
      sender: { platform: { app_version: PUBNUB.appVersion, os_version: "0" } },
      to_user_hash: toUser,
      from_user_hash: fromUser,
      conversation_hash: conversationHash,
    });
    const url =
      `${this.config.pubnubBase}/publish/${PUBNUB.publishKey}/${PUBNUB.subscribeKey}/0/` +
      `${encodeURIComponent(channel)}/0/${encodeURIComponent(payload)}` +
      `?meta=${encodeURIComponent(meta)}` +
      `&uuid=${encodeURIComponent(fromUser)}` +
      `&requestid=${encodeURIComponent(randomUUID())}` +
      `&pnsdk=${encodeURIComponent("PubNub-JS-Web/10.2.6")}` +
      `&auth=${encodeURIComponent(pnToken)}`;

    const response = await fetch(url, {
      headers: {
        Accept: "*/*",
        "Accept-Language": "es-ES,es;q=0.9",
        Origin: this.config.webBase,
        Referer: `${this.config.webBase}/app/chat`,
        "User-Agent": "Mozilla/5.0",
      },
      signal: AbortSignal.timeout(this.config.timeoutMs),
    });
    const body = await response.text();

    if (response.status !== 200 || !/^\s*\[1,/.test(body)) {
      throw new WallapopError(
        `No se pudo entregar el mensaje por PubNub (HTTP ${response.status}): ${body.slice(0, 200)}`,
        "PUBNUB_PUBLISH",
      );
    }
    return body.slice(0, 200);
  }

  // ---------------------------------------------------------------- ofertas

  async makeOffer({ item, amount, message, currency = "EUR" }) {
    const itemId = await resolveItemId(this.config, item);
    const validated = validateAmount(amount);
    const offerId = randomUUID();
    const payload = {
      offer_id: offerId,
      offer_price_amount: validated,
      offer_price_currency: currency,
      item_ids: [itemId],
      ...(message?.trim() ? { message: message.trim() } : {}),
    };

    try {
      const response = await this.http.post("/api/v3/delivery/buyer/offers", payload, {
        auth: "required",
      });
      return {
        offer_id: offerId,
        item_id: itemId,
        amount: validated,
        currency,
        message_sent: Boolean(message?.trim()),
        status: response.status,
        response: response.json ?? undefined,
      };
    } catch (error) {
      if (payload.message && error instanceof ApiError && [400, 422].includes(error.status)) {
        delete payload.message;
        const response = await this.http.post("/api/v3/delivery/buyer/offers", payload, {
          auth: "required",
        });
        return {
          offer_id: offerId,
          item_id: itemId,
          amount: validated,
          currency,
          message_sent: false,
          status: response.status,
          response: response.json ?? undefined,
          note: "La oferta se envió sin mensaje porque Wallapop rechazó el mensaje adjunto.",
        };
      }
      throw error;
    }
  }

  async respondOffer({ offerId, action }) {
    const status = action === "accept" ? "ACCEPTED" : "DECLINED";
    const response = await this.http.patch(
      `/api/v3/delivery/offers/${encodeURIComponent(offerId)}/status`,
      { status },
      { auth: "required" },
    );
    return { offer_id: offerId, action, status, http_status: response.status };
  }

  async counterOffer({ offerId, amount, currency = "EUR" }) {
    const validated = validateAmount(amount);
    const response = await this.http.patch(
      `/api/v3/delivery/offers/${encodeURIComponent(offerId)}/offer-price`,
      { offer_price_amount: validated, offer_price_currency: currency },
      { auth: "required" },
    );
    return {
      offer_id: offerId,
      amount: validated,
      currency,
      http_status: response.status,
    };
  }

  // ------------------------------------------------------- estado de anuncios

  async setItemStatus({ item, action }) {
    const itemId = await resolveItemId(this.config, item);
    const base = `/api/v3/items/${encodeURIComponent(itemId)}`;
    let response;

    switch (action) {
      case "reserve":
        response = await this.http.put(`${base}/reserve`, { reserved: true }, { auth: "required" });
        break;
      case "unreserve":
        response = await this.http.put(`${base}/reserve`, { reserved: false }, { auth: "required" });
        break;
      case "mark_sold":
        response = await this.http.put(`${base}/sold`, {}, { auth: "required" });
        break;
      case "mark_unsold":
        response = await this.http.put(`${base}/sold`, { sold: false }, { auth: "required" });
        break;
      case "pause":
        response = await this.http.put(`${base}/inactivate`, undefined, { auth: "required" });
        break;
      default:
        throw new ApiError(`Acción no soportada: ${action}`, { code: "INVALID_ACTION" });
    }

    return { item_id: itemId, action, status: response.status };
  }

  async deleteItem({ item, confirm }) {
    if (confirm !== "DELETE") {
      throw new ApiError(
        "Borrar un anuncio es irreversible. Llama de nuevo con confirm=\"DELETE\" si estás seguro.",
        { code: "CONFIRMATION_REQUIRED" },
      );
    }
    const itemId = await resolveItemId(this.config, item);
    const response = await this.http.delete(
      `/api/v3/items/${encodeURIComponent(itemId)}`,
      { auth: "required" },
    );
    return { item_id: itemId, deleted: response.status < 300, status: response.status };
  }

  // -------------------------------------------------------------- diagnóstico

  async authStatus({ verify = false } = {}) {
    const status = this.auth.status();
    if (!verify) {
      return { ...status, readOnly: this.config.readOnly };
    }

    try {
      await this.auth.ensure();
      const inbox = await this.getInbox({ pageSize: 1, maxMessages: 0 });
      return {
        ...status,
        authenticated: true,
        verified: true,
        user_id: inbox?.user_hash,
        readOnly: this.config.readOnly,
      };
    } catch (error) {
      return {
        ...status,
        verified: false,
        error: error.message,
        readOnly: this.config.readOnly,
      };
    }
  }
}

function refToSlugSafe(ref) {
  const value = String(ref ?? "").trim();
  try {
    if (/^https?:\/\//i.test(value)) {
      return decodeURIComponent(new URL(value).pathname.split("/").filter(Boolean).at(-1) ?? "");
    }
  } catch {
    // Ignorado.
  }
  return decodeURIComponent(value.split("/").filter(Boolean).at(-1) ?? "");
}

function findCategoryNode(tree, id) {
  const path = findCategoryPath(tree, id);
  return path?.at(-1);
}

function findCategoryPath(tree, id, trail = []) {
  if (!Array.isArray(tree)) return undefined;
  for (const node of tree) {
    if (!node || typeof node !== "object") continue;
    const nextTrail = [...trail, node];
    if (Number(node.id) === id) return nextTrail;
    const nested = findCategoryPath(node.subcategories, id, nextTrail);
    if (nested) return nested;
  }
  return undefined;
}

function lastPathSegment(value) {
  if (!value) return undefined;
  const segment = String(value).split("?")[0].split("/").filter(Boolean).at(-1);
  return segment || undefined;
}

function normalizeText(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function clamp(value, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return min;
  return Math.min(Math.max(Math.trunc(number), min), max);
}

function validateAmount(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new ApiError("El importe debe ser un número mayor que cero.", { code: "INVALID_AMOUNT" });
  }
  const rounded = Math.round(amount * 100) / 100;
  if (Math.abs(rounded - amount) > 1e-9) {
    throw new ApiError("El importe no puede tener más de dos decimales.", { code: "INVALID_AMOUNT" });
  }
  return rounded;
}
