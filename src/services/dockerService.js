const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const config = require('../config');
const { runCommand } = require('../utils/execHelper');

const simulationProcesses = new Map();
const simulationLogs = new Map();

function generateDockerfileContent(projectType, entryFile = 'server.js') {
  if (projectType === 'static') {
    return [
      'FROM nginx:alpine',
      'COPY . /usr/share/nginx/html',
      'EXPOSE 80',
      'CMD ["nginx", "-g", "daemon off;"]'
    ].join('\n') + '\n';
  }

  return [
    'FROM node:20-alpine',
    'WORKDIR /app',
    'COPY package*.json ./',
    'RUN npm install --omit=dev',
    'COPY . .',
    'ENV PORT=3000',
    'EXPOSE 3000',
    `CMD ["node", "${entryFile}"]`
  ].join('\n') + '\n';
}

/**
 * Detects whether the local Docker daemon is reachable or falls back to Simulation Mode.
 * @returns {Promise<{ available: boolean, mode: 'docker' | 'simulation', version: string | null, reason?: string }>}
 */
async function detectRuntime() {
  if (config.FORCE_SIMULATION) {
    return {
      available: false,
      mode: 'simulation',
      version: null,
      reason: 'ACDP_SIMULATE=true configured'
    };
  }

  try {
    const res = await runCommand('docker', ['info', '--format', '{{.ServerVersion}}'], {
      timeoutMs: 3000
    });
    if (res.code === 0 && res.stdout.trim()) {
      return {
        available: true,
        mode: 'docker',
        version: res.stdout.trim()
      };
    }
    return {
      available: false,
      mode: 'simulation',
      version: null,
      reason: res.stderr.trim() || 'Docker daemon is not running'
    };
  } catch (err) {
    return {
      available: false,
      mode: 'simulation',
      version: null,
      reason: err.code === 'ENOENT' ? 'Docker CLI not installed in PATH' : err.message
    };
  }
}

/**
 * Ensures a Dockerfile exists in workspaceDir; auto-generates one if missing.
 */
function ensureDockerfile(workspaceDir, projectType, entryFile, onLog) {
  const dockerfilePath = path.join(workspaceDir, 'Dockerfile');
  if (fs.existsSync(dockerfilePath)) {
    onLog('Using existing Dockerfile from repository.', 'info');
    return { path: dockerfilePath, generated: false };
  }

  const content = generateDockerfileContent(projectType, entryFile);
  fs.writeFileSync(dockerfilePath, content, 'utf8');
  onLog(`No Dockerfile found; auto-generated Dockerfile for "${projectType}" runtime.`, 'info');
  return { path: dockerfilePath, generated: true };
}

/**
 * Builds a Docker image (or executes a realistic layer-by-layer build in Simulation Mode).
 */
async function buildImage({ workspaceDir, imageName, tag, mode, onLog }) {
  const taggedRef = `${imageName}:${tag}`;
  const latestRef = `${imageName}:latest`;

  if (mode === 'docker') {
    onLog(`Building Docker image ${taggedRef} (and ${latestRef})...`, 'info');
    const res = await runCommand('docker', ['build', '-t', taggedRef, '-t', latestRef, '.'], {
      cwd: workspaceDir,
      onLog: (line) => onLog(line, 'info')
    });
    if (res.code !== 0) {
      throw new Error(`Docker build failed (exit ${res.code}).`);
    }
    const inspect = await runCommand('docker', ['image', 'inspect', taggedRef, '--format', '{{.Id}}']);
    return {
      imageRef: taggedRef,
      digest: inspect.stdout.trim() || `local:${tag}`,
      simulated: false
    };
  }

  // Simulation Mode: parse Dockerfile instructions and emit authentic build steps
  onLog(`[Simulation Mode] Building virtual container image ${taggedRef}...`, 'warn');
  const dfLines = fs
    .readFileSync(path.join(workspaceDir, 'Dockerfile'), 'utf8')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));

  for (let i = 0; i < dfLines.length; i += 1) {
    onLog(`[Simulation] Step ${i + 1}/${dfLines.length} : ${dfLines[i]}`, 'info');
    // eslint-disable-next-line no-await-in-loop
    await new Promise((r) => setTimeout(r, 80));
  }

  const digest = `sha256:${crypto.createHash('sha256').update(`${taggedRef}-${Date.now()}`).digest('hex').slice(0, 16)}`;
  onLog(`[Simulation] Successfully built ${taggedRef} (${digest})`, 'info');
  return {
    imageRef: taggedRef,
    digest,
    simulated: true
  };
}

function appendSimLog(containerName, line) {
  const existing = simulationLogs.get(containerName) || [];
  existing.push(`[${new Date().toISOString()}] ${line}`);
  if (existing.length > 200) existing.shift();
  simulationLogs.set(containerName, existing);
}

/**
 * Starts a containerized service on hostPort:containerPort.
 */
