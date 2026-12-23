import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { createSettingsStore } from '../lib/settings.mjs';
import { renderPanelHtml, startSidecarWebUi } from '../lib/sidecar-ui.mjs';

function rawRequest({ port, method = 'GET', reqPath = '/', headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: reqPath, headers }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch {}
        resolve({ status: res.statusCode, text, json, headers: res.headers });
      });
    });
    req.on('error', reject);
    if (body !== null) req.write(body);
    req.end();
  });
}

test('sidecar web UI enforces header-only token auth, JSON POST, dual views (/ and /full), proxied Host compatibility, valid JS, and zero innerHTML', async () => {
  for (const mode of ['aux', 'full']) {
    const html = renderPanelHtml({ version: '1.1.0', mode });
    assert.equal(html.includes(`data-mode="${mode}"`), true, `expected data-mode=${mode}`);
    assert.equal(html.includes('innerHTML'), false, 'HTML must not use innerHTML');
    assert.equal(html.includes('outerHTML'), false, 'HTML must not use outerHTML');
    assert.equal(html.includes('insertAdjacentHTML'), false, 'HTML must not use insertAdjacentHTML');
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
    assert.equal(scripts.length, 1, 'expected exactly one inline script block');
    assert.doesNotThrow(() => new vm.Script(scripts[0][1]), `inline script must parse cleanly in mode=${mode}`);
  }

  const sidecarManifest = JSON.parse(
    fs.readFileSync(new URL('../sidecars/smart-open/sidecar.json', import.meta.url), 'utf8')
  );
  const views = sidecarManifest.ui_config?.views || [];
  assert.ok(views.some(v => v.path === '/' && v.entrypoint === 'SIDECAR_UI_ENTRYPOINT_AUX_PANE'));
  assert.ok(views.some(v => v.path === '/full' && v.entrypoint === 'SIDECAR_UI_ENTRYPOINT_SIDEBAR'));

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smart-open-ui-'));
  const store = createSettingsStore(tmpDir);
  let broadcastCalls = 0;
  const token = 'test-secret-token-abcdef123456';

  const close = await startSidecarWebUi({
    port: 0,
    token,
    version: '1.0.0',
    settingsStore: store,
    getBridgeStatus: () => ({ connected: true, attachedWindows: 1, debugPort: 9222, recentLogs: [] }),
    onSettingsChanged: async () => { broadcastCalls += 1; }
  });

  try {
    const port = close.port;
    const validHost = `127.0.0.1:${port}`;

    // 1. Proxied Antigravity plugin:// and gateway Host headers load static views cleanly; APIs still require header token
    for (const hostHeader of [
      `agy-powertools-mods-smart-open--smart-open-${port}`,
      '127.0.0.1:57766',
      'localhost'
    ]) {
      const pageRes = await rawRequest({ port, reqPath: '/full', headers: { Host: hostHeader } });
      assert.equal(pageRes.status, 200, `expected 200 for /full with Host=${hostHeader}`);
      const unauthApi = await rawRequest({ port, reqPath: '/api/state', headers: { Host: hostHeader } });
      assert.equal(unauthApi.status, 401, `expected 401 without token for Host=${hostHeader}`);
      const authApi = await rawRequest({
        port,
        reqPath: '/api/state',
        headers: { Host: hostHeader, 'x-sidecar-token': token }
      });
      assert.equal(authApi.status, 200, `expected 200 with valid token for Host=${hostHeader}`);
    }

    // 2. Missing token or query-param-only token -> 401
    const noToken = await rawRequest({ port, reqPath: '/api/state', headers: { Host: validHost } });
    assert.equal(noToken.status, 401);

    const queryOnly = await rawRequest({
      port,
      reqPath: `/api/state?token=${encodeURIComponent(token)}`,
      headers: { Host: validHost }
    });
    assert.equal(queryOnly.status, 401, 'API must reject query-string token');

    // 3. Valid header token -> 200; both / (aux) and /full (sidebar) render cleanly
    const auxRes = await rawRequest({ port, reqPath: '/', headers: { Host: validHost } });
    assert.equal(auxRes.status, 200);
    assert.equal(auxRes.text.includes('data-mode="aux"'), true);

    const fullRes = await rawRequest({ port, reqPath: '/full', headers: { Host: validHost } });
    assert.equal(fullRes.status, 200);
    assert.equal(fullRes.text.includes('data-mode="full"'), true);

    const iconRes = await rawRequest({ port, reqPath: '/favicon.ico', headers: { Host: validHost } });
    assert.equal(iconRes.status, 204);

    const stateRes = await rawRequest({
      port,
      reqPath: '/api/state',
      headers: { Host: validHost, 'x-sidecar-token': token }
    });
    assert.equal(stateRes.status, 200);
    assert.equal(stateRes.json.settings.enabled, true);
    assert.equal(stateRes.json.settings.categories.markdown, false);
    assert.deepEqual(stateRes.json.builtinExtensions.markdown, ['.md', '.markdown']);
    assert.equal(Array.isArray(stateRes.json.builtinExtensions.hardForbiddenOpen), true);
    assert.equal(stateRes.json.builtinExtensions.hardForbiddenOpen.includes('.py'), true);
    assert.equal(Array.isArray(stateRes.json.builtinExtensions.bundleDirectories), true);
    assert.equal(stateRes.json.bridge.attachedWindows, 1);

    // 4. Non-JSON POST -> 415
    const badType = await rawRequest({
      port,
      method: 'POST',
      reqPath: '/api/settings',
      headers: { Host: validHost, 'x-sidecar-token': token, 'Content-Type': 'text/plain' },
      body: '{"enabled":false}'
    });
    assert.equal(badType.status, 415);

    // 5. Valid settings update persists & broadcasts (including unknownExtensionAction)
    const postRes = await rawRequest({
      port,
      method: 'POST',
      reqPath: '/api/settings',
      headers: { Host: validHost, 'x-sidecar-token': token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ openFileTreeFolders: true, unknownExtensionAction: 'open', alwaysNativeExtensions: '.md, .svg' })
    });
    assert.equal(postRes.status, 200);
    assert.equal(postRes.json.settings.openFileTreeFolders, true);
    assert.equal(postRes.json.settings.unknownExtensionAction, 'open');
    assert.deepEqual(postRes.json.settings.alwaysNativeExtensions, ['.md', '.svg']);
    assert.equal(broadcastCalls, 1);

    // 5b. Invalid unknownExtensionAction rejected with 400
    const badUnknown = await rawRequest({
      port,
      method: 'POST',
      reqPath: '/api/settings',
      headers: { Host: validHost, 'x-sidecar-token': token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ unknownExtensionAction: 'run-anything' })
    });
    assert.equal(badUnknown.status, 400);

    // 6. Reset restores defaults & broadcasts
    const resetRes = await rawRequest({
      port,
      method: 'POST',
      reqPath: '/api/reset',
      headers: { Host: validHost, 'x-sidecar-token': token, 'Content-Type': 'application/json' },
      body: '{}'
    });
    assert.equal(resetRes.status, 200);
    assert.equal(resetRes.json.settings.openFileTreeFolders, false);
    assert.equal(resetRes.json.settings.unknownExtensionAction, 'prompt');
    assert.equal(broadcastCalls, 2);

    // 7. No file-open HTTP endpoint exposed -> 404
    const noOpen = await rawRequest({
      port,
      method: 'POST',
      reqPath: '/api/open',
      headers: { Host: validHost, 'x-sidecar-token': token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ uri: 'file:///C:/a.pdf' })
    });
    assert.equal(noOpen.status, 404);
  } finally {
    await close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
