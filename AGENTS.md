# AGENTS.md

## Verify

- `npm ci` instala dependencias; no hay build (`src/` es JavaScript ESM que se ejecuta directamente).
- `npm test` = `node --test test/`: unitarios y una integración real por stdio. Un solo archivo: `npx node --test test/tools.test.js`.
- `npm run test:coverage` usa c8 y exige umbrales mínimos del 55 %; el informe queda en `coverage/` (ignorado por git).
- `npm pack --dry-run` es la comprobación del tarball que ejecuta CI.
- `npm run smoke` llama a la API pública real y puede fallar por rate limit o cambios de Wallapop; no forma parte de CI.

## Wiring and runtime

- `src/index.js` sirve MCP con `serveStdio` del SDK v2 y crea un `McpServer` por conexión.
- `src/server.js` (`createServer`) monta `loadConfig` → `AuthManager` → `HttpClient` → `WallapopClient` → `registerTools`.
- `src/config.js` lee todas las variables de entorno en `loadConfig(env)`; los tests pasan un objeto `env` o un `config` ya construido.
- Es un servidor stdio: stdout/stderr son el protocolo. Nunca uses `console.log`; los logs van a `console.error`.
- La versión se lee de `package.json` en `src/constants.js` (`VERSION`), no la hardcodees.
- Los resultados de herramientas son texto JSON; los errores usan `isError: true` con el mensaje de `describeError`, nunca secretos.

## Domain gotchas

- API interna **no oficial**: endpoints, firmas y formatos pueden cambiar sin aviso. No apuntes los tests a la API real.
- Las herramientas de escritura solo se registran si `WALLAPOP_READONLY` es falso; `wallapop_delete_item` exige `confirm: "DELETE"`.
- Los IDs internos de anuncios y vendedores se validan antes de interpolarlos en rutas; acepta ID, slug o URL y resuélvelo con `src/ids.js`.
- El límite de ritmo (`WALLAPOP_RATE_LIMIT_MS`) y los reintentos con backoff solo aplican a lecturas; las mutaciones no se reintentan.
- README, descripciones de herramientas, errores y nombres de tests están en español; mantén ese idioma.

## Tests and releases

- Tests sin credenciales: `test/stdio.test.js` arranca `src/index.js` con un cliente MCP real; el resto usa stubs.
- CI (Node 20) ejecuta `npm ci`, `npm test`, `npm run test:coverage` y `npm pack --dry-run` en cada push/PR.
- Release: empuja un tag `vX.Y.Z`. `publish.yml` escribe la versión en `package.json`, `package-lock.json` y `server.json`, mueve el tag, publica en npm y en el registro MCP. No edites versiones ni publiques a mano.
