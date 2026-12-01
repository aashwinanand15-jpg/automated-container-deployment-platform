const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createAppHandler } = require('../server');

function withTestServer(fn) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(createAppHandler());
    server.listen(0, '127.0.0.1', async () => {
      const { port } = server.address();
      const baseUrl = `http://127.0.0.1:${port}`;
      try {
        await fn(baseUrl);
        server.closeAllConnections?.();
        server.close(resolve);
      } catch (err) {
        server.closeAllConnections?.();
        server.close(() => reject(err));
      }
    });
  });
}

test('GET /health returns 200 and healthy JSON payload', async () => {
  await withTestServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'healthy');
    assert.equal(body.service, 'acdp-sample-app');
    assert.ok(body.version);
  });
});

test('GET / returns HTML dashboard page', async () => {
  await withTestServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/`);
    assert.equal(res.status, 200);
    const text = await res.text();
    assert.match(text, /ACDP Sample Web Application/);
  });
});

test('GET /api/info returns runtime metadata', async () => {
  await withTestServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/info`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.name, 'acdp-sample-app');
    assert.ok(body.nodeVersion);
  });
});

test('GET /unknown returns 404', async () => {
  await withTestServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/unknown-route`);
    assert.equal(res.status, 404);
  });
});
