import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pluginInstallDir, pluginRootDir } from '../lib/paths.mjs';

const COPY_ITEMS = [
  'plugin.json',
  'package.json',
  'LICENSE',
  'README.md',
  'assets',
  'lib',
  'sidecars'
];

function copyRecursiveNoSymlink(src, dst) {
  const st = fs.lstatSync(src);
  if (st.isSymbolicLink()) {
    throw new Error(`Refusing to copy symlink: ${src}`);
  }
  if (st.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      copyRecursiveNoSymlink(path.join(src, entry), path.join(dst, entry));
    }
    return;
  }
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
}

export function installPlugin({
  sourceDir = pluginRootDir(import.meta.url),
  targetDir = pluginInstallDir()
} = {}) {
  const realSrc = fs.realpathSync(sourceDir);
  const resolvedTarget = path.resolve(targetDir);
  if (realSrc.toLowerCase() === resolvedTarget.toLowerCase()) {
    return { targetDir: resolvedTarget, skippedSelf: true };
  }

  fs.rmSync(resolvedTarget, { recursive: true, force: true });
  fs.mkdirSync(resolvedTarget, { recursive: true });

  for (const rel of COPY_ITEMS) {
    const src = path.join(realSrc, rel);
    if (!fs.existsSync(src)) continue;
    copyRecursiveNoSymlink(src, path.join(resolvedTarget, rel));
  }
  return { targetDir: resolvedTarget, skippedSelf: false };
}

const isDirectRun = Boolean(
  process.argv[1] &&
  path.resolve(process.argv[1]).toLowerCase() === path.resolve(fileURLToPath(import.meta.url)).toLowerCase()
);
if (isDirectRun) {
  const res = installPlugin();
  console.log(`Installed agy-powertools-mods-smart-open to: ${res.targetDir}`);
}
