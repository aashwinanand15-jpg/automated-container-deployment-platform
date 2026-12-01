const path = require('node:path');
const express = require('express');
const config = require('./config');
const { Store } = require('./services/store');
const { PipelineService } = require('./services/pipelineService');
const dockerService = require('./services/dockerService');
const gitService = require('./services/gitService');
const monitorService = require('./services/monitorService');

/**
 * Builds the Express application with injected Store and PipelineService.
 * @param {object} [deps]
 * @param {Store} [deps.store]
 * @param {PipelineService} [deps.pipeline]
 */
function createApp(deps = {}) {
  const store = deps.store || new Store();
  const pipeline = deps.pipeline || new PipelineService(store);
  const app = express();

  app.use(express.json({ limit: '1mb' }));

  app.get('/', (_req, res) => {
    res.sendFile(path.join(config.ROOT_DIR, 'index.html'));
  });

  app.get('/api/health', async (_req, res) => {
    const runtime = await dockerService.detectRuntime();
    res.json({
      status: 'ok',
      service: 'acdp-control-plane',
      runtime,
      deploymentsCount: store.getDeployments().length,
      containersCount: store.getContainers().length,
      timestamp: new Date().toISOString()
    });
  });

  app.get('/api/events', (req, res) => {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive'
    });
    res.write('event: connected\ndata: {"ok":true}\n\n');

    const sendEvent = (eventName, payload) => {
      res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    const onStarted = (d) => sendEvent('deployment:started', d);
    const onStage = (s) => sendEvent('stage:updated', s);
    const onLog = (l) => sendEvent('log', l);
    const onFinished = (d) => sendEvent('deployment:finished', d);
    const onContainer = (c) => sendEvent('container:updated', c);

    pipeline.on('deployment:started', onStarted);
    pipeline.on('stage:updated', onStage);
    pipeline.on('log', onLog);
    pipeline.on('deployment:finished', onFinished);
    pipeline.on('container:updated', onContainer);

    const keepAlive = setInterval(() => {
      res.write(': keepalive\n\n');
    }, 15000);

    req.on('close', () => {
      clearInterval(keepAlive);
      pipeline.off('deployment:started', onStarted);
      pipeline.off('stage:updated', onStage);
      pipeline.off('log', onLog);
      pipeline.off('deployment:finished', onFinished);
      pipeline.off('container:updated', onContainer);
    });
  });

  app.get('/api/deployments', (_req, res) => {
    res.json({ deployments: store.getDeployments() });
  });

  app.get('/api/deployments/:id', (req, res) => {
    const dep = store.getDeployment(req.params.id);
    if (!dep) {
      res.status(404).json({ error: 'Deployment not found' });
      return;
    }
    res.json({ deployment: dep });
  });

  app.post('/api/deploy', async (req, res) => {
    try {
      const deployment = await pipeline.triggerDeployment({
        appName: req.body?.appName || 'acdp-sample-app',
        repoUrl: req.body?.repoUrl || 'local-sample',
        branch: req.body?.branch || 'main',
        hostPort: req.body?.hostPort || config.DEFAULT_APP_PORT,
        containerPort: req.body?.containerPort || 3000,
        triggerSource: req.body?.triggerSource || 'dashboard'
      });
      res.status(202).json({ deployment });
    } catch (err) {
      res.status(err.statusCode || 400).json({ error: err.message });
    }
  });

  app.post('/api/git/simulate-push', async (req, res) => {
    try {
      const result = await gitService.createSimulatedCommit(req.body?.message);
      let deployment = null;
      if (req.body?.autoDeploy !== false) {
        deployment = await pipeline.triggerDeployment({
          appName: req.body?.appName || 'acdp-sample-app',
          repoUrl: 'local-sample',
          branch: 'main',
          hostPort: req.body?.hostPort || config.DEFAULT_APP_PORT,
          triggerSource: 'git-push-simulation'
        });
      }
      res.status(202).json({
        pushed: true,
        ...result,
        deployment
      });
    } catch (err) {
      res.status(err.statusCode || 500).json({ error: err.message });
    }
  });

  app.post('/api/webhook/github', async (req, res) => {
    try {
      const eventType = req.headers['x-github-event'] || 'push';
      if (eventType === 'ping') {
        res.json({ ok: true, message: 'pong' });
        return;
      }

      const payload = req.body || {};
      const ref = payload.ref || 'refs/heads/main';
      const branch = ref.replace(/^refs\/heads\//, '');
      const repoUrl = payload.repository?.clone_url || payload.repoUrl || 'local-sample';
      const appName = payload.repository?.name || payload.appName || 'acdp-sample-app';

      const deployment = await pipeline.triggerDeployment({
        appName,
        repoUrl,
        branch,
        hostPort: payload.hostPort || config.DEFAULT_APP_PORT,
        triggerSource: `github-webhook:${eventType}`
      });

      res.status(202).json({ accepted: true, deployment });
    } catch (err) {
      res.status(err.statusCode || 400).json({ error: err.message });
    }
  });

  app.get('/api/containers', async (_req, res) => {
    const containers = await monitorService.inspectManagedContainers(store, dockerService);
    res.json({ containers });
  });

  app.get('/api/containers/:name/logs', async (req, res) => {
    const container = store.getContainer(req.params.name);
    if (!container) {
      res.status(404).json({ error: 'Container not found' });
      return;
    }
    const logs = await dockerService.getContainerLogs({
      containerName: container.containerName,
      mode: container.runtimeMode
    });
    res.json({ containerName: container.containerName, runtimeMode: container.runtimeMode, logs });
  });

  app.post('/api/containers/:name/stop', async (req, res) => {
    const container = store.getContainer(req.params.name);
    if (!container) {
      res.status(404).json({ error: 'Container not found' });
      return;
    }
    await dockerService.stopAndRemoveContainer({
      containerName: container.containerName,
      mode: container.runtimeMode
    });
    const updated = store.upsertContainer(container.containerName, {
      status: 'stopped',
      healthStatus: 'stopped'
    });
    res.json({ container: updated });
  });

  app.delete('/api/containers/:name', async (req, res) => {
    const container = store.getContainer(req.params.name);
    if (!container) {
      res.status(404).json({ error: 'Container not found' });
      return;
    }
    await dockerService.stopAndRemoveContainer({
      containerName: container.containerName,
      mode: container.runtimeMode
    });
    store.removeContainer(container.containerName);
    res.json({ removed: container.containerName });
  });

  return { app, store, pipeline };
}

function startServer(port = config.PORT) {
  const { app, store, pipeline } = createApp();
  const server = app.listen(port, '0.0.0.0', async () => {
    const runtime = await dockerService.detectRuntime();
    console.log(`[ACDP] Control Plane listening at http://localhost:${port}`);
    console.log(
      `[ACDP] Runtime Mode: ${runtime.mode.toUpperCase()}${
        runtime.version ? ` (Docker ${runtime.version})` : ` (${runtime.reason})`
      }`
    );
  });

  const shutdown = async () => {
    await dockerService.shutdownAllSimulations();
    server.closeAllConnections?.();
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  return { server, app, store, pipeline };
}

if (require.main === module) {
  startServer();
}

module.exports = { createApp, startServer };
