import { z } from "zod";
import {
  CONDITION_VALUES,
  ORDER_BY_VALUES,
  TIME_FILTER_VALUES,
  VERSION,
} from "./constants.js";
import { describeError } from "./errors.js";
import { publicConfig } from "./config.js";

const locationShape = {
  latitude: z
    .number()
    .min(-90)
    .max(90)
    .optional()
    .describe("Latitud del centro de búsqueda. Debe ir junto con longitude."),
  longitude: z
    .number()
    .min(-180)
    .max(180)
    .optional()
    .describe("Longitud del centro de búsqueda. Debe ir junto con latitude."),
  city: z
    .string()
    .optional()
    .describe("Ciudad o país: madrid, barcelona, valencia, lisboa, italia… Si se omite, se usa la ubicación por defecto."),
  country: z
    .string()
    .length(2)
    .optional()
    .describe("Código de país ISO 3166-1 alfa-2 (ES, PT, IT, FR…). Útil si usas coordenadas."),
};

const searchShape = {
  keywords: z
    .string()
    .max(200)
    .optional()
    .describe("Texto a buscar (ej. 'iphone 13', 'bicicleta mtb'). Puede omitirse si se indica category_id."),
  category_id: z
    .number()
    .int()
    .positive()
    .optional()
    .describe("ID de categoría. Se aceptan subcategorías: el servidor las normaliza a su categoría raíz."),
  min_price: z.number().min(0).optional().describe("Precio mínimo en euros."),
  max_price: z.number().min(0).optional().describe("Precio máximo en euros."),
  distance_km: z
    .number()
    .min(0)
    .max(1000)
    .optional()
    .describe("Radio de búsqueda en kilómetros desde el centro indicado."),
  order_by: z
    .enum(ORDER_BY_VALUES)
    .optional()
    .describe("Orden: most_relevance, newest, closest, price_low_to_high, price_high_to_low."),
  condition: z
    .array(z.enum(CONDITION_VALUES))
    .optional()
    .describe("Estados del artículo: new, as_good_as_new, good, fair, has_given_it_all, un_opened, in_box…"),
  shippable: z.boolean().optional().describe("Solo anuncios con envío disponible."),
  time_filter: z
    .enum(TIME_FILTER_VALUES)
    .optional()
    .describe("Antigüedad: today, lastWeek o lastMonth."),
  ...locationShape,
  max_results: z
    .number()
    .int()
    .min(1)
    .max(200)
    .optional()
    .describe("Número máximo de resultados a devolver (por defecto 40, máximo 200)."),
  include_reserved: z
    .boolean()
    .optional()
    .describe("Incluir anuncios reservados. Por defecto se ocultan."),
  next_page: z
    .string()
    .optional()
    .describe("Cursor opaco devuelto por una búsqueda anterior. Pásalo tal cual para continuar."),
};

const itemRef = z
  .string()
  .min(1)
  .describe("ID interno del anuncio, slug web o URL completa de Wallapop.");

const sellerRef = z
  .string()
  .min(1)
  .describe("ID interno del vendedor, slug web (/user/...) o URL completa.");

function ok(value) {
  return {
    content: [{ type: "text", text: JSON.stringify(value, null, 2) }],
  };
}

function fail(error) {
  return {
    content: [{ type: "text", text: describeError(error) }],
    isError: true,
  };
}

function wrap(handler) {
  return async (args) => {
    try {
      return ok(await handler(args));
    } catch (error) {
      return fail(error);
    }
  };
}

const READ = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
};

const WRITE = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: true,
};

const IDEMPOTENT_WRITE = {
  ...WRITE,
  idempotentHint: true,
};

const DESTRUCTIVE = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: true,
  openWorldHint: true,
};

/**
 * Registra todas las herramientas MCP.
 */