async function runContainer({
  containerName,
  imageRef,
  hostPort,
  containerPort = 3000,
  envVars = {},
  workspaceDir,
  projectType = 'node',
  entryFile = 'server.js',
  mode,
  onLog
}) {
  if (mode === 'docker') {
    const envArgs = [];
    for (const [k, v] of Object.entries(envVars)) {
      envArgs.push('-e', `${k}=${v}`);
    }
    const args = [
      'run',
      '-d',
      '--name',
      containerName,
      '-p',
      `${hostPort}:${containerPort}`,
      '--restart',
      'unless-stopped',
      ...envArgs,
      imageRef
    ];
    onLog(`Starting container "${containerName}" on port ${hostPort}->${containerPort}...`, 'info');
    const res = await runCommand('docker', args, {
      onLog: (line) => onLog(line, 'info')
    });
    if (res.code !== 0) {
      throw new Error(`docker run failed: ${res.stderr || res.stdout}`);
    }
    const containerId = res.stdout.trim().slice(0, 12);
    onLog(`Container "${containerName}" started (ID: ${containerId}).`, 'info');
    return { containerId, pid: null, simulated: false };
  }

  // Simulation Mode: launch actual service process on hostPort so HTTP & /health are genuinely live
  simulationLogs.set(containerName, []);
  const simId = `sim-${crypto.randomBytes(5).toString('hex')}`;
  const childEnv = {
    ...process.env,
    ...envVars,
    PORT: String(hostPort),
    DEPLOY_MODE: 'simulation-container'
  };

  let spawnArgs;
  if (projectType === 'static') {
    const staticServerCode = [
      "const http=require('node:http'),fs=require('node:fs'),path=require('node:path');",
      'const root=process.cwd(),port=Number(process.env.PORT)||4000;',
      "http.createServer((req,res)=>{if(req.url==='/health'){res.writeHead(200,{'Content-Type':'application/json'});return res.end(JSON.stringify({status:'healthy',mode:'static-simulation'}));}",
      "const p=path.join(root,req.url==='/'?'index.html':req.url);fs.readFile(p,(e,d)=>{if(e){res.writeHead(404);return res.end('Not found');}res.writeHead(200,{'Content-Type':'text/html'});res.end(d);});}).listen(port,'0.0.0.0',()=>console.log('Static simulation server listening on',port));"
    ].join('');
    spawnArgs = ['-e', staticServerCode];
  } else {
    spawnArgs = [entryFile];
  }

  onLog(`[Simulation Mode] Starting managed runtime "${containerName}" on port ${hostPort}...`, 'warn');
  const child = spawn('node', spawnArgs, {
    cwd: workspaceDir,
    env: childEnv,
    windowsHide: true
  });

  child.stdout.on('data', (chunk) => {
    for (const line of chunk.toString('utf8').split(/\r?\n/).filter(Boolean)) {
      appendSimLog(containerName, line);
    }
  });
  child.stderr.on('data', (chunk) => {
    for (const line of chunk.toString('utf8').split(/\r?\n/).filter(Boolean)) {
      appendSimLog(containerName, `[stderr] ${line}`);
    }
  });
  child.on('exit', (code) => {
    appendSimLog(containerName, `Process exited with code ${code}`);
    simulationProcesses.delete(containerName);
  });

  simulationProcesses.set(containerName, child);
  await new Promise((r) => setTimeout(r, 350));

  if (child.exitCode !== null) {
    throw new Error(`Simulated service exited immediately with code ${child.exitCode}`);
  }

  onLog(`[Simulation] Container "${containerName}" running (ID: ${simId}, PID: ${child.pid}) on http://localhost:${hostPort}`, 'info');
  return { containerId: simId, pid: child.pid, simulated: true };
}

/**
 * Stops and removes a running container (Docker or Simulation), waiting for process exit.
 */
async function stopAndRemoveContainer({ containerName, mode, onLog = () => {} }) {
  if (mode === 'docker') {
    const res = await runCommand('docker', ['rm', '-f', containerName], { timeoutMs: 10000 });
    if (res.code === 0) {
      onLog(`Removed Docker container "${containerName}".`, 'info');
    }
    return;
  }

  const child = simulationProcesses.get(containerName);
  if (child) {
    simulationProcesses.delete(containerName);
    await new Promise((resolve) => {
      if (child.exitCode !== null || child.killed) {
        resolve();
        return;
      }
      const forceTimer = setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          // ignore
        }
        resolve();
      }, 1500);
      child.once('close', () => {
        clearTimeout(forceTimer);
        resolve();
      });
      try {
        child.kill('SIGTERM');
      } catch {
        clearTimeout(forceTimer);
        resolve();
      }
    });
    child.stdout?.destroy();
    child.stderr?.destroy();
    onLog(`[Simulation] Stopped process for "${containerName}" (PID: ${child.pid}).`, 'info');
  }
}

function isSimulationRunning(containerName) {
  const child = simulationProcesses.get(containerName);
  return Boolean(child && child.exitCode === null && !child.killed);
}

/**
 * Fetches recent runtime logs for a managed container.
 */
async function getContainerLogs({ containerName, mode, tail = 80 }) {
  if (mode === 'docker') {
    const res = await runCommand('docker', ['logs', '--tail', String(tail), containerName], {
      timeoutMs: 5000
    });
    if (res.code !== 0) {
      return [`Unable to fetch Docker logs: ${res.stderr.trim() || 'container not found'}`];
    }
    return `${res.stdout}\n${res.stderr}`
      .split(/\r?\n/)
      .filter(Boolean)
      .slice(-tail);
  }

  return (simulationLogs.get(containerName) || ['No runtime logs recorded yet.']).slice(-tail);
}

/**
 * Checks whether a Docker container is currently running.
 */
async function isDockerContainerRunning(containerName) {
  const res = await runCommand('docker', ['inspect', '-f', '{{.State.Running}}', containerName], {
    timeoutMs: 3000
  });
  return res.code === 0 && res.stdout.trim() === 'true';
}

async function shutdownAllSimulations() {
  const names = [...simulationProcesses.keys()];
  await Promise.all(
    names.map((name) => stopAndRemoveContainer({ containerName: name, mode: 'simulation' }))
  );
}

module.exports = {
  generateDockerfileContent,
  detectRuntime,
  ensureDockerfile,
  buildImage,
  runContainer,
  stopAndRemoveContainer,
  isSimulationRunning,
  getContainerLogs,
  isDockerContainerRunning,
  shutdownAllSimulations
};
