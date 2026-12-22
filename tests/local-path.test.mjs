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

    const tsRes = verifyAndClassifyTarget(pathToFileURL(tsFile).href, {
      source: 'chat',
      settings: DEFAULT_SETTINGS,
      driveChecker: checker
    });
    assert.equal(tsRes.ok, true);
    assert.equal(tsRes.action, 'native');

    const hoverDir = probeLocalUriForHover(pathToFileURL(subDir).href, { driveChecker: checker });
    assert.equal(hoverDir.ok, true);
    assert.equal(hoverDir.isDirectory, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('symlink disguising executable as .pdf or pointing to network drive is strictly blocked from open', () => {
  const checker = createDriveTypeChecker({
    platform: 'win32',
    probeDriveTypes: () => ({ C: 'Fixed', Z: 'Network' })
  });

  // Case 1: doc.pdf is a symlink to payload.exe -> forced reveal
  const evilSymlink = verifyAndClassifyTarget('file:///C:/work/doc.pdf', {
    platform: 'win32',
    source: 'chat',
    settings: DEFAULT_SETTINGS,
    driveChecker: checker,
    lstatSync: () => ({ isSymbolicLink: () => true, isDirectory: () => false }),
    realpathSync: () => 'C:\\work\\payload.exe',
    statSync: () => ({ isDirectory: () => false, mode: 0o644 })
  });
  assert.equal(evilSymlink.ok, true);
  assert.equal(evilSymlink.action, 'reveal');
  assert.equal(evilSymlink.reason, 'forced-reveal-runnable');

  // Case 2: doc.pdf is a symlink escaping to mapped network drive Z: -> rejected outright
  const netEscape = verifyAndClassifyTarget('file:///C:/work/doc.pdf', {
    platform: 'win32',
    source: 'chat',
    settings: DEFAULT_SETTINGS,
    driveChecker: checker,
    lstatSync: () => ({ isSymbolicLink: () => true, isDirectory: () => false }),
    realpathSync: () => 'Z:\\remote\\doc.pdf',
    statSync: () => ({ isDirectory: () => false, mode: 0o644 })
  });
  assert.equal(netEscape.ok, false);
  assert.equal(netEscape.code, 'NON_LOCAL_DRIVE');

  // Case 3: POSIX executable bit on an otherwise custom-opened file -> forced reveal
  const posixExec = verifyAndClassifyTarget('file:///Users/dev/readme.pdf', {
    platform: 'darwin',
    source: 'chat',
    settings: DEFAULT_SETTINGS,
    lstatSync: () => ({ isSymbolicLink: () => false, isDirectory: () => false }),
    realpathSync: () => '/Users/dev/readme.pdf',
    statSync: () => ({ isDirectory: () => false, mode: 0o755 })
  });
  assert.equal(posixExec.ok, true);
  assert.equal(posixExec.action, 'reveal');
  assert.equal(posixExec.reason, 'posix-exec-bit-forced-reveal');
});
