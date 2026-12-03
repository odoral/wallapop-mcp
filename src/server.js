import { McpServer } from "@modelcontextprotocol/server";
import { loadConfig } from "./config.js";
import { AuthManager } from "./auth.js";
import { HttpClient } from "./http.js";
import { WallapopClient } from "./client.js";
import { registerTools } from "./tools.js";
import { VERSION } from "./constants.js";

const INSTRUCTIONS = `Servidor MCP no oficial para Wallapop (Node.js).

Flujo recomendado:
1. wallapop_search para encontrar anuncios. Guarda el next_page opaco para paginar.
2. wallapop_get_item con el id/slug/URL de un resultado para ver el detalle.
3. wallapop_get_seller o wallapop_list_seller_reviews para valorar al vendedor.
4. wallapop_list_categories / wallapop_suggest para afinar búsquedas.

Herramientas públicas (sin sesión): búsqueda, detalle, vendedores, categorías y sugerencias.
Herramientas de cuenta (requieren WALLAPOP_SESSION_COOKIE, WALLAPOP_ACCESS_TOKEN o WALLAPOP_COOKIES_FILE):
favoritos, búsquedas guardadas, chat, ofertas y gestión del estado de tus anuncios.

Notas:
- API no oficial y no documentada: puede cambiar o bloquear peticiones sin aviso. No afiliado a Wallapop.
- Respeta los términos de uso y mantén un volumen de peticiones bajo.
- Los precios se devuelven en su moneda original (normalmente EUR).
- Las escrituras son reales. No repitas una oferta o un mensaje si la respuesta es ambigua.
- Si faltan credenciales, las herramientas autenticadas devuelven un error explicando cómo configurarlas.
- En modo WALLAPOP_READONLY=true las herramientas de escritura no se registran.`;

export function createServer(options = {}) {
  const config = options.config ?? loadConfig();
  const auth = options.auth ?? new AuthManager(config);
  const http = options.http ?? new HttpClient({ config, auth });
  const client = options.client ?? new WallapopClient({ config, http, auth });

  const server = new McpServer(
    { name: "wallapop-mcp", version: VERSION },
    { instructions: INSTRUCTIONS, capabilities: { tools: {} } },
  );

  registerTools(server, { client, auth, config });

  return { server, client, auth, http, config };
}
