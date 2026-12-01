const http = require('node:http');
const os = require('node:os');

const pkg = require('./package.json');

const APP_VERSION = process.env.APP_VERSION || pkg.version;
const GIT_COMMIT = process.env.GIT_COMMIT || 'local-dev';
const DEPLOY_MODE = process.env.DEPLOY_MODE || 'standalone';

let requestCount = 0;

/**
 * Builds the HTTP request handler for the sample microservice.
 * @returns {http.RequestListener}
 */
function createAppHandler() {
  const startedAt = Date.now();

  return (req, res) => {
    requestCount += 1;
    const urlPath = (req.url || '/').split('?')[0];

    if (urlPath === '/health') {
      const payload = {
        status: 'healthy',
        service: pkg.name,
        version: APP_VERSION,
        commit: GIT_COMMIT,
        mode: DEPLOY_MODE,
        uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
        requestsServed: requestCount,
        timestamp: new Date().toISOString()
      };
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(payload, null, 2));
      return;
    }

    if (urlPath === '/api/info') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify(
          {
            name: pkg.name,
            version: APP_VERSION,
            commit: GIT_COMMIT,
            hostname: os.hostname(),
            platform: process.platform,
            nodeVersion: process.version,
            mode: DEPLOY_MODE
          },
          null,
          2
        )
      );
      return;
    }

    if (urlPath === '/') {
      const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>ACDP Sample Service (${APP_VERSION})</title>
  <style>
    body {
      margin: 0;
      font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
      background: linear-gradient(135deg, #0f172a 0%, #1e293b 100%);
      color: #f8fafc;
      min-height: 100vh;
      display: grid;
      place-items: center;
      padding: 24px;
    }
    .card {
      background: rgba(30, 41, 59, 0.9);
      border: 1px solid #334155;
      border-radius: 16px;
      padding: 32px;
      max-width: 560px;
      width: 100%;
      box-shadow: 0 20px 50px rgba(0, 0, 0, 0.4);
    }
    .badge {
      display: inline-block;
      background: #10b981;
      color: #022c22;
      font-weight: 700;
      font-size: 12px;
      padding: 4px 10px;
      border-radius: 999px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
    }
    h1 { margin: 14px 0 8px; font-size: 24px; }
    p { color: #cbd5e1; line-height: 1.5; }
    .grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 12px;
      margin-top: 20px;
    }
    .stat {
      background: #0f172a;
      border: 1px solid #334155;
      border-radius: 10px;
      padding: 12px;
    }
    .label { font-size: 11px; color: #94a3b8; text-transform: uppercase; }
    .val { font-size: 15px; font-weight: 600; margin-top: 4px; word-break: break-all; }
    a { color: #38bdf8; }
  </style>
</head>
<body>
  <main class="card">
    <span class="badge">Live Container Service</span>
    <h1>ACDP Sample Web Application</h1>
    <p>Automatically pulled from Git, tested, containerized, and deployed by the Automated Container Deployment Platform.</p>
    <div class="grid">
      <div class="stat"><div class="label">App Version</div><div class="val">${APP_VERSION}</div></div>
      <div class="stat"><div class="label">Git Commit</div><div class="val">${GIT_COMMIT}</div></div>
      <div class="stat"><div class="label">Runtime Mode</div><div class="val">${DEPLOY_MODE}</div></div>
      <div class="stat"><div class="label">Host / Container</div><div class="val">${os.hostname()}</div></div>
    </div>
    <p style="margin-top: 20px; font-size: 13px;">
      Health endpoint: <a href="/health">/health</a> · Metadata: <a href="/api/info">/api/info</a>
    </p>
  </main>
</body>
</html>`;
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not Found', path: urlPath }));
  };
}

/**
 * Starts the HTTP server on the requested port.
 * @param {number} [port]
 * @returns {http.Server}
 */
function startServer(port = Number(process.env.PORT) || 3000) {
  const server = http.createServer(createAppHandler());
  server.listen(port, '0.0.0.0', () => {
    console.log(`[sample-app] Listening on http://0.0.0.0:${port} (version=${APP_VERSION}, commit=${GIT_COMMIT})`);
  });
  return server;
}

if (require.main === module) {
  const server = startServer();
  const shutdown = () => {
    server.close(() => process.exit(0));
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

module.exports = { createAppHandler, startServer };
