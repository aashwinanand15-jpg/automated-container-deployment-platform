const crypto = require('node:crypto');
const EventEmitter = require('node:events');
const path = require('node:path');
const config = require('../config');
const gitService = require('./gitService');
const buildService = require('./buildService');
const dockerService = require('./dockerService');
const portService = require('./portService');
const monitorService = require('./monitorService');

const STAGE_ORDER = ['git', 'build', 'docker', 'deploy'];

function sanitizeName(value, fallback = 'acdp-app') {
  const cleaned = String(value || fallback)
    .toLowerCase()
    .replace(/[^a-z0-9-_]/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || fallback;
}

class PipelineService extends EventEmitter {
  /**
   * @param {import('./store').Store} store
   */
  constructor(store) {
    super();
    this.store = store;
    this.activeApps = new Set();
  }

  /**
   * Triggers the 4-stage deployment pipeline asynchronously and returns the initial deployment record.
   * @param {object} [params]
   */
  async triggerDeployment(params = {}) {
    const appName = sanitizeName(params.appName || 'acdp-sample-app');
    if (this.activeApps.has(appName)) {
      const err = new Error(`A deployment for "${appName}" is already in progress.`);
      err.statusCode = 409;
      throw err;
    }

    const useLocalSample = !params.repoUrl || params.repoUrl === 'local-sample';
    const repoUrl = useLocalSample ? await gitService.ensureLocalSampleRepo() : params.repoUrl.trim();
    const branch = (params.branch || 'main').trim();
    const requestedPort = Number(params.hostPort) || config.DEFAULT_APP_PORT;
    const containerPort = Number(params.containerPort) || 3000;
    const triggerSource = params.triggerSource || 'manual';

    const runtime = await dockerService.detectRuntime();
    const deploymentId = `dep-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const containerName = `${appName}-svc`;

    const deployment = {
      id: deploymentId,
      appName,
      repoUrl: useLocalSample ? 'local-sample (data/sample-repo.git)' : repoUrl,
      branch,
      triggerSource,
      containerName,
      requestedPort,
      hostPort: requestedPort,
      containerPort,
      runtimeMode: runtime.mode,
      dockerVersion: runtime.version,
      runtimeReason: runtime.reason || null,
      status: 'running',
      commit: null,
      imageTag: null,
      stages: {
        git: { status: 'pending', startedAt: null, finishedAt: null },
        build: { status: 'pending', startedAt: null, finishedAt: null },
        docker: { status: 'pending', startedAt: null, finishedAt: null },
        deploy: { status: 'pending', startedAt: null, finishedAt: null }
      },
      logs: [],
      startedAt: new Date().toISOString(),
      finishedAt: null,
      durationMs: null,
      error: null
    };

    this.store.createDeployment(deployment);
    this.activeApps.add(appName);
    this.emit('deployment:started', deployment);

    // Run pipeline in background so API returns 202 immediately and SSE streams live updates
    this._executePipeline(deployment, repoUrl, runtime).finally(() => {
      this.activeApps.delete(appName);
    });

    return deployment;
  }

  _log(deploymentId, stage, message, level = 'info') {
    const entry = {
      ts: new Date().toISOString(),
      stage,
      level,
      message
    };
    this.store.appendDeploymentLog(deploymentId, entry);
    this.emit('log', { deploymentId, ...entry });
  }

  _setStage(deployment, stageName, status) {
    const now = new Date().toISOString();
    const stageObj = deployment.stages[stageName];
    stageObj.status = status;
    if (status === 'running') stageObj.startedAt = now;
    if (status === 'success' || status === 'failed') stageObj.finishedAt = now;
    this.store.updateDeployment(deployment.id, { stages: deployment.stages });
    this.emit('stage:updated', {
      deploymentId: deployment.id,
      stage: stageName,
      state: stageObj
    });
  }

  async _executePipeline(deployment, actualRepoUrl, runtime) {
    const startMs = Date.now();
    const workspaceDir = path.join(config.REPOS_DIR, deployment.appName);
    let currentStage = 'git';

    try {
      // Stage 1: Git Integration
      currentStage = 'git';
      this._setStage(deployment, 'git', 'running');
      const gitResult = await gitService.cloneOrPull({
        repoUrl: actualRepoUrl,
        branch: deployment.branch,
        workspaceDir,
        onLog: (msg, level) => this._log(deployment.id, 'git', msg, level)
      });
      deployment.commit = gitResult.commit;
      this.store.updateDeployment(deployment.id, { commit: gitResult.commit });
      this._setStage(deployment, 'git', 'success');

      // Stage 2: Build & Test Automation
      currentStage = 'build';
      this._setStage(deployment, 'build', 'running');
      const buildResult = await buildService.buildAndTest({
        workspaceDir,
        onLog: (msg, level) => this._log(deployment.id, 'build', msg, level)
      });
      this._setStage(deployment, 'build', 'success');

      // Stage 3: Containerization (Docker)
      currentStage = 'docker';
      this._setStage(deployment, 'docker', 'running');
      dockerService.ensureDockerfile(
        workspaceDir,
        buildResult.projectType,
        buildResult.entryFile,
        (msg, level) => this._log(deployment.id, 'docker', msg, level)
      );
      const tag = `v${buildResult.version}-${gitResult.commit.shortSha}`;
      const imageResult = await dockerService.buildImage({
        workspaceDir,
        imageName: deployment.appName,
        tag,
        mode: runtime.mode,
        onLog: (msg, level) => this._log(deployment.id, 'docker', msg, level)
      });
      deployment.imageTag = imageResult.imageRef;
      this.store.updateDeployment(deployment.id, { imageTag: imageResult.imageRef });
      this._setStage(deployment, 'docker', 'success');

      // Stage 4: Automated Deployment & Health Verification
      currentStage = 'deploy';
      this._setStage(deployment, 'deploy', 'running');

      const portInfo = await portService.resolvePortAndReplaceOld({
        requestedPort: deployment.requestedPort,
        containerName: deployment.containerName,
        store: this.store,
        dockerService,
        onLog: (msg, level) => this._log(deployment.id, 'deploy', msg, level)
      });

      deployment.hostPort = portInfo.port;
      this.store.updateDeployment(deployment.id, { hostPort: portInfo.port });

      const containerPort = buildResult.projectType === 'static' ? 80 : deployment.containerPort;
      const runResult = await dockerService.runContainer({
        containerName: deployment.containerName,
        imageRef: imageResult.imageRef,
        hostPort: portInfo.port,
        containerPort,
        envVars: {
          APP_VERSION: buildResult.version,
          GIT_COMMIT: gitResult.commit.shortSha,
          DEPLOY_MODE: runtime.mode === 'docker' ? 'docker-container' : 'simulation-container'
        },
        workspaceDir,
        projectType: buildResult.projectType,
        entryFile: buildResult.entryFile,
        mode: runtime.mode,
        onLog: (msg, level) => this._log(deployment.id, 'deploy', msg, level)
      });

      this._log(deployment.id, 'deploy', `Probing service health at http://127.0.0.1:${portInfo.port}/health...`, 'info');
      let health = { healthy: false, statusCode: null, latencyMs: 0 };
      for (let attempt = 1; attempt <= 5; attempt += 1) {
        // eslint-disable-next-line no-await-in-loop
        health = await monitorService.probeHealth(portInfo.port);
        if (health.healthy) break;
        // eslint-disable-next-line no-await-in-loop
        await new Promise((r) => setTimeout(r, 350));
      }

      if (health.healthy) {
        this._log(
          deployment.id,
          'deploy',
          `Health check PASSED (HTTP ${health.statusCode}, ${health.latencyMs}ms). Service live at http://localhost:${portInfo.port}`,
          'info'
        );
      } else {
        this._log(
          deployment.id,
          'deploy',
          `Container started, but /health probe did not return 200 yet (status: ${health.statusCode ?? 'unreachable'}).`,
          'warn'
        );
      }

      const containerRecord = this.store.upsertContainer(deployment.containerName, {
        deploymentId: deployment.id,
        appName: deployment.appName,
        imageTag: imageResult.imageRef,
        imageDigest: imageResult.digest,
        containerId: runResult.containerId,
        pid: runResult.pid,
        hostPort: portInfo.port,
        containerPort,
        runtimeMode: runtime.mode,
        status: 'running',
        healthStatus: health.healthy ? 'healthy' : 'starting',
        healthLatencyMs: health.latencyMs,
        lastHealthCheck: new Date().toISOString(),
        commit: gitResult.commit,
        createdAt: new Date().toISOString()
      });

      this._setStage(deployment, 'deploy', 'success');

      const finishedAt = new Date().toISOString();
      const updated = this.store.updateDeployment(deployment.id, {
        status: 'success',
        finishedAt,
        durationMs: Date.now() - startMs
      });

      this.emit('container:updated', containerRecord);
      this.emit('deployment:finished', updated);
    } catch (err) {
      this._log(deployment.id, currentStage, `ERROR: ${err.message}`, 'error');
      this._setStage(deployment, currentStage, 'failed');
      for (const stage of STAGE_ORDER) {
        if (deployment.stages[stage].status === 'pending') {
          deployment.stages[stage].status = 'skipped';
        }
      }
      const updated = this.store.updateDeployment(deployment.id, {
        status: 'failed',
        stages: deployment.stages,
        finishedAt: new Date().toISOString(),
        durationMs: Date.now() - startMs,
        error: err.message
      });
      this.emit('deployment:finished', updated);
    }
  }
}

module.exports = { PipelineService, sanitizeName };
