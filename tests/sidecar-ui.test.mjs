import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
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

test('sidecar web UI enforces header-only token auth, Host validation, JSON POST, and never uses innerHTML', async () => {
  const html = renderPanelHtml({ version: '1.0.0' });
  assert.equal(html.includes('innerHTML'), false, 'HTML must not use innerHTML');
  assert.equal(html.includes('outerHTML'), false, 'HTML must not use outerHTML');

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

    // 1. Forbidden Host header (DNS rebinding) -> 403
    const badHost = await rawRequest({
      port,
      reqPath: '/api/state',
      headers: { Host: `evil.example:${port}`, 'x-sidecar-token': token }
    });
    assert.equal(badHost.status, 403);

    // 2. Missing token or query-param-only token -> 401
    const noToken = await rawRequest({ port, reqPath: '/api/state', headers: { Host: validHost } });
    assert.equal(noToken.status, 401);

    const queryOnly = await rawRequest({
      port,
      reqPath: `/api/state?token=${encodeURIComponent(token)}`,
      headers: { Host: validHost }
    });
    assert.equal(queryOnly.status, 401, 'API must reject query-string token');

    // 3. Valid header token -> 200
    const stateRes = await rawRequest({
      port,
      reqPath: '/api/state',
      headers: { Host: validHost, 'x-sidecar-token': token }
    });
    assert.equal(stateRes.status, 200);
    assert.equal(stateRes.json.settings.enabled, true);
    assert.equal(stateRes.json.settings.categories.markdown, false);
    assert.deepEqual(stateRes.json.builtinExtensions.markdown, ['.md', '.markdown']);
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
