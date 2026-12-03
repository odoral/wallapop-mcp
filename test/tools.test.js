import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { createServer } from "../src/server.js";
import { loadConfig } from "../src/config.js";
import { AuthManager } from "../src/auth.js";
import { ApiError } from "../src/errors.js";

const WRITE_TOOLS = [
  "wallapop_set_favorite",
  "wallapop_create_saved_search",
  "wallapop_delete_saved_search",
  "wallapop_send_message",
  "wallapop_make_offer",
  "wallapop_respond_offer",
  "wallapop_counter_offer",
  "wallapop_set_item_status",
  "wallapop_delete_item",
];

function makeConfig(overrides = {}) {
  const config = loadConfig({
    WALLAPOP_CONFIG_DIR: path.join(os.tmpdir(), "wallapop-mcp-test"),
    WALLAPOP_PERSIST_SESSION: "false",
  });
  return { ...config, ...overrides };
}

function stubClient() {
  return {
    async search(args) {
      return { count: 1, items: [{ id: "abc123abc123", title: args.keywords }] };
    },
    async getItem() {
      throw new ApiError("Anuncio no encontrado", { status: 404, code: "NOT_FOUND" });
    },
  };
}

async function connect({ config, client }) {
  const auth = new AuthManager(config);
  const runtime = createServer({ config, auth, client, http: {} });
  const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair();
  await runtime.server.connect(serverTransport);
  const mcpClient = new Client({ name: "test", version: "1.0.0" });
  await mcpClient.connect(clientTransport);
  return { runtime, mcpClient };
}

test("registra herramientas públicas y de escritura", async () => {
  const { runtime, mcpClient } = await connect({ config: makeConfig(), client: stubClient() });
  const { tools } = await mcpClient.listTools();
  const names = tools.map((tool) => tool.name);

  assert.ok(names.includes("wallapop_search"));
  assert.ok(names.includes("wallapop_get_item"));
  assert.ok(names.includes("wallapop_list_categories"));
  for (const name of WRITE_TOOLS) assert.ok(names.includes(name), `falta ${name}`);

  const search = tools.find((tool) => tool.name === "wallapop_search");
  assert.equal(search.annotations.readOnlyHint, true);

  const send = tools.find((tool) => tool.name === "wallapop_send_message");
  assert.equal(send.annotations.readOnlyHint, false);

  const remove = tools.find((tool) => tool.name === "wallapop_delete_item");
  assert.equal(remove.annotations.destructiveHint, true);

  await mcpClient.close();
  await runtime.server.close();
});

test("modo solo lectura no registra herramientas de escritura", async () => {
  const { runtime, mcpClient } = await connect({
    config: makeConfig({ readOnly: true }),
    client: stubClient(),
  });
  const { tools } = await mcpClient.listTools();
  const names = tools.map((tool) => tool.name);
  for (const name of WRITE_TOOLS) assert.ok(!names.includes(name), `no debería estar ${name}`);
  assert.ok(names.includes("wallapop_search"));

  await mcpClient.close();
  await runtime.server.close();
});

test("una llamada correcta devuelve JSON", async () => {
  const { runtime, mcpClient } = await connect({ config: makeConfig(), client: stubClient() });
  const result = await mcpClient.callTool({
    name: "wallapop_search",
    arguments: { keywords: "iphone" },
  });
  assert.equal(result.isError, undefined);
  const payload = JSON.parse(result.content[0].text);
  assert.equal(payload.count, 1);
  assert.equal(payload.items[0].title, "iphone");

  await mcpClient.close();
  await runtime.server.close();
});

test("los errores se devuelven como isError con un mensaje útil", async () => {
  const { runtime, mcpClient } = await connect({ config: makeConfig(), client: stubClient() });
  const result = await mcpClient.callTool({
    name: "wallapop_get_item",
    arguments: { item: "pzpkvykne4j3" },
  });
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /Anuncio no encontrado/);
  assert.match(result.content[0].text, /HTTP 404/);

  await mcpClient.close();
  await runtime.server.close();
});

test("server_info no expone secretos y refleja la configuración", async () => {
  const config = makeConfig({ accessToken: "secreto", readOnly: true });
  const { runtime, mcpClient } = await connect({ config, client: stubClient() });
  const result = await mcpClient.callTool({ name: "wallapop_server_info", arguments: {} });
  const text = result.content[0].text;
  assert.doesNotMatch(text, /secreto/);
  const payload = JSON.parse(text);
  assert.equal(payload.readOnly, true);
  assert.equal(payload.config.authInputs.accessToken, true);

  await mcpClient.close();
  await runtime.server.close();
});
