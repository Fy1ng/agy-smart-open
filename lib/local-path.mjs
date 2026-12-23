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
const POSIX_NETWORK_FS_TYPES = new Set([
  'nfs', 'nfs4', 'cifs', 'smbfs', 'smb', 'smb3', 'afpfs', 'sshfs', 'fuse.sshfs',
  'webdav', 'davfs', 'ftpfs', '9p', 'ncpfs', 'glusterfs', 'ceph', 'lustre', 'afs',
  'fuse.rclone', 'fuse.gvfsd-fuse', 'autofs', 'osxfuse', 'macfuse'
]);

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
  ttlMs = 10_000,
  probeDriveTypes = null,
  probePosixMounts = null
} = {}) {
  let cachedMap = null;
  let cachedAt = 0;
  let cachedMounts = null;
  let cachedMountsAt = 0;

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

  function defaultProbePosixMounts() {
    if (platform === 'linux') {
      try {
        const raw = fs.readFileSync('/proc/mounts', 'utf8');
        const list = [];
        for (const line of raw.split(/\r?\n/)) {
          const parts = line.trim().split(/\s+/);
          if (parts.length < 3) continue;
          const mountPoint = parts[1].replace(/\\040/g, ' ').replace(/\\011/g, '\t').replace(/\\134/g, '\\');
          const fsType = parts[2].toLowerCase();
          list.push({ mountPoint, fsType });
        }
        return list;
      } catch {
        return null;
      }
    }
    if (platform === 'darwin') {
      const res = spawnSync('/sbin/mount', [], { encoding: 'utf8', shell: false, timeout: 1500 });
      if (res.error || res.status !== 0) return null;
      const list = [];
      for (const line of String(res.stdout || '').split(/\r?\n/)) {
        const m = line.match(/\son\s(.+?)\s\(([^,)]+)/);
        if (m) list.push({ mountPoint: m[1].trim(), fsType: m[2].trim().toLowerCase() });
      }
      return list;
    }
    return [];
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
    // Fail-closed: never retain stale drive allowlist after a failed refresh.
    cachedMap = null;
    cachedAt = 0;
    return null;
  }

  function refreshPosixMounts() {
    const raw = typeof probePosixMounts === 'function' ? probePosixMounts() : defaultProbePosixMounts();
    if (Array.isArray(raw)) {
      cachedMounts = raw
        .filter(m => m && typeof m.mountPoint === 'string' && typeof m.fsType === 'string')
        .map(m => {
          const collapsed = m.mountPoint.replace(/\/+/g, '/');
          return {
            mountPoint: collapsed === '/' ? '/' : collapsed.replace(/\/+$/, ''),
            fsType: m.fsType.toLowerCase()
          };
        });
      cachedMountsAt = Date.now();
      return cachedMounts;
    }
    cachedMounts = null;
    cachedMountsAt = 0;
    return null;
  }

  return {
    getAllowedLocalDrives() {
      if (platform !== 'win32') return null;
      if (!cachedMap || (Date.now() - cachedAt) > ttlMs) {
        refresh();
      }
      if (!cachedMap) {
        const sysDrive = String(env.SystemDrive || 'C:').slice(0, 1).toUpperCase();
        return /^[A-Z]$/.test(sysDrive) ? [sysDrive] : [];
      }
      const allowed = [];
      for (const [letter, driveType] of cachedMap.entries()) {
        if (ALLOWED_WINDOWS_DRIVE_TYPES.has(driveType)) allowed.push(letter);
      }
      return allowed.sort();
    },
    getPosixMountPolicy() {
      if (platform === 'win32') return null;
      if (!cachedMounts || (Date.now() - cachedMountsAt) > ttlMs) {
        refreshPosixMounts();
      }
      if (!Array.isArray(cachedMounts) || !cachedMounts.length) {
        return { ready: false, mounts: [] };
      }
      return {
        ready: true,
        mounts: cachedMounts.map(m => ({
          mountPoint: m.mountPoint,
          isNetwork: POSIX_NETWORK_FS_TYPES.has(m.fsType)
        }))
      };
    },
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
    isAllowedPosixPath(posixPath) {
      if (platform === 'win32') return { ok: true, fsType: 'win32' };
      if (!cachedMounts || (Date.now() - cachedMountsAt) > ttlMs) {
        refreshPosixMounts();
      }
      // Fail-closed when mount table cannot be read.
      if (!Array.isArray(cachedMounts) || !cachedMounts.length) {
        return { ok: false, code: 'MOUNT_PROBE_UNAVAILABLE', fsType: 'unknown' };
      }
      const collapsed = String(posixPath || '').replace(/\/+/g, '/');
      const normalized = collapsed === '/' ? '/' : collapsed.replace(/\/+$/, '');
      if (!normalized.startsWith('/')) {
        return { ok: false, code: 'NOT_ABSOLUTE_POSIX_PATH', fsType: 'unknown' };
      }

      // Check every ancestor prefix (including target) so a local mount nested beneath a network mount
      // never causes component-wise lstat to touch the network ancestor.
      const segments = normalized.split('/').filter(Boolean);
      const prefixes = ['/'];
      let cursor = '';
      for (const seg of segments) {
        cursor = `${cursor}/${seg}`;
        prefixes.push(cursor);
      }

      let targetFsType = 'local';
      for (const prefix of prefixes) {
        let bestMatch = null;
        for (const m of cachedMounts) {
          const hit = m.mountPoint === '/'
            ? prefix.startsWith('/')
            : (prefix === m.mountPoint || prefix.startsWith(`${m.mountPoint}/`));
          if (hit && (!bestMatch || m.mountPoint.length > bestMatch.mountPoint.length)) {
            bestMatch = m;
          }
        }
        if (bestMatch && POSIX_NETWORK_FS_TYPES.has(bestMatch.fsType)) {
          return { ok: false, code: 'NON_LOCAL_MOUNT', fsType: bestMatch.fsType };
        }
        if (prefix === normalized && bestMatch) {
          targetFsType = bestMatch.fsType;
        }
      }
      return { ok: true, fsType: targetFsType };
    },
    invalidate() {
      cachedMap = null;
      cachedAt = 0;
      cachedMounts = null;
      cachedMountsAt = 0;
    }
  };
}

