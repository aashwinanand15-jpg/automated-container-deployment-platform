/**
 * Probes an HTTP endpoint on localhost to determine live service health and latency.
 * Falls back from /health to / if /health returns 404.
 * @param {number} port
 * @returns {Promise<{ healthy: boolean, statusCode: number | null, latencyMs: number, details?: object }>}
 */
async function probeHealth(port) {
  const start = Date.now();
  const tryUrl = async (urlPath) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2000);
    try {
      const res = await fetch(`http://127.0.0.1:${port}${urlPath}`, { signal: controller.signal });
      const latencyMs = Date.now() - start;
      let details = null;
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        try {
          details = await res.json();
        } catch {
          details = null;
        }
      }
      return { ok: res.ok, statusCode: res.status, latencyMs, details };
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    let result = await tryUrl('/health');
    if (result.statusCode === 404) {
      result = await tryUrl('/');
    }
    return {
      healthy: result.ok,
      statusCode: result.statusCode,
      latencyMs: result.latencyMs,
      details: result.details
    };
  } catch {
    return {
      healthy: false,
      statusCode: null,
      latencyMs: Date.now() - start
    };
  }
}

/**
 * Refreshes live status and health check results for all tracked containers.
 * @param {import('./store').Store} store
 * @param {object} dockerService
 */
async function inspectManagedContainers(store, dockerService) {
  const containers = store.getContainers();
  const refreshed = [];

  for (const container of containers) {
    let alive = false;
    if (container.status === 'running') {
      if (container.runtimeMode === 'docker') {
        // eslint-disable-next-line no-await-in-loop
        alive = await dockerService.isDockerContainerRunning(container.containerName);
      } else {
        alive = dockerService.isSimulationRunning(container.containerName);
      }
    }

    let health = { healthy: false, statusCode: null, latencyMs: 0 };
    if (alive && container.hostPort) {
      // eslint-disable-next-line no-await-in-loop
      health = await probeHealth(container.hostPort);
    }

    const updated = store.upsertContainer(container.containerName, {
      status: alive ? 'running' : 'stopped',
      healthStatus: alive ? (health.healthy ? 'healthy' : 'degraded') : 'stopped',
      healthLatencyMs: health.latencyMs,
      lastHealthCheck: new Date().toISOString(),
      healthDetails: health.details || null
    });
    refreshed.push(updated);
  }

  return refreshed;
}

module.exports = {
  probeHealth,
  inspectManagedContainers
};
