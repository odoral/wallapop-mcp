import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { HttpClient } from "../src/http.js";
import { ApiError } from "../src/errors.js";

function startServer(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({
        server,
        base: `http://127.0.0.1:${port}`,
        close: () => new Promise((done) => server.close(done)),
      });
    });
  });
}

function makeClient(base, auth = { headers: () => ({}), ensure: async () => {} }) {
  const config = {
    apiBase: base,
    webBase: "https://es.wallapop.com",
    timeoutMs: 3_000,
    rateLimitMs: 0,
  };
  return new HttpClient({ config, auth });
}

function sendJson(response, status, payload) {
  const body = JSON.stringify(payload);
  response.writeHead(status, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(body),
  });
  response.end(body);
}

test("una petición GET bloqueada se reintenta firmada", async () => {
  const seen = [];
  const fixture = await startServer((request, response) => {
    const signature = request.headers["x-signature"];
    seen.push({
      signature: Boolean(signature),
      timestamp: request.headers.timestamp,
    });
    if (!signature) {
      sendJson(response, 403, { message: "forbidden" });
      return;
    }
    sendJson(response, 200, { ok: true });
  });

  try {
    const client = makeClient(fixture.base);
    const result = await client.get("/api/v3/test");
    assert.deepEqual(result.json, { ok: true });
    assert.equal(seen.length, 2);
    assert.equal(seen[0].signature, false);
    assert.equal(seen[1].signature, true);
    assert.match(seen[1].timestamp, /^\d{13}$/);
  } finally {
    await fixture.close();
  }
});

test("un 401 en modo opcional reintenta sin credenciales", async () => {
  let calls = 0;
  const fixture = await startServer((request, response) => {
    calls += 1;
    if (request.headers.authorization) {
      sendJson(response, 401, { message: "expired" });
      return;
    }
    sendJson(response, 200, { public: true });
  });

  try {
    const auth = {
      headers: () => ({ authorization: "Bearer caducado" }),
      ensure: async () => {},
    };
    const client = makeClient(fixture.base, auth);
    const result = await client.get("/api/v3/test");
    assert.deepEqual(result.json, { public: true });
    assert.equal(calls, 2);
  } finally {
    await fixture.close();
  }
});

test("las escrituras no se reintentan ante un 500", async () => {
  let calls = 0;
  const fixture = await startServer((request, response) => {
    calls += 1;
    sendJson(response, 500, { message: "boom" });
  });

  try {
    const client = makeClient(fixture.base);
    await assert.rejects(
      () => client.put("/api/v3/test", { value: 1 }),
      (error) => error instanceof ApiError && error.status === 500,
    );
    assert.equal(calls, 1);
  } finally {
    await fixture.close();
  }
});

test("un 403 en una escritura no se reintenta con firma", async () => {
  let calls = 0;
  const fixture = await startServer((request, response) => {
    calls += 1;
    sendJson(response, 403, { message: "forbidden" });
  });

  try {
    const client = makeClient(fixture.base);
    await assert.rejects(
      () => client.post("/api/v3/test", { value: 1 }),
      (error) => error instanceof ApiError && error.status === 403,
    );
    assert.equal(calls, 1);
  } finally {
    await fixture.close();
  }
});

test("un 404 no se reintenta y conserva el cuerpo", async () => {
  let calls = 0;
  const fixture = await startServer((request, response) => {
    calls += 1;
    sendJson(response, 404, { message: "no existe" });
  });

  try {
    const client = makeClient(fixture.base);
    await assert.rejects(
      () => client.get("/api/v3/test"),
      (error) =>
        error instanceof ApiError &&
        error.status === 404 &&
        String(error.body).includes("no existe"),
    );
    assert.equal(calls, 1);
  } finally {
    await fixture.close();
  }
});

test("las peticiones añaden el límite de ritmo configurado", async () => {
  const times = [];
  const fixture = await startServer((request, response) => {
    times.push(Date.now());
    sendJson(response, 200, { ok: true });
  });

  try {
    const client = makeClient(fixture.base);
    client.config.rateLimitMs = 150;
    await client.get("/a");
    await client.get("/b");
    assert.equal(times.length, 2);
    assert.ok(times[1] - times[0] >= 80, `esperaba >= 80ms, fue ${times[1] - times[0]}`);
  } finally {
    await fixture.close();
  }
});
