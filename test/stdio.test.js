import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const serverPath = fileURLToPath(new URL("../src/index.js", import.meta.url));

function env() {
  return {
    ...process.env,
    WALLAPOP_CONFIG_DIR: path.join(os.tmpdir(), "wallapop-mcp-stdio-test"),
    WALLAPOP_PERSIST_SESSION: "false",
    WALLAPOP_READONLY: "true",
  };
}

async function connectClient(options = {}) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverPath],
    env: env(),
  });
  const client = new Client({ name: "test", version: "1.0.0" }, { capabilities: {}, ...options });
  await client.connect(transport);
  return client;
}

test("el servidor habla MCP por stdio y expone las herramientas de lectura", async () => {
  const client = await connectClient();
  try {
    const { tools } = await client.listTools();
    const names = tools.map((tool) => tool.name);
    assert.ok(names.includes("wallapop_search"));
    assert.ok(names.includes("wallapop_server_info"));
    assert.ok(!names.includes("wallapop_send_message"), "las escrituras deben estar desactivadas");

    const info = await client.callTool({ name: "wallapop_server_info", arguments: {} });
    const payload = JSON.parse(info.content[0].text);
    assert.equal(payload.name, "wallapop-mcp");
    assert.equal(payload.readOnly, true);
  } finally {
    await client.close();
  }
});

test("el servidor negocia el protocolo 2026-07-28 por stdio", async () => {
  const client = await connectClient({ versionNegotiation: { mode: { pin: "2026-07-28" } } });
  try {
    assert.equal(client.getProtocolEra(), "modern");

    const { tools } = await client.listTools();
    assert.ok(tools.some((tool) => tool.name === "wallapop_search"));
  } finally {
    await client.close();
  }
});
