import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pluginDataDir, pluginInstallDir } from '../lib/paths.mjs';

export function uninstallPlugin({
  targetDir = pluginInstallDir(),
  dataDir = pluginDataDir(),
  purgeData = false
} = {}) {
  const resolvedTarget = path.resolve(targetDir);
  if (fs.existsSync(resolvedTarget)) {
    fs.rmSync(resolvedTarget, { recursive: true, force: true });
  }
  if (purgeData && fs.existsSync(dataDir)) {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
  return { targetDir: resolvedTarget, dataDir, purgedData: Boolean(purgeData) };
}

const isDirectRun = Boolean(
  process.argv[1] &&
  path.resolve(process.argv[1]).toLowerCase() === path.resolve(fileURLToPath(import.meta.url)).toLowerCase()
);
if (isDirectRun) {
  const purgeData = process.argv.includes('--purge-data');
  const res = uninstallPlugin({ purgeData });
  console.log(`Uninstalled plugin from: ${res.targetDir}`);
  if (purgeData) {
    console.log(`Removed plugin data directory: ${res.dataDir}`);
  }
}
