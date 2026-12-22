import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { buildOsLaunchSpec, cleanGuiEnv, executeOsAction } from '../lib/os-opener.mjs';

function makeFakeSpawn({ failWith = null, closeCode = 0 } = {}) {
  const calls = [];
  const spawnFn = (command, args, options) => {
    calls.push({ command, args, options });
    const child = new EventEmitter();
    child.unref = () => { child.unrefCalled = true; };
    child.kill = () => {};
    queueMicrotask(() => {
      if (failWith) {
        child.emit('error', failWith);
      } else {
        child.emit('spawn');
        child.emit('close', closeCode);
      }
    });
    return child;
  };
  spawnFn.calls = calls;
  return spawnFn;
}

test('cleanGuiEnv strips Electron/Antigravity internal variables while preserving system vars', () => {
  const cleaned = cleanGuiEnv({
    PATH: 'C:\\Windows\\System32',
    SystemRoot: 'C:\\Windows',
    ELECTRON_RUN_AS_NODE: '1',
    NODE_OPTIONS: '--inspect',
    NODE_USE_ENV_PROXY: '0',
    ANTIGRAVITY_SIDECAR_UI_TOKEN: 'secret',
    AGY_POWERTOOLS_VERSION: '2.20.17'
  });
  assert.equal(cleaned.PATH, 'C:\\Windows\\System32');
  assert.equal(cleaned.SystemRoot, 'C:\\Windows');
  assert.equal('ELECTRON_RUN_AS_NODE' in cleaned, false);
  assert.equal('NODE_OPTIONS' in cleaned, false);
  assert.equal('ANTIGRAVITY_SIDECAR_UI_TOKEN' in cleaned, false);
  assert.equal('AGY_POWERTOOLS_VERSION' in cleaned, false);
});

test('Windows Explorer spec quotes comma/space/CJK/&/% paths verbatim and handles root vs trailing slashes', () => {
  const env = { SystemRoot: 'C:\\Windows', ELECTRON_RUN_AS_NODE: '1' };

  const openComma = buildOsLaunchSpec({
    action: 'open',
    filePath: 'C:\\文档\\a,b&100%.pdf',
    platform: 'win32',
    env
  });
  assert.equal(openComma.command, 'C:\\Windows\\explorer.exe');
  assert.deepEqual(openComma.args, ['"C:\\文档\\a,b&100%.pdf"']);
  assert.equal(openComma.options.windowsVerbatimArguments, true);
  assert.equal(openComma.options.shell, false);
  assert.equal('ELECTRON_RUN_AS_NODE' in openComma.options.env, false);

  const revealExe = buildOsLaunchSpec({
    action: 'reveal',
    filePath: 'C:\\My Folder\\setup,v2.exe\\',
    platform: 'win32',
    env
  });
  assert.deepEqual(revealExe.args, ['/select,"C:\\My Folder\\setup,v2.exe"']);
  assert.equal(revealExe.options.windowsVerbatimArguments, true);

  const rootOpen = buildOsLaunchSpec({
    action: 'open',
    filePath: 'C:\\',
    isDirectory: true,
    platform: 'win32',
    env
  });
  assert.deepEqual(rootOpen.args, ['"C:\\"']);

  assert.throws(() => buildOsLaunchSpec({
    action: 'reveal',
    filePath: 'C:\\bad"quote\\a.exe',
    platform: 'win32',
    env
  }), /不安全字符/);
});

test('reveal prefers nativeReveal, falls back to OS reveal (never open), and reports spawn errors', async () => {
  const spawnOk = makeFakeSpawn();
  let nativeUriSeen = '';
  const nativeRes = await executeOsAction({
    action: 'reveal',
    filePath: 'C:\\bin\\tool.exe',
    verifiedUri: 'file:///C:/bin/tool.exe',
    platform: 'win32',
    env: { SystemRoot: 'C:\\Windows' },
    spawnProcess: spawnOk,
    nativeReveal: async uri => { nativeUriSeen = uri; return true; }
  });
  assert.equal(nativeRes.ok, true);
  assert.equal(nativeRes.method, 'electron-native-reveal');
  assert.equal(nativeUriSeen, 'file:///C:/bin/tool.exe');
  assert.equal(spawnOk.calls.length, 0);

  // Native reveal throws -> fallback must still be explorer /select, NEVER open.
  const spawnFallback = makeFakeSpawn();
  const fbRes = await executeOsAction({
    action: 'reveal',
    filePath: 'C:\\bin\\tool.exe',
    verifiedUri: 'file:///C:/bin/tool.exe',
    platform: 'win32',
    env: { SystemRoot: 'C:\\Windows' },
    spawnProcess: spawnFallback,
    nativeReveal: async () => { throw new Error('native unavailable'); }
  });
  assert.equal(fbRes.ok, true);
  assert.equal(fbRes.action, 'reveal');
  assert.equal(fbRes.method, 'explorer-reveal');
  assert.deepEqual(spawnFallback.calls[0].args, ['/select,"C:\\bin\\tool.exe"']);

  // Spawn failure must reject (never claim success).
  const spawnFail = makeFakeSpawn({ failWith: new Error('ENOENT') });
  await assert.rejects(() => executeOsAction({
    action: 'open',
    filePath: 'C:\\docs\\a.pdf',
    platform: 'win32',
    env: { SystemRoot: 'C:\\Windows' },
    spawnProcess: spawnFail
  }), /ENOENT/);
});

test('macOS and Linux specs use /usr/bin/open -R and FileManager1 with honest parent-dir degradation', async () => {
  const macReveal = buildOsLaunchSpec({ action: 'reveal', filePath: '/Users/a/tool.dmg', platform: 'darwin' });
  assert.equal(macReveal.command, '/usr/bin/open');
  assert.deepEqual(macReveal.args, ['-R', '/Users/a/tool.dmg']);

  // Linux gdbus fails -> falls back to xdg-open parent dir and marks degradedToParentDir: true
  const calls = [];
  const linuxSpawn = (cmd, args, opts) => {
    calls.push({ cmd, args, opts });
    const child = new EventEmitter();
    child.unref = () => {};
    child.kill = () => {};
    queueMicrotask(() => {
      if (cmd === 'gdbus') child.emit('error', new Error('gdbus missing'));
      else child.emit('spawn');
    });
    return child;
  };
  const linuxRes = await executeOsAction({
    action: 'reveal',
    filePath: '/home/u/Downloads/app.AppImage',
    verifiedUri: 'file:///home/u/Downloads/app.AppImage',
    platform: 'linux',
    spawnProcess: linuxSpawn
  });
  assert.equal(linuxRes.ok, true);
  assert.equal(linuxRes.method, 'xdg-open-parent-dir');
  assert.equal(linuxRes.degradedToParentDir, true);
  assert.equal(calls[1].cmd, 'xdg-open');
  assert.deepEqual(calls[1].args, ['/home/u/Downloads']);
});
