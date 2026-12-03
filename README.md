# Wallapop MCP

Servidor [Model Context Protocol](https://modelcontextprotocol.io) (MCP) **no oficial** para buscar y operar con [Wallapop](https://es.wallapop.com) desde asistentes de IA.

Usa la API interna que consume la web de Wallapop. No requiere claves de desarrollador, pero tampoco es una API estable ni documentada: puede cambiar o bloquear peticiones sin aviso.

> No afiliado a Wallapop. Úsalo respetando sus términos de servicio, con un volumen de peticiones bajo y solo sobre tu propia cuenta.

## Características

- **Búsqueda pública** con filtros de texto, categoría, precio, distancia, estado, envío, antigüedad y orden, con paginación por cursor.
- **Anuncios**: detalle completo por ID interno, slug o URL; imágenes, atributos, ubicación, envío y contadores.
- **Vendedores**: perfil, estadísticas, valoraciones y listado de sus anuncios.
- **Taxonomía y sugerencias**: árbol de categorías y autocompletado de búsquedas.
- **Cuenta** (requiere sesión): favoritos, búsquedas guardadas, bandeja de entrada, conversaciones y envío de mensajes.
- **Operaciones**: favoritos, ofertas, contraofertas, aceptar/rechazar ofertas, reservar, vender, pausar y borrar anuncios propios.
- **Modo solo lectura** (`WALLAPOP_READONLY=true`) que no registra ninguna herramienta de escritura.
- Transporte **stdio**, sin build ni dependencias nativas: Node.js 20+ y JavaScript ESM.

## Instalación

No hace falta clonar el repo ni compilar: el paquete se publica en npm y `npx` lo descarga y lo ejecuta.

```bash
npx -y @odoral/wallapop-mcp
```

Para instalarlo de forma persistente:

```bash
npm install -g @odoral/wallapop-mcp
```

Comprobación rápida contra la API pública real (sin credenciales), desde una copia del repo:

```bash
npm run smoke
```

## Configuración en un cliente MCP

### Claude Desktop

Edita `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "wallapop": {
      "command": "npx",
      "args": ["-y", "@odoral/wallapop-mcp"],
      "env": {
        "WALLAPOP_SESSION_COOKIE": "__Secure-next-auth.session-token=eyJ..."
      }
    }
  }
}
```

Con Claude Code:

```bash
claude mcp add wallapop -- npx -y @odoral/wallapop-mcp
```

Para fijar una versión concreta, usa `npx -y @odoral/wallapop-mcp@0.1.0`. Las variables de entorno de la tabla siguiente se pueden pasar en un bloque `"env"` junto a `"args"`.

### OpenCode

En `opencode.json` o `~/.config/opencode/opencode.json`:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "wallapop": {
      "type": "local",
      "command": ["npx", "-y", "@odoral/wallapop-mcp"],
      "enabled": true,
      "environment": {
        "WALLAPOP_SESSION_COOKIE": "__Secure-next-auth.session-token=eyJ...",
        "WALLAPOP_DEFAULT_CITY": "madrid"
      }
    }
  }
}
```

### Cursor / otros clientes

Cualquier cliente compatible con MCP por stdio puede lanzar el servidor con:

```bash
npx -y @odoral/wallapop-mcp
```

y pasar la configuración por variables de entorno.

### Desarrollo local

```bash
git clone git@github.com:odoral/wallapop-mcp.git
cd wallapop-mcp
npm install
npm run dev               # recarga automática al editar
npm pack --dry-run        # comprueba qué se publica
```

### Uso manual

```bash
npm start                 # servidor MCP por stdio
npm run start:env         # carga .env (Node 20: --env-file)
npm run dev               # recarga automática al editar
```

Los logs van siempre a **stderr**; stdout está reservado para el protocolo JSON-RPC.

## Autenticación

Las herramientas públicas funcionan sin configurar nada. Para favoritos, chat, ofertas y gestión de anuncios necesitas una sesión.

### Opción recomendada: cookie del navegador

1. Abre <https://es.wallapop.com> e inicia sesión.
2. Abre las DevTools (F12) → **Application** (Chrome) o **Storage** (Firefox) → **Cookies** → `https://es.wallapop.com`.
3. Copia el valor de `__Secure-next-auth.session-token`.
4. Configura:

