const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Store } = require('../src/services/store');

test('Store persists deployments, logs, and containers to disk', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acdp-store-'));
  const statePath = path.join(tmpDir, 'state.json');

  try {
    const store = new Store(statePath);
    store.createDeployment({ id: 'dep-1', status: 'running', logs: [] });
    store.appendDeploymentLog('dep-1', { ts: '2026-01-01T00:00:00Z', stage: 'git', level: 'info', message: 'cloned' });
    store.updateDeployment('dep-1', { status: 'success' });
    store.upsertContainer('app-svc', { hostPort: 4000, status: 'running' });

    const reloaded = new Store(statePath);
    const dep = reloaded.getDeployment('dep-1');
    assert.equal(dep.status, 'success');
    assert.equal(dep.logs.length, 1);
    assert.equal(reloaded.getContainer('app-svc').hostPort, 4000);

    reloaded.removeContainer('app-svc');
    assert.equal(reloaded.getContainer('app-svc'), null);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