/**
 * Walks path components from root to target using lstatSync WITHOUT ever following a symlink
 * or invoking realpathSync/statSync. Any ancestor symlink/reparse point aborts immediately
 * before the OS ever resolves downstream components (preventing SMB/network touch).
 */
export function inspectPathComponentsNoFollow(filePath, { platform = process.platform, lstatSync = fs.lstatSync } = {}) {
  const isWin = platform === 'win32';
  const rootPrefix = isWin ? `${filePath.slice(0, 2)}\\` : '/';
  const rest = isWin ? filePath.slice(3) : filePath.slice(1);
  const sep = isWin ? '\\' : '/';
  const segments = rest.split(/[\\/]+/).filter(Boolean);

  if (segments.length === 0) {
    try {
      const rootStat = lstatSync(rootPrefix);
      return { ok: true, stat: rootStat, isSymlink: Boolean(rootStat.isSymbolicLink()) };
    } catch (err) {
      return { ok: false, code: err?.code === 'ENOENT' ? 'NOT_FOUND' : 'STAT_FAILED' };
    }
  }

  let cursor = rootPrefix;
  for (let i = 0; i < segments.length; i++) {
    cursor = i === 0 ? `${rootPrefix}${segments[i]}` : `${cursor}${sep}${segments[i]}`;
    let st;
    try {
      st = lstatSync(cursor);
    } catch (err) {
      return { ok: false, code: err?.code === 'ENOENT' ? 'NOT_FOUND' : 'STAT_FAILED' };
    }
    const isLast = i === segments.length - 1;
    if (st.isSymbolicLink()) {
      if (!isLast) {
        return { ok: false, code: 'ANCESTOR_SYMLINK_REJECTED' };
      }
      return { ok: true, stat: st, isSymlink: true };
    }
    if (isLast) {
      return { ok: true, stat: st, isSymlink: false };
    }
    if (!st.isDirectory()) {
      return { ok: false, code: 'NOT_A_DIRECTORY' };
    }
  }
  return { ok: false, code: 'STAT_FAILED' };
}

function toVerifiedFileUri(filePath, platform) {
  return pathToFileURL(filePath, { windows: platform === 'win32' }).href;
}

/**
 * Lightweight hover probe for extensionless chat links:
 * Strictly enforces zero-network admission and component-wise non-following lstat.
 * Never invokes realpathSync or statSync.
 */