```bash
export WALLAPOP_SESSION_COOKIE="__Secure-next-auth.session-token=eyJ..."
```

El servidor canjea esa cookie por un JWT de API en `https://es.wallapop.com/api/auth/session`, lo renueva cuando caduca y guarda la sesión en `~/.config/wallapop-mcp/session.json` con permisos `0600` (configurable, ver más abajo).

### Otras opciones

| Variable | Descripción |
| --- | --- |
| `WALLAPOP_SESSION_COOKIE` | Cookie(s) del navegador en formato `nombre=valor; nombre2=valor2`. |
| `WALLAPOP_COOKIES_FILE` | Archivo de cookies: JSON exportado por una extensión, `cookies.txt` Netscape o cabecera `Cookie`. |
| `WALLAPOP_ACCESS_TOKEN` | JWT de la API (campo `token` de `/api/auth/session` o `Authorization: Bearer` en las peticiones web). |
| `WALLAPOP_REFRESH_TOKEN` | Refresh token para renovar el JWT. |
| `WALLAPOP_EMAIL` + `WALLAPOP_PASSWORD` | Login directo **best-effort**. Wallapop suele exigir CAPTCHA o verificación en el navegador; si falla, usa la cookie. |

Comprueba el estado con la herramienta `wallapop_auth_status` o:

```bash
WALLAPOP_DEBUG=true npm start
```

### Exportar cookies desde el navegador

Extensiones como *Get cookies.txt LOCALLY* o *Cookie-Editor* pueden exportar `es.wallapop.com` en formato Netscape o JSON. Apunta `WALLAPOP_COOKIES_FILE` a ese archivo. No subas ese archivo a ningún repositorio.

## Herramientas

### Públicas (sin sesión)

| Herramienta | Parámetros principales | Descripción |
| --- | --- | --- |
| `wallapop_search` | `keywords`, `category_id`, `min_price`, `max_price`, `distance_km`, `order_by`, `condition[]`, `shippable`, `time_filter`, `city`, `latitude`, `longitude`, `country`, `max_results`, `include_reserved`, `next_page` | Busca anuncios. Devuelve `items` normalizados y un `next_page` opaco. |
| `wallapop_get_item` | `item` | Detalle de un anuncio por ID interno, slug o URL. |
| `wallapop_get_seller` | `seller`, `include_extra` | Perfil del vendedor; `include_extra` añade dirección/teléfono/horario cuando están publicados. |
| `wallapop_list_seller_items` | `seller`, `limit`, `cursor` | Anuncios del vendedor, con `next_cursor`. |
| `wallapop_list_seller_reviews` | `seller`, `limit` | Valoraciones recientes. |
| `wallapop_list_categories` | `parent_id`, `query` | Categorías raíz, hijas de una categoría o búsqueda por nombre. |
| `wallapop_suggest` | `keyword`, `limit` | Autocompletado de búsquedas. |
| `wallapop_auth_status` | `verify` | Estado de la sesión; `verify=true` la valida contra la API. |
| `wallapop_server_info` | — | Versión, configuración pública sin secretos y estado de autenticación. |

`order_by`: `most_relevance`, `newest`, `closest`, `price_low_to_high`, `price_high_to_low`.
`condition`: `un_opened`, `in_box`, `new`, `as_good_as_new`, `good`, `fair`, `has_given_it_all`.
`time_filter`: `today`, `lastWeek`, `lastMonth`.

### Cuenta (requieren sesión)

| Herramienta | Parámetros | Descripción |
| --- | --- | --- |
| `wallapop_list_favorites` | `limit`, `query` | Anuncios favoritos de la cuenta. |
| `wallapop_list_saved_searches` | — | Alertas/búsquedas guardadas. |
| `wallapop_saved_search_hits` | — | Nuevas coincidencias y número de alertas guardadas. |
| `wallapop_list_conversations` | `limit`, `include_messages`, `unread_only` | Bandeja de entrada. |
| `wallapop_get_conversation` | `conversation_id`, `limit` | Hilo de mensajes ordenado de antiguo a nuevo. |

