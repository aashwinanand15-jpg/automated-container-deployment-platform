const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Store } = require('../src/services/store');
const { PipelineService } = require('../src/services/pipelineService');
const { createApp } = require('../src/server');
const { findNextFreePort } = require('../src/services/portService');
const dockerService = require('../src/services/dockerService');

async function pollDeployment(baseUrl, id, timeoutMs = 25000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const res = await fetch(`${baseUrl}/api/deployments/${id}`);
    const { deployment } = await res.json();
    if (deployment.status === 'success' || deployment.status === 'failed') {
      return deployment;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for deployment ${id}`);
}

test('End-to-end pipeline clones local sample Git repo, tests, builds, deploys, and replaces container', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acdp-e2e-'));
  const store = new Store(path.join(tmpDir, 'state.json'));
  const pipeline = new PipelineService(store);
  const { app } = createApp({ store, pipeline });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const controlPort = server.address().port;
  const baseUrl = `http://127.0.0.1:${controlPort}`;
  const targetAppPort = await findNextFreePort(4510, 30);

  try {
    // 1. Trigger initial deployment
    const deployRes = await fetch(`${baseUrl}/api/deploy`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        appName: 'e2e-sample-app',
        repoUrl: 'local-sample',
        branch: 'main',
        hostPort: targetAppPort
      })
    });
    assert.equal(deployRes.status, 202);
    const { deployment: initial } = await deployRes.json();

    const finished1 = await pollDeployment(baseUrl, initial.id);
    assert.equal(finished1.status, 'success', `Expected success, got error: ${finished1.error}`);
    assert.equal(finished1.stages.git.status, 'success');
    assert.equal(finished1.stages.build.status, 'success');
    assert.equal(finished1.stages.docker.status, 'success');
    assert.equal(finished1.stages.deploy.status, 'success');
    assert.ok(finished1.commit?.shortSha);
    assert.ok(finished1.imageTag);

    // 2. Verify deployed container responds on /health
    const healthRes = await fetch(`http://127.0.0.1:${finished1.hostPort}/health`);
    assert.equal(healthRes.status, 200);
    const healthBody = await healthRes.json();
    assert.equal(healthBody.status, 'healthy');

    // 3. Verify /api/containers lists healthy running service
    const containersRes = await fetch(`${baseUrl}/api/containers`);
    const { containers } = await containersRes.json();
    assert.equal(containers.length, 1);
    assert.equal(containers[0].status, 'running');
    assert.equal(containers[0].healthStatus, 'healthy');

    // 4. Simulate a Git push & automatic replacement deployment
    const pushRes = await fetch(`${baseUrl}/api/git/simulate-push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        appName: 'e2e-sample-app',
        hostPort: targetAppPort,
        message: 'test: automated e2e bump',
        autoDeploy: true
      })
    });
    assert.equal(pushRes.status, 202);
    const pushData = await pushRes.json();
    assert.equal(pushData.pushed, true);

    const finished2 = await pollDeployment(baseUrl, pushData.deployment.id);
    assert.equal(finished2.status, 'success', `Expected redeploy success, got: ${finished2.error}`);
    assert.notEqual(finished2.commit.shortSha, finished1.commit.shortSha);

    // 5. Stop & delete container cleanly
    const stopRes = await fetch(`${baseUrl}/api/containers/e2e-sample-app-svc/stop`, { method: 'POST' });
    assert.equal(stopRes.status, 200);
    const delRes = await fetch(`${baseUrl}/api/containers/e2e-sample-app-svc`, { method: 'DELETE' });
    assert.equal(delRes.status, 200);
  } finally {
    await dockerService.shutdownAllSimulations();
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    fs.rmSync(path.join(__dirname, '..', 'data', 'repos', 'e2e-sample-app'), {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 100
    });
  }
});
