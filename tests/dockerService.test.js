const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ensureDockerfile, generateDockerfileContent } = require('../src/services/dockerService');
const { validateRepoUrl } = require('../src/services/gitService');

test('ensureDockerfile preserves existing Dockerfile and auto-generates when absent', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acdp-df-'));
  try {
    const first = ensureDockerfile(tmpDir, 'node', 'index.js', () => {});
    assert.equal(first.generated, true);
    const content = fs.readFileSync(first.path, 'utf8');
    assert.match(content, /CMD \["node", "index\.js"\]/);

    fs.writeFileSync(first.path, 'FROM node:20-alpine\n# custom\n', 'utf8');
    const second = ensureDockerfile(tmpDir, 'node', 'index.js', () => {});
    assert.equal(second.generated, false);
    assert.match(fs.readFileSync(second.path, 'utf8'), /# custom/);

    const staticDf = generateDockerfileContent('static');
    assert.match(staticDf, /FROM nginx:alpine/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('validateRepoUrl rejects flag injection and empty URLs', () => {
  assert.throws(() => validateRepoUrl(''), /required/);
  assert.throws(() => validateRepoUrl('--upload-pack=evil'), /must not start with "-"/);
  assert.equal(validateRepoUrl('  https://github.com/org/repo.git  '), 'https://github.com/org/repo.git');
});
