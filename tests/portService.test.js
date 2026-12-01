const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { Store } = require('../src/services/store');
const { isPortFree, findNextFreePort, resolvePortAndReplaceOld } = require('../src/services/portService');

test('isPortFree and findNextFreePort detect occupied ports accurately', async () => {
  const blocker = net.createServer();
  await new Promise((resolve) => blocker.listen(0, '0.0.0.0', resolve));
  const occupiedPort = blocker.address().port;

  try {
    assert.equal(await isPortFree(occupiedPort), false);
    const nextPort = await findNextFreePort(occupiedPort, 20);
    assert.notEqual(nextPort, occupiedPort);
    assert.ok(nextPort > occupiedPort);
  } finally {
    await new Promise((resolve) => blocker.close(resolve));
  }
});

test('resolvePortAndReplaceOld stops existing managed container and handles external conflict', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acdp-port-'));
  const store = new Store(path.join(tmpDir, 'state.json'));
  const stoppedCalls = [];
  const fakeDocker = {
    async stopAndRemoveContainer({ containerName }) {
      stoppedCalls.push(containerName);
    }
  };

  const blocker = net.createServer();
  await new Promise((resolve) => blocker.listen(0, '0.0.0.0', resolve));
  const occupiedPort = blocker.address().port;

  try {
    store.upsertContainer('demo-svc', { hostPort: occupiedPort, status: 'running', runtimeMode: 'simulation' });

    const logs = [];
    const result = await resolvePortAndReplaceOld({
      requestedPort: occupiedPort,
      containerName: 'demo-svc',
      store,
      dockerService: fakeDocker,
      onLog: (msg) => logs.push(msg)
    });

    assert.deepEqual(stoppedCalls, ['demo-svc']);
    assert.equal(result.reassignedFrom, occupiedPort);
    assert.notEqual(result.port, occupiedPort);
    assert.equal(store.getContainer('demo-svc'), null);
  } finally {
    await new Promise((resolve) => blocker.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
