import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  classifyTarget,
  extractFileExtension,
  isApprovedOpenExtension,
  isBundleDirectoryExtension,
  isHardForbiddenOpenExtension
} from './classifier.mjs';

const MAX_URI_LENGTH = 4096;
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;
const WINDOWS_RESERVED_NAME_RE = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\..*)?$/i;
const WINDOWS_DRIVE_PATH_RE = /^[a-zA-Z]:\\/;

// Standard line/range anchor after unencoded '#'
const HASH_LINE_ANCHOR_RE = /^(?:L\d+(?:(?:C|:)\d+)?(?:-L?\d+(?:(?:C|:)\d+)?)?|\d+(?:-\d+)?)$/i;
// Trailing :line or :line:col (or percent-encoded %3A)
const TRAILING_COLON_LINE_RE = /(?::|%3a)(\d+)(?:(?::|%3a)(\d+))?(?:-(\d+)(?:(?::|%3a)(\d+))?)?$/i;
const DOC_HEADING_EXT_RE = /\.(?:md|markdown|html?|rst|adoc|pdf)$/i;

const ALLOWED_WINDOWS_DRIVE_TYPES = new Set(['Fixed', 'Removable', 'Ram']);

function splitColonLineSuffix(uriWithoutHash) {
  const queryIdx = uriWithoutHash.indexOf('?');
  const pathPart = queryIdx >= 0 ? uriWithoutHash.slice(0, queryIdx) : uriWithoutHash;
  const queryPart = queryIdx >= 0 ? uriWithoutHash.slice(queryIdx) : '';
  const slashIdx = Math.max(pathPart.lastIndexOf('/'), pathPart.lastIndexOf('\\'));
  const dirPart = slashIdx >= 0 ? pathPart.slice(0, slashIdx + 1) : '';
  const basePart = slashIdx >= 0 ? pathPart.slice(slashIdx + 1) : pathPart;
  const match = basePart.match(TRAILING_COLON_LINE_RE);
  if (!match || match.index <= 0) {
    return { uri: uriWithoutHash, hasLineSuffix: false };
  }
  const nums = [match[1], match[2], match[3], match[4]].filter(v => v !== undefined).map(Number);
  if (nums.some(n => !Number.isInteger(n) || n <= 0)) {
    return { uri: uriWithoutHash, hasLineSuffix: false };
  }
  return {
    uri: `${dirPart}${basePart.slice(0, match.index)}${queryPart}`,
    hasLineSuffix: true
  };
}

function hasUnsafePathSegments(filePath, platform) {
  if (!filePath || CONTROL_CHAR_RE.test(filePath) || filePath.includes('"')) {
    return 'INVALID_CHARS';
  }
  if (platform === 'win32') {
    if (filePath.startsWith('\\\\') || filePath.startsWith('//')) {
      return 'NETWORK_OR_DEVICE_PATH';
    }
    if (!WINDOWS_DRIVE_PATH_RE.test(filePath)) {
      return 'NOT_LOCAL_WINDOWS_DRIVE';
    }
    // Disallow colons anywhere after the drive letter (blocks NTFS Alternate Data Streams).
    const afterDrive = filePath.slice(2);
    if (afterDrive.includes(':')) {
      return 'NTFS_ADS_REJECTED';
    }
    const segments = afterDrive.split('\\').filter(Boolean);
    for (const seg of segments) {
      if (seg === '.' || seg === '..') return 'PATH_TRAVERSAL_REJECTED';
      const cleaned = seg.replace(/[. ]+$/, '');
      if (WINDOWS_RESERVED_NAME_RE.test(cleaned)) return 'WINDOWS_RESERVED_NAME';
    }
    return '';
  }

  if (!filePath.startsWith('/')) {
    return 'NOT_ABSOLUTE_POSIX_PATH';
  }
  const segments = filePath.split('/').filter(Boolean);
  for (const seg of segments) {
    if (seg === '.' || seg === '..') return 'PATH_TRAVERSAL_REJECTED';
  }
  return '';
}

/**
 * Pure lexical admission & parser for strictly local file:// URIs.
 * Zero filesystem access, zero DNS queries, zero network access.
 */