export function probeLocalUriForHover(
  uri,
  {
    platform = process.platform,
    driveChecker = null,
    lstatSync = fs.lstatSync
  } = {}
) {
  const parsed = parseStrictLocalFileUri(uri, { platform });
  if (!parsed.ok) {
    return { ok: false, code: parsed.code, isDirectory: false };
  }
  if (driveChecker) {
    if (platform === 'win32') {
      const driveCheck = driveChecker.isAllowedLocalDrive(parsed.driveLetter, { forAutoProbe: true });
      if (!driveCheck.ok) {
        return { ok: false, code: driveCheck.code, isDirectory: false };
      }
    } else if (typeof driveChecker.isAllowedPosixPath === 'function') {
      const mountCheck = driveChecker.isAllowedPosixPath(parsed.filePath);
      if (!mountCheck.ok) {
        return { ok: false, code: mountCheck.code, isDirectory: false };
      }
    }
  }

  const walk = inspectPathComponentsNoFollow(parsed.filePath, { platform, lstatSync });
  if (!walk.ok) {
    return { ok: false, code: walk.code, isDirectory: false };
  }
  if (walk.isSymlink) {
    return { ok: true, isDirectory: false, isSymlink: true };
  }
  return {
    ok: true,
    isDirectory: Boolean(walk.stat.isDirectory()),
    isSymlink: false,
    extension: extractFileExtension(parsed.filePath)
  };
}

/**
 * Authoritative server-side verification & two-layer security gate right before OS launch.
 * Walks path components non-following; never follows symlinks via realpathSync/statSync.
 */
export function verifyAndClassifyTarget(
  uri,
  {
    source = 'chat',
    settings = {},
    platform = process.platform,
    driveChecker = null,
    lstatSync = fs.lstatSync
  } = {}
) {
  const parsed = parseStrictLocalFileUri(uri, { platform });
  if (!parsed.ok) {
    return { ok: false, code: parsed.code, error: parsed.error };
  }
  if (driveChecker) {
    if (platform === 'win32') {
      const driveCheck = driveChecker.isAllowedLocalDrive(parsed.driveLetter, { forAutoProbe: false });
      if (!driveCheck.ok) {
        return {
          ok: false,
          code: driveCheck.code,
          error: '仅支持本机磁盘文件，已跳过网络驱动器或未知磁盘路径'
        };
      }
    } else if (typeof driveChecker.isAllowedPosixPath === 'function') {
      const mountCheck = driveChecker.isAllowedPosixPath(parsed.filePath);
      if (!mountCheck.ok) {
        return {
          ok: false,
          code: mountCheck.code,
          error: '仅支持本机文件系统，已跳过网络挂载路径'
        };
      }
    }
  }

  const filePath = parsed.filePath;
  const walk = inspectPathComponentsNoFollow(filePath, { platform, lstatSync });
  if (!walk.ok) {
    const errorMap = {
      NOT_FOUND: '文件或文件夹不存在',
      ANCESTOR_SYMLINK_REJECTED: '路径经过符号链接或目录联接，为防止越界已拦截',
      NOT_A_DIRECTORY: '路径无效'
    };
    return {
      ok: false,
      code: walk.code,
      error: errorMap[walk.code] || '无法读取本地文件状态'
    };
  }

  const isSymlink = Boolean(walk.isSymlink);
  const lst = walk.stat;
  const isDirectory = !isSymlink && Boolean(lst.isDirectory());
  const origExt = extractFileExtension(filePath);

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
  if (isSymlink) {
    // Never follow leaf symlinks to remote/executable targets: force reveal if matched, otherwise stay native.
    if (finalAction === 'open' || finalAction === 'prompt') {
      finalAction = 'reveal';
      finalCategory = 'symlink';
      finalReason = 'symlink-forced-reveal';
    }
  } else if (finalAction === 'open') {
    if (isDirectory) {
      if (isBundleDirectoryExtension(origExt)) {
        finalAction = 'reveal';
        finalCategory = 'executable';
        finalReason = 'bundle-directory-forced-reveal';
      }
    } else {
      if (isHardForbiddenOpenExtension(origExt)) {
        finalAction = 'reveal';
        finalCategory = 'executable';
        finalReason = 'forced-reveal-runnable';
      } else if (!isApprovedOpenExtension(origExt, settings)) {
        finalAction = 'reveal';
        finalCategory = 'unapproved';
        finalReason = 'unapproved-ext-forced-reveal';
      } else if (platform !== 'win32' && typeof lst.mode === 'number' && (lst.mode & 0o111) !== 0) {
        finalAction = 'reveal';
        finalCategory = 'executable';
        finalReason = 'posix-exec-bit-forced-reveal';
      }
    }
  }

  return {
    ok: true,
    filePath,
    verifiedUri: toVerifiedFileUri(filePath, platform),
    isDirectory,
    isSymlink,
    extension: origExt,
    action: finalAction,
    category: finalCategory,
    reason: finalReason
  };
}
