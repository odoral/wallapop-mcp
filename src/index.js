#!/usr/bin/env node
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { createServer } from "./server.js";
import { describeError } from "./errors.js";

const log = (message) => console.error(`[wallapop-mcp] ${message}`);

let shared;
try {
  shared = createServer();
} catch (error) {
  console.error(`[wallapop-mcp] No se pudo iniciar: ${describeError(error)}`);
  process.exit(1);
}

log(`v${shared.config.version} listo (stdio). Autenticación: ${shared.auth.hasAuth() ? "sí" : "no"}`);
if (shared.config.readOnly) log("Modo solo lectura: las herramientas de escritura están desactivadas.");

const handle = serveStdio(
  () =>
    createServer({
      config: shared.config,
      auth: shared.auth,
      http: shared.http,
      client: shared.client,
    }).server,
  { onerror: (error) => log(`Error: ${describeError(error)}`) },
);

let shuttingDown = false;
const shutdown = async (signal) => {
  if (shuttingDown) return;
  shuttingDown = true;
  log(`Recibido ${signal}, cerrando…`);
  try {
    await handle.close();
  } catch {
    // El proceso termina igualmente.
  }
  process.exit(0);
};

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

process.stdin.on("end", () => void shutdown("stdin end"));

process.on("uncaughtException", (error) => {
  log(`Error no controlado: ${describeError(error)}`);
});
process.on("unhandledRejection", (error) => {
  log(`Promesa rechazada sin manejar: ${describeError(error)}`);
});
