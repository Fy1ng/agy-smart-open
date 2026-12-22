import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { classifyWindowProbe, isAllowedLoopbackCdpUrl, isAntigravityPageTarget, readDebugPort } from '../lib/cdp-bridge.mjs';
import { installPlugin } from '../scripts/install.mjs';
import { uninstallPlugin } from '../scripts/uninstall.mjs';

test('CDP target filter allows only local Antigravity page targets matching expected debug port', () => {
  assert.equal(isAllowedLoopbackCdpUrl('ws://127.0.0.1:57764/devtools/page/1', 57764), true);
  assert.equal(isAllowedLoopbackCdpUrl('ws://127.0.0.1:9999/devtools/page/1', 57764), false);
  assert.equal(isAllowedLoopbackCdpUrl('ws://evil.com:57764/devtools/page/1', 57764), false);
  assert.equal(isAllowedLoopbackCdpUrl('wss://127.0.0.1:57764/devtools/page/1', 57764), false);

  assert.equal(isAntigravityPageTarget({
    type: 'page',
    title: 'Demo - Antigravity',
    url: 'http://127.0.0.1:57766/c/123',
    webSocketDebuggerUrl: 'ws://127.0.0.1:57764/devtools/page/1'
  }, 57764), true);

  // Reject DevTools window, remote URL, iframe/worker target, or mismatched port
  assert.equal(isAntigravityPageTarget({
    type: 'page',
    title: 'DevTools - Antigravity',
    url: 'http://127.0.0.1:57766/',
    webSocketDebuggerUrl: 'ws://127.0.0.1:57764/devtools/page/2'
  }, 57764), false);
  assert.equal(isAntigravityPageTarget({
    type: 'page',
    title: 'Demo - Antigravity',
    url: 'https://remote.example.com/c/123',
    webSocketDebuggerUrl: 'ws://127.0.0.1:57764/devtools/page/3'
  }, 57764), false);
  assert.equal(isAntigravityPageTarget({
    type: 'iframe',
    title: 'Demo - Antigravity',
    url: 'http://127.0.0.1:57766/',
    webSocketDebuggerUrl: 'ws://127.0.0.1:57764/devtools/page/4'
  }, 57764), false);
});

test('classifyWindowProbe accepts local sshRemote.kind=local windows and rejects ssh/remote/non-loopback windows', () => {
  const localWin = classifyWindowProbe({
    isLoopback: true,
    hasSshObject: true,
    sshKind: 'local',
    sshHost: '',
    titleIndicatesSsh: false,
    canReveal: true,
    title: 'Workspace - Antigravity'
  });
  assert.equal(localWin.isLocal, true);
  assert.equal(localWin.isRemoteSsh, false);
  assert.equal(localWin.canReveal, true);

  // Remote SSH window via sshKind
  assert.equal(classifyWindowProbe({
    isLoopback: true, hasSshObject: true, sshKind: 'ssh', sshHost: 'prod', titleIndicatesSsh: false
  }).isLocal, false);

  // Remote window via currentHost even if kind is local
  assert.equal(classifyWindowProbe({
    isLoopback: true, hasSshObject: true, sshKind: 'local', sshHost: 'dev-server', titleIndicatesSsh: false
  }).isLocal, false);

  // Unknown sshRemote kind fails closed
  assert.equal(classifyWindowProbe({
    isLoopback: true, hasSshObject: true, sshKind: 'remote-container', sshHost: '', titleIndicatesSsh: false
  }).isLocal, false);

  // Non-loopback origin or SSH title fails closed
  assert.equal(classifyWindowProbe({
    isLoopback: false, hasSshObject: false, sshKind: '', sshHost: '', titleIndicatesSsh: false
  }).isLocal, false);
  assert.equal(classifyWindowProbe({
    isLoopback: true, hasSshObject: true, sshKind: 'local', sshHost: '', titleIndicatesSsh: true
  }).isLocal, false);
});