export function registerTools(server, { client, auth, config }) {
  server.registerTool(
    "wallapop_search",
    {
      title: "Buscar anuncios en Wallapop",
      description:
        "Busca anuncios en Wallapop con filtros de texto, categoría, precio, distancia, estado y orden. " +
        "No requiere autenticación. Devuelve anuncios normalizados y un next_page opaco para paginar. " +
        "Los anuncios reservados se ocultan por defecto. Los precios están en la moneda del anuncio (normalmente EUR).",
      inputSchema: z.object(searchShape),
      annotations: READ,
    },
    wrap((args) => client.search(args)),
  );

  server.registerTool(
    "wallapop_get_item",
    {
      title: "Ver detalle de un anuncio",
      description:
        "Obtiene el detalle completo de un anuncio: descripción, precio, imágenes, ubicación, envío, " +
        "estado, atributos, vendedor y contadores. Acepta el ID interno, el slug o la URL completa.",
      inputSchema: z.object({ item: itemRef }),
      annotations: READ,
    },
    wrap(({ item }) => client.getItem(item)),
  );

  server.registerTool(
    "wallapop_get_seller",
    {
      title: "Ver perfil de un vendedor",
      description:
        "Obtiene el perfil público de un vendedor: nombre, tipo de cuenta, antigüedad, ubicación, " +
        "valoraciones y contadores. Opcionalmente incluye información extra (dirección, teléfono, horario).",
      inputSchema: z.object({
        seller: sellerRef,
        include_extra: z
          .boolean()
          .optional()
          .describe("Incluir /extra-info (dirección, teléfono, web y horario cuando estén publicados)."),
      }),
      annotations: READ,
    },
    wrap(({ seller, include_extra }) => client.getSeller(seller, { includeExtra: include_extra })),
  );

  server.registerTool(
    "wallapop_list_seller_items",
    {
      title: "Listar anuncios de un vendedor",
      description:
        "Lista los anuncios publicados por un vendedor. Admite paginación mediante el next_cursor devuelto.",
      inputSchema: z.object({
        seller: sellerRef,
        limit: z.number().int().min(1).max(100).optional().describe("Máximo de anuncios (por defecto 20)."),
        cursor: z.string().optional().describe("next_cursor de una llamada anterior."),
      }),
      annotations: READ,
    },
    wrap(({ seller, limit, cursor }) => client.listSellerItems(seller, { limit, cursor })),
  );

  server.registerTool(
    "wallapop_list_seller_reviews",
    {
      title: "Leer valoraciones de un vendedor",
      description: "Devuelve las valoraciones recientes de un vendedor con puntuación y comentario.",
      inputSchema: z.object({
        seller: sellerRef,
        limit: z.number().int().min(1).max(50).optional().describe("Máximo de valoraciones (por defecto 10)."),
      }),
      annotations: READ,
    },
    wrap(({ seller, limit }) => client.listSellerReviews(seller, { limit })),
  );

  server.registerTool(
    "wallapop_list_categories",
    {
      title: "Consultar categorías de Wallapop",
      description:
        "Devuelve la taxonomía de Wallapop. Sin parámetros muestra las categorías raíz; con parent_id muestra " +
        "sus hijas; con query busca por nombre en todo el árbol. Usa los IDs en wallapop_search.",
      inputSchema: z.object({
        parent_id: z.number().int().positive().optional().describe("ID de la categoría padre."),
        query: z.string().optional().describe("Texto para filtrar categorías por nombre."),
      }),
      annotations: READ,
    },
    wrap(({ parent_id, query }) => client.listCategories({ parentId: parent_id, query })),
  );

  server.registerTool(
    "wallapop_suggest",
    {
      title: "Autocompletar búsquedas",
      description: "Sugerencias de búsqueda de Wallapop para un texto (útil para afinar keywords).",
      inputSchema: z.object({
        keyword: z.string().min(1).max(100).describe("Texto parcial a autocompletar."),
        limit: z.number().int().min(1).max(20).optional().describe("Máximo de sugerencias (por defecto 10)."),
      }),
      annotations: READ,
    },
    wrap(({ keyword, limit }) => client.autocomplete(keyword, { limit })),
  );

  server.registerTool(
    "wallapop_auth_status",
    {
      title: "Estado de autenticación",
      description:
        "Comprueba si hay una sesión de Wallapop configurada y si el token está caducado. " +
        "Con verify=true valida la sesión contra la API (consume una petición autenticada).",
      inputSchema: z.object({
        verify: z.boolean().optional().describe("Validar la sesión contra la API de Wallapop."),
      }),
      annotations: READ,
    },
    wrap(({ verify }) => client.authStatus({ verify })),
  );

  server.registerTool(
    "wallapop_server_info",
    {
      title: "Información del servidor",
      description:
        "Muestra versión, configuración pública (sin secretos), ubicación por defecto y herramientas activas.",
      inputSchema: z.object({}),
      annotations: READ,
    },
    wrap(async () => ({
      name: "wallapop-mcp",
      version: VERSION,
      readOnly: config.readOnly,
      config: publicConfig(config),
      auth: auth.status(),
      authenticatedToolsEnabled: !config.readOnly,
    })),
  );

  server.registerTool(
    "wallapop_list_favorites",
    {
      title: "Listar favoritos",
      description: "Lista los anuncios guardados en favoritos de la cuenta autenticada. Requiere sesión.",
      inputSchema: z.object({
        limit: z.number().int().min(1).max(100).optional().describe("Máximo de anuncios (por defecto 40)."),
        query: z.string().optional().describe("Filtro de texto opcional."),
      }),
      annotations: READ,
    },
    wrap(({ limit, query }) => client.listFavorites({ limit, query })),
  );

  server.registerTool(
    "wallapop_list_saved_searches",
    {
      title: "Listar búsquedas guardadas",
      description: "Lista las alertas/búsquedas guardadas de la cuenta autenticada. Requiere sesión.",
      inputSchema: z.object({}),
      annotations: READ,
    },
    wrap(() => client.listSavedSearches()),
  );

  server.registerTool(
    "wallapop_saved_search_hits",
    {
      title: "Contador de nuevas coincidencias",
      description:
        "Devuelve cuántos anuncios nuevos han aparecido en las búsquedas guardadas y cuántas alertas hay. Requiere sesión.",
      inputSchema: z.object({}),
      annotations: READ,
    },
    wrap(() => client.savedSearchHits()),
  );

  server.registerTool(
    "wallapop_list_conversations",
    {
      title: "Listar conversaciones",
      description:
        "Lista la bandeja de entrada de Wallapop con el otro usuario, el anuncio, el último mensaje y los no leídos. " +
        "Requiere sesión.",
      inputSchema: z.object({
        limit: z.number().int().min(1).max(50).optional().describe("Máximo de conversaciones (por defecto 20)."),
        include_messages: z
          .boolean()
          .optional()
          .describe("Incluir los últimos mensajes de cada conversación (más pesado)."),
        unread_only: z.boolean().optional().describe("Mostrar solo conversaciones con mensajes sin leer."),
      }),
      annotations: READ,
    },
    wrap(({ limit, include_messages, unread_only }) =>
      client.listConversations({
        limit,
        includeMessages: include_messages,
        unreadOnly: unread_only,
      }),
    ),
  );

  server.registerTool(
    "wallapop_get_conversation",
    {
      title: "Leer una conversación",
      description:
        "Devuelve el hilo completo de una conversación (mensajes ordenados de antiguo a nuevo). Requiere sesión.",
      inputSchema: z.object({
        conversation_id: z.string().min(1).describe("ID/hash de la conversación (campo id de list_conversations)."),
        limit: z
          .number()
          .int()
          .min(1)
          .max(200)
          .optional()
          .describe("Número máximo de mensajes recientes (por defecto 50)."),
      }),
      annotations: READ,
    },
    wrap(({ conversation_id, limit }) => client.getConversation(conversation_id, { limit })),
  );

  if (config.readOnly) return;

  server.registerTool(
    "wallapop_set_favorite",
    {
      title: "Marcar/desmarcar favorito",
      description:
        "Añade o quita un anuncio de favoritos. Requiere sesión. Es idempotente: repetir la misma llamada no cambia el resultado.",
      inputSchema: z.object({
        item: itemRef,
        favorite: z.boolean().optional().describe("true para guardar, false para quitar (por defecto true)."),
      }),
      annotations: IDEMPOTENT_WRITE,
    },
    wrap(({ item, favorite }) => client.setFavorite(item, favorite ?? true)),
  );

  server.registerTool(
    "wallapop_create_saved_search",
    {
      title: "Crear búsqueda guardada",
      description:
        "Guarda una búsqueda para recibir alertas de nuevos anuncios. Requiere sesión. Usa los mismos filtros que wallapop_search.",
      inputSchema: z.object({
        keywords: z.string().min(1).max(200).describe("Texto de la búsqueda."),
        category_id: z.number().int().positive().optional(),
        min_price: z.number().min(0).optional(),
        max_price: z.number().min(0).optional(),
        distance_km: z.number().min(0).max(1000).optional(),
        order_by: z.enum(ORDER_BY_VALUES).optional(),
        condition: z.array(z.enum(CONDITION_VALUES)).optional(),
        shippable: z.boolean().optional(),
        ...locationShape,
      }),
      annotations: WRITE,
    },
    wrap((args) => client.createSavedSearch(args)),
  );

  server.registerTool(
    "wallapop_delete_saved_search",
    {
      title: "Eliminar búsqueda guardada",
      description: "Elimina una alerta/búsqueda guardada por su ID. Requiere sesión.",
      inputSchema: z.object({
        id: z.string().min(1).describe("ID de la búsqueda guardada."),
      }),
      annotations: IDEMPOTENT_WRITE,
    },
    wrap(({ id }) => client.deleteSavedSearch(id)),
  );

  server.registerTool(
    "wallapop_send_message",
    {
      title: "Enviar mensaje de chat",
      description:
        "Envía un mensaje a una conversación existente (conversation_id) o inicia una conversación sobre un anuncio (item). " +
        "Requiere sesión. El envío es un efecto real e irreversible: no se reintenta automáticamente.",
      inputSchema: z
        .object({
          conversation_id: z
            .string()
            .optional()
            .describe("ID de una conversación existente (campo id de wallapop_list_conversations)."),
          item: z
            .string()
            .optional()
            .describe("Anuncio sobre el que iniciar una conversación (ID, slug o URL)."),
          text: z.string().min(1).max(2000).describe("Texto del mensaje."),
        })
        .refine((value) => Boolean(value.conversation_id) !== Boolean(value.item), {
          message: "Indica exactamente uno de conversation_id o item.",
        }),
      annotations: WRITE,
    },
    wrap(({ conversation_id, item, text }) =>
      client.sendMessage({ conversationId: conversation_id, item, text }),
    ),
  );

  server.registerTool(
    "wallapop_make_offer",
    {
      title: "Enviar oferta de compra",
      description:
        "Envía una oferta económica por un anuncio. Requiere sesión. La oferta llega al chat del vendedor y " +
        "puede aceptarse, rechazarse o contraofertarse. Importe con máximo dos decimales.",
      inputSchema: z.object({
        item: itemRef,
        amount: z.number().positive().describe("Importe de la oferta en euros (máx. 2 decimales)."),
        message: z.string().max(500).optional().describe("Mensaje opcional para el vendedor."),
        currency: z.string().length(3).optional().describe("Moneda ISO 4217 (por defecto EUR)."),
      }),
      annotations: WRITE,
    },
    wrap(({ item, amount, message, currency }) =>
      client.makeOffer({ item, amount, message, currency }),
    ),
  );

  server.registerTool(
    "wallapop_respond_offer",
    {
      title: "Aceptar o rechazar una oferta",
      description:
        "Responde a una oferta recibida (por ejemplo, una contraoferta del vendedor). Requiere sesión. " +
        "Necesitas el offer_id que aparece en los mensajes/eventos de la conversación.",
      inputSchema: z.object({
        offer_id: z.string().min(1).describe("UUID de la oferta."),
        action: z.enum(["accept", "decline"]).describe("accept para aceptar, decline para rechazar."),
      }),
      annotations: WRITE,
    },
    wrap(({ offer_id, action }) => client.respondOffer({ offerId: offer_id, action })),
  );

  server.registerTool(
    "wallapop_counter_offer",
    {
      title: "Contraofertar",
      description:
        "Envía una contraoferta con un nuevo importe sobre una oferta abierta. Requiere sesión.",
      inputSchema: z.object({
        offer_id: z.string().min(1).describe("UUID de la oferta abierta."),
        amount: z.number().positive().describe("Nuevo importe en euros (máx. 2 decimales)."),
        currency: z.string().length(3).optional().describe("Moneda ISO 4217 (por defecto EUR)."),
      }),
      annotations: WRITE,
    },
    wrap(({ offer_id, amount, currency }) =>
      client.counterOffer({ offerId: offer_id, amount, currency }),
    ),
  );

  server.registerTool(
    "wallapop_set_item_status",
    {
      title: "Cambiar estado de un anuncio propio",
      description:
        "Reserva, quita la reserva, marca como vendido/no vendido o pausa uno de tus anuncios. Requiere sesión " +
        "y que el anuncio sea tuyo.",
      inputSchema: z.object({
        item: itemRef,
        action: z
          .enum(["reserve", "unreserve", "mark_sold", "mark_unsold", "pause"])
          .describe("Acción a aplicar."),
      }),
      annotations: IDEMPOTENT_WRITE,
    },
    wrap(({ item, action }) => client.setItemStatus({ item, action })),
  );

  server.registerTool(
    "wallapop_delete_item",
    {
      title: "Borrar un anuncio propio",
      description:
        "Elimina PERMANENTEMENTE uno de tus anuncios. Requiere sesión. Debes pasar confirm=\"DELETE\" " +
        "para evitar borrados accidentales.",
      inputSchema: z.object({
        item: itemRef,
        confirm: z.literal("DELETE").describe('Escribe "DELETE" para confirmar el borrado permanente.'),
      }),
      annotations: DESTRUCTIVE,
    },
    wrap(({ item, confirm }) => client.deleteItem({ item, confirm })),
  );
}
