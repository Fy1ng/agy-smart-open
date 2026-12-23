import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { normalizeExtensionList, normalizeUnknownAction, UNKNOWN_EXTENSION_ACTIONS } from './classifier.mjs';

export const DEFAULT_SETTINGS = Object.freeze({
  schemaVersion: 1,
  enabled: true,
  interceptChatLinks: true,
  interceptFileTree: true,
  openFileTreeFolders: false,
  showToast: true,
  unknownExtensionAction: 'prompt',
  categories: Object.freeze({
    documents: true,
    plainText: true,
    markdown: false,
    images: true,
    media: true,
    folders: true,
    executables: true
  }),
  customOpenExtensions: Object.freeze([]),
  customRevealExtensions: Object.freeze([]),
  alwaysNativeExtensions: Object.freeze([])
});

function cloneDefaults() {
  return {
    schemaVersion: 1,
    enabled: DEFAULT_SETTINGS.enabled,
    interceptChatLinks: DEFAULT_SETTINGS.interceptChatLinks,
    interceptFileTree: DEFAULT_SETTINGS.interceptFileTree,
    openFileTreeFolders: DEFAULT_SETTINGS.openFileTreeFolders,
    showToast: DEFAULT_SETTINGS.showToast,
    unknownExtensionAction: DEFAULT_SETTINGS.unknownExtensionAction,
    categories: { ...DEFAULT_SETTINGS.categories },
    customOpenExtensions: [],
    customRevealExtensions: [],
    alwaysNativeExtensions: []
  };
}

export function sanitizeSettings(raw, base = cloneDefaults()) {
  const next = {
    schemaVersion: 1,
    enabled: base.enabled !== false,
    interceptChatLinks: base.interceptChatLinks !== false,
    interceptFileTree: base.interceptFileTree !== false,
    openFileTreeFolders: base.openFileTreeFolders === true,
    showToast: base.showToast !== false,
    unknownExtensionAction: normalizeUnknownAction(base.unknownExtensionAction),
    categories: {
      documents: base.categories?.documents !== false,
      plainText: base.categories?.plainText !== false,
      markdown: base.categories?.markdown === true,
      images: base.categories?.images !== false,
      media: base.categories?.media !== false,
      folders: base.categories?.folders !== false,
      executables: base.categories?.executables !== false
    },
    customOpenExtensions: normalizeExtensionList(base.customOpenExtensions),
    customRevealExtensions: normalizeExtensionList(base.customRevealExtensions),
    alwaysNativeExtensions: normalizeExtensionList(base.alwaysNativeExtensions)
  };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return next;
  }

  for (const key of ['enabled', 'interceptChatLinks', 'interceptFileTree', 'openFileTreeFolders', 'showToast']) {
    if (typeof raw[key] === 'boolean') {
      next[key] = raw[key];
    }
  }

  if (typeof raw.unknownExtensionAction === 'string' && UNKNOWN_EXTENSION_ACTIONS.includes(raw.unknownExtensionAction)) {
    next.unknownExtensionAction = raw.unknownExtensionAction;
  }

  if (raw.categories && typeof raw.categories === 'object' && !Array.isArray(raw.categories)) {
    for (const catKey of ['documents', 'plainText', 'markdown', 'images', 'media', 'folders', 'executables']) {
      if (typeof raw.categories[catKey] === 'boolean') {
        next.categories[catKey] = raw.categories[catKey];
      }
    }
  }

  for (const listKey of ['customOpenExtensions', 'customRevealExtensions', 'alwaysNativeExtensions']) {
    if (Array.isArray(raw[listKey]) || typeof raw[listKey] === 'string') {
      next[listKey] = normalizeExtensionList(raw[listKey]);
    }
  }

  return next;
}

export function validateSettingsPatch(patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    return { ok: false, error: 'Patch must be a JSON object' };
  }
  const allowedTop = new Set([
    'enabled',
    'interceptChatLinks',
    'interceptFileTree',
    'openFileTreeFolders',
    'showToast',
    'unknownExtensionAction',
    'categories',
    'customOpenExtensions',
    'customRevealExtensions',
    'alwaysNativeExtensions'
  ]);
  const allowedCats = new Set(['documents', 'plainText', 'markdown', 'images', 'media', 'folders', 'executables']);

  const keys = Object.keys(patch);
  if (!keys.length) {
    return { ok: false, error: 'Empty settings patch' };
  }
  for (const key of keys) {
    if (!allowedTop.has(key)) {
      return { ok: false, error: `Unknown setting key: ${key}` };
    }
    const val = patch[key];
    if (key === 'categories') {
      if (!val || typeof val !== 'object' || Array.isArray(val)) {
        return { ok: false, error: 'categories must be an object' };
      }
      for (const [ck, cv] of Object.entries(val)) {
        if (!allowedCats.has(ck) || typeof cv !== 'boolean') {
          return { ok: false, error: `Invalid category setting: ${ck}` };
        }
      }
    } else if (key === 'unknownExtensionAction') {
      if (typeof val !== 'string' || !UNKNOWN_EXTENSION_ACTIONS.includes(val)) {
        return { ok: false, error: `Invalid unknownExtensionAction: ${val}` };
      }
    } else if (key.endsWith('Extensions')) {
      if (!Array.isArray(val) && typeof val !== 'string') {
        return { ok: false, error: `${key} must be an array or string` };
      }
    } else if (typeof val !== 'boolean') {
      return { ok: false, error: `${key} must be a boolean` };
    }
  }
  return { ok: true };
}

function atomicWriteJson(filePath, data) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = path.join(dir, `.${path.basename(filePath)}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`);
  const text = `${JSON.stringify(data, null, 2)}\n`;
  try {
    fs.writeFileSync(tmpPath, text, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    try { fs.unlinkSync(tmpPath); } catch {}
    throw err;
  }
}

export function createSettingsStore(dataDir) {
  const filePath = path.join(dataDir, 'settings.json');
  const backupPath = path.join(dataDir, 'settings.backup.json');
  let version = 1;
  let current = cloneDefaults();
  const keyVersions = Object.create(null);

  function loadInitial() {
    for (const candidate of [filePath, backupPath]) {
      if (!fs.existsSync(candidate)) continue;
      try {
        const parsed = JSON.parse(fs.readFileSync(candidate, 'utf8'));
        current = sanitizeSettings(parsed);
        return;
      } catch {
        if (candidate === filePath) {
          try {
            fs.copyFileSync(filePath, `${filePath}.corrupt-${Date.now()}`);
          } catch {}
        }
      }
    }
    current = cloneDefaults();
  }

  loadInitial();

  return {
    filePath,
    get() {
      return sanitizeSettings(current);
    },
    getVersion() {
      return version;
    },
    getKeyVersion(key) {
      return Number(keyVersions[key]) || 1;
    },
    set(patch) {
      const valid = validateSettingsPatch(patch);
      if (!valid.ok) {
        throw new Error(valid.error);
      }
      const prev = current;
      const next = sanitizeSettings(patch, current);
      atomicWriteJson(filePath, next);
      try { atomicWriteJson(backupPath, next); } catch {}
      current = next;
      version += 1;
      for (const key of Object.keys(patch)) {
        if (JSON.stringify(prev[key]) !== JSON.stringify(next[key])) {
          keyVersions[key] = version;
        }
      }
      return this.get();
    },
    reset() {
      const next = cloneDefaults();
      atomicWriteJson(filePath, next);
      try { atomicWriteJson(backupPath, next); } catch {}
      current = next;
      version += 1;
      for (const key of Object.keys(next)) {
        keyVersions[key] = version;
      }
      return this.get();
    }
  };
}