test('readDebugPort parses DevToolsActivePort and install/uninstall scripts copy regular files cleanly', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'smart-open-inst-'));
  try {
    const portFile = path.join(tmp, 'DevToolsActivePort');
    fs.writeFileSync(portFile, '57764\n/devtools/browser/abc\n', 'utf8');
    assert.equal(readDebugPort(portFile), 57764);

    const installTarget = path.join(tmp, 'plugins', 'agy-powertools-mods-smart-open');
    const dataDir = path.join(tmp, 'plugin_data', 'agy-powertools-mods-smart-open');
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(path.join(dataDir, 'settings.json'), '{}', 'utf8');

    const installed = installPlugin({ targetDir: installTarget });
    assert.equal(installed.skippedSelf, false);
    assert.equal(fs.existsSync(path.join(installTarget, 'plugin.json')), true);
    assert.equal(fs.existsSync(path.join(installTarget, 'sidecars', 'smart-open', 'sidecar.json')), true);
    assert.equal(fs.lstatSync(path.join(installTarget, 'plugin.json')).isSymbolicLink(), false);
    assert.ok(fs.statSync(path.join(installTarget, 'plugin.json')).size <= 32 * 1024);

    // Re-installing in place cleans stale files without requiring root rmdir.
    const staleFile = path.join(installTarget, 'lib', 'stale-old-file.mjs');
    fs.writeFileSync(staleFile, '// stale', 'utf8');
    installPlugin({ targetDir: installTarget });
    assert.equal(fs.existsSync(staleFile), false);

    uninstallPlugin({ targetDir: installTarget, dataDir, purgeData: false });
    assert.equal(fs.existsSync(installTarget), false);
    assert.equal(fs.existsSync(dataDir), true);

    uninstallPlugin({ targetDir: installTarget, dataDir, purgeData: true });
    assert.equal(fs.existsSync(dataDir), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('installPlugin refuses symlink/junction target root, subdirectory, and destination file without mutating outside directories', t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'smart-open-sym-'));
  try {
    const outsideDir = path.join(tmp, 'outside-other-plugin');
    fs.mkdirSync(outsideDir, { recursive: true });
    const sentinel = path.join(outsideDir, 'precious.txt');
    fs.writeFileSync(sentinel, 'do-not-touch', 'utf8');

    const linkType = process.platform === 'win32' ? 'junction' : 'dir';

    // 1. Target root itself is a junction/symlink -> refused, outsideDir untouched
    const rootLink = path.join(tmp, 'target-root-link');
    fs.symlinkSync(outsideDir, rootLink, linkType);
    assert.throws(() => installPlugin({ targetDir: rootLink }), /symlink|junction/i);
    assert.deepEqual(fs.readdirSync(outsideDir), ['precious.txt']);
    assert.equal(fs.readFileSync(sentinel, 'utf8'), 'do-not-touch');

    // 2. Existing target subdirectory "lib" is a junction/symlink -> refused, outsideDir untouched
    const targetSub = path.join(tmp, 'target-sub-link');
    fs.mkdirSync(targetSub, { recursive: true });
    fs.symlinkSync(outsideDir, path.join(targetSub, 'lib'), linkType);
    assert.throws(() => installPlugin({ targetDir: targetSub }), /symlink|junction/i);
    assert.deepEqual(fs.readdirSync(outsideDir), ['precious.txt']);
    assert.equal(fs.readFileSync(sentinel, 'utf8'), 'do-not-touch');

    // 3. Existing target file "plugin.json" is a symlink -> refused if platform allows file symlinks
    const targetFile = path.join(tmp, 'target-file-link');
    fs.mkdirSync(targetFile, { recursive: true });
    let createdFileLink = false;
    try {
      fs.symlinkSync(sentinel, path.join(targetFile, 'plugin.json'), 'file');
      createdFileLink = true;
    } catch {
      // Unprivileged Windows accounts may lack SeCreateSymbolicLinkPrivilege for file symlinks; directory junctions above still verified.
    }
    if (createdFileLink) {
      assert.throws(() => installPlugin({ targetDir: targetFile }), /symlink|junction/i);
      assert.equal(fs.readFileSync(sentinel, 'utf8'), 'do-not-touch');
    } else {
      t.diagnostic('file symlink sub-check skipped: Windows SeCreateSymbolicLinkPrivilege unavailable; root & subdirectory junction checks passed');
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
