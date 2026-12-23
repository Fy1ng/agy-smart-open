import { timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import { createServer } from 'node:http';
import {
  BUNDLE_DIRECTORY_EXTENSIONS,
  DOCUMENT_EXTENSIONS,
  EXECUTABLE_REVEAL_EXTENSIONS,
  HARD_FORBIDDEN_OPEN_EXTENSIONS,
  IMAGE_EXTENSIONS,
  MARKDOWN_EXTENSIONS,
  MEDIA_EXTENSIONS,
  PLAIN_TEXT_EXTENSIONS
} from './classifier.mjs';
import { sidecarPreloadCandidates } from './paths.mjs';
import { renderPanelHtml } from './sidecar-ui-html.mjs';

export { renderPanelHtml };

function loadPreloadJs(env = process.env) {
  for (const candidate of sidecarPreloadCandidates({ env })) {
    if (fs.existsSync(candidate)) {
      try { return fs.readFileSync(candidate, 'utf8'); } catch {}
    }
  }
  return '';
}

function readJsonBody(req, maxBytes = 16_384) {
  return new Promise((resolve, reject) => {
    let bytes = 0;
    const chunks = [];
    req.on('data', chunk => {
      bytes += chunk.length;
      if (bytes > maxBytes) {
        reject(Object.assign(new Error('Request body too large'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) { resolve({}); return; }
      try { resolve(JSON.parse(raw)); }
      catch { reject(Object.assign(new Error('Invalid JSON body'), { statusCode: 400 })); }
    });
    req.on('error', reject);
  });
}

export function isAllowedHostHeader(hostHeader, expectedPort) {
  const host = String(hostHeader || '').trim().toLowerCase();
  const pluginHost = `agy-powertools-mods-smart-open--smart-open-${expectedPort}`;
  return (
    host === `127.0.0.1:${expectedPort}` ||
    host === `localhost:${expectedPort}` ||
    host === `[::1]:${expectedPort}` ||
    host === '127.0.0.1' ||
    host === 'localhost' ||
    host === '[::1]' ||
    host === pluginHost ||
    host === `${pluginHost}:${expectedPort}`
  );
}

function isTokenAuthorized(req, expectedToken) {
  if (!expectedToken) return false;
  const raw = req.headers['x-sidecar-token'];
  const provided = Array.isArray(raw) ? raw[0] : (typeof raw === 'string' ? raw : '');
  if (!provided) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expectedToken, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function startSidecarWebUi({
  port = Number(process.env.ANTIGRAVITY_SIDECAR_WEB_PORT || -1),
  token = process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN || '',
  version = '1.1.0',
  settingsStore,
  getBridgeStatus,
  onSettingsChanged,
  env = process.env
} = {}) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    return Promise.resolve(async () => {});
  }
  const cleanToken = typeof token === 'string' ? token.trim() : '';
  const preloadJs = loadPreloadJs(env);

  function buildStatePayload() {
    return {
      version,
      settingsVersion: settingsStore.getVersion(),
      settings: settingsStore.get(),
      bridge: typeof getBridgeStatus === 'function' ? getBridgeStatus() : { connected: false, recentLogs: [] },
      builtinExtensions: {
        documents: [...DOCUMENT_EXTENSIONS],
        plainText: [...PLAIN_TEXT_EXTENSIONS],
        markdown: [...MARKDOWN_EXTENSIONS],
        images: [...IMAGE_EXTENSIONS],
        media: [...MEDIA_EXTENSIONS],
        executables: [...EXECUTABLE_REVEAL_EXTENSIONS],
        hardForbiddenOpen: [...HARD_FORBIDDEN_OPEN_EXTENSIONS],
        bundleDirectories: [...BUNDLE_DIRECTORY_EXTENSIONS]
      }
    };
  }

  let boundPort = port;

  const server = createServer(async (req, res) => {
    const reqUrl = new URL(req.url || '/', `http://127.0.0.1:${boundPort}`);

    if (!isAllowedHostHeader(req.headers.host, boundPort)) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'forbidden host' }));
      return;
    }

    if (req.method === 'GET' && reqUrl.pathname === '/favicon.ico') {
      res.writeHead(204, { 'Cache-Control': 'no-store' });
      res.end();
      return;
    }

    if (req.method === 'GET' && reqUrl.pathname === '/preload.js') {
      res.writeHead(200, {
        'Content-Type': 'application/javascript; charset=utf-8',
        'Cache-Control': 'no-store'
      });
      res.end(preloadJs);
      return;
    }

    if (req.method === 'GET' && (reqUrl.pathname === '/' || reqUrl.pathname === '/full')) {
      const mode = reqUrl.pathname === '/full' ? 'full' : 'aux';
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store'
      });
      res.end(renderPanelHtml({ version, mode }));
      return;
    }

    // All data APIs strictly require x-sidecar-token header (never query param).
    if (!isTokenAuthorized(req, cleanToken)) {
      res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'unauthorized' }));
      return;
    }

    if (req.method === 'GET' && reqUrl.pathname === '/api/state') {
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store'
      });
      res.end(JSON.stringify(buildStatePayload()));
      return;
    }

    if (req.method === 'POST' && (reqUrl.pathname === '/api/settings' || reqUrl.pathname === '/api/reset')) {
      const ct = String(req.headers['content-type'] || '').toLowerCase();
      if (!ct.includes('application/json')) {
        res.writeHead(415, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'JSON content-type required' }));
        return;
      }
      try {
        if (reqUrl.pathname === '/api/reset') {
          settingsStore.reset();
        } else {
          const body = await readJsonBody(req);
          settingsStore.set(body);
        }
        await onSettingsChanged?.();
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(buildStatePayload()));
      } catch (err) {
        const code = err?.statusCode || 400;
        res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: String(err?.message || err) }));
      }
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'not found' }));
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      boundPort = server.address().port;
      const close = () => new Promise(done => server.close(() => done()));
      close.port = boundPort;
      close.origin = `http://127.0.0.1:${boundPort}`;
      resolve(close);
    });
  });
}
