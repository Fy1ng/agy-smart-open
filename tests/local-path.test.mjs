import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import {
  createDriveTypeChecker,
  parseStrictLocalFileUri,
  probeLocalUriForHover,
  verifyAndClassifyTarget
} from '../lib/local-path.mjs';
import { DEFAULT_SETTINGS } from '../lib/settings.mjs';

test('parseStrictLocalFileUri rejects UNC, WSL, LAN/IP hosts, ADS, quotes, traversal, and ambiguous anchors', () => {
  const rejectedWin = [
    ['https://example.com/a.pdf', 'NON_FILE_PROTOCOL'],
    ['file://server/share/doc.pdf', 'REMOTE_HOST_REJECTED'],
    ['file:////server/share/doc.pdf', 'REMOTE_OR_UNC_REJECTED'],
    ['file:///\\\\server\\share\\doc.pdf', 'REMOTE_OR_UNC_REJECTED'],
    ['file://192.168.1.10/share/doc.pdf', 'REMOTE_HOST_REJECTED'],
    ['file://wsl.localhost/Ubuntu/home/u/a.pdf', 'REMOTE_HOST_REJECTED'],
    ['file://wsl$/Ubuntu/home/u/a.pdf', 'REMOTE_HOST_REJECTED'],
    ['file:///home/user/doc.pdf', 'NOT_LOCAL_WINDOWS_DRIVE'],
    ['file:///C:/dir/doc.pdf:evil.exe', 'NTFS_ADS_REJECTED'],
    ['file:///C:/dir/bad%22quote.pdf', 'INVALID_CHARS'],
    ['file:///C:/dir/../secret.pdf', 'PATH_TRAVERSAL_REJECTED'],
    ['file:///C:/dir/%2e%2e/secret.pdf', 'PATH_TRAVERSAL_REJECTED'],
    ['file:///C:/dir/NUL.txt', 'WINDOWS_RESERVED_NAME'],
    ['file:///C:/dir/doc.md:10#L11', 'AMBIGUOUS_ANCHOR'],
    ['file:///C:/dir/doc.pdf?download=1', 'QUERY_NOT_SUPPORTED']
  ];
  for (const [uri, expectedCode] of rejectedWin) {
    const res = parseStrictLocalFileUri(uri, { platform: 'win32' });
    assert.equal(res.ok, false, `must reject ${uri}`);
    assert.equal(res.code, expectedCode, `unexpected code for ${uri}: ${res.code}`);
  }
});

test('parseStrictLocalFileUri handles line anchors, literal %23, spaces, commas, & and CJK paths', () => {
  const withHash = parseStrictLocalFileUri('file:///C:/Docs/plan.md#L12-L20', { platform: 'win32' });
  assert.equal(withHash.ok, true);
  assert.equal(withHash.filePath, 'C:\\Docs\\plan.md');

  const withColon = parseStrictLocalFileUri('file:///C:/Docs/plan.md:42:3', { platform: 'win32' });
  assert.equal(withColon.ok, true);
  assert.equal(withColon.filePath, 'C:\\Docs\\plan.md');

  const withEncodedHash = parseStrictLocalFileUri('file:///C:/Docs/report%23L10.pdf', { platform: 'win32' });
  assert.equal(withEncodedHash.ok, true);
  assert.equal(withEncodedHash.filePath, 'C:\\Docs\\report#L10.pdf');

  const special = parseStrictLocalFileUri('file:///C:/%E6%96%87%E6%A1%A3/a,b%20%26%20100%25.pdf', { platform: 'win32' });
  assert.equal(special.ok, true);
  assert.equal(special.filePath, 'C:\\文档\\a,b & 100%.pdf');
});

test('mapped network drive is rejected BEFORE any lstat call (zero network probe)', () => {
  let lstatCalled = false;
  const checker = createDriveTypeChecker({
    platform: 'win32',
    probeDriveTypes: () => ({ C: 'Fixed', Z: 'Network' })
  });

  const hoverRes = probeLocalUriForHover('file:///Z:/shared/folder', {
    platform: 'win32',
    driveChecker: checker,
    lstatSync: () => { lstatCalled = true; throw new Error('must not be called'); }
  });
  assert.equal(hoverRes.ok, false);
  assert.equal(hoverRes.code, 'NON_LOCAL_DRIVE');
  assert.equal(lstatCalled, false);

  const verifyRes = verifyAndClassifyTarget('file:///Z:/shared/doc.pdf', {
    platform: 'win32',
    driveChecker: checker,
    settings: DEFAULT_SETTINGS,
    lstatSync: () => { lstatCalled = true; throw new Error('must not be called'); }
  });
  assert.equal(verifyRes.ok, false);
  assert.equal(verifyRes.code, 'NON_LOCAL_DRIVE');
  assert.equal(lstatCalled, false);
});