export function parseStrictLocalFileUri(rawUri, { platform = process.platform } = {}) {
  if (typeof rawUri !== 'string') {
    return { ok: false, code: 'INVALID_URI', error: '文件路径无效' };
  }
  const trimmed = rawUri.trim();
  if (!trimmed || trimmed.length > MAX_URI_LENGTH) {
    return { ok: false, code: 'INVALID_URI', error: '文件路径无效或过长' };
  }
  if (!/^file:/i.test(trimmed)) {
    return { ok: false, code: 'NON_FILE_PROTOCOL', error: '仅支持本地文件链接' };
  }
  // Reject 4-slash UNC, encoded UNC backslashes, or device prefixes before URL parsing.
  if (
    /^file:\/\/\/\/+/i.test(trimmed) ||
    /^file:\/\/\/(?:\\\\|%5c%5c|%2f%2f)/i.test(trimmed) ||
    /^file:\/\/\/[?.]\\/i.test(trimmed)
  ) {
    return { ok: false, code: 'REMOTE_OR_UNC_REJECTED', error: '不支持网络共享或设备路径' };
  }

  // Handle unencoded '#' anchor vs encoded '%23' (literal filename '#').
  let working = trimmed;
  const rawHashIdx = working.indexOf('#');
  if (rawHashIdx >= 0) {
    const beforeHash = working.slice(0, rawHashIdx);
    const rawFragment = working.slice(rawHashIdx + 1);
    let decodedFragment = rawFragment;
    try {
      decodedFragment = decodeURIComponent(rawFragment);
    } catch {
      return { ok: false, code: 'INVALID_URI_ENCODING', error: '文件路径编码无效' };
    }

    // Reject ambiguous combinations like file:///C:/a.md:10#L11.
    const beforeColon = splitColonLineSuffix(beforeHash);
    if (beforeColon.hasLineSuffix) {
      return { ok: false, code: 'AMBIGUOUS_ANCHOR', error: '路径包含冲突的行号锚点，已交回原生处理' };
    }

    const isLineAnchor = HASH_LINE_ANCHOR_RE.test(decodedFragment);
    const isDocHeading = DOC_HEADING_EXT_RE.test(beforeHash) && /^[^/\\#?.]+$/.test(decodedFragment);
    if (isLineAnchor || isDocHeading) {
      working = beforeHash;
    } else {
      return { ok: false, code: 'AMBIGUOUS_FRAGMENT', error: '路径包含未编码的锚点片段，已交回原生处理' };
    }
  } else {
    const split = splitColonLineSuffix(working);
    if (split.hasLineSuffix) {
      working = split.uri;
    }
  }

  // Check raw path segments BEFORE new URL() collapses dot-segments (".." / "%2e%2e").
  const rawAfterScheme = working.replace(/^file:\/{0,3}/i, '');
  let decodedRawForDotCheck = rawAfterScheme;
  try {
    decodedRawForDotCheck = decodeURIComponent(rawAfterScheme);
  } catch {
    return { ok: false, code: 'INVALID_URI_ENCODING', error: '文件路径编码无效' };
  }
  if (decodedRawForDotCheck.split(/[\\/]/).some(seg => seg === '..' || seg === '.')) {
    return { ok: false, code: 'PATH_TRAVERSAL_REJECTED', error: '拒绝含相对跳转的路径' };
  }

  let parsed;
  try {
    parsed = new URL(working);
  } catch {
    return { ok: false, code: 'INVALID_URI', error: '文件路径格式无效' };
  }
  if (parsed.protocol !== 'file:') {
    return { ok: false, code: 'NON_FILE_PROTOCOL', error: '仅支持本地文件链接' };
  }
  if (parsed.username || parsed.password || parsed.port) {
    return { ok: false, code: 'UNSAFE_URI_AUTHORITY', error: '文件路径包含不受支持的授权信息' };
  }
  if (parsed.search) {
    return { ok: false, code: 'QUERY_NOT_SUPPORTED', error: '带查询参数的路径已交回原生处理' };
  }

  // Strictly allow only empty host or 'localhost' (rejects UNC, WSL wsl$/wsl.localhost, LAN hosts, IPs).
  const host = (parsed.hostname || '').trim().toLowerCase();
  if (host && host !== 'localhost') {
    return { ok: false, code: 'REMOTE_HOST_REJECTED', error: '仅支持本机路径，已跳过远端或网络主机路径' };
  }

  // Check raw percent-decoding validity & reject encoded traversal segments before fileURLToPath.
  let decodedPathname;
  try {
    decodedPathname = decodeURIComponent(parsed.pathname);
  } catch {
    return { ok: false, code: 'INVALID_URI_ENCODING', error: '文件路径编码无效' };
  }
  if (CONTROL_CHAR_RE.test(decodedPathname) || decodedPathname.includes('"')) {
    return { ok: false, code: 'INVALID_CHARS', error: '文件路径包含非法控制字符或引号' };
  }
  const rawSegs = decodedPathname.split(/[\\/]/);
  if (rawSegs.some(seg => seg === '..' || seg === '.')) {
    return { ok: false, code: 'PATH_TRAVERSAL_REJECTED', error: '拒绝含相对跳转的路径' };
  }

  // Convert to platform path without allowing remote/WSL/POSIX-on-Windows confusion.
  const isWindows = platform === 'win32';
  if (isWindows) {
    if (!/^\/[a-zA-Z]:(?:\/|$)/.test(decodedPathname)) {
      return { ok: false, code: 'NOT_LOCAL_WINDOWS_DRIVE', error: '仅支持本机盘符路径' };
    }
  } else if (/^\/[a-zA-Z]:(?:\/|$)/.test(decodedPathname)) {
    return { ok: false, code: 'WINDOWS_PATH_ON_POSIX', error: '非当前平台路径' };
  }

  let filePath;
  try {
    const cleanUrl = new URL(parsed.href);
    cleanUrl.hostname = '';
    cleanUrl.hash = '';
    cleanUrl.search = '';
    filePath = fileURLToPath(cleanUrl, { windows: isWindows });
  } catch {
    return { ok: false, code: 'PATH_CONVERT_FAILED', error: '无法解析本地文件路径' };
  }

  const unsafeCode = hasUnsafePathSegments(filePath, platform);
  if (unsafeCode) {
    return { ok: false, code: unsafeCode, error: '路径未通过本地安全准入校验' };
  }

  const trailingSlashHint = /\/$/.test(decodedPathname) && !(isWindows && /^\/[a-zA-Z]:\/$/.test(decodedPathname));
  return {
    ok: true,
    filePath,
    trailingSlashHint,
    driveLetter: isWindows ? filePath.slice(0, 1).toUpperCase() : ''
  };
}

export function createDriveTypeChecker({
  platform = process.platform,
  env = process.env,
  ttlMs = 60_000,
  probeDriveTypes = null
} = {}) {
  let cachedMap = null;
  let cachedAt = 0;

  function defaultProbeWindowsDrives() {
    const sysRoot = env.SystemRoot || 'C:\\Windows';
    const psExe = path.win32.join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const res = spawnSync(
      psExe,
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        '[System.IO.DriveInfo]::GetDrives() | ForEach-Object { $_.Name.Substring(0,1).ToUpperInvariant() + "=" + $_.DriveType }'
      ],
      {
        encoding: 'utf8',
        windowsHide: true,
        shell: false,
        timeout: 2500
      }
    );
    if (res.error || res.status !== 0) {
      return null;
    }
    const map = new Map();
    for (const line of String(res.stdout || '').split(/\r?\n/)) {
      const m = line.trim().match(/^([A-Z])=([A-Za-z]+)$/);
      if (m) map.set(m[1], m[2]);
    }
    return map.size > 0 ? map : null;
  }

  function refresh() {
    const raw = typeof probeDriveTypes === 'function'
      ? probeDriveTypes()
      : (platform === 'win32' ? defaultProbeWindowsDrives() : new Map());
    if (raw instanceof Map) {
      cachedMap = raw;
      cachedAt = Date.now();
      return cachedMap;
    }
    if (raw && typeof raw === 'object') {
      const map = new Map();
      for (const [k, v] of Object.entries(raw)) {
        if (k) map.set(String(k).slice(0, 1).toUpperCase(), String(v));
      }
      cachedMap = map;
      cachedAt = Date.now();
      return cachedMap;
    }
    return null;
  }

  return {
    isAllowedLocalDrive(driveLetter, { forAutoProbe = false } = {}) {
      if (platform !== 'win32') return { ok: true, driveType: 'posix' };
      const letter = String(driveLetter || '').trim().slice(0, 1).toUpperCase();
      if (!/^[A-Z]$/.test(letter)) {
        return { ok: false, code: 'INVALID_DRIVE', driveType: 'Unknown' };
      }
      if (!cachedMap || (Date.now() - cachedAt) > ttlMs) {
        refresh();
      }
      if (!cachedMap) {
        if (forAutoProbe) {
          return { ok: false, code: 'DRIVE_PROBE_UNAVAILABLE', driveType: 'Unknown' };
        }
        const sysDrive = String(env.SystemDrive || 'C:').slice(0, 1).toUpperCase();
        if (letter === sysDrive) {
          return { ok: true, driveType: 'SystemDriveFallback' };
        }
        return { ok: false, code: 'DRIVE_PROBE_UNAVAILABLE', driveType: 'Unknown' };
      }
      let driveType = cachedMap.get(letter);
      if (!driveType) {
        // One refresh attempt in case a removable drive was just plugged in.
        refresh();
        driveType = cachedMap?.get(letter);
      }
      if (driveType && ALLOWED_WINDOWS_DRIVE_TYPES.has(driveType)) {
        return { ok: true, driveType };
      }
      return { ok: false, code: 'NON_LOCAL_DRIVE', driveType: driveType || 'Unknown' };
    },
    invalidate() {
      cachedMap = null;
      cachedAt = 0;
    }
  };
}

