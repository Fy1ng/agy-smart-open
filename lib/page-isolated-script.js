(() => {
  const BRIDGE_KEY = '__agySmartOpenBridge';
  const DISPATCH_BINDING = '__agySmartOpenDispatch';
  const PROBE_EVENT = 'ptmod-smart-open:probe-tree';
  const PROBE_ATTR_PREFIX = 'data-ptmod-so-probe-';
  const HOVER_CACHE_TTL_MS = 5000;
  const HOVER_CACHE_MAX = 128;

  if (globalThis[BRIDGE_KEY]?.dispose) {
    try { globalThis[BRIDGE_KEY].dispose(); } catch {}
  }

  let disposed = false;
  let policy = null;
  let generation = 0;
  let leaseExpiresAt = 0;
  let reqSeq = 0;
  let toastTimer = null;
  let toastEl = null;
  let activePromptCleanup = null;
  let activePromptId = 0;

  const pendingReplies = new Map();
  const hoverCache = new Map(); // uri -> { isDirectory, ok, expiresAt }
  const hoverInFlight = new Set();

  const CHAT_CONTAINER_SEL = '[data-testid="agent-response"], [data-testid="user-input-step"]';
  const FILE_LINK_SEL = 'a[href^="file://"], [data-uri^="file://"]';
  const EXCLUDE_ANCESTOR_SEL = [
    '[contenteditable="true"]',
    'input',
    'textarea',
    '[data-testid="agent-input-box"]',
    'button[data-tab-id]',
    '[role="tab"]',
    '[role="menu"]',
    '[role="menuitem"]',
    '[data-agy-powertools-root]',
    '[data-agy-ext-root]',
    '[data-agy-office-preview]',
    '[data-ptmod-smart-open-root]'
  ].join(', ');

  const TREE_TOGGLE_SEL = [
    '[aria-label*="expand" i]',
    '[aria-label*="collapse" i]',
    '[aria-label*="展开"]',
    '[aria-label*="折叠"]',
    '[data-testid*="chevron" i]',
    '[data-testid*="toggle" i]',
    '[data-testid*="expand" i]'
  ].join(', ');

  const SAFE_EXT_RE = /^\.[a-z0-9][a-z0-9+-]{0,23}$/;
  const HASH_LINE_RE = /^(?:L\d+(?:(?:C|:)\d+)?(?:-L?\d+(?:(?:C|:)\d+)?)?|\d+(?:-\d+)?)$/i;
  const COLON_LINE_RE = /(?::|%3a)(\d+)(?:(?::|%3a)(\d+))?(?:-(\d+)(?:(?::|%3a)(\d+))?)?$/i;
  const DOC_HEADING_EXT_RE = /\.(?:md|markdown|html?|rst|adoc|pdf)$/i;
  const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;

  function randomNonce() {
    if (globalThis.crypto?.getRandomValues) {
      const bytes = new Uint8Array(12);
      globalThis.crypto.getRandomValues(bytes);
      return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    }
    return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  }

  function hasColonLineSuffix(uriWithoutHash) {
    const qIdx = uriWithoutHash.indexOf('?');
    const pathPart = qIdx >= 0 ? uriWithoutHash.slice(0, qIdx) : uriWithoutHash;
    const slashIdx = Math.max(pathPart.lastIndexOf('/'), pathPart.lastIndexOf('\\'));
    const base = slashIdx >= 0 ? pathPart.slice(slashIdx + 1) : pathPart;
    const m = base.match(COLON_LINE_RE);
    return Boolean(m && m.index > 0);
  }

  function stripColonLineSuffix(uriWithoutHash) {
    const qIdx = uriWithoutHash.indexOf('?');
    const pathPart = qIdx >= 0 ? uriWithoutHash.slice(0, qIdx) : uriWithoutHash;
    const queryPart = qIdx >= 0 ? uriWithoutHash.slice(qIdx) : '';
    const slashIdx = Math.max(pathPart.lastIndexOf('/'), pathPart.lastIndexOf('\\'));
    const dirPart = slashIdx >= 0 ? pathPart.slice(0, slashIdx + 1) : '';
    const base = slashIdx >= 0 ? pathPart.slice(slashIdx + 1) : pathPart;
    const m = base.match(COLON_LINE_RE);
    if (!m || m.index <= 0) return uriWithoutHash;
    return `${dirPart}${base.slice(0, m.index)}${queryPart}`;
  }

  function parseCandidateLocalUri(rawUri) {
    if (typeof rawUri !== 'string') return null;
    const trimmed = rawUri.trim();
    if (!trimmed || trimmed.length > 4096 || !/^file:/i.test(trimmed)) return null;
    if (
      /^file:\/\/\/\/+/i.test(trimmed) ||
      /^file:\/\/\/(?:\\\\|%5c%5c|%2f%2f)/i.test(trimmed) ||
      /^file:\/\/\/[?.]\\/i.test(trimmed)
    ) {
      return null;
    }

    let working = trimmed;
    const hashIdx = working.indexOf('#');
    if (hashIdx >= 0) {
      const before = working.slice(0, hashIdx);
      const frag = working.slice(hashIdx + 1);
      if (hasColonLineSuffix(before)) return null;
      let decodedFrag = frag;
      try { decodedFrag = decodeURIComponent(frag); } catch { return null; }
      const okAnchor = HASH_LINE_RE.test(decodedFrag) ||
        (DOC_HEADING_EXT_RE.test(before) && /^[^/\\#?.]+$/.test(decodedFrag));
      if (!okAnchor) return null;
      working = before;
    } else {
      working = stripColonLineSuffix(working);
    }

    const rawAfterScheme = working.replace(/^file:\/{0,3}/i, '');
    let decodedRawForDotCheck = rawAfterScheme;
    try { decodedRawForDotCheck = decodeURIComponent(rawAfterScheme); } catch { return null; }
    if (decodedRawForDotCheck.split(/[\\/]/).some(s => s === '.' || s === '..')) return null;

    let parsed;
    try { parsed = new URL(working); } catch { return null; }
    if (parsed.protocol !== 'file:' || parsed.search || parsed.username || parsed.password || parsed.port) return null;
    const host = (parsed.hostname || '').trim().toLowerCase();
    if (host && host !== 'localhost') return null;

    let decodedPath;
    try { decodedPath = decodeURIComponent(parsed.pathname); } catch { return null; }
    if (CONTROL_CHAR_RE.test(decodedPath) || decodedPath.includes('"')) return null;
    const segs = decodedPath.split(/[\\/]/);
    if (segs.some(s => s === '.' || s === '..')) return null;

    // Platform drive / POSIX mount admission check BEFORE cancelling click!
    const isWin = /win/i.test(String(navigator?.platform || navigator?.userAgent || ''));
    if (isWin) {
      if (!/^\/[a-zA-Z]:(?:\/|$)/.test(decodedPath)) return null;
      if (decodedPath.slice(3).includes(':')) return null;
      const driveLetter = decodedPath.slice(1, 2).toUpperCase();
      if (Array.isArray(policy?.allowedLocalDrives) && !policy.allowedLocalDrives.includes(driveLetter)) {
        return null;
      }
    } else if (policy?.posixMountPolicy) {
      if (policy.posixMountPolicy.ready !== true) return null;
      const mounts = Array.isArray(policy.posixMountPolicy.mounts) ? policy.posixMountPolicy.mounts : [];
      if (!mounts.length) return null;
      const collapsed = decodedPath.replace(/\/+/g, '/');
      const norm = collapsed === '/' ? '/' : collapsed.replace(/\/+$/, '');
      if (!norm.startsWith('/')) return null;
      const parts = norm.split('/').filter(Boolean);
      const prefixes = ['/'];
      let cur = '';
      for (const seg of parts) {
        cur = `${cur}/${seg}`;
        prefixes.push(cur);
      }
      for (const prefix of prefixes) {
        let best = null;
        for (const m of mounts) {
          const mp = m.mountPoint;
          const hit = mp === '/' ? prefix.startsWith('/') : (prefix === mp || prefix.startsWith(`${mp}/`));
          if (hit && (!best || mp.length > best.mountPoint.length)) best = m;
        }
        if (best && best.isNetwork) return null;
      }
    }

    const trailingSlashHint = /\/$/.test(decodedPath) && !(isWin && /^\/[a-zA-Z]:\/$/.test(decodedPath));
    return {
      uri: trimmed,
      decodedPath,
      trailingSlashHint
    };
  }

  function extractBaseName(decodedPath) {
    const clean = String(decodedPath || '').replace(/[\\/]+$/, '');
    const idx = Math.max(clean.lastIndexOf('/'), clean.lastIndexOf('\\'));
    return idx >= 0 ? clean.slice(idx + 1) : clean;
  }

  function extractExtension(decodedPath) {
    const base = extractBaseName(decodedPath).replace(/[. ]+$/, '');
    if (!base || base === '.' || base === '..') return '';
    const dot = base.lastIndexOf('.');
    if (dot <= 0) return '';
    const ext = base.slice(dot).toLowerCase();
    return SAFE_EXT_RE.test(ext) ? ext : '';
  }

  function classifyLocal({ decodedPath, isDirectory, source }) {
    if (!policy || !policy.enabled) return { action: 'native', reason: 'disabled', extension: '' };
    if (source === 'chat' && !policy.interceptChatLinks) return { action: 'native', reason: 'chat-disabled', extension: '' };
    if (source === 'fileTree' && !policy.interceptFileTree) return { action: 'native', reason: 'tree-disabled', extension: '' };

    const ext = extractExtension(decodedPath);
    const cats = policy.categories || {};
    const builtin = policy.builtin || {};
    const alwaysNative = new Set(policy.alwaysNativeExtensions || []);
    const customReveal = new Set(policy.customRevealExtensions || []);
    const customOpen = new Set(policy.customOpenExtensions || []);
    const bundleDirs = new Set(builtin.bundleDirectories || []);
    const hardForbidden = new Set(builtin.hardForbiddenOpen || []);
    const execReveal = new Set(builtin.executables || []);
    const docs = new Set(builtin.documents || []);
    const plain = new Set(builtin.plainText || []);
    const markdown = new Set(builtin.markdown || []);
    const images = new Set(builtin.images || []);
    const media = new Set(builtin.media || []);

    if (isDirectory && bundleDirs.has(ext)) {
      if (alwaysNative.has(ext)) return { action: 'native', reason: 'always-native', extension: ext };
      if (customReveal.has(ext) || cats.executables || customOpen.has(ext)) {
        return { action: 'reveal', reason: 'bundle-directory-reveal', extension: ext };
      }
      return { action: 'native', reason: 'executables-disabled', extension: ext };
    }

    if (isDirectory) {
      if (!cats.folders) return { action: 'native', reason: 'folders-disabled', extension: ext };
      if (source === 'fileTree' && !policy.openFileTreeFolders) {
        return { action: 'native', reason: 'file-tree-folder-preserved', extension: ext };
      }
      return { action: 'open', reason: 'folder-default-open', extension: ext };
    }

    if (!ext) return { action: 'native', reason: 'no-extension', extension: '' };
    if (alwaysNative.has(ext)) return { action: 'native', reason: 'always-native', extension: ext };
    if (customReveal.has(ext)) return { action: 'reveal', reason: 'custom-reveal', extension: ext };
    if (cats.executables && execReveal.has(ext)) return { action: 'reveal', reason: 'executable-reveal', extension: ext };
    if (customOpen.has(ext)) {
      if (hardForbidden.has(ext)) return { action: 'reveal', reason: 'forced-reveal-runnable', extension: ext };
      return { action: 'open', reason: 'custom-open', extension: ext };
    }
    if (docs.has(ext)) {
      return cats.documents
        ? { action: 'open', reason: 'document-open', extension: ext }
        : { action: 'native', reason: 'category-disabled', extension: ext };
    }
    if (plain.has(ext)) {
      return cats.plainText
        ? { action: 'open', reason: 'plaintext-open', extension: ext }
        : { action: 'native', reason: 'category-disabled', extension: ext };
    }
    if (markdown.has(ext)) {
      return cats.markdown === true
        ? { action: 'open', reason: 'markdown-open', extension: ext }
        : { action: 'native', reason: 'category-disabled', extension: ext };
    }
    if (images.has(ext)) {
      return cats.images
        ? { action: 'open', reason: 'image-open', extension: ext }
        : { action: 'native', reason: 'category-disabled', extension: ext };
    }
    if (media.has(ext)) {
      return cats.media
        ? { action: 'open', reason: 'media-open', extension: ext }
        : { action: 'native', reason: 'category-disabled', extension: ext };
    }
    if (execReveal.has(ext)) {
      return { action: 'native', reason: 'category-disabled', extension: ext };
    }

    const unknownAction = policy.unknownExtensionAction || 'prompt';
    if (unknownAction === 'open') {
      if (hardForbidden.has(ext)) {
        return { action: 'reveal', reason: 'forced-reveal-runnable', extension: ext };
      }
      return { action: 'open', reason: 'unknown-default-open', extension: ext };
    }
    if (unknownAction === 'reveal') {
      return { action: 'reveal', reason: 'unknown-default-reveal', extension: ext };
    }
    if (unknownAction === 'prompt') {
      return {
        action: 'prompt',
        reason: 'unknown-prompt',
        extension: ext,
        isHardForbidden: hardForbidden.has(ext)
      };
    }
    return { action: 'native', reason: 'unmatched', extension: ext };
  }

  function removeToast() {
    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    if (toastEl) {
      try { toastEl.remove(); } catch {}
      toastEl = null;
    }
  }

  function showToast(title, detail = '', isError = false) {
    if (disposed || !policy?.showToast || !document.body) return;
    removeToast();
    const box = document.createElement('div');
    box.setAttribute('data-ptmod-smart-open-root', 'toast');
    box.setAttribute('role', 'status');
    box.style.cssText = [
      'position:fixed',
      'right:18px',
      'bottom:18px',
      'z-index:2147483000',
      'max-width:340px',
      'padding:10px 13px',
      'border-radius:10px',
      'border:1px solid var(--border, rgba(127,127,127,0.28))',
      'background:var(--card, #1e1f22)',
      'color:var(--foreground, #f3f4f6)',
      'box-shadow:0 10px 28px rgba(0,0,0,0.24)',
      'font:12px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif',
      'pointer-events:none'
    ].join(';');

    const titleEl = document.createElement('div');
    titleEl.textContent = String(title || '');
    titleEl.style.cssText = `font-weight:600;color:${isError ? 'var(--error, #ef4444)' : 'var(--foreground, inherit)'};`;
    box.appendChild(titleEl);

    if (detail) {
      const detailEl = document.createElement('div');
      detailEl.textContent = String(detail);
      detailEl.style.cssText = 'margin-top:3px;font-size:11px;opacity:0.8;word-break:break-all;';
      box.appendChild(detailEl);
    }

    document.body.appendChild(box);
    toastEl = box;
    toastTimer = setTimeout(removeToast, isError ? 3600 : 2400);
  }

  function showActionResultToast(res) {
    if (!res || res.ok !== true) {
      if (res?.code === 'SKIPPED_NATIVE') return;
      showToast('Smart Open 无法打开', res?.error || '目标不可用或已拦截', true);
      return;
    }
    if (res.action === 'reveal') {
      const msg = res.degradedToParentDir
        ? '已打开所在父目录'
        : (res.reason?.includes('symlink') || res.reason?.includes('forced')
          ? '安全保护：已定位所在文件夹（未直接执行）'
          : '已在文件夹中定位');
      showToast(msg, res.displayName || '', false);
    } else if (res.action === 'open') {
      showToast(res.isDirectory ? '已提交系统打开文件夹' : '已提交默认应用打开', res.displayName || '', false);
    }
  }

  function closePromptModal(expectedId = null) {
    if (expectedId !== null && activePromptId !== expectedId) return;
    if (activePromptCleanup) {
      const fn = activePromptCleanup;
      activePromptCleanup = null;
      try { fn(); } catch {}
    }
  }

  function showUnknownExtensionModal({ uri, decodedPath, source, extension, isHardForbidden, triggerEl }) {
    if (disposed || !document.body) return;
    closePromptModal();
    removeToast();

    const modalId = ++activePromptId;
    const basePolicyVersion = Number(policy?.version) || 0;
    const initialUnknownAction = policy?.unknownExtensionAction || 'prompt';
    const initialCustomOpen = (policy?.customOpenExtensions || []).join(', ');
    const initialCustomReveal = (policy?.customRevealExtensions || []).join(', ');
    const initialAlwaysNative = (policy?.alwaysNativeExtensions || []).join(', ');

    const fileName = extractBaseName(decodedPath) || extension;
    const overlay = document.createElement('div');
    overlay.setAttribute('data-ptmod-smart-open-root', 'prompt-modal');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.style.cssText = [
      'position:fixed',
      'inset:0',
      'z-index:2147483100',
      'background:rgba(0,0,0,0.46)',
      'display:flex',
      'align-items:center',
      'justify-content:center',
      'padding:16px',
      'font:13px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif'
    ].join(';');

    const card = document.createElement('div');
    card.style.cssText = [
      'width:100%',
      'max-width:430px',
      'max-height:calc(100vh - 32px)',
      'overflow-y:auto',
      'border-radius:14px',
      'border:1px solid var(--border, rgba(127,127,127,0.28))',
      'background:var(--card, #1e1f22)',
      'color:var(--foreground, #f4f4f5)',
      'box-shadow:0 18px 48px rgba(0,0,0,0.38)',
      'padding:16px 18px',
      'display:flex',
      'flex-direction:column',
      'gap:12px'
    ].join(';');

    const header = document.createElement('div');
    header.style.cssText = 'display:flex;align-items:flex-start;justify-content:space-between;gap:10px;';

    const titleWrap = document.createElement('div');
    const titleEl = document.createElement('div');
    titleEl.textContent = `首次点击未列出后缀 ${extension}`;
    titleEl.style.cssText = 'font-size:14px;font-weight:600;line-height:1.35;';
    const subEl = document.createElement('div');
    subEl.textContent = `${fileName}（选择后自动记忆规则并立即生效）`;
    subEl.style.cssText = 'margin-top:3px;font-size:11.5px;color:var(--muted-foreground, #a1a1aa);word-break:break-all;';
    titleWrap.appendChild(titleEl);
    titleWrap.appendChild(subEl);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.setAttribute('data-ptmod-action', 'close');
    closeBtn.setAttribute('aria-label', '关闭');
    closeBtn.textContent = '×';
    closeBtn.style.cssText = 'border:0;background:transparent;color:var(--muted-foreground, #a1a1aa);font-size:18px;line-height:1;cursor:pointer;padding:2px 6px;border-radius:6px;';
    header.appendChild(titleWrap);
    header.appendChild(closeBtn);
    card.appendChild(header);

    const statusLine = document.createElement('div');
    statusLine.style.cssText = 'font-size:11.5px;color:var(--muted-foreground, #a1a1aa);display:none;';
    card.appendChild(statusLine);

    const actionsWrap = document.createElement('div');
    actionsWrap.style.cssText = 'display:flex;flex-direction:column;gap:8px;';

    const actionButtons = [];
    function makeChoiceButton({ actionId, title, desc, primary = false }) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('data-ptmod-action', actionId);
      btn.style.cssText = [
        'width:100%',
        'text-align:left',
        'border-radius:10px',
        'padding:9px 12px',
        'cursor:pointer',
        'display:flex',
        'flex-direction:column',
        'gap:2px',
        primary
          ? 'border:1px solid transparent;background:var(--primary, #2563eb);color:var(--primary-foreground, #ffffff);'
          : 'border:1px solid var(--border, rgba(127,127,127,0.24));background:var(--secondary, rgba(127,127,127,0.1));color:var(--foreground, inherit);'
      ].join(';');
      const t = document.createElement('span');
      t.textContent = title;
      t.style.cssText = 'font-size:12.5px;font-weight:600;';
      const d = document.createElement('span');
      d.textContent = desc;
      d.style.cssText = `font-size:11px;opacity:${primary ? '0.9' : '0.78'};`;
      btn.appendChild(t);
      btn.appendChild(d);
      actionButtons.push(btn);
      return btn;
    }

    const btnAddExt = isHardForbidden
      ? null
      : makeChoiceButton({
          actionId: 'add-ext-open',
          title: `仅添加 ${extension} 为默认应用打开`,
          desc: `以后单击 ${extension} 文件直接用电脑默认应用打开，并立即打开当前文件`,
          primary: true
        });

    const btnAddReveal = makeChoiceButton({
      actionId: 'add-ext-reveal',
      title: `仅将 ${extension} 设为打开所在文件夹`,
      desc: isHardForbidden
        ? '该后缀可能被系统直接执行，为保安全仅定位所在文件夹，并立即打开当前文件所在目录'
        : `以后单击 ${extension} 文件改为定位所在文件夹，并立即打开当前文件所在目录`,
      primary: isHardForbidden
    });

    const btnOpenAll = makeChoiceButton({
      actionId: 'open-all-unknown',
      title: '全部文件改为默认应用打开',
      desc: '未列出后缀（含普通代码）均直开默认应用；可执行/脚本/安装包仍仅定位文件夹'
    });

    const btnNative = makeChoiceButton({
      actionId: 'add-ext-native',
      title: `始终在内置页面打开 ${extension}`,
      desc: `将 ${extension} 加入内置保留名单，以后不再弹窗并尝试用内置页打开`
    });

    const btnCustom = makeChoiceButton({
      actionId: 'open-custom',
      title: '到设置自定义…',
      desc: '直接在此自定义后缀规则与默认行为（完整面板位于右侧边栏 Smart Open）'
    });

    if (btnAddExt) actionsWrap.appendChild(btnAddExt);
    actionsWrap.appendChild(btnAddReveal);
    actionsWrap.appendChild(btnOpenAll);
    actionsWrap.appendChild(btnNative);
    actionsWrap.appendChild(btnCustom);
    card.appendChild(actionsWrap);

    // Inline quick custom settings drawer (avoids relying on private host sidebar triggers)
    const customBox = document.createElement('div');
    customBox.setAttribute('data-ptmod-custom-drawer', 'true');
    customBox.style.cssText = 'display:none;flex-direction:column;gap:8px;padding-top:8px;border-top:1px solid var(--border, rgba(127,127,127,0.22));';

    function makeField(labelText, el) {
      const wrap = document.createElement('div');
      wrap.style.cssText = 'display:flex;flex-direction:column;gap:4px;';
      const lbl = document.createElement('label');
      lbl.textContent = labelText;
      lbl.style.cssText = 'font-size:11.5px;font-weight:600;';
      wrap.appendChild(lbl);
      wrap.appendChild(el);
      return wrap;
    }

    const inputStyle = 'width:100%;padding:6px 8px;border-radius:7px;border:1px solid var(--border, rgba(127,127,127,0.28));background:var(--background, rgba(0,0,0,0.16));color:var(--foreground, inherit);font:12px/1.4 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;';

    const selectUnknown = document.createElement('select');
    selectUnknown.setAttribute('data-ptmod-input', 'unknownAction');
    selectUnknown.style.cssText = inputStyle;
    const unknownOptions = [
      ['prompt', '首次点击弹窗选择'],
      ['open', '全部默认应用打开（可执行仍定位文件夹）'],
      ['reveal', '全部打开所在文件夹'],
      ['native', '保持内置页面打开']
    ];
    for (const [val, label] of unknownOptions) {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = label;
      if (val === (policy?.unknownExtensionAction || 'prompt')) opt.selected = true;
      selectUnknown.appendChild(opt);
    }

    const inputCustomOpen = document.createElement('input');
    inputCustomOpen.type = 'text';
    inputCustomOpen.setAttribute('data-ptmod-input', 'customOpen');
    inputCustomOpen.value = (policy?.customOpenExtensions || []).join(', ');
    inputCustomOpen.placeholder = `例如: ${extension}, .zip`;
    inputCustomOpen.style.cssText = inputStyle;

    const inputCustomReveal = document.createElement('input');
    inputCustomReveal.type = 'text';
    inputCustomReveal.setAttribute('data-ptmod-input', 'customReveal');
    inputCustomReveal.value = (policy?.customRevealExtensions || []).join(', ');
    inputCustomReveal.placeholder = '例如: .zip, .rar';
    inputCustomReveal.style.cssText = inputStyle;

    const inputAlwaysNative = document.createElement('input');
    inputAlwaysNative.type = 'text';
    inputAlwaysNative.setAttribute('data-ptmod-input', 'alwaysNative');
    inputAlwaysNative.value = (policy?.alwaysNativeExtensions || []).join(', ');
    inputAlwaysNative.placeholder = '例如: .md, .svg';
    inputAlwaysNative.style.cssText = inputStyle;

    const customBtns = document.createElement('div');
    customBtns.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;padding-top:2px;';

    const btnSaveOnly = document.createElement('button');
    btnSaveOnly.type = 'button';
    btnSaveOnly.setAttribute('data-ptmod-action', 'save-custom');
    btnSaveOnly.textContent = '保存设置';
    btnSaveOnly.style.cssText = 'border:0;border-radius:8px;padding:7px 12px;font-size:12px;font-weight:600;cursor:pointer;background:var(--primary, #2563eb);color:var(--primary-foreground, #ffffff);';
    actionButtons.push(btnSaveOnly);

    const btnSaveAndOpen = document.createElement('button');
    btnSaveAndOpen.type = 'button';
    btnSaveAndOpen.setAttribute('data-ptmod-action', 'save-custom-open');
    btnSaveAndOpen.textContent = '保存并按新规则打开';
    btnSaveAndOpen.style.cssText = 'border:1px solid var(--border, rgba(127,127,127,0.28));border-radius:8px;padding:7px 12px;font-size:12px;font-weight:600;cursor:pointer;background:var(--secondary, rgba(127,127,127,0.14));color:var(--foreground, inherit);';
    actionButtons.push(btnSaveAndOpen);

    customBtns.appendChild(btnSaveOnly);
    customBtns.appendChild(btnSaveAndOpen);

    const sideHint = document.createElement('div');
    sideHint.textContent = '提示：完整可视化设置面板可在左侧导航栏或右侧辅助栏「Smart Open」打开。';
    sideHint.style.cssText = 'font-size:11px;color:var(--muted-foreground, #a1a1aa);';

    customBox.appendChild(makeField('未列出后缀默认行为', selectUnknown));
    customBox.appendChild(makeField('追加「默认应用打开」后缀', inputCustomOpen));
    customBox.appendChild(makeField('追加「打开所在文件夹」后缀', inputCustomReveal));
    customBox.appendChild(makeField('始终保持内置打开后缀', inputAlwaysNative));
    customBox.appendChild(customBtns);
    customBox.appendChild(sideHint);
    card.appendChild(customBox);

    overlay.appendChild(card);
    document.body.appendChild(overlay);

    let submitting = false;
    function setBusy(nextBusy, message = '') {
      submitting = nextBusy;
      for (const b of actionButtons) b.disabled = nextBusy;
      if (message) {
        statusLine.textContent = message;
        statusLine.style.display = 'block';
      } else {
        statusLine.style.display = 'none';
      }
    }

    function isTrustedUiClick(ev) {
      return Boolean(ev && ev.isTrusted === true);
    }

    async function submitChoice(payload, { replayNative = false } = {}) {
      if (submitting || disposed) return;
      setBusy(true, '正在保存并同步规则...');
      const res = await dispatchToHost({
        type: 'applyPromptChoice',
        uri,
        source,
        ...payload
      });
      const applyMonotonicPolicy = nextPol => {
        if (nextPol && typeof nextPol === 'object' && Number(nextPol.version || 0) >= Number(policy?.version || 0)) {
          policy = nextPol;
        }
      };

      if (disposed || activePromptId !== modalId) return;
      if (!res || res.ok !== true) {
        if (res?.code === 'SETTINGS_CONFLICT') {
          applyMonotonicPolicy(res.policy);
          setBusy(false, res.error || '其他窗口已更新配置，请关闭后重试');
          return;
        }
        if (res?.policy && typeof res.policy === 'object') {
          applyMonotonicPolicy(res.policy);
          closePromptModal(modalId);
          showActionResultToast(res);
          return;
        }
        setBusy(false, res?.error || '操作失败，请重试');
        return;
      }
      applyMonotonicPolicy(res.policy);
      closePromptModal(modalId);
      if (replayNative || (payload.executeAfterSave === true && res.action === 'native')) {
        showToast(replayNative ? `已将 ${extension} 设为内置打开` : '已按新规则使用内置页面打开', fileName, false);
        try {
          if (triggerEl && typeof triggerEl.click === 'function' && triggerEl.isConnected !== false) {
            triggerEl.click();
          }
        } catch {}
        return;
      }
      if (res.action === 'open' || res.action === 'reveal') {
        showActionResultToast(res);
      } else if (res.stillPrompt) {
        showToast('设置已保存，未自动打开', `${extension} 仍处于弹窗询问规则，请直接选择打开方式`, false);
      } else if (payload.choice === 'saveCustomPatch') {
        showToast('Smart Open 设置已保存', '已实时同步到所有窗口', false);
      }
    }

    const onKeyDown = ev => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        if (!submitting) closePromptModal(modalId);
      }
    };

    const onOverlayClick = ev => {
      if (ev.target === overlay && !submitting) {
        closePromptModal(modalId);
      }
    };

    closeBtn.addEventListener('click', ev => {
      if (!isTrustedUiClick(ev) || submitting) return;
      closePromptModal(modalId);
    });
    if (btnAddExt) {
      btnAddExt.addEventListener('click', ev => {
        if (!isTrustedUiClick(ev)) return;
        void submitChoice({ choice: 'addExtOpen', basePolicyVersion });
      });
    }
    btnAddReveal.addEventListener('click', ev => {
      if (!isTrustedUiClick(ev)) return;
      void submitChoice({ choice: 'addExtReveal', basePolicyVersion });
    });
    btnOpenAll.addEventListener('click', ev => {
      if (!isTrustedUiClick(ev)) return;
      void submitChoice({ choice: 'openAllUnknown', basePolicyVersion });
    });
    btnNative.addEventListener('click', ev => {
      if (!isTrustedUiClick(ev)) return;
      void submitChoice({ choice: 'addExtNative', basePolicyVersion }, { replayNative: true });
    });
    btnCustom.addEventListener('click', ev => {
      if (!isTrustedUiClick(ev) || submitting) return;
      const open = customBox.style.display !== 'flex';
      customBox.style.display = open ? 'flex' : 'none';
      if (open && !inputCustomOpen.value.includes(extension) && !isHardForbidden) {
        inputCustomOpen.placeholder = `例如: ${extension}, .zip`;
      }
      if (open && !inputCustomReveal.value.includes(extension)) {
        inputCustomReveal.placeholder = `例如: ${extension}, .zip`;
      }
    });

    // Only include fields the user actually changed to prevent clobbering concurrent edits in other windows.
    const buildCustomPatch = () => {
      const diff = {};
      if (selectUnknown.value !== initialUnknownAction) diff.unknownExtensionAction = selectUnknown.value;
      if (inputCustomOpen.value !== initialCustomOpen) diff.customOpenExtensions = inputCustomOpen.value;
      if (inputCustomReveal.value !== initialCustomReveal) diff.customRevealExtensions = inputCustomReveal.value;
      if (inputAlwaysNative.value !== initialAlwaysNative) diff.alwaysNativeExtensions = inputAlwaysNative.value;
      return diff;
    };

    btnSaveOnly.addEventListener('click', ev => {
      if (!isTrustedUiClick(ev)) return;
      const patch = buildCustomPatch();
      if (!Object.keys(patch).length) {
        setBusy(false, '未检测到修改内容');
        return;
      }
      void submitChoice({ choice: 'saveCustomPatch', patch, basePolicyVersion, executeAfterSave: false });
    });
    btnSaveAndOpen.addEventListener('click', ev => {
      if (!isTrustedUiClick(ev)) return;
      void submitChoice({ choice: 'saveCustomPatch', patch: buildCustomPatch(), basePolicyVersion, executeAfterSave: true });
    });

    overlay.addEventListener('click', onOverlayClick);
    window.addEventListener('keydown', onKeyDown, true);

    activePromptCleanup = () => {
      window.removeEventListener('keydown', onKeyDown, true);
      overlay.removeEventListener('click', onOverlayClick);
      try { overlay.remove(); } catch {}
    };
  }

  function isLeaseActive() {
    return Boolean(!disposed && policy && policy.enabled && Date.now() <= leaseExpiresAt);
  }

  function dispatchToHost(payload) {
    const fn = globalThis[DISPATCH_BINDING];
    if (typeof fn !== 'function') {
      return Promise.resolve({ ok: false, code: 'NO_BINDING', error: '扩展后台未连接' });
    }
    const requestId = `so_${generation}_${++reqSeq}`;
    return new Promise(resolve => {
      const timer = setTimeout(() => {
        pendingReplies.delete(requestId);
        resolve({ ok: false, code: 'TIMEOUT', error: '操作超时' });
      }, 6000);
      pendingReplies.set(requestId, { resolve, timer });
      try {
        fn(JSON.stringify({
          ...payload,
          requestId,
          generation,
          policyVersion: policy?.version || 0
        }));
      } catch (err) {
        clearTimeout(timer);
        pendingReplies.delete(requestId);
        resolve({ ok: false, code: 'DISPATCH_ERROR', error: String(err?.message || err) });
      }
    });
  }

  function getCachedHover(uri) {
    const item = hoverCache.get(uri);
    if (!item) return null;
    if (Date.now() > item.expiresAt) {
      hoverCache.delete(uri);
      return null;
    }
    return item;
  }

  function setCachedHover(uri, entry) {
    if (hoverCache.size >= HOVER_CACHE_MAX) {
      const firstKey = hoverCache.keys().next().value;
      hoverCache.delete(firstKey);
    }
    hoverCache.set(uri, { ...entry, expiresAt: Date.now() + HOVER_CACHE_TTL_MS });
  }

  function findChatFileLink(target) {
    if (!target || typeof target.closest !== 'function') return null;
    if (target.closest(EXCLUDE_ANCESTOR_SEL)) return null;
    const container = target.closest(CHAT_CONTAINER_SEL);
    if (!container) return null;
    const link = target.closest(FILE_LINK_SEL);
    if (!link || !container.contains(link)) return null;
    // Skip nested action buttons (e.g. remove attachment / copy icon) inside a file card.
    const innerBtn = target.closest('button, [role="button"]');
    if (innerBtn && innerBtn !== link && link.contains(innerBtn)) return null;

    const dataUri = link.getAttribute('data-uri') || '';
    const href = link.getAttribute('href') || '';
    const rawUri = dataUri.startsWith('file://') ? dataUri : (href.startsWith('file://') ? href : '');
    if (!rawUri) return null;
    return { el: link, rawUri };
  }

  function probeFileTreeRow(target) {
    if (!target || typeof target.closest !== 'function') return null;
    if (target.closest(EXCLUDE_ANCESTOR_SEL)) return null;
    const row = target.closest('[role="treeitem"]');
    if (!row) return null;
    // Never steal clicks on expand/collapse chevrons or inline action buttons inside a tree row.
    const toggleHit = target.closest(TREE_TOGGLE_SEL);
    if (toggleHit && row.contains(toggleHit) && toggleHit !== row) return null;
    const innerBtn = target.closest('button');
    if (innerBtn && row.contains(innerBtn) && innerBtn !== row) return null;

    const nonce = randomNonce();
    const attrName = PROBE_ATTR_PREFIX + nonce;
    try {
      row.dispatchEvent(new CustomEvent(PROBE_EVENT, { detail: nonce, bubbles: false, cancelable: false }));
      const raw = row.getAttribute(attrName);
      row.removeAttribute(attrName);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.uri === 'string' && parsed.uri.startsWith('file://')) {
        return { row, rawUri: parsed.uri, isDirectory: Boolean(parsed.isDirectory) };
      }
    } catch {
      try { row.removeAttribute(attrName); } catch {}
    }
    return null;
  }

  function hasAnyModifier(event) {
    return Boolean(
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.getModifierState?.('AltGraph')
    );
  }

  function onPointerEnter(event) {
    if (!isLeaseActive() || !policy.interceptChatLinks || !policy.categories?.folders) return;
    const hit = findChatFileLink(event.target);
    if (!hit) return;
    const parsed = parseCandidateLocalUri(hit.rawUri);
    if (!parsed) return;
    // Only pre-probe extensionless links without trailing slash so we know if it is a local directory.
    if (parsed.trailingSlashHint || extractExtension(parsed.decodedPath)) return;
    if (getCachedHover(parsed.uri) || hoverInFlight.has(parsed.uri)) return;

    hoverInFlight.add(parsed.uri);
    void dispatchToHost({ type: 'probeHover', uri: parsed.uri }).then(res => {
      hoverInFlight.delete(parsed.uri);
      if (disposed) return;
      if (res && res.ok) {
        setCachedHover(parsed.uri, {
          ok: true,
          isDirectory: Boolean(res.isDirectory),
          isSymlink: Boolean(res.isSymlink)
        });
      } else {
        setCachedHover(parsed.uri, { ok: false, isDirectory: false, isSymlink: false });
      }
    });
  }

  function onClickCapture(event) {
    if (!isLeaseActive()) return;
    // Strict trusted primary mouse click with zero modifier keys (preserves Powertools synthetic clicks & shortcuts).
    if (event.isTrusted !== true) return;
    if (event.defaultPrevented || event.cancelable === false) return;
    if (event.button !== 0 || event.detail < 1) return;
    if (hasAnyModifier(event)) return;

    let source = '';
    let candidate = null;
    let isDirectory = false;
    let triggerEl = null;

    const chatHit = policy.interceptChatLinks ? findChatFileLink(event.target) : null;
    if (chatHit) {
      candidate = parseCandidateLocalUri(chatHit.rawUri);
      if (!candidate) return;
      source = 'chat';
      triggerEl = chatHit.el;
      // Explicit trailing slash (e.g. file:///C:/releases/v1.0/) always signals a directory first.
      if (candidate.trailingSlashHint) {
        isDirectory = true;
      } else {
        const ext = extractExtension(candidate.decodedPath);
        if (!ext) {
          const cached = getCachedHover(candidate.uri);
          // Cache miss -> unconditionally fall back to native (never swallow click or replay synthetic click).
          if (!cached || !cached.ok || !cached.isDirectory || cached.isSymlink) {
            return;
          }
          isDirectory = true;
        }
      }
    } else if (policy.interceptFileTree) {
      const treeHit = probeFileTreeRow(event.target);
      if (!treeHit) return;
      candidate = parseCandidateLocalUri(treeHit.rawUri);
      if (!candidate) return;
      source = 'fileTree';
      triggerEl = treeHit.row;
      isDirectory = Boolean(treeHit.isDirectory);
    } else {
      return;
    }

    const decision = classifyLocal({
      decodedPath: candidate.decodedPath,
      isDirectory,
      source
    });

    if (decision.action === 'prompt') {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation?.();
      showUnknownExtensionModal({
        uri: candidate.uri,
        decodedPath: candidate.decodedPath,
        source,
        extension: decision.extension,
        isHardForbidden: Boolean(decision.isHardForbidden),
        triggerEl
      });
      return;
    }

    if (decision.action !== 'open' && decision.action !== 'reveal') {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation?.();

    void dispatchToHost({
      type: 'execute',
      uri: candidate.uri,
      source,
      expectedAction: decision.action
    }).then(res => {
      if (disposed) return;
      showActionResultToast(res);
    });
  }

  window.addEventListener('click', onClickCapture, { capture: true });
  document.addEventListener('pointerenter', onPointerEnter, { capture: true });

  globalThis[BRIDGE_KEY] = {
    syncPolicy(nextPolicy, nextGeneration) {
      if (disposed) return false;
      if (nextPolicy && typeof nextPolicy === 'object') {
        policy = nextPolicy;
      }
      if (Number.isInteger(nextGeneration) && nextGeneration > 0) {
        generation = nextGeneration;
      }
      const leaseMs = Number(policy?.leaseMs) > 0 ? Number(policy.leaseMs) : 25000;
      leaseExpiresAt = Date.now() + leaseMs;
      return true;
    },
    onHostReply(requestId, payload) {
      const pending = pendingReplies.get(requestId);
      if (!pending) return;
      clearTimeout(pending.timer);
      pendingReplies.delete(requestId);
      pending.resolve(payload);
    },
    getState() {
      return {
        disposed,
        generation,
        policyVersion: policy?.version || 0,
        leaseActive: isLeaseActive(),
        hoverCacheSize: hoverCache.size,
        promptOpen: Boolean(activePromptCleanup)
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      window.removeEventListener('click', onClickCapture, { capture: true });
      document.removeEventListener('pointerenter', onPointerEnter, { capture: true });
      closePromptModal();
      removeToast();
      hoverCache.clear();
      hoverInFlight.clear();
      for (const pending of pendingReplies.values()) {
        clearTimeout(pending.timer);
        pending.resolve({ ok: false, code: 'DISPOSED' });
      }
      pendingReplies.clear();
      delete globalThis[BRIDGE_KEY];
    }
  };
})();
