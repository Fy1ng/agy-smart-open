import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PLUGIN_ID = 'agy-powertools-mods-smart-open';

export function pluginRootDir(fromUrl = import.meta.url) {
  return path.resolve(path.dirname(fileURLToPath(fromUrl)), '..');
}

export function expandHome(value, home = os.homedir()) {
  if (typeof value !== 'string' || !value) return '';
  if (value === '~') return home;
  if (value.startsWith('~/') || value.startsWith('~\\')) {
    return path.join(home, value.slice(2));
  }
  return value;
}

export function appDataDir({ env = process.env, home = os.homedir() } = {}) {
  const override = String(env.ANTIGRAVITY_APP_DATA_DIR || '').trim();
  if (override) return path.resolve(expandHome(override, home));
  return path.join(home, '.gemini', 'antigravity');
}

export function pluginDataDir({ env = process.env, home = os.homedir() } = {}) {
  const override = String(env.AGY_SMART_OPEN_DATA_DIR || '').trim();
  if (override) return path.resolve(expandHome(override, home));
  return path.join(appDataDir({ env, home }), 'plugin_data', PLUGIN_ID);
}

export function pluginInstallDir({ env = process.env, home = os.homedir() } = {}) {
  const override = String(env.AGY_SMART_OPEN_INSTALL_DIR || '').trim();
  if (override) return path.resolve(expandHome(override, home));
  return path.join(home, '.gemini', 'config', 'plugins', PLUGIN_ID);
}

export function antigravityUserDataDir({
  platform = process.platform,
  env = process.env,
  home = os.homedir()
} = {}) {
  const override = String(env.ANTIGRAVITY_USER_DATA_DIR || '').trim();
  if (override) return override;
  if (platform === 'win32') {
    const appData = env.APPDATA || path.win32.join(home, 'AppData', 'Roaming');
    return path.win32.join(appData, 'Antigravity');
  }
  if (platform === 'darwin') {
    return path.posix.join(home, 'Library', 'Application Support', 'Antigravity');
  }
  const xdg = env.XDG_CONFIG_HOME || path.posix.join(home, '.config');
  return path.posix.join(xdg, 'Antigravity');
}

export function devToolsPortFile(options = {}) {
  const env = options.env || process.env;
  const platform = options.platform || process.platform;
  const p = platform === 'win32' ? path.win32 : path.posix;
  return (
    options.portFile ||
    env.AGY_SMART_OPEN_CDP_PORT_FILE ||
    env.ANTIGRAVITY_CDP_PORT_FILE ||
    env.AGY_BROWSER_ACTIVE_PORT_FILE ||
    p.join(antigravityUserDataDir({ platform, env, home: options.home || os.homedir() }), 'DevToolsActivePort')
  );
}

export function sidecarPreloadCandidates({ env = process.env, home = os.homedir() } = {}) {
  return [
    env.ANTIGRAVITY_APP_DATA_DIR && path.join(env.ANTIGRAVITY_APP_DATA_DIR, 'lib', 'node_modules', 'sidecar_sdk', 'preload.js'),
    path.join(home, '.gemini', 'antigravity', 'lib', 'node_modules', 'sidecar_sdk', 'preload.js')
  ].filter(Boolean);
}