function normalizeForPathCompare(p, platform) {
  const resolved = platform === 'win32' ? path.win32.resolve(p) : path.posix.resolve(p);
  const trimmed = (platform === 'win32' && /^[a-zA-Z]:\\$/.test(resolved)) || resolved === '/'
    ? resolved
    : resolved.replace(/[\\/]+$/, '');
  return platform === 'win32' ? trimmed.toLowerCase() : trimmed;
}

function toVerifiedFileUri(filePath, platform) {
  return pathToFileURL(filePath, { windows: platform === 'win32' }).href;
}

/**
 * Lightweight hover probe for extensionless chat links:
 * Strictly enforces zero-network admission before calling lstat.
 */
export function probeLocalUriForHover(
  uri,
  {
    platform = process.platform,
    driveChecker = null,
    lstatSync = fs.lstatSync,
    realpathSync = fs.realpathSync
  } = {}
) {
  const parsed = parseStrictLocalFileUri(uri, { platform });
  if (!parsed.ok) {
    return { ok: false, code: parsed.code, isDirectory: false };
  }
  if (platform === 'win32' && driveChecker) {
    const driveCheck = driveChecker.isAllowedLocalDrive(parsed.driveLetter, { forAutoProbe: true });
    if (!driveCheck.ok) {
      return { ok: false, code: driveCheck.code, isDirectory: false };
    }
  }
  let lst;
  try {
    lst = lstatSync(parsed.filePath);
  } catch {
    return { ok: false, code: 'NOT_FOUND', isDirectory: false };
  }
  // Never auto-promote symlinks/reparse points to directory open on hover.
  if (lst.isSymbolicLink()) {
    return { ok: true, isDirectory: false, isSymlink: true };
  }
  // Also reject ancestor symlinks/junctions that escape local drives.
  try {
    const real = realpathSync(parsed.filePath);
    const realUnsafe = hasUnsafePathSegments(real, platform);
    if (realUnsafe) {
      return { ok: false, code: realUnsafe, isDirectory: false };
    }
    if (platform === 'win32' && driveChecker) {
      const realDrive = driveChecker.isAllowedLocalDrive(real.slice(0, 1), { forAutoProbe: true });
      if (!realDrive.ok) {
        return { ok: false, code: realDrive.code, isDirectory: false };
      }
    }
  } catch {
    return { ok: false, code: 'REALPATH_FAILED', isDirectory: false };
  }
  return {
    ok: true,
    isDirectory: Boolean(lst.isDirectory()),
    isSymlink: false,
    extension: extractFileExtension(parsed.filePath)
  };
}

