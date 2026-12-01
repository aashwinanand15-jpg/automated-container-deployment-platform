const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const REPOS_DIR = path.join(DATA_DIR, 'repos');
const SAMPLE_APP_DIR = path.join(ROOT_DIR, 'sample-app');
const LOCAL_BARE_REPO_DIR = path.join(DATA_DIR, 'sample-repo.git');
const STATE_FILE = path.join(DATA_DIR, 'state.json');

module.exports = {
  ROOT_DIR,
  DATA_DIR,
  REPOS_DIR,
  SAMPLE_APP_DIR,
  LOCAL_BARE_REPO_DIR,
  STATE_FILE,
  PORT: Number(process.env.PORT) || 3000,
  DEFAULT_APP_PORT: Number(process.env.DEFAULT_APP_PORT) || 4000,
  NPM_BIN: process.platform === 'win32' ? 'npm.cmd' : 'npm',
  FORCE_SIMULATION: process.env.ACDP_SIMULATE === 'true'
};
