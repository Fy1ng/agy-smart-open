import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { classifyWindowProbe, createCdpSmartOpenBridge, isAllowedLoopbackCdpUrl, isAntigravityPageTarget, readDebugPort } from '../lib/cdp-bridge.mjs';
import { createDriveTypeChecker } from '../lib/local-path.mjs';
import { createSettingsStore } from '../lib/settings.mjs';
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

test('applyPromptChoice persists extension rules safely, derives ext server-side, and enforces runnable ceiling', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'smart-open-prompt-'));
  try {
    const dataDir = path.join(tmp, 'data');
    const fyFile = path.join(tmp, 'demo.fy');
    const pyFile = path.join(tmp, 'script.py');
    const tsFile = path.join(tmp, 'module.ts');
    fs.writeFileSync(fyFile, 'fy-content');
    fs.writeFileSync(pyFile, 'print(1)');
    fs.writeFileSync(tsFile, 'export const a = 1;');

    const store = createSettingsStore(dataDir);
    const executed = [];
    const checker = createDriveTypeChecker({
      platform: process.platform,
      probeDriveTypes: () => ({ [tmp.slice(0, 1).toUpperCase()]: 'Fixed' })
    });

    const bridge = createCdpSmartOpenBridge({
      settingsStore: store,
      driveChecker: checker,
      executeAction: async req => {
        executed.push(req);
        return { ok: true, submitted: true, action: req.action, method: 'test-exec', degradedToParentDir: false };
      }
    });

    // 1. addExtOpen for .fy (ignores bogus client-supplied ext field, derives .fy from URI)
    const rFy = await bridge._applyPromptChoiceForTest({
      choice: 'addExtOpen',
      uri: pathToFileURL(fyFile).href,
      ext: '.pdf'
    });
    assert.equal(rFy.ok, true);
    assert.equal(rFy.action, 'open');
    assert.deepEqual(store.get().customOpenExtensions, ['.fy']);
    assert.equal(executed.length, 1);
    assert.equal(executed[0].action, 'open');

    // 2. addExtOpen for hard-forbidden .py -> forced into customRevealExtensions and only reveals!
    const rPy = await bridge._applyPromptChoiceForTest({
      choice: 'addExtOpen',
      uri: pathToFileURL(pyFile).href
    });
    assert.equal(rPy.ok, true);
    assert.equal(rPy.action, 'reveal');
    assert.equal(store.get().customOpenExtensions.includes('.py'), false);
    assert.equal(store.get().customRevealExtensions.includes('.py'), true);
    assert.equal(executed[1].action, 'reveal');

    // 3. openAllUnknown sets unknownExtensionAction='open' and opens .ts directly
    const rAll = await bridge._applyPromptChoiceForTest({
      choice: 'openAllUnknown',
      uri: pathToFileURL(tsFile).href
    });
    assert.equal(rAll.ok, true);
    assert.equal(rAll.action, 'open');
    assert.equal(store.get().unknownExtensionAction, 'open');
    assert.equal(executed[2].action, 'open');

    // 4. addExtNative moves .fy into alwaysNativeExtensions without launching OS app
    const rNat = await bridge._applyPromptChoiceForTest({
      choice: 'addExtNative',
      uri: pathToFileURL(fyFile).href
    });
    assert.equal(rNat.ok, true);
    assert.equal(rNat.action, 'native');
    assert.equal(store.get().alwaysNativeExtensions.includes('.fy'), true);
    assert.equal(store.get().customOpenExtensions.includes('.fy'), false);
    assert.equal(executed.length, 3);

    // 5. saveCustomPatch rejects disallowed fields like "enabled" when no allowed field provided
    const rBad = await bridge._applyPromptChoiceForTest({
      choice: 'saveCustomPatch',
      patch: { enabled: false }
    });
    assert.equal(rBad.ok, false);
    assert.equal(store.get().enabled, true);

    // 6. Concurrent edits across two windows: different fields merge cleanly, same-field conflict is rejected!
    const baseVer = store.getVersion();
    store.set({ alwaysNativeExtensions: ['.sketch'] }); // Window B saves alwaysNativeExtensions
    const mergeOk = await bridge._applyPromptChoiceForTest({
      choice: 'saveCustomPatch',
      basePolicyVersion: baseVer,
      patch: { customOpenExtensions: ['.blend'] }
    });
    assert.equal(mergeOk.ok, true);
    assert.deepEqual(store.get().alwaysNativeExtensions, ['.sketch'], 'Window B rule must be preserved');
    assert.deepEqual(store.get().customOpenExtensions, ['.blend']);

    const sameFieldConflict = await bridge._applyPromptChoiceForTest({
      choice: 'saveCustomPatch',
      basePolicyVersion: baseVer,
      patch: { alwaysNativeExtensions: ['.old'] }
    });
    assert.equal(sameFieldConflict.ok, false);
    assert.equal(sameFieldConflict.code, 'SETTINGS_CONFLICT');
    assert.deepEqual(store.get().alwaysNativeExtensions, ['.sketch'], 'conflicting stale write must not overwrite');

    // 6b. Two windows open .fy prompt at same baseVersion: Window A picks addExtNative, Window B's stale addExtOpen / openAllUnknown MUST reject without launching!
    const modalBaseVer = store.getVersion();
    const execBefore = executed.length;
    const winA = await bridge._applyPromptChoiceForTest({
      choice: 'addExtNative',
      uri: pathToFileURL(fyFile).href,
      basePolicyVersion: modalBaseVer
    });
    assert.equal(winA.ok, true);
    assert.equal(store.get().alwaysNativeExtensions.includes('.fy'), true);

    const winBAddOpen = await bridge._applyPromptChoiceForTest({
      choice: 'addExtOpen',
      uri: pathToFileURL(fyFile).href,
      basePolicyVersion: modalBaseVer
    });
    assert.equal(winBAddOpen.ok, false);
    assert.equal(winBAddOpen.code, 'SETTINGS_CONFLICT');
    assert.equal(store.get().alwaysNativeExtensions.includes('.fy'), true);
    assert.equal(executed.length, execBefore, 'stale conflicting addExtOpen must not launch OS app');

    const winBOpenAll = await bridge._applyPromptChoiceForTest({
      choice: 'openAllUnknown',
      uri: pathToFileURL(fyFile).href,
      basePolicyVersion: modalBaseVer
    });
    assert.equal(winBOpenAll.ok, false);
    assert.equal(winBOpenAll.code, 'SETTINGS_CONFLICT');
    assert.equal(executed.length, execBefore, 'stale conflicting openAllUnknown must not launch OS app');

    // 7. openAllUnknown without valid local URI or on network drive is rejected BEFORE mutating settings
    const beforeUnknown = store.set({ unknownExtensionAction: 'prompt' }).unknownExtensionAction;
    assert.equal(beforeUnknown, 'prompt');
    const missingUriAll = await bridge._applyPromptChoiceForTest({ choice: 'openAllUnknown' });
    assert.equal(missingUriAll.ok, false);
    assert.equal(store.get().unknownExtensionAction, 'prompt');
    const netAll = await bridge._applyPromptChoiceForTest({
      choice: 'openAllUnknown',
      uri: 'file:///Z:/remote/demo.fy'
    });
    assert.equal(netAll.ok, false);
    assert.equal(store.get().unknownExtensionAction, 'prompt', 'network target must never mutate settings');

    // 8. Disk write failure during settingsStore.set returns structured error without throwing or launching OS app
    const failingStore = {
      get: () => store.get(),
      getVersion: () => store.getVersion(),
      getKeyVersion: k => store.getKeyVersion(k),
      set: () => { throw new Error('ENOSPC: no space left on device'); }
    };
    let launchedOnFail = 0;
    const failBridge = createCdpSmartOpenBridge({
      settingsStore: failingStore,
      driveChecker: checker,
      executeAction: async () => { launchedOnFail += 1; return { ok: true }; }
    });
    for (const req of [
      { choice: 'addExtOpen', uri: pathToFileURL(fyFile).href },
      { choice: 'openAllUnknown', uri: pathToFileURL(fyFile).href },
      { choice: 'addExtNative', uri: pathToFileURL(fyFile).href }
    ]) {
      const failRes = await failBridge._applyPromptChoiceForTest(req);
      assert.equal(failRes.ok, false);
      assert.equal(failRes.code, 'SETTINGS_SAVE_FAILED');
    }
    assert.equal(launchedOnFail, 0, 'must never launch OS app when settings persistence fails');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('applyPromptChoice addExtReveal persists customRevealExtensions, derives ext server-side, and guards conflicts/network/save failures', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'smart-open-reveal-choice-'));
  try {
    const dataDir = path.join(tmp, 'data');
    const fyFile = path.join(tmp, 'package.fy');
    fs.writeFileSync(fyFile, 'fy-payload');

    const store = createSettingsStore(dataDir);
    store.set({ customOpenExtensions: ['.fy'] });
    const executed = [];
    const checker = createDriveTypeChecker({
      platform: process.platform,
      probeDriveTypes: () => ({ [tmp.slice(0, 1).toUpperCase()]: 'Fixed' })
    });
    const bridge = createCdpSmartOpenBridge({
      settingsStore: store,
      driveChecker: checker,
      executeAction: async req => {
        executed.push(req);
        return { ok: true, submitted: true, action: req.action, method: 'test-exec', degradedToParentDir: false };
      }
    });

    // 1. addExtReveal ignores bogus client ext, moves .fy out of customOpenExtensions into customRevealExtensions, and executes reveal
    const rReveal = await bridge._applyPromptChoiceForTest({
      choice: 'addExtReveal',
      uri: pathToFileURL(fyFile).href,
      ext: '.pdf',
      basePolicyVersion: store.getVersion()
    });
    assert.equal(rReveal.ok, true);
    assert.equal(rReveal.action, 'reveal');
    assert.equal(rReveal.extension, '.fy');
    assert.deepEqual(store.get().customRevealExtensions, ['.fy']);
    assert.deepEqual(store.get().customOpenExtensions, []);
    assert.equal(executed.length, 1);
    assert.equal(executed[0].action, 'reveal');

    // 2. Stale basePolicyVersion conflict rejects without overwriting or executing
    const staleVer = store.getVersion();
    store.set({ alwaysNativeExtensions: ['.fy'], customRevealExtensions: [] });
    const rConflict = await bridge._applyPromptChoiceForTest({
      choice: 'addExtReveal',
      uri: pathToFileURL(fyFile).href,
      basePolicyVersion: staleVer
    });
    assert.equal(rConflict.ok, false);
    assert.equal(rConflict.code, 'SETTINGS_CONFLICT');
    assert.deepEqual(store.get().alwaysNativeExtensions, ['.fy']);
    assert.deepEqual(store.get().customRevealExtensions, []);
    assert.equal(executed.length, 1);

    // 3. Network drive target is rejected before mutating settings
    const rNet = await bridge._applyPromptChoiceForTest({
      choice: 'addExtReveal',
      uri: 'file:///Z:/remote/package.fy',
      basePolicyVersion: store.getVersion()
    });
    assert.equal(rNet.ok, false);
    assert.deepEqual(store.get().customRevealExtensions, []);
    assert.equal(executed.length, 1);

    // 4. Settings write failure returns SETTINGS_SAVE_FAILED without launching explorer
    let launchedOnFail = 0;
    const failBridge = createCdpSmartOpenBridge({
      settingsStore: {
        get: () => store.get(),
        getVersion: () => store.getVersion(),
        getKeyVersion: k => store.getKeyVersion(k),
        set: () => { throw new Error('EACCES: permission denied'); }
      },
      driveChecker: checker,
      executeAction: async () => { launchedOnFail += 1; return { ok: true }; }
    });
    const rFail = await failBridge._applyPromptChoiceForTest({
      choice: 'addExtReveal',
      uri: pathToFileURL(fyFile).href,
      basePolicyVersion: store.getVersion()
    });
    assert.equal(rFail.ok, false);
    assert.equal(rFail.code, 'SETTINGS_SAVE_FAILED');
    assert.equal(launchedOnFail, 0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