/**
 * Authoritative server-side verification & two-layer security gate right before OS launch.
 */
export function verifyAndClassifyTarget(
  uri,
  {
    source = 'chat',
    settings = {},
    platform = process.platform,
    driveChecker = null,
    lstatSync = fs.lstatSync,
    statSync = fs.statSync,
    realpathSync = fs.realpathSync
  } = {}
) {
  const parsed = parseStrictLocalFileUri(uri, { platform });
  if (!parsed.ok) {
    return { ok: false, code: parsed.code, error: parsed.error };
  }
  if (platform === 'win32' && driveChecker) {
    const driveCheck = driveChecker.isAllowedLocalDrive(parsed.driveLetter, { forAutoProbe: false });
    if (!driveCheck.ok) {
      return {
        ok: false,
        code: driveCheck.code,
        error: '仅支持本机磁盘文件，已跳过网络驱动器或未知磁盘路径'
      };
    }
  }

  const filePath = parsed.filePath;
  let lst;
  try {
    lst = lstatSync(filePath);
  } catch (err) {
    return {
      ok: false,
      code: err?.code === 'ENOENT' ? 'NOT_FOUND' : 'STAT_FAILED',
      error: err?.code === 'ENOENT' ? '文件或文件夹不存在' : '无法读取本地文件状态'
    };
  }

  let realPath;
  try {
    realPath = realpathSync(filePath);
  } catch {
    return { ok: false, code: 'REALPATH_FAILED', error: '无法解析目标的真实本地路径' };
  }

  const realUnsafe = hasUnsafePathSegments(realPath, platform);
  if (realUnsafe) {
    return { ok: false, code: realUnsafe, error: '目标真实路径未通过本地安全校验' };
  }
  if (platform === 'win32' && driveChecker) {
    const realDrive = driveChecker.isAllowedLocalDrive(realPath.slice(0, 1), { forAutoProbe: false });
    if (!realDrive.ok) {
      return { ok: false, code: realDrive.code, error: '符号链接指向非本机磁盘，已拦截' };
    }
  }

  let realStat;
  try {
    realStat = statSync(realPath);
  } catch {
    return { ok: false, code: 'TARGET_STAT_FAILED', error: '无法读取真实目标文件状态' };
  }

  const isSymlink = Boolean(lst.isSymbolicLink());
  const pathDiverged = normalizeForPathCompare(filePath, platform) !== normalizeForPathCompare(realPath, platform);
  const isDirectory = Boolean(realStat.isDirectory());
  const origExt = extractFileExtension(filePath);
  const realExt = extractFileExtension(realPath);

  const decision = classifyTarget({
    filePath,
    isDirectory,
    source,
    settings
  });

  let finalAction = decision.action;
  let finalReason = decision.reason;
  let finalCategory = decision.category;

  // Authoritative second-layer security ceiling (cannot be bypassed by renderer or custom settings).
  if (finalAction === 'open') {
    if (isDirectory) {
      // Never direct-open bundle directories or directory symlinks/junctions.
      if (isBundleDirectoryExtension(origExt) || isBundleDirectoryExtension(realExt)) {
        finalAction = 'reveal';
        finalCategory = 'executable';
        finalReason = 'bundle-directory-forced-reveal';
      } else if (isSymlink) {
        finalAction = 'reveal';
        finalCategory = 'symlink';
        finalReason = 'symlink-directory-forced-reveal';
      }
    } else {
      // File targets: check BOTH original and resolved extensions.
      if (isHardForbiddenOpenExtension(origExt) || isHardForbiddenOpenExtension(realExt)) {
        finalAction = 'reveal';
        finalCategory = 'executable';
        finalReason = 'forced-reveal-runnable';
      } else if (isSymlink) {
        // Symlinked files are never directly opened if extension/type differs or target is not explicitly approved.
        if (!realExt || origExt !== realExt || !isApprovedOpenExtension(realExt, settings)) {
          finalAction = 'reveal';
          finalCategory = 'symlink';
          finalReason = 'symlink-mismatch-forced-reveal';
        } else {
          // Conservative defense against symlink target swaps: reveal symlink in folder instead of direct open.
          finalAction = 'reveal';
          finalCategory = 'symlink';
          finalReason = 'symlink-file-forced-reveal';
        }
      } else if (pathDiverged && origExt !== realExt) {
        finalAction = 'reveal';
        finalCategory = 'symlink';
        finalReason = 'reparse-mismatch-forced-reveal';
      } else if (!isApprovedOpenExtension(realExt, settings)) {
        finalAction = 'reveal';
        finalCategory = 'unapproved';
        finalReason = 'unapproved-ext-forced-reveal';
      } else if (platform !== 'win32' && typeof realStat.mode === 'number' && (realStat.mode & 0o111) !== 0) {
        // On POSIX, refuse direct open if file has executable permission bits.
        finalAction = 'reveal';
        finalCategory = 'executable';
        finalReason = 'posix-exec-bit-forced-reveal';
      }
    }
  }

  return {
    ok: true,
    filePath,
    realPath,
    verifiedUri: toVerifiedFileUri(filePath, platform),
    isDirectory,
    isSymlink,
    pathDiverged,
    extension: origExt,
    realExtension: realExt,
    action: finalAction,
    category: finalCategory,
    reason: finalReason
  };
}
