import { timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import { createServer } from 'node:http';
import {
  DOCUMENT_EXTENSIONS,
  EXECUTABLE_REVEAL_EXTENSIONS,
  IMAGE_EXTENSIONS,
  MARKDOWN_EXTENSIONS,
  MEDIA_EXTENSIONS,
  PLAIN_TEXT_EXTENSIONS
} from './classifier.mjs';
import { sidecarPreloadCandidates } from './paths.mjs';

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

function isAllowedHostHeader(hostHeader, expectedPort) {
  const host = String(hostHeader || '').trim().toLowerCase();
  return (
    host === `127.0.0.1:${expectedPort}` ||
    host === `localhost:${expectedPort}` ||
    host === `[::1]:${expectedPort}`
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

export function renderPanelHtml({ version = '' } = {}) {
  const safeVersion = String(version || '').replace(/[^0-9A-Za-z._-]/g, '');
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Smart Open</title>
  <script src="/preload.js"></script>
  <style>
    :root { color-scheme: light dark; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 14px;
      background: var(--background, #18181b);
      color: var(--foreground, #f4f4f5);
      font: 13px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    .stack { display: flex; flex-direction: column; gap: 12px; max-width: 680px; margin: 0 auto; }
    .card {
      border: 1px solid var(--border, rgba(127,127,127,0.22));
      background: var(--card, rgba(127,127,127,0.06));
      border-radius: 12px;
      padding: 13px 14px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .header-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
    .title-wrap { display: flex; align-items: center; gap: 8px; min-width: 0; }
    .dot { width: 9px; height: 9px; border-radius: 50%; background: #f59e0b; flex: none; }
    .dot[data-connected="true"] { background: #22c55e; }
    h1 { margin: 0; font-size: 14px; font-weight: 600; }
    h2 { margin: 0; font-size: 12px; font-weight: 600; letter-spacing: 0.02em; color: var(--muted-foreground, #a1a1aa); }
    .muted { font-size: 12px; color: var(--muted-foreground, #a1a1aa); margin: 0; }
    .tip {
      font-size: 12px;
      padding: 9px 11px;
      border-radius: 8px;
      background: var(--secondary, rgba(127,127,127,0.12));
      color: var(--foreground, inherit);
    }
    .row {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
      padding: 8px 10px;
      border-radius: 9px;
      border: 1px solid var(--border, rgba(127,127,127,0.15));
      background: var(--secondary, rgba(127,127,127,0.05));
    }
    .row.sub { margin-left: 16px; }
    .row-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .row-title { font-size: 12.5px; font-weight: 600; }
    .row-desc { font-size: 11.5px; color: var(--muted-foreground, #a1a1aa); word-break: break-word; }
    .row input[type="checkbox"] {
      width: 16px;
      height: 16px;
      margin-top: 2px;
      flex: none;
      accent-color: var(--primary, #2563eb);
      cursor: pointer;
    }
    .field { display: flex; flex-direction: column; gap: 4px; }
    .field label { font-size: 12px; font-weight: 600; }
    .field input[type="text"], .field select {
      width: 100%;
      padding: 7px 10px;
      border-radius: 8px;
      border: 1px solid var(--border, rgba(127,127,127,0.28));
      background: var(--background, transparent);
      color: var(--foreground, inherit);
      font: 12px/1.4 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    }
    .actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    button {
      appearance: none;
      border: 0;
      border-radius: 8px;
      padding: 7px 12px;
      font: 12px/1.3 inherit;
      font-weight: 600;
      cursor: pointer;
      background: var(--primary, #2563eb);
      color: var(--primary-foreground, #ffffff);
    }
    button.secondary {
      background: var(--secondary, rgba(127,127,127,0.18));
      color: var(--foreground, inherit);
    }
    button:disabled { opacity: 0.55; cursor: default; }
    .status-msg { font-size: 12px; color: var(--muted-foreground, #a1a1aa); }
    .log-list { display: flex; flex-direction: column; gap: 6px; }
    .log-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 6px 9px;
      border-radius: 7px;
      background: var(--secondary, rgba(127,127,127,0.08));
      font-size: 11.5px;
    }
    .log-main { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .pill {
      display: inline-block;
      padding: 1px 6px;
      border-radius: 999px;
      font-size: 10.5px;
      font-weight: 600;
      margin-right: 6px;
      background: var(--card, rgba(127,127,127,0.2));
    }
    .pill.reveal { color: #f59e0b; }
    .pill.open { color: #22c55e; }
    .pill.err { color: #ef4444; }
    .log-time { font-size: 11px; color: var(--muted-foreground, #a1a1aa); flex: none; font-variant-numeric: tabular-nums; }
  </style>
</head>
<body>
  <div class="stack">
    <div class="card">
      <div class="header-row">
        <div class="title-wrap">
          <span class="dot" id="conn-dot" data-connected="false"></span>
          <h1>Smart Open <span class="muted">v${safeVersion}</span></h1>
        </div>
        <label class="actions" style="font-size:12px;font-weight:600;cursor:pointer;">
          <input type="checkbox" id="toggle-enabled" />
          <span>启用智能单击打开</span>
        </label>
      </div>
      <p class="muted" id="conn-text">正在连接 Antigravity 窗口...</p>
      <div class="tip">按住 Alt / Ctrl / Shift 单击文件链接或文件树条目，可临时改用 Antigravity 内置页面打开。首次点击未列出后缀默认弹窗选择；可执行与安装包永不直接运行。</div>
    </div>

    <div class="card">
      <h2>分类行为规则</h2>
      <div class="field">
        <label for="select-unknown-action">未列出后缀的默认行为（如 .fy 或其他未归类格式）</label>
        <select id="select-unknown-action">
          <option value="prompt">首次点击弹窗选择（默认）</option>
          <option value="open">全部使用默认应用打开（高危可执行/脚本仍仅定位文件夹）</option>
          <option value="reveal">全部打开所在文件夹定位</option>
          <option value="native">保持 Antigravity 内置页面打开</option>
        </select>
      </div>
      <label class="row">
        <span class="row-text">
          <span class="row-title">办公与便携文档 -> 默认应用打开</span>
          <span class="row-desc" id="desc-documents"></span>
        </span>
        <input type="checkbox" id="cat-documents" />
      </label>
      <label class="row">
        <span class="row-text">
          <span class="row-title">纯文本文件 -> 默认应用打开</span>
          <span class="row-desc" id="desc-plainText"></span>
        </span>
        <input type="checkbox" id="cat-plainText" />
      </label>
      <label class="row">
        <span class="row-text">
          <span class="row-title">Markdown 文档 -> 默认应用打开</span>
          <span class="row-desc" id="desc-markdown"></span>
        </span>
        <input type="checkbox" id="cat-markdown" />
      </label>
      <label class="row">
        <span class="row-text">
          <span class="row-title">图片类文件 -> 默认应用打开</span>
          <span class="row-desc" id="desc-images"></span>
        </span>
        <input type="checkbox" id="cat-images" />
      </label>
      <label class="row">
        <span class="row-text">
          <span class="row-title">音频与视频文件 -> 默认应用打开</span>
          <span class="row-desc" id="desc-media"></span>
        </span>
        <input type="checkbox" id="cat-media" />
      </label>
      <label class="row">
        <span class="row-text">
          <span class="row-title">文件夹 -> 默认文件管理器直接打开</span>
          <span class="row-desc">对话中的本地文件夹链接单击直接打开（悬停后自动识别无后缀目录）。</span>
        </span>
        <input type="checkbox" id="cat-folders" />
      </label>
      <label class="row sub">
        <span class="row-text">
          <span class="row-title">文件树中的文件夹也单击直接打开</span>
          <span class="row-desc">默认关闭以保留侧栏展开/折叠目录体验；开启后点击目录名直接打开文件夹（点箭头仍可展开）。</span>
        </span>
        <input type="checkbox" id="toggle-tree-folders" />
      </label>
      <label class="row">
        <span class="row-text">
          <span class="row-title">可执行、脚本与安装包 -> 打开所在文件夹</span>
          <span class="row-desc" id="desc-executables"></span>
        </span>
        <input type="checkbox" id="cat-executables" />
      </label>
    </div>

    <div class="card">
      <h2>拦截范围与反馈</h2>
      <label class="row">
        <span class="row-text">
          <span class="row-title">拦截对话区文件与文件夹链接</span>
          <span class="row-desc">覆盖回答内容与用户消息中的本地 file:// 文件链接。</span>
        </span>
        <input type="checkbox" id="toggle-chat-links" />
      </label>
      <label class="row">
        <span class="row-text">
          <span class="row-title">拦截右侧文件树条目</span>
          <span class="row-desc">覆盖侧边文件列表中的本地文件条目（SSH 远程窗口自动跳过）。</span>
        </span>
        <input type="checkbox" id="toggle-file-tree" />
      </label>
      <label class="row">
        <span class="row-text">
          <span class="row-title">显示右下角轻量状态提示</span>
          <span class="row-desc">在触发外跳打开、安全降级定位或发生错误时显示短暂提示。</span>
        </span>
        <input type="checkbox" id="toggle-toast" />
      </label>
    </div>

    <div class="card">
      <h2>自定义后缀覆盖 (空格或逗号分隔)</h2>
      <div class="field">
        <label for="input-custom-open">追加「默认应用打开」后缀</label>
        <input type="text" id="input-custom-open" placeholder="例如: .zip, .7z, .fig (危险可执行后缀会被安全降级为打开文件夹)" />
      </div>
      <div class="field">
        <label for="input-custom-reveal">追加「打开所在文件夹」后缀</label>
        <input type="text" id="input-custom-reveal" placeholder="例如: .iso, .zip, .rar" />
      </div>
      <div class="field">
        <label for="input-always-native">始终保持 Antigravity 内置打开 (最高优先级)</label>
        <input type="text" id="input-always-native" placeholder="例如: .md, .svg" />
      </div>
      <div class="actions">
        <button type="button" id="btn-save-custom">保存自定义后缀</button>
        <button type="button" class="secondary" id="btn-reset">恢复默认设置</button>
        <span class="status-msg" id="save-feedback"></span>
      </div>
    </div>

    <div class="card">
      <div class="header-row">
        <h2>最近操作记录</h2>
        <button type="button" class="secondary" id="btn-refresh">刷新</button>
      </div>
      <div class="log-list" id="log-list"></div>
    </div>
  </div>

  <script>
    (() => {
      const injected = window.__ANTIGRAVITY_SIDECAR_CONFIG__;
      const rawSearch = typeof window.__ANTIGRAVITY_SIDECAR_SEARCH__ === 'string'
        ? window.__ANTIGRAVITY_SIDECAR_SEARCH__
        : location.search;
      const token = (injected && typeof injected.token === 'string' && injected.token)
        || new URLSearchParams(rawSearch).get('token')
        || '';

      const el = id => document.getElementById(id);
      const feedback = el('save-feedback');
      let saveChain = Promise.resolve();
      let customDirty = false;
      let customEditSeq = 0;

      function headers(isJson) {
        const h = {};
        if (token) h['x-sidecar-token'] = token;
        if (isJson) h['Content-Type'] = 'application/json';
        return h;
      }

      async function apiGet(path) {
        const res = await fetch(path, { method: 'GET', headers: headers(false) });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
        return data;
      }

      async function apiPost(path, body) {
        const res = await fetch(path, {
          method: 'POST',
          headers: headers(true),
          body: JSON.stringify(body || {})
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
        return data;
      }

      function renderLogs(logs) {
        const box = el('log-list');
        while (box.firstChild) box.removeChild(box.firstChild);
        if (!Array.isArray(logs) || !logs.length) {
          const empty = document.createElement('p');
          empty.className = 'muted';
          empty.textContent = '暂无拦截记录。单击符合规则的本地文件或文件夹后会显示在这里。';
          box.appendChild(empty);
          return;
        }
        for (const item of logs) {
          const row = document.createElement('div');
          row.className = 'log-item';
          const main = document.createElement('div');
          main.className = 'log-main';

          const pill = document.createElement('span');
          pill.className = 'pill ' + (item.status === 'submitted' ? (item.action === 'reveal' ? 'reveal' : 'open') : 'err');
          pill.textContent = item.status === 'submitted'
            ? (item.action === 'reveal' ? '定位文件夹' : '默认打开')
            : (item.status === 'blocked' ? '已拦截' : '失败');
          main.appendChild(pill);

          const label = document.createElement('span');
          label.textContent = (item.name || item.detail || item.code || '-') + (item.detail && item.name ? ' (' + item.detail + ')' : '');
          main.appendChild(label);

          const time = document.createElement('span');
          time.className = 'log-time';
          try {
            time.textContent = new Date(item.at).toLocaleTimeString([], { hour12: false });
          } catch {
            time.textContent = '';
          }

          row.appendChild(main);
          row.appendChild(time);
          box.appendChild(row);
        }
      }

      function applyState(data) {
        const bridge = data.bridge || {};
        const s = data.settings || {};
        const cats = s.categories || {};
        const builtins = data.builtinExtensions || {};

        el('conn-dot').setAttribute('data-connected', bridge.connected ? 'true' : 'false');
        if (bridge.connected) {
          const sshPart = bridge.sshSkippedWindows > 0 ? '，已自动跳过 ' + bridge.sshSkippedWindows + ' 个 SSH 窗口' : '';
          el('conn-text').textContent = '已接入 ' + bridge.attachedWindows + ' 个本地窗口 (CDP 端口 ' + bridge.debugPort + ')' + sshPart;
        } else {
          el('conn-text').textContent = bridge.lastError || '等待 Antigravity 本地调试端口就绪（建议通过带调试端口的方式启动或与 Powertools 搭配使用）。';
        }

        el('toggle-enabled').checked = s.enabled !== false;
        el('select-unknown-action').value = s.unknownExtensionAction || 'prompt';
        el('cat-documents').checked = cats.documents !== false;
        el('cat-plainText').checked = cats.plainText !== false;
        el('cat-markdown').checked = cats.markdown === true;
        el('cat-images').checked = cats.images !== false;
        el('cat-media').checked = cats.media !== false;
        el('cat-folders').checked = cats.folders !== false;
        el('toggle-tree-folders').checked = s.openFileTreeFolders === true;
        el('toggle-tree-folders').disabled = cats.folders === false;
        el('cat-executables').checked = cats.executables !== false;
        el('toggle-chat-links').checked = s.interceptChatLinks !== false;
        el('toggle-file-tree').checked = s.interceptFileTree !== false;
        el('toggle-toast').checked = s.showToast !== false;

        if (!customDirty) {
          if (document.activeElement !== el('input-custom-open')) {
            el('input-custom-open').value = (s.customOpenExtensions || []).join(', ');
          }
          if (document.activeElement !== el('input-custom-reveal')) {
            el('input-custom-reveal').value = (s.customRevealExtensions || []).join(', ');
          }
          if (document.activeElement !== el('input-always-native')) {
            el('input-always-native').value = (s.alwaysNativeExtensions || []).join(', ');
          }
        }

        el('desc-documents').textContent = (builtins.documents || []).join(' ');
        el('desc-plainText').textContent = (builtins.plainText || []).join(' ');
        el('desc-markdown').textContent = '默认关闭（保持在 Antigravity 内置页面打开）；勾选后改为默认应用打开：' + (builtins.markdown || []).join(' ');
        el('desc-images').textContent = (builtins.images || []).join(' ');
        el('desc-media').textContent = (builtins.media || []).join(' ');
        el('desc-executables').textContent = '不直接执行，安全定位到所在文件夹：' + (builtins.executables || []).join(' ');

        renderLogs(bridge.recentLogs || []);
      }

      async function refresh() {
        try {
          const data = await apiGet('/api/state');
          applyState(data);
        } catch (err) {
          el('conn-text').textContent = '状态读取失败: ' + err.message;
        }
      }

      function enqueueSave(task) {
        const next = saveChain.then(task, task);
        saveChain = next.catch(() => {});
        return next;
      }

      function savePatch(patch, okMsg, { clearCustomDirtySeq = null } = {}) {
        return enqueueSave(async () => {
          feedback.textContent = '保存中...';
          try {
            const data = await apiPost('/api/settings', patch);
            if (clearCustomDirtySeq !== null && clearCustomDirtySeq === customEditSeq) {
              customDirty = false;
            }
            applyState(data);
            feedback.textContent = okMsg || '已生效';
          } catch (err) {
            feedback.textContent = '保存失败: ' + err.message;
          }
        });
      }

      const bindBool = (id, toPatch) => {
        el(id).addEventListener('change', e => {
          void savePatch(toPatch(Boolean(e.target.checked)), '已实时同步到所有窗口');
        });
      };

      for (const inputId of ['input-custom-open', 'input-custom-reveal', 'input-always-native']) {
        el(inputId).addEventListener('input', () => {
          customDirty = true;
          customEditSeq += 1;
        });
      }

      bindBool('toggle-enabled', v => ({ enabled: v }));
      el('select-unknown-action').addEventListener('change', e => {
        void savePatch({ unknownExtensionAction: e.target.value }, '未列出后缀策略已同步到所有窗口');
      });
      bindBool('cat-documents', v => ({ categories: { documents: v } }));
      bindBool('cat-plainText', v => ({ categories: { plainText: v } }));
      bindBool('cat-markdown', v => ({ categories: { markdown: v } }));
      bindBool('cat-images', v => ({ categories: { images: v } }));
      bindBool('cat-media', v => ({ categories: { media: v } }));
      bindBool('cat-folders', v => ({ categories: { folders: v } }));
      bindBool('toggle-tree-folders', v => ({ openFileTreeFolders: v }));
      bindBool('cat-executables', v => ({ categories: { executables: v } }));
      bindBool('toggle-chat-links', v => ({ interceptChatLinks: v }));
      bindBool('toggle-file-tree', v => ({ interceptFileTree: v }));
      bindBool('toggle-toast', v => ({ showToast: v }));

      el('btn-save-custom').addEventListener('click', () => {
        const snapshotSeq = customEditSeq;
        void savePatch({
          customOpenExtensions: el('input-custom-open').value,
          customRevealExtensions: el('input-custom-reveal').value,
          alwaysNativeExtensions: el('input-always-native').value
        }, '自定义后缀已保存并生效', { clearCustomDirtySeq: snapshotSeq });
      });

      el('btn-reset').addEventListener('click', () => {
        void enqueueSave(async () => {
          feedback.textContent = '正在重置...';
          try {
            const data = await apiPost('/api/reset', {});
            customDirty = false;
            applyState(data);
            feedback.textContent = '已恢复默认配置';
          } catch (err) {
            feedback.textContent = '重置失败: ' + err.message;
          }
        });
      });

      el('btn-refresh').addEventListener('click', () => { void refresh(); });

      void refresh();
      setInterval(() => { if (!document.hidden) void refresh(); }, 5000);
    })();
  </script>
</body>
</html>`;
}

export function startSidecarWebUi({
  port = Number(process.env.ANTIGRAVITY_SIDECAR_WEB_PORT || -1),
  token = process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN || '',
  version = '1.0.0',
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
        executables: [...EXECUTABLE_REVEAL_EXTENSIONS]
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

    if (req.method === 'GET' && reqUrl.pathname === '/preload.js') {
      res.writeHead(200, {
        'Content-Type': 'application/javascript; charset=utf-8',
        'Cache-Control': 'no-store'
      });
      res.end(preloadJs);
      return;
    }

    if (req.method === 'GET' && reqUrl.pathname === '/') {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store'
      });
      res.end(renderPanelHtml({ version }));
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
