const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const config = require('../config');
const { runCommand } = require('../utils/execHelper');

const GIT_AUTHOR_ARGS = ['-c', 'user.name=ACDP Bot', '-c', 'user.email=acdp@local.dev'];

/**
 * Validates that a Git repository URL or local path is safe to pass to git CLI.
 * @param {string} repoUrl
 */
function validateRepoUrl(repoUrl) {
  if (!repoUrl || typeof repoUrl !== 'string') {
    throw new Error('Repository URL is required.');
  }
  const trimmed = repoUrl.trim();
  if (trimmed.startsWith('-')) {
    throw new Error('Invalid repository URL: must not start with "-".');
  }
  return trimmed;
}

/**
 * Copies directory contents recursively, skipping node_modules and .git.
 * @param {string} src
 * @param {string} dest
 */
function copyAppFiles(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyAppFiles(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

/**
 * Initializes a local bare Git repository seeded from sample-app/ so
 * cloning, pulling, and simulated commits work cleanly offline and online.
 * @param {(msg: string, level?: string) => void} [onLog]
 */
async function ensureLocalSampleRepo(onLog = () => {}) {
  const bareDir = config.LOCAL_BARE_REPO_DIR;
  if (fs.existsSync(path.join(bareDir, 'HEAD'))) {
    return bareDir;
  }

  onLog(`Initializing local bare Git repository at ${bareDir}...`, 'info');
  fs.mkdirSync(bareDir, { recursive: true });
  const initBare = await runCommand('git', ['init', '--bare', '--initial-branch=main', bareDir]);
  if (initBare.code !== 0) {
    throw new Error(`Failed to initialize bare repository: ${initBare.stderr}`);
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acdp-seed-'));
  try {
    copyAppFiles(config.SAMPLE_APP_DIR, tmpDir);
    await runCommand('git', ['init', '--initial-branch=main'], { cwd: tmpDir });
    await runCommand('git', ['add', '.'], { cwd: tmpDir });
    const commitRes = await runCommand(
      'git',
      [...GIT_AUTHOR_ARGS, 'commit', '-m', 'Initial commit: ACDP sample web service v1.0.0'],
      { cwd: tmpDir }
    );
    if (commitRes.code !== 0) {
      throw new Error(`Failed to seed initial commit: ${commitRes.stderr}`);
    }
    const pushRes = await runCommand('git', ['push', bareDir, 'main'], { cwd: tmpDir });
    if (pushRes.code !== 0) {
      throw new Error(`Failed to push seed commit: ${pushRes.stderr}`);
    }
    onLog('Seeded local bare Git repository with sample-app (branch: main).', 'info');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  return bareDir;
}

/**
 * Creates a new commit on the local bare sample repository (bumps patch version)
 * to simulate a developer `git push` webhook trigger during evaluation demos.
 * @param {string} [commitMessage]
 * @param {(msg: string, level?: string) => void} [onLog]
 */
async function createSimulatedCommit(commitMessage, onLog = () => {}) {
  const bareDir = await ensureLocalSampleRepo(onLog);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acdp-commit-'));
  try {
    const cloneRes = await runCommand('git', ['clone', '--branch', 'main', bareDir, tmpDir]);
    if (cloneRes.code !== 0) {
      throw new Error(`Failed to clone local sample repo: ${cloneRes.stderr}`);
    }

    const pkgPath = path.join(tmpDir, 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    const parts = String(pkg.version || '1.0.0').split('.').map(Number);
    const nextVersion = `${parts[0] || 1}.${parts[1] || 0}.${(parts[2] || 0) + 1}`;
    pkg.version = nextVersion;
    fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8');

    const msg = commitMessage?.trim() || `chore: release sample-app v${nextVersion}`;
    await runCommand('git', ['add', 'package.json'], { cwd: tmpDir });
    const commitRes = await runCommand('git', [...GIT_AUTHOR_ARGS, 'commit', '-m', msg], { cwd: tmpDir });
    if (commitRes.code !== 0) {
      throw new Error(`Simulated commit failed: ${commitRes.stderr}`);
    }
    const pushRes = await runCommand('git', ['push', 'origin', 'main'], { cwd: tmpDir });
    if (pushRes.code !== 0) {
      throw new Error(`Simulated push failed: ${pushRes.stderr}`);
    }

    const logRes = await runCommand('git', ['log', '-1', '--format=%H|%h|%an|%s|%cI'], { cwd: tmpDir });
    const [fullSha, shortSha, author, subject, date] = logRes.stdout.trim().split('|');
    return { version: nextVersion, commit: { fullSha, shortSha, author, message: subject, date } };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

/**
 * Clones or pulls a Git repository into workspaceDir and extracts latest commit metadata.
 * @param {object} params
 * @param {string} params.repoUrl
 * @param {string} [params.branch]
 * @param {string} params.workspaceDir
 * @param {(msg: string, level?: string) => void} params.onLog
 */
async function cloneOrPull({ repoUrl, branch = 'main', workspaceDir, onLog }) {
  const safeUrl = validateRepoUrl(repoUrl);
  const gitFolder = path.join(workspaceDir, '.git');
  let shouldClone = !fs.existsSync(gitFolder);

  if (!shouldClone) {
    const remoteRes = await runCommand('git', ['remote', 'get-url', 'origin'], { cwd: workspaceDir });
    if (remoteRes.code !== 0 || remoteRes.stdout.trim() !== safeUrl) {
      shouldClone = true;
    }
  }

  if (shouldClone) {
    fs.rmSync(workspaceDir, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(workspaceDir), { recursive: true });
    onLog(`Cloning ${safeUrl} (branch: ${branch})...`, 'info');
    const cloneRes = await runCommand(
      'git',
      ['clone', '--branch', branch, '--depth', '1', safeUrl, workspaceDir],
      { onLog: (line) => onLog(line, 'info') }
    );
    if (cloneRes.code !== 0) {
      throw new Error(`Git clone failed: ${cloneRes.stderr || cloneRes.stdout}`);
    }
  } else {
    onLog(`Pulling latest changes from ${safeUrl} (branch: ${branch})...`, 'info');
    const fetchRes = await runCommand('git', ['fetch', '--depth', '1', 'origin', branch], {
      cwd: workspaceDir,
      onLog: (line) => onLog(line, 'info')
    });
    if (fetchRes.code !== 0) {
      throw new Error(`Git fetch failed: ${fetchRes.stderr || fetchRes.stdout}`);
    }
    const resetRes = await runCommand('git', ['reset', '--hard', `origin/${branch}`], {
      cwd: workspaceDir,
      onLog: (line) => onLog(line, 'info')
    });
    if (resetRes.code !== 0) {
      throw new Error(`Git reset failed: ${resetRes.stderr || resetRes.stdout}`);
    }
  }

  const metaRes = await runCommand('git', ['log', '-1', '--format=%H|%h|%an|%s|%cI'], { cwd: workspaceDir });
  if (metaRes.code !== 0) {
    throw new Error(`Failed to read Git commit metadata: ${metaRes.stderr}`);
  }
  const [fullSha, shortSha, author, message, date] = metaRes.stdout.trim().split('|');
  onLog(`Checked out commit ${shortSha} ("${message}") by ${author}`, 'info');

  return {
    repoUrl: safeUrl,
    branch,
    commit: { fullSha, shortSha, author, message, date }
  };
}

module.exports = {
  validateRepoUrl,
  ensureLocalSampleRepo,
  createSimulatedCommit,
  cloneOrPull
};