### Escritura (requieren sesión)

| Herramienta | Parámetros | Descripción |
| --- | --- | --- |
| `wallapop_set_favorite` | `item`, `favorite` | Añade o quita un favorito (idempotente). |
| `wallapop_create_saved_search` | `keywords`, `category_id`, `min_price`, `max_price`, `distance_km`, `order_by`, `condition[]`, `shippable`, `city`, `latitude`, `longitude`, `country` | Crea una alerta de búsqueda. |
| `wallapop_delete_saved_search` | `id` | Elimina una alerta. |
| `wallapop_send_message` | `conversation_id` **o** `item`, `text` | Envía un mensaje o inicia una conversación sobre un anuncio. |
| `wallapop_make_offer` | `item`, `amount`, `message`, `currency` | Envía una oferta de compra. |
| `wallapop_respond_offer` | `offer_id`, `action` (`accept`/`decline`) | Acepta o rechaza una oferta recibida. |
| `wallapop_counter_offer` | `offer_id`, `amount`, `currency` | Contraoferta con un nuevo importe. |
| `wallapop_set_item_status` | `item`, `action` (`reserve`, `unreserve`, `mark_sold`, `mark_unsold`, `pause`) | Gestiona el estado de un anuncio propio. |
| `wallapop_delete_item` | `item`, `confirm: "DELETE"` | Borra permanentemente un anuncio propio. |

Con `WALLAPOP_READONLY=true` no se registran las herramientas de la sección de escritura.

## Variables de entorno

| Variable | Por defecto | Descripción |
| --- | --- | --- |
| `WALLAPOP_API_BASE` | `https://api.wallapop.com` | Base de la API. |
| `WALLAPOP_WEB_BASE` | `https://es.wallapop.com` | Web usada para resolver slugs y canjear la cookie. |
| `WALLAPOP_DEFAULT_CITY` | `spain` | Ciudad/país por defecto (`madrid`, `barcelona`, `lisboa`, `italia`…). |
| `WALLAPOP_DEFAULT_LATITUDE` | según ciudad | Latitud por defecto. |
| `WALLAPOP_DEFAULT_LONGITUDE` | según ciudad | Longitud por defecto. |
| `WALLAPOP_SEARCH_COUNTRY` | `ES` | País de búsqueda por defecto (ISO 3166-1 alfa-2). |
| `WALLAPOP_RATE_LIMIT_MS` | `300` | Pausa mínima entre peticiones. |
| `WALLAPOP_TIMEOUT_MS` | `20000` | Timeout por petición. |
| `WALLAPOP_READONLY` | `false` | Desactiva las herramientas de escritura. |
| `WALLAPOP_PERSIST_SESSION` | `true` | Guarda la sesión renovada en disco. |
| `WALLAPOP_SESSION_FILE` | `~/.config/wallapop-mcp/session.json` | Ruta del archivo de sesión. |
| `WALLAPOP_CONFIG_DIR` | `~/.config/wallapop-mcp` | Directorio de configuración. |
| `WALLAPOP_DEBUG` | `false` | Logs adicionales en stderr. |

Ubicaciones incluidas: España (centro por defecto `40.0, -3.5`), Madrid, Barcelona, Valencia, Sevilla, Málaga, Bilbao, Zaragoza, Murcia, Alicante, Granada, Palma, Las Palmas, Tenerife, Lisboa, Porto, Roma, Milán y París, entre otras. Para cualquier otra zona, pasa `latitude` y `longitude` (y opcionalmente `country`).

## Ejemplos de uso

Buscar un iPhone en Madrid hasta 300 €:

```json
{
  "keywords": "iphone 13",
  "city": "madrid",
  "max_price": 300,
  "order_by": "newest",
  "max_results": 20
}
```

Continuar una búsqueda:

```json
{ "next_page": "<valor devuelto en la llamada anterior>" }
```

Ver el detalle y el vendedor de un resultado:

```json
{ "item": "https://es.wallapop.com/item/iphone-12-mini-1234567890" }
```

```json
{ "seller": "matiasf-426351455", "include_extra": true }
```

Enviar una oferta de 100 € con mensaje:

