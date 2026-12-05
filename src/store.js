'use strict';

const fs = require('node:fs');
const path = require('node:path');

// Tiny JSON settings store kept in Electron's userData directory.
// It holds only shell preferences and profile names — never cookies,
// tokens, or page content. Sign-in sessions live in each profile's
// Chromium partition, managed by Electron itself.

const DEFAULT_SETTINGS = {
  profiles: [{ id: 'default', name: '默认账号' }],
  activeProfileId: 'default',
  closeToTray: true,
  openAtLogin: false,
  zoomByProfile: {},
  windowBounds: null,
};

function sanitizeProfileId(value) {
  const id = String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return id || 'default';
}

class Store {
  constructor(filePath) {
    this.filePath = filePath;
    this.data = this.#load();
  }

  #load() {
    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw);
      return { ...structuredClone(DEFAULT_SETTINGS), ...parsed };
    } catch {
      return structuredClone(DEFAULT_SETTINGS);
    }
  }

  save() {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8');
    fs.renameSync(tmp, this.filePath);
  }

  get profiles() {
    return this.data.profiles;
  }

  get activeProfile() {
    return (
      this.data.profiles.find((p) => p.id === this.data.activeProfileId) ||
      this.data.profiles[0]
    );
  }

  addProfile(name) {
    const base = sanitizeProfileId(name) || `profile-${Date.now()}`;
    let id = base;
    let suffix = 2;
    while (this.data.profiles.some((p) => p.id === id)) {
      id = `${base}-${suffix}`;
      suffix += 1;
    }
    const profile = { id, name: name || `账号 ${this.data.profiles.length + 1}` };
    this.data.profiles.push(profile);
    this.save();
    return profile;
  }

  removeProfile(id) {
    if (this.data.profiles.length <= 1) return false;
    const before = this.data.profiles.length;
    this.data.profiles = this.data.profiles.filter((p) => p.id !== id);
    if (this.data.profiles.length === before) return false;
    if (this.data.activeProfileId === id) {
      this.data.activeProfileId = this.data.profiles[0].id;
    }
    delete this.data.zoomByProfile[id];
    this.save();
    return true;
  }

  setActiveProfile(id) {
    if (!this.data.profiles.some((p) => p.id === id)) return false;
    this.data.activeProfileId = id;
    this.save();
    return true;
  }

  partitionFor(profileId) {
    return `persist:muse-${sanitizeProfileId(profileId)}`;
  }

  getZoom(profileId) {
    const zoom = Number(this.data.zoomByProfile[profileId]);
    return Number.isFinite(zoom) && zoom >= 0.5 && zoom <= 2.5 ? zoom : 1;
  }

  setZoom(profileId, zoom) {
    this.data.zoomByProfile[profileId] = zoom;
    this.save();
  }

  setWindowBounds(bounds) {
    this.data.windowBounds = bounds;
    this.save();
  }
}

module.exports = { Store, DEFAULT_SETTINGS, sanitizeProfileId };
