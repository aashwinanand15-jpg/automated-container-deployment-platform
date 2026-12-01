const fs = require('node:fs');
const path = require('node:path');
const config = require('../config');
const { runCommand } = require('../utils/execHelper');

/**
 * Installs dependencies and runs automated unit/smoke tests for the checked-out repository.
 * Supports Node.js (package.json) and static HTML (index.html) applications.
 * @param {object} params
 * @param {string} params.workspaceDir
 * @param {(msg: string, level?: string) => void} params.onLog
 */
async function buildAndTest({ workspaceDir, onLog }) {
  const pkgPath = path.join(workspaceDir, 'package.json');
  const indexPath = path.join(workspaceDir, 'index.html');

  if (fs.existsSync(pkgPath)) {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    const depCount =
      Object.keys(pkg.dependencies || {}).length + Object.keys(pkg.devDependencies || {}).length;

    onLog(`Detected Node.js project "${pkg.name || 'app'}" v${pkg.version || '1.0.0'} (${depCount} dependencies).`, 'info');

    if (depCount > 0) {
      onLog(`Installing dependencies via ${config.NPM_BIN}...`, 'info');
      const installRes = await runCommand(config.NPM_BIN, ['install', '--no-audit', '--no-fund'], {
        cwd: workspaceDir,
        onLog: (line) => onLog(line, 'info')
      });
      if (installRes.code !== 0) {
        throw new Error(`Dependency installation failed (exit ${installRes.code}).`);
      }
    } else {
      onLog('Zero external dependencies declared; skipping network install.', 'info');
    }

    if (pkg.scripts && pkg.scripts.test) {
      onLog('Running automated test suite (npm test)...', 'info');
      const testRes = await runCommand(config.NPM_BIN, ['test'], {
        cwd: workspaceDir,
        onLog: (line) => onLog(line, 'info')
      });
      if (testRes.code !== 0) {
        throw new Error(`Automated tests failed (exit ${testRes.code}). Deployment aborted.`);
      }
      onLog('All automated tests passed successfully.', 'info');
    } else {
      onLog('No test script found in package.json; running syntax check on entrypoint.', 'warn');
      const entry = pkg.main || 'server.js';
      if (fs.existsSync(path.join(workspaceDir, entry))) {
        const checkRes = await runCommand('node', ['--check', entry], { cwd: workspaceDir });
        if (checkRes.code !== 0) {
          throw new Error(`Syntax check failed for ${entry}: ${checkRes.stderr}`);
        }
      }
    }

    return {
      projectType: 'node',
      version: pkg.version || '1.0.0',
      entryFile: pkg.main || 'server.js',
      testsPassed: true
    };
  }

  if (fs.existsSync(indexPath)) {
    const content = fs.readFileSync(indexPath, 'utf8').trim();
    if (!content) {
      throw new Error('Static site index.html is empty.');
    }
    onLog('Detected static HTML application. Validated index.html health.', 'info');
    return {
      projectType: 'static',
      version: '1.0.0',
      entryFile: 'index.html',
      testsPassed: true
    };
  }

  throw new Error('Unsupported application layout: neither package.json nor index.html was found.');
}

module.exports = { buildAndTest };
