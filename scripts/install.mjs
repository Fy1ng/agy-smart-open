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

function isPathInsideRoot(realRoot, candidatePath, platform = process.platform) {
  const rootCmp = platform === 'win32' ? realRoot.toLowerCase() : realRoot;
  const candCmp = platform === 'win32' ? candidatePath.toLowerCase() : candidatePath;
  if (rootCmp === candCmp) return true;
  const rel = path.relative(rootCmp, candCmp);
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function lstatOrNull(p) {
  try {
    return fs.lstatSync(p);
  } catch (err) {
    if (err?.code === 'ENOENT') return null;
    throw err;
  }
}

function assertTargetChainNoSymlinks(targetDir) {
  const resolved = path.resolve(targetDir);
  const parsed = path.parse(resolved);
  const rest = resolved.slice(parsed.root.length);
  const segments = rest.split(path.sep).filter(Boolean);
  let cursor = parsed.root;
  for (const seg of segments) {
    cursor = path.join(cursor, seg);
    const st = lstatOrNull(cursor);
    if (!st) continue;
    if (st.isSymbolicLink()) {
      throw new Error(`Refusing to install into symlink or junction path: ${cursor}`);
    }
    if (!st.isDirectory()) {
      throw new Error(`Install target path component is not a directory: ${cursor}`);
    }
  }
}

function assertExistingTargetNoSymlink(dst, realTargetRoot) {
  const st = lstatOrNull(dst);
  if (!st) return null;
  if (st.isSymbolicLink()) {
    throw new Error(`Refusing to overwrite or traverse symlink/junction at destination: ${dst}`);
  }
  const realDst = fs.realpathSync(dst);
  if (!isPathInsideRoot(realTargetRoot, realDst)) {
    throw new Error(`Destination escapes plugin install root: ${dst}`);
  }
  return st;
}

function safeRemoveStaleEntry(entryPath, realTargetRoot) {
  const st = fs.lstatSync(entryPath);
  if (st.isSymbolicLink()) {
    throw new Error(`Refusing to delete symlink/junction inside install directory: ${entryPath}`);
  }
  const realEntry = fs.realpathSync(entryPath);
  if (!isPathInsideRoot(realTargetRoot, realEntry)) {
    throw new Error(`Stale entry escapes plugin install root: ${entryPath}`);
  }
  if (st.isDirectory()) {
    for (const child of fs.readdirSync(entryPath)) {
      safeRemoveStaleEntry(path.join(entryPath, child), realTargetRoot);
    }
    try {
      fs.rmdirSync(entryPath);
    } catch (err) {
      if (err?.code !== 'EBUSY' && err?.code !== 'EPERM' && err?.code !== 'ENOTEMPTY') throw err;
    }
    return;
  }
  try {
    fs.unlinkSync(entryPath);
  } catch (err) {
    if (err?.code !== 'EBUSY' && err?.code !== 'EPERM') throw err;
  }
}

function copyRecursiveSafe(src, dst, realTargetRoot) {
  const srcStat = fs.lstatSync(src);
  if (srcStat.isSymbolicLink()) {
    throw new Error(`Refusing to copy symlink from source: ${src}`);
  }
  const dstStat = assertExistingTargetNoSymlink(dst, realTargetRoot);

  if (srcStat.isDirectory()) {
    if (dstStat && !dstStat.isDirectory()) {
      throw new Error(`Destination exists as non-directory where directory expected: ${dst}`);
    }
    fs.mkdirSync(dst, { recursive: true });
    // Verify created/existing directory still resolves cleanly inside root.
    assertExistingTargetNoSymlink(dst, realTargetRoot);

    const srcEntries = new Set(fs.readdirSync(src));
    for (const entry of srcEntries) {
      copyRecursiveSafe(path.join(src, entry), path.join(dst, entry), realTargetRoot);
    }
    for (const existing of fs.readdirSync(dst)) {
      if (srcEntries.has(existing)) continue;
      safeRemoveStaleEntry(path.join(dst, existing), realTargetRoot);
    }
    return;
  }

  if (dstStat && dstStat.isDirectory()) {
    throw new Error(`Destination exists as directory where file expected: ${dst}`);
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

  // Strictly verify target root and all existing ancestors are real directories, never symlinks/junctions.
  assertTargetChainNoSymlinks(resolvedTarget);
  fs.mkdirSync(resolvedTarget, { recursive: true });
  const realTargetRoot = fs.realpathSync(resolvedTarget);
  if (realTargetRoot.toLowerCase() !== resolvedTarget.toLowerCase()) {
    // Allow case/8.3 normalization on Windows, but ensure final component itself is not a symlink.
    if (fs.lstatSync(resolvedTarget).isSymbolicLink()) {
      throw new Error(`Refusing to install into symlink root: ${resolvedTarget}`);
    }
  }

  for (const rel of COPY_ITEMS) {
    const src = path.join(realSrc, rel);
    if (!fs.existsSync(src)) continue;
    copyRecursiveSafe(src, path.join(resolvedTarget, rel), realTargetRoot);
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
