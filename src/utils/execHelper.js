const { spawn } = require('node:child_process');

/**
 * Executes a binary with arguments safely (no user-controlled shell interpolation),
 * streaming stdout and stderr line by line.
 * @param {string} command
 * @param {string[]} args
 * @param {object} [options]
 * @param {string} [options.cwd]
 * @param {Record<string, string>} [options.env]
 * @param {number} [options.timeoutMs]
 * @param {(line: string, stream: 'stdout' | 'stderr') => void} [options.onLog]
 * @returns {Promise<{ code: number, stdout: string, stderr: string }>}
 */
function runCommand(command, args = [], options = {}) {
  const { cwd, env, timeoutMs = 120000, onLog } = options;

  return new Promise((resolve, reject) => {
    const isWinCmd = process.platform === 'win32' && command.toLowerCase().endsWith('.cmd');
    const actualCmd = isWinCmd ? process.env.ComSpec || 'cmd.exe' : command;
    const actualArgs = isWinCmd ? ['/d', '/c', command, ...args] : args;

    const child = spawn(actualCmd, actualArgs, {
      cwd,
      env: env ? { ...process.env, ...env } : process.env,
      shell: false,
      windowsHide: true
    });

    let stdout = '';
    let stderr = '';
    let timedOut = false;

    const timer = timeoutMs
      ? setTimeout(() => {
          timedOut = true;
          child.kill('SIGTERM');
        }, timeoutMs)
      : null;

    const emitLines = (chunk, streamName) => {
      const text = chunk.toString('utf8');
      if (streamName === 'stdout') stdout += text;
      else stderr += text;

      if (onLog) {
        const lines = text.split(/\r?\n/).filter((line) => line.length > 0);
        for (const line of lines) {
          onLog(line, streamName);
        }
      }
    };

    child.stdout.on('data', (chunk) => emitLines(chunk, 'stdout'));
    child.stderr.on('data', (chunk) => emitLines(chunk, 'stderr'));

    child.on('error', (err) => {
      if (timer) clearTimeout(timer);
      reject(err);
    });

    child.on('close', (code) => {
      if (timer) clearTimeout(timer);
      if (timedOut) {
        reject(new Error(`Command "${command} ${args.join(' ')}" timed out after ${timeoutMs}ms`));
        return;
      }
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

module.exports = { runCommand };