```json
{ "item": "pzpkvykne4j3", "amount": 100, "message": "¿Aceptas 100 €?" }
```

## Cómo funciona

- **Búsqueda en dos pasos**: `GET /api/v3/search/components` devuelve un `search_id`; después se pagina con `GET /api/v3/search/section` y su `next_page`.
- **Slugs y URLs**: si pasas una URL o un slug en lugar del ID interno de 12 caracteres, el servidor lee `__NEXT_DATA__` de la página web de Wallapop para resolver el ID.
- **Sesión**: la cookie NextAuth se canjea por un JWT; ante un `401` se intenta renovar con el refresh token y, si no, con la cookie.
- **Peticiones**: cabeceras de navegador, rotación de User-Agent, límite de ritmo, reintentos con backoff en `429`/`5xx` solo para lecturas y firma `X-Signature` si la API responde `403`.
- **Errores**: las herramientas devuelven `isError: true` con una explicación accionable; los secretos nunca se incluyen en las respuestas.

## Limitaciones

- API **no oficial**: los endpoints pueden desaparecer, cambiar de forma o bloquear peticiones.
- Las rutas autenticadas dependen de la sesión web y pueden requerir verificación adicional (CAPTCHA) si Wallapop detecta automatización.
- No se incluye publicación de anuncios en esta versión: requiere subida multipart y validación de imágenes.
- Los importes y monedas se devuelven tal y como los expone el anuncio (normalmente EUR).
- Un `403`/`451` persistente suele indicar limitación anti-bot: espera, baja el ritmo y evita bucles de reintento.

## Desarrollo

```bash
npm test              # tests unitarios y de integración MCP (sin red)
npm run test:coverage # cobertura con c8 (informe en coverage/)
npm run smoke         # comprobación real contra la API pública
```

Los tests levantan el servidor real por stdio y usan un cliente MCP; no necesitan credenciales ni acceso a la API.

Estructura:

```
src/
  index.js       entrada stdio (serveStdio del SDK v2)
  server.js      creación del McpServer
  tools.js       registro de herramientas y esquemas Zod
  client.js      operaciones de Wallapop
  http.js        fetch, reintentos, firma y límite de ritmo
  auth.js        cookie/token/refresh/login y persistencia
  ids.js         resolución de IDs, slugs y __NEXT_DATA__
  normalize.js   normalización de respuestas
  search.js      consulta, cursores y parsing de secciones
  cities.js      ubicaciones por defecto
  cookies.js     parseo y fusión de cookies
  config.js      variables de entorno
  errors.js      errores tipados
test/            tests con node:test
scripts/smoke.js smoke test real
```

## Publicar una nueva versión

```bash
npm version patch   # o minor/major: actualiza package.json y crea el tag vX.Y.Z
git push --follow-tags
```

`publish.yml` se dispara con el tag `v*`: sincroniza la versión en `package.json`, `package-lock.json` y `server.json`, publica en npm y en el registro oficial de MCP, y crea la release de GitHub con el changelog desde el tag anterior. No edites las versiones a mano ni ejecutes `mcp-publisher` en local.

El tarball contiene `src/`, `README.md`, `.env.example` y `package.json` (`npm pack --dry-run` para verificarlo). La versión que anuncia el servidor se lee de `package.json`, así que no hay que tocar el código.

### Registro oficial de MCP

`package.json` declara `mcpName: io.github.odoral/wallapop-mcp` y `server.json` describe el paquete npm con transporte `stdio` y sus variables de entorno. El namespace exige autenticarse con el usuario de GitHub `odoral`.

### CI

- `.github/workflows/ci.yml`: `npm ci`, tests, cobertura y verificación del tarball en cada push/PR.
- `.github/workflows/publish.yml`: al pushear un tag `v*`, publica en npm y en el registro de MCP. Requiere los secretos `NPM_TOKEN` y `MCP_GITHUB_TOKEN`.

## Detalles técnicos

- SDK oficial MCP v2: `@modelcontextprotocol/server` (con `serveStdio`) en runtime y `@modelcontextprotocol/client` en los tests.
- Sin build: JavaScript ESM que se ejecuta directamente con Node.js 20+.
- Validación de argumentos con Zod.

## Licencia

MIT.
