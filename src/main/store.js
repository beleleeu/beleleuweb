'use strict';

const fs = require('node:fs');
const path = require('node:path');

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

class JsonStore {
  constructor(filePath, defaults) {
    this.filePath = filePath;
    this.defaults = defaults;
    this.timer = null;
    this.data = clone(defaults);
  }

  read() {
    try {
      if (!this.filePath) return clone(this.defaults);
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw);
      return { ...clone(this.defaults), ...parsed };
    } catch {
      return clone(this.defaults);
    }
  }

  get(key) {
    return key === undefined ? this.data : this.data[key];
  }

  set(key, value) {
    this.data[key] = value;
    this.saveSoon();
    return value;
  }

  saveSoon() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 250);
  }

  flush() {
    clearTimeout(this.timer);
    this.timer = null;
    if (!this.filePath) return;
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const tmp = `${this.filePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8');
      fs.renameSync(tmp, this.filePath);
    } catch (error) {
      console.error('[store] falha ao gravar', this.filePath, error.message);
    }
  }
}

module.exports = { JsonStore, clone };
