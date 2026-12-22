import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createCdpSmartOpenBridge } from '../../lib/cdp-bridge.mjs';
import { createDriveTypeChecker } from '../../lib/local-path.mjs';
import { devToolsPortFile, pluginDataDir } from '../../lib/paths.mjs';
import { createSettingsStore } from '../../lib/settings.mjs';
import { startSidecarWebUi } from '../../lib/sidecar-ui.mjs';

const PLUGIN_VERSION = (() => {
  try {
    return JSON.parse(fs.readFileSync(new URL('../../plugin.json', import.meta.url), 'utf8')).version || '1.0.0';
  } catch {
    return '1.0.0';
  }
})();

export async function startSmartOpenSidecar({
  env = process.env,
  platform = process.platform,
  pollIntervalMs = 5000
} = {}) {
  const dataDir = pluginDataDir({ env });
  const settingsStore = createSettingsStore(dataDir);
  const driveChecker = createDriveTypeChecker({ platform, env });

  // Warm drive cache once at startup on Windows.
  if (platform === 'win32') {
    try { driveChecker.isAllowedLocalDrive('C'); } catch {}
  }

  const bridge = createCdpSmartOpenBridge({
    settingsStore,
    portFile: devToolsPortFile({ env, platform }),
    platform,
    env,
    driveChecker,
    onStatus: msg => console.log(`[smart-open ${new Date().toISOString()}] ${msg}`)
  });

  const closeWebUi = await startSidecarWebUi({
    port: env.ANTIGRAVITY_SIDECAR_WEB_PORT ? Number(env.ANTIGRAVITY_SIDECAR_WEB_PORT) : -1,
    token: env.ANTIGRAVITY_SIDECAR_UI_TOKEN || '',
    version: PLUGIN_VERSION,
    settingsStore,
    getBridgeStatus: () => bridge.status(),
    onSettingsChanged: () => bridge.broadcastPolicy(),
    env
  }).catch(err => {
    console.warn(`[smart-open] sidecar web UI skipped: ${err?.message || err}`);
    return async () => {};
  });

  await bridge.pollOnce();
  const pollTimer = setInterval(() => {
    void bridge.pollOnce();
  }, pollIntervalMs);
  pollTimer.unref?.();

  let stopping = false;
  async function stop() {
    if (stopping) return;
    stopping = true;
    clearInterval(pollTimer);
    await Promise.allSettled([
      bridge.stop(),
      closeWebUi()
    ]);
  }

  return { stop, bridge, settingsStore };
}

const isDirectRun = (() => {
  if (!process.argv[1]) return false;
  try {
    const a = fs.realpathSync(fileURLToPath(import.meta.url));
    const b = fs.realpathSync(process.argv[1]);
    return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
  } catch {
    return false;
  }
})();

if (isDirectRun) {
  const runtime = await startSmartOpenSidecar();
  const shutdown = async () => {
    await runtime.stop();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  process.on('disconnect', shutdown);
}