test('verifyAndClassifyTarget validates real temp files and directories with special characters', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smart-open-test-'));
  try {
    const subDir = path.join(tmpDir, '中文 目录 & 测试');
    fs.mkdirSync(subDir, { recursive: true });
    const pdfFile = path.join(subDir, 'a,b & 100%.pdf');
    const exeFile = path.join(subDir, 'installer.exe');
    const tsFile = path.join(subDir, 'index.ts');
    fs.writeFileSync(pdfFile, 'pdf-placeholder');
    fs.writeFileSync(exeFile, 'exe-placeholder');
    fs.writeFileSync(tsFile, 'export const x = 1;');

    const checker = createDriveTypeChecker({
      platform: process.platform,
      probeDriveTypes: () => ({ [tmpDir.slice(0, 1).toUpperCase()]: 'Fixed' })
    });

    const pdfRes = verifyAndClassifyTarget(pathToFileURL(pdfFile).href, {
      source: 'chat',
      settings: DEFAULT_SETTINGS,
      driveChecker: checker
    });
    assert.equal(pdfRes.ok, true);
    assert.equal(pdfRes.action, 'open');
    assert.equal(pdfRes.isDirectory, false);

    const exeRes = verifyAndClassifyTarget(pathToFileURL(exeFile).href, {
      source: 'chat',
      settings: DEFAULT_SETTINGS,
      driveChecker: checker
    });
    assert.equal(exeRes.ok, true);
    assert.equal(exeRes.action, 'reveal');

    const dirRes = verifyAndClassifyTarget(pathToFileURL(subDir).href, {
      source: 'chat',
      settings: DEFAULT_SETTINGS,
      driveChecker: checker
    });
    assert.equal(dirRes.ok, true);
    assert.equal(dirRes.action, 'open');
    assert.equal(dirRes.isDirectory, true);

    const tsPromptRes = verifyAndClassifyTarget(pathToFileURL(tsFile).href, {
      source: 'chat',
      settings: DEFAULT_SETTINGS,
      driveChecker: checker
    });
    assert.equal(tsPromptRes.ok, true);
    assert.equal(tsPromptRes.action, 'prompt');

    const tsOpenAllRes = verifyAndClassifyTarget(pathToFileURL(tsFile).href, {
      source: 'chat',
      settings: { ...DEFAULT_SETTINGS, unknownExtensionAction: 'open' },
      driveChecker: checker
    });
    assert.equal(tsOpenAllRes.ok, true);
    assert.equal(tsOpenAllRes.action, 'open');

    const tsNativeRes = verifyAndClassifyTarget(pathToFileURL(tsFile).href, {
      source: 'chat',
      settings: { ...DEFAULT_SETTINGS, unknownExtensionAction: 'native' },
      driveChecker: checker
    });
    assert.equal(tsNativeRes.ok, true);
    assert.equal(tsNativeRes.action, 'native');

    const hoverDir = probeLocalUriForHover(pathToFileURL(subDir).href, { driveChecker: checker });
    assert.equal(hoverDir.ok, true);
    assert.equal(hoverDir.isDirectory, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('component-wise no-follow lstat rejects ancestor symlinks, leaf symlinks, and POSIX network mounts BEFORE touching remote targets', () => {
  const checker = createDriveTypeChecker({
    platform: 'win32',
    probeDriveTypes: () => ({ C: 'Fixed', Z: 'Network' })
  });

  // Case 1: Ancestor symlink ("C:\work\netlink") stops walk immediately before ever touching child "doc.pdf"
  const ancestorCalls = [];
  const ancestorLstat = p => {
    ancestorCalls.push(p);
    if (p === 'C:\\work') return { isSymbolicLink: () => false, isDirectory: () => true };
    if (p === 'C:\\work\\netlink') return { isSymbolicLink: () => true, isDirectory: () => false };
    throw new Error('MUST NOT touch descendant below ancestor symlink: ' + p);
  };
  const ancHover = probeLocalUriForHover('file:///C:/work/netlink/sub/folder', {
    platform: 'win32',
    driveChecker: checker,
    lstatSync: ancestorLstat
  });
  assert.equal(ancHover.ok, false);
  assert.equal(ancHover.code, 'ANCESTOR_SYMLINK_REJECTED');
  assert.deepEqual(ancestorCalls, ['C:\\work', 'C:\\work\\netlink']);

  ancestorCalls.length = 0;
  const ancVerify = verifyAndClassifyTarget('file:///C:/work/netlink/doc.pdf', {
    platform: 'win32',
    source: 'chat',
    settings: DEFAULT_SETTINGS,
    driveChecker: checker,
    lstatSync: ancestorLstat
  });
  assert.equal(ancVerify.ok, false);
  assert.equal(ancVerify.code, 'ANCESTOR_SYMLINK_REJECTED');
  assert.deepEqual(ancestorCalls, ['C:\\work', 'C:\\work\\netlink']);

  // Case 2: Leaf symlink "C:\work\doc.pdf" (e.g. pointing to payload.exe or SMB) -> forced reveal WITHOUT ever calling realpath/stat!
  const leafCalls = [];
  const leafVerify = verifyAndClassifyTarget('file:///C:/work/doc.pdf', {
    platform: 'win32',
    source: 'chat',
    settings: DEFAULT_SETTINGS,
    driveChecker: checker,
    lstatSync: p => {
      leafCalls.push(p);
      if (p === 'C:\\work') return { isSymbolicLink: () => false, isDirectory: () => true };
      if (p === 'C:\\work\\doc.pdf') return { isSymbolicLink: () => true, isDirectory: () => false };
      throw new Error('unexpected lstat: ' + p);
    }
  });
  assert.equal(leafVerify.ok, true);
  assert.equal(leafVerify.action, 'reveal');
  assert.equal(leafVerify.reason, 'symlink-forced-reveal');
  assert.deepEqual(leafCalls, ['C:\\work', 'C:\\work\\doc.pdf']);

  // Case 3: POSIX network mount (including duplicate slashes, local mount nested under network ancestor, and probe failure) rejected BEFORE lstat
  let posixLstatCalled = false;
  const posixChecker = createDriveTypeChecker({
    platform: 'linux',
    probePosixMounts: () => [
      { mountPoint: '/', fsType: 'ext4' },
      { mountPoint: '/mnt/nas', fsType: 'cifs' },
      { mountPoint: '/mnt/nas/local-bind', fsType: 'ext4' }
    ]
  });
  for (const uri of [
    'file:///mnt/nas/reports/q4.pdf',
    'file:////mnt//nas//reports/q4.pdf',
    'file:///mnt//nas/reports/q4.pdf',
    'file:///mnt/nas/local-bind/q4.pdf'
  ]) {
    const res = verifyAndClassifyTarget(uri, {
      platform: 'linux',
      source: 'chat',
      settings: DEFAULT_SETTINGS,
      driveChecker: posixChecker,
      lstatSync: () => { posixLstatCalled = true; throw new Error('must not touch network mount'); }
    });
    assert.equal(res.ok, false, `must reject ${uri}`);
  }
  assert.equal(posixLstatCalled, false);

  const failingPosixChecker = createDriveTypeChecker({
    platform: 'linux',
    probePosixMounts: () => null
  });
  const mountFailRes = verifyAndClassifyTarget('file:///tmp/report.pdf', {
    platform: 'linux',
    source: 'chat',
    settings: DEFAULT_SETTINGS,
    driveChecker: failingPosixChecker,
    lstatSync: () => { posixLstatCalled = true; throw new Error('must fail closed when mount probe fails'); }
  });
  assert.equal(mountFailRes.ok, false);
  assert.equal(mountFailRes.code, 'MOUNT_PROBE_UNAVAILABLE');
  assert.equal(posixLstatCalled, false);

  // Case 3b: Expired Windows drive cache whose refresh fails MUST NOT reuse stale drive allowlist
  let driveCall = 0;
  const expiringWinChecker = createDriveTypeChecker({
    platform: 'win32',
    env: { SystemDrive: 'C:' },
    ttlMs: -1,
    probeDriveTypes: () => (++driveCall === 1 ? { C: 'Fixed', E: 'Removable' } : null)
  });
  assert.deepEqual(expiringWinChecker.getAllowedLocalDrives(), ['C', 'E']);
  assert.deepEqual(expiringWinChecker.getAllowedLocalDrives(), ['C']);
  assert.equal(expiringWinChecker.isAllowedLocalDrive('E', { forAutoProbe: false }).ok, false);

  // Case 4: POSIX executable bit on local ext4 file -> forced reveal
  const posixExec = verifyAndClassifyTarget('file:///Users/dev/readme.pdf', {
    platform: 'darwin',
    source: 'chat',
    settings: DEFAULT_SETTINGS,
    driveChecker: createDriveTypeChecker({ platform: 'darwin', probePosixMounts: () => [{ mountPoint: '/', fsType: 'apfs' }] }),
    lstatSync: p => {
      if (p === '/Users' || p === '/Users/dev') return { isSymbolicLink: () => false, isDirectory: () => true, mode: 0o755 };
      if (p === '/Users/dev/readme.pdf') return { isSymbolicLink: () => false, isDirectory: () => false, mode: 0o755 };
      throw new Error('unexpected lstat: ' + p);
    }
  });
  assert.equal(posixExec.ok, true);
  assert.equal(posixExec.action, 'reveal');
  assert.equal(posixExec.reason, 'posix-exec-bit-forced-reveal');
});
