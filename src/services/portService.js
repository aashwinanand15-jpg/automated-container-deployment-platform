const net = require('node:net');

/**
 * Checks whether a TCP port is currently free on 0.0.0.0.
 * @param {number} port
 * @returns {Promise<boolean>}
 */
function isPortFree(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.once('error', () => resolve(false));
    server.once('listening', () => {
      server.close(() => resolve(true));
    });
    server.listen(port, '0.0.0.0');
  });
}

/**
 * Scans forward from startPort to find the next available TCP port.
 * @param {number} startPort
 * @param {number} [maxAttempts]
 * @param {Set<number>} [excludedPorts]
 * @returns {Promise<number>}
 */
async function findNextFreePort(startPort, maxAttempts = 30, excludedPorts = new Set()) {
  for (let offset = 0; offset < maxAttempts; offset += 1) {
    const candidate = startPort + offset;
    if (candidate > 65535) break;
    if (excludedPorts.has(candidate)) continue;
    // eslint-disable-next-line no-await-in-loop
    if (await isPortFree(candidate)) {
      return candidate;
    }
  }
  throw new Error(`No free port available in range ${startPort}-${startPort + maxAttempts - 1}`);
}

/**
 * Resolves port conflicts and replaces any previous container versions matching
 * the same containerName or occupying the requested hostPort.
 * @param {object} params
 * @param {number} params.requestedPort
 * @param {string} params.containerName
 * @param {import('./store').Store} params.store
 * @param {object} params.dockerService
 * @param {(msg: string, level?: string) => void} params.onLog
 */
async function resolvePortAndReplaceOld({ requestedPort, containerName, store, dockerService, onLog }) {
  const existingContainers = store.getContainers();
  const stoppedOld = [];

  for (const existing of existingContainers) {
    const sameName = existing.containerName === containerName;
    const samePort = existing.hostPort === requestedPort && existing.status === 'running';
    if (sameName || samePort) {
      onLog(
        `Stopping and removing previous container "${existing.containerName}" (port ${existing.hostPort})...`,
        'info'
      );
      // eslint-disable-next-line no-await-in-loop
      await dockerService.stopAndRemoveContainer({
        containerName: existing.containerName,
        mode: existing.runtimeMode,
        onLog
      });
      store.removeContainer(existing.containerName);
      stoppedOld.push(existing.containerName);
    }
  }

  let finalPort = requestedPort;
  let reassignedFrom = null;

  const free = await isPortFree(requestedPort);
  if (!free) {
    const reserved = new Set([Number(process.env.PORT) || 3000]);
    finalPort = await findNextFreePort(requestedPort + 1, 30, reserved);
    reassignedFrom = requestedPort;
    onLog(
      `Port ${requestedPort} is occupied by an external process; automatically reassigned to free port ${finalPort}.`,
      'warn'
    );
  } else {
    onLog(`Verified host port ${finalPort} is available.`, 'info');
  }

  return {
    port: finalPort,
    reassignedFrom,
    stoppedOld
  };
}

module.exports = {
  isPortFree,
  findNextFreePort,
  resolvePortAndReplaceOld
};
