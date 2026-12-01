const fs = require('node:fs');
const path = require('node:path');
const config = require('../config');

const DEFAULT_STATE = {
  deployments: [],
  containers: {}
};

class Store {
  /**
   * @param {string} [stateFilePath]
   */
  constructor(stateFilePath = config.STATE_FILE) {
    this.stateFilePath = stateFilePath;
    this.state = this._load();
  }

  _load() {
    try {
      fs.mkdirSync(path.dirname(this.stateFilePath), { recursive: true });
      if (!fs.existsSync(this.stateFilePath)) {
        return structuredClone(DEFAULT_STATE);
      }
      const raw = fs.readFileSync(this.stateFilePath, 'utf8');
      const parsed = JSON.parse(raw);
      return {
        deployments: Array.isArray(parsed.deployments) ? parsed.deployments : [],
        containers: parsed.containers && typeof parsed.containers === 'object' ? parsed.containers : {}
      };
    } catch {
      return structuredClone(DEFAULT_STATE);
    }
  }

  _save() {
    fs.mkdirSync(path.dirname(this.stateFilePath), { recursive: true });
    fs.writeFileSync(this.stateFilePath, JSON.stringify(this.state, null, 2), 'utf8');
  }

  createDeployment(record) {
    this.state.deployments.unshift(record);
    if (this.state.deployments.length > 30) {
      this.state.deployments = this.state.deployments.slice(0, 30);
    }
    this._save();
    return record;
  }

  updateDeployment(id, patch) {
    const dep = this.state.deployments.find((d) => d.id === id);
    if (!dep) return null;
    Object.assign(dep, patch);
    this._save();
    return dep;
  }

  appendDeploymentLog(id, entry) {
    const dep = this.state.deployments.find((d) => d.id === id);
    if (!dep) return;
    dep.logs.push(entry);
    if (dep.logs.length > 500) {
      dep.logs = dep.logs.slice(-500);
    }
    this._save();
  }

  getDeployments() {
    return this.state.deployments;
  }

  getDeployment(id) {
    return this.state.deployments.find((d) => d.id === id) || null;
  }

  upsertContainer(containerName, record) {
    this.state.containers[containerName] = {
      ...(this.state.containers[containerName] || {}),
      ...record,
      containerName
    };
    this._save();
    return this.state.containers[containerName];
  }

  removeContainer(containerName) {
    delete this.state.containers[containerName];
    this._save();
  }

  getContainers() {
    return Object.values(this.state.containers);
  }

  getContainer(containerName) {
    return this.state.containers[containerName] || null;
  }
}

module.exports = { Store };
