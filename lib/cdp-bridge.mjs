import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildClientPolicy, extractFileExtension, isHardForbiddenOpenExtension } from './classifier.mjs';
import { createDriveTypeChecker, parseStrictLocalFileUri, probeLocalUriForHover, verifyAndClassifyTarget } from './local-path.mjs';
import { executeOsAction } from './os-opener.mjs';
import { devToolsPortFile } from './paths.mjs';

const LIB_DIR = path.dirname(fileURLToPath(import.meta.url));
const MAIN_HELPER_SOURCE = fs.readFileSync(path.join(LIB_DIR, 'page-main-helper.js'), 'utf8');
const ISOLATED_SCRIPT_SOURCE = fs.readFileSync(path.join(LIB_DIR, 'page-isolated-script.js'), 'utf8');

export const ISOLATED_WORLD_NAME = 'agy_smart_open_world';
export const DISPATCH_BINDING_NAME = '__agySmartOpenDispatch';
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);
const MAX_RECENT_LOGS = 20;

export function readDebugPort(portFile = devToolsPortFile()) {
  if (!portFile || !fs.existsSync(portFile)) return null;
  try {
    const firstLine = fs.readFileSync(portFile, 'utf8').trim().split(/\r?\n/)[0];
    const port = Number(firstLine);
    return Number.isInteger(port) && port >= 1 && port <= 65535 ? port : null;
  } catch {
    return null;
  }
}

export function isAllowedLoopbackCdpUrl(wsUrl, expectedPort) {
  try {
    const parsed = new URL(wsUrl);
    if (parsed.protocol !== 'ws:') return false;
    if (!LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) return false;
    return Number(parsed.port) === Number(expectedPort);
  } catch {
    return false;
  }
}

export function isAntigravityPageTarget(target, expectedPort) {
  if (!target || target.type !== 'page') return false;
  if (!isAllowedLoopbackCdpUrl(target.webSocketDebuggerUrl, expectedPort)) return false;
  const title = String(target.title || '');
  if (!title || /^DevTools\b/i.test(title)) return false;
  if (!/Antigravity/i.test(title)) return false;
  try {
    const url = new URL(target.url);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
    if (!LOOPBACK_HOSTS.has(url.hostname.toLowerCase())) return false;
    return true;
  } catch {
    return false;
  }
}

export function connectCdpSocket(wsUrl, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(wsUrl);
    const pending = new Map();
    const listeners = new Set();
    let seq = 0;

    const openTimer = setTimeout(() => {
      try { socket.close(); } catch {}
      reject(new Error('CDP connection timed out'));
    }, timeoutMs);

    const failAll = () => {
      for (const item of pending.values()) {
        clearTimeout(item.timer);
        item.reject(new Error('CDP socket closed'));
      }
      pending.clear();
    };

    socket.addEventListener('error', () => {
      clearTimeout(openTimer);
      reject(new Error('CDP socket error'));
    });
    socket.addEventListener('close', failAll);
    socket.addEventListener('message', ev => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.method && !msg.id) {
        for (const fn of listeners) {
          try { fn(msg); } catch {}
        }
        return;
      }
      const item = pending.get(msg.id);
      if (!item) return;
      clearTimeout(item.timer);
      pending.delete(msg.id);
      if (msg.error) item.reject(new Error(msg.error.message || 'CDP error'));
      else item.resolve(msg.result);
    });

    socket.addEventListener('open', () => {
      clearTimeout(openTimer);
      resolve({
        socket,
        onEvent(fn) {
          listeners.add(fn);
          return () => listeners.delete(fn);
        },
        send(method, params = {}, callTimeout = 5000) {
          if (socket.readyState !== WebSocket.OPEN) {
            return Promise.reject(new Error('CDP socket not open'));
          }
          return new Promise((res, rej) => {
            const id = ++seq;
            const timer = setTimeout(() => {
              pending.delete(id);
              rej(new Error(`CDP call timed out: ${method}`));
            }, callTimeout);
            pending.set(id, { resolve: res, reject: rej, timer });
            socket.send(JSON.stringify({ id, method, params }));
          });
        },
        close() {
          try { socket.close(); } catch {}
        }
      });
    });
  });
}

function summarizeFileName(filePath) {
  const clean = String(filePath || '').replace(/[\\/]+$/, '');
  const idx = Math.max(clean.lastIndexOf('/'), clean.lastIndexOf('\\'));
  return idx >= 0 ? clean.slice(idx + 1) : clean;
}

export function classifyWindowProbe(val) {
  if (!val || typeof val !== 'object') {
    return { isLocal: false, isRemoteSsh: true, canReveal: false, title: '' };
  }
  const isLoopback = val.isLoopback === true;
  const hasSshObj = val.hasSshObject === true;
  const sshKind = typeof val.sshKind === 'string' ? val.sshKind.trim().toLowerCase() : '';
  const sshHost = typeof val.sshHost === 'string' ? val.sshHost.trim() : '';
  const titleIndicatesSsh = val.titleIndicatesSsh === true;

  // Fail-closed: if sshRemote exists, it must explicitly report kind === 'local' with no remote host.
  const sshLooksLocal = !hasSshObj || sshKind === 'local';
  const isLocal = Boolean(isLoopback && sshLooksLocal && !sshHost && !titleIndicatesSsh);
  return {
    isLocal,
    isRemoteSsh: !isLocal,
    canReveal: Boolean(val.canReveal),
    title: String(val.title || '')
  };
}

export function createCdpSmartOpenBridge({
  settingsStore,
  portFile = devToolsPortFile(),
  platform = process.platform,
  env = process.env,
  driveChecker = createDriveTypeChecker({ platform, env }),
  executeAction = executeOsAction,
  onStatus = null
} = {}) {
  const clients = new Map(); // targetId -> windowState
  const recentLogs = [];
  let stopped = false;
  let polling = false;
  let lastStatus = '';
  let lastDebugPort = null;
  let lastPollError = '';

  function logStatus(msg) {
    if (msg !== lastStatus) {
      lastStatus = msg;
      onStatus?.(msg);
    }
  }

  function pushLog(entry) {
    recentLogs.unshift({
      at: new Date().toISOString(),
      ...entry
    });
    if (recentLogs.length > MAX_RECENT_LOGS) {
      recentLogs.length = MAX_RECENT_LOGS;
    }
  }

  function currentPolicy() {
    const allowedLocalDrives = typeof driveChecker?.getAllowedLocalDrives === 'function'
      ? driveChecker.getAllowedLocalDrives()
      : null;
    const posixMountPolicy = typeof driveChecker?.getPosixMountPolicy === 'function'
      ? driveChecker.getPosixMountPolicy()
      : null;
    return buildClientPolicy(settingsStore.get(), {
      version: settingsStore.getVersion(),
      leaseMs: 25_000,
      allowedLocalDrives,
      posixMountPolicy
    });
  }

  async function probeWindowEnvironment(win) {
    const res = await win.cdp.send('Runtime.evaluate', {
      expression: `(async () => {
        const title = String(document.title || '');
        const host = String(location.hostname || '').toLowerCase();
        const isLoopback = host === '127.0.0.1' || host === 'localhost' || host === '[::1]';
        const ssh = globalThis.sshRemote;
        const hasSshObject = Boolean(ssh && typeof ssh === 'object');
        const sshKind = typeof ssh?.kind === 'string' ? ssh.kind : '';
        let sshHost = '';
        if (hasSshObject && typeof ssh.getState === 'function') {
          try {
            const st = await ssh.getState();
            if (typeof st?.currentHost === 'string') sshHost = st.currentHost.trim();
          } catch {}
        }
        const titleIndicatesSsh = /\\[\\s*SSH\\s*:|\\(\\s*SSH\\s*:|\\bSSH:\\s*\\S+/i.test(title);
        const canReveal = typeof globalThis.electronNative?.revealInFilePicker === 'function';
        return { isLoopback, hasSshObject, sshKind, sshHost, titleIndicatesSsh, canReveal, title };
      })()`,
      awaitPromise: true,
      returnByValue: true
    });
    return classifyWindowProbe(res?.result?.value);
  }

  async function disposeWindowScripts(win) {
    if (!win || win.cdp.socket.readyState !== WebSocket.OPEN) return;
    if (win.isolatedContextId) {
      try {
        await win.cdp.send('Runtime.evaluate', {
          contextId: win.isolatedContextId,
          expression: 'globalThis.__agySmartOpenBridge?.dispose?.(); true;',
          returnByValue: true
        }, 1500);
      } catch {}
    }
    try {
      await win.cdp.send('Runtime.evaluate', {
        expression: 'globalThis.__agySmartOpenMainHelper?.dispose?.(); true;',
        returnByValue: true
      }, 1500);
    } catch {}
    win.isolatedContextId = null;
    win.generation += 1;
  }

  async function setupIsolatedWorld(win) {
    if (stopped || win.cdp.socket.readyState !== WebSocket.OPEN) return;
    const envProbe = await probeWindowEnvironment(win);
    win.title = envProbe.title;
    win.canNativeReveal = envProbe.canReveal;

    if (!envProbe.isLocal) {
      if (!win.isRemoteSsh || win.isolatedContextId) {
        await disposeWindowScripts(win);
      }
      win.isRemoteSsh = true;
      return;
    }

    win.isRemoteSsh = false;

    const frameTree = await win.cdp.send('Page.getFrameTree');
    const mainFrameId = frameTree?.frameTree?.frame?.id;
    if (!mainFrameId) return;
    win.mainFrameId = mainFrameId;

    // Bind ONLY to our named isolated world (inaccessible to main world scripts and iframes).
    if (!win.bindingRegistered) {
      await win.cdp.send('Runtime.addBinding', {
        name: DISPATCH_BINDING_NAME,
        executionContextName: ISOLATED_WORLD_NAME
      });
      win.bindingRegistered = true;
    }

    // Install zero-privilege read-only Fiber helper in main world (no file action powers).
    await win.cdp.send('Runtime.evaluate', {
      expression: MAIN_HELPER_SOURCE
    });

    // Create/re-obtain dedicated isolated world on main frame only.
    const created = await win.cdp.send('Page.createIsolatedWorld', {
      frameId: mainFrameId,
      worldName: ISOLATED_WORLD_NAME,
      grantUniveralAccess: false
    });
    const ctxId = created?.executionContextId;
    if (!Number.isInteger(ctxId)) return;

    win.generation += 1;
    win.isolatedContextId = ctxId;

    await win.cdp.send('Runtime.evaluate', {
      contextId: ctxId,
      expression: ISOLATED_SCRIPT_SOURCE
    });
    await pushPolicyToWindow(win);
  }

  async function pushPolicyToWindow(win) {
    if (stopped || win.isRemoteSsh || !win.isolatedContextId || win.cdp.socket.readyState !== WebSocket.OPEN) {
      return false;
    }
    const policy = currentPolicy();
    const res = await win.cdp.send('Runtime.evaluate', {
      contextId: win.isolatedContextId,
      expression: `globalThis.__agySmartOpenBridge?.syncPolicy?.(${JSON.stringify(policy)}, ${win.generation}) === true`,
      returnByValue: true
    });
    return res?.result?.value === true;
  }

  async function replyToWindow(win, { reqContextId, reqGeneration, requestId, payload }) {
    if (
      stopped ||
      win.isRemoteSsh ||
      win.cdp.socket.readyState !== WebSocket.OPEN ||
      win.isolatedContextId !== reqContextId ||
      win.generation !== reqGeneration
    ) {
      return;
    }
    try {
      await win.cdp.send('Runtime.evaluate', {
        contextId: reqContextId,
        expression: `globalThis.__agySmartOpenBridge?.onHostReply?.(${JSON.stringify(requestId)}, ${JSON.stringify(payload)}); true;`,
        returnByValue: true
      }, 2500);
    } catch {}
  }

  async function executeVerifiedUri(win, { uri, source, reqGeneration }) {
    const liveSettings = settingsStore.get();
    const verified = verifyAndClassifyTarget(uri, {
      source,
      settings: liveSettings,
      platform,
      driveChecker
    });

    if (!verified.ok) {
      pushLog({
        status: 'blocked',
        source,
        action: 'none',
        code: verified.code,
        detail: verified.error || verified.code
      });
      return { ok: false, code: verified.code, error: verified.error };
    }

    const displayName = summarizeFileName(verified.filePath);

    // If current server-side settings or real target type resolve to native/prompt, refuse external execution.
    if (verified.action !== 'open' && verified.action !== 'reveal') {
      return { ok: false, code: 'SKIPPED_NATIVE', action: verified.action, displayName };
    }

    const nativeReveal = win.canNativeReveal
      ? async verifiedUri => {
          if (stopped || win.isRemoteSsh || win.generation !== reqGeneration || win.cdp.socket.readyState !== WebSocket.OPEN) {
            return false;
          }
          const evalRes = await win.cdp.send('Runtime.evaluate', {
            expression: `(async () => {
              if (typeof globalThis.electronNative?.revealInFilePicker !== 'function') return false;
              await globalThis.electronNative.revealInFilePicker(${JSON.stringify(verifiedUri)});
              return true;
            })()`,
            awaitPromise: true,
            returnByValue: true
          }, 4000);
          return evalRes?.result?.value === true;
        }
      : null;

    try {
      const execRes = await executeAction({
        action: verified.action,
        filePath: verified.filePath,
        verifiedUri: verified.verifiedUri,
        isDirectory: verified.isDirectory,
        platform,
        env,
        nativeReveal
      });
      pushLog({
        status: 'submitted',
        source,
        action: verified.action,
        category: verified.category,
        reason: verified.reason,
        method: execRes.method,
        degradedToParentDir: Boolean(execRes.degradedToParentDir),
        name: displayName
      });
      return {
        ok: true,
        submitted: true,
        action: verified.action,
        category: verified.category,
        reason: verified.reason,
        method: execRes.method,
        degradedToParentDir: Boolean(execRes.degradedToParentDir),
        isDirectory: verified.isDirectory,
        displayName
      };
    } catch (err) {
      const message = String(err?.message || err);
      pushLog({
        status: 'error',
        source,
        action: verified.action,
        category: verified.category,
        name: displayName,
        detail: message.slice(0, 180)
      });
      return { ok: false, code: 'LAUNCH_FAILED', error: message, displayName };
    }
  }

  function checkLocalTargetAdmission(uri) {
    const parsed = parseStrictLocalFileUri(uri, { platform });
    if (!parsed.ok) {
      return { ok: false, code: parsed.code, error: parsed.error };
    }
    if (driveChecker) {
      if (platform === 'win32') {
        const dc = driveChecker.isAllowedLocalDrive(parsed.driveLetter, { forAutoProbe: false });
        if (!dc.ok) return { ok: false, code: dc.code, error: '仅支持本机磁盘文件，已跳过网络驱动器路径' };
      } else if (typeof driveChecker.isAllowedPosixPath === 'function') {
        const mc = driveChecker.isAllowedPosixPath(parsed.filePath);
        if (!mc.ok) return { ok: false, code: mc.code, error: '仅支持本机文件系统，已跳过网络挂载路径' };
      }
    }
    return { ok: true, parsed };
  }

  function safeSaveSettings(patch) {
    try {
      settingsStore.set(patch);
      return { ok: true };
    } catch (err) {
      return { ok: false, code: 'SETTINGS_SAVE_FAILED', error: `保存设置失败: ${String(err?.message || err)}` };
    }
  }

  function checkKeyVersionConflict(basePolicyVersion, keys) {
    const baseVer = Number(basePolicyVersion);
    if (!Number.isInteger(baseVer) || baseVer <= 0 || typeof settingsStore.getKeyVersion !== 'function') {
      return null;
    }
    const conflicted = keys.filter(key => settingsStore.getKeyVersion(key) > baseVer);
    if (!conflicted.length) return null;
    return {
      ok: false,
      code: 'SETTINGS_CONFLICT',
      error: '其他窗口刚修改了相关规则，请重新打开弹窗再操作',
      policy: currentPolicy()
    };
  }

  async function handlePromptChoice(win, { msg, source, reqGeneration }) {
    const choice = typeof msg.choice === 'string' ? msg.choice : '';

    if (choice === 'saveCustomPatch') {
      const rawPatch = msg.patch && typeof msg.patch === 'object' && !Array.isArray(msg.patch) ? msg.patch : {};
      const allowedPatch = {};
      for (const key of ['unknownExtensionAction', 'customOpenExtensions', 'customRevealExtensions', 'alwaysNativeExtensions']) {
        if (key in rawPatch) allowedPatch[key] = rawPatch[key];
      }
      const patchKeys = Object.keys(allowedPatch);
      if (!patchKeys.length) {
        if (msg.executeAfterSave === true && typeof msg.uri === 'string' && msg.uri) {
          const policy = currentPolicy();
          const execOut = await executeVerifiedUri(win, { uri: msg.uri, source, reqGeneration });
          if (execOut.code === 'SKIPPED_NATIVE') {
            return {
              ok: true,
              action: execOut.action || 'native',
              stillPrompt: execOut.action === 'prompt',
              policy,
              displayName: execOut.displayName || ''
            };
          }
          return { ...execOut, policy };
        }
        return { ok: false, code: 'EMPTY_PATCH', error: '没有修改任何设置项' };
      }

      const conflict = checkKeyVersionConflict(msg.basePolicyVersion, patchKeys);
      if (conflict) return conflict;

      const saved = safeSaveSettings(allowedPatch);
      if (!saved.ok) return saved;

      await broadcastPolicy();
      const policy = currentPolicy();
      if (msg.executeAfterSave === true && typeof msg.uri === 'string' && msg.uri) {
        const execOut = await executeVerifiedUri(win, { uri: msg.uri, source, reqGeneration });
        if (execOut.code === 'SKIPPED_NATIVE') {
          return {
            ok: true,
            action: execOut.action || 'native',
            stillPrompt: execOut.action === 'prompt',
            policy,
            displayName: execOut.displayName || ''
          };
        }
        return { ...execOut, policy };
      }
      return { ok: true, action: 'saved', policy };
    }

    if (choice === 'openAllUnknown') {
      // Require a valid admitted local URI so callers cannot skip target admission before mutating global config.
      const admitted = checkLocalTargetAdmission(msg.uri);
      if (!admitted.ok) {
        return { ok: false, code: admitted.code, error: admitted.error };
      }
      const conflict = checkKeyVersionConflict(msg.basePolicyVersion, [
        'unknownExtensionAction',
        'alwaysNativeExtensions',
        'customOpenExtensions',
        'customRevealExtensions'
      ]);
      if (conflict) return conflict;

      const saved = safeSaveSettings({ unknownExtensionAction: 'open' });
      if (!saved.ok) return saved;
      await broadcastPolicy();
      const policy = currentPolicy();
      const execOut = await executeVerifiedUri(win, { uri: msg.uri, source, reqGeneration });
      return { ...execOut, policy };
    }

    // For extension-specific choices, derive extension strictly from server-verified local URI.
    const admitted = checkLocalTargetAdmission(msg.uri);
    if (!admitted.ok) {
      return { ok: false, code: admitted.code, error: admitted.error };
    }
    const ext = extractFileExtension(admitted.parsed.filePath);
    if (!ext) {
      return { ok: false, code: 'NO_EXTENSION', error: '无法识别有效后缀名' };
    }

    const cur = settingsStore.get();
    if (choice === 'addExtNative') {
      const conflict = checkKeyVersionConflict(msg.basePolicyVersion, [
        'alwaysNativeExtensions',
        'customOpenExtensions',
        'customRevealExtensions'
      ]);
      if (conflict) return conflict;

      const nextNative = [...new Set([...cur.alwaysNativeExtensions, ext])];
      const nextOpen = cur.customOpenExtensions.filter(x => x !== ext);
      const nextReveal = cur.customRevealExtensions.filter(x => x !== ext);
      const saved = safeSaveSettings({
        alwaysNativeExtensions: nextNative,
        customOpenExtensions: nextOpen,
        customRevealExtensions: nextReveal
      });
      if (!saved.ok) return saved;
      await broadcastPolicy();
      return { ok: true, action: 'native', extension: ext, policy: currentPolicy() };
    }

    if (choice === 'addExtReveal') {
      const conflict = checkKeyVersionConflict(msg.basePolicyVersion, [
        'alwaysNativeExtensions',
        'customOpenExtensions',
        'customRevealExtensions'
      ]);
      if (conflict) return conflict;

      const saved = safeSaveSettings({
        alwaysNativeExtensions: cur.alwaysNativeExtensions.filter(x => x !== ext),
        customOpenExtensions: cur.customOpenExtensions.filter(x => x !== ext),
        customRevealExtensions: [...new Set([...cur.customRevealExtensions, ext])]
      });
      if (!saved.ok) return saved;
      await broadcastPolicy();
      const policy = currentPolicy();
      const execOut = await executeVerifiedUri(win, { uri: msg.uri, source, reqGeneration });
      return { ...execOut, extension: ext, policy };
    }

    if (choice === 'addExtOpen') {
      const conflict = checkKeyVersionConflict(msg.basePolicyVersion, [
        'alwaysNativeExtensions',
        'customOpenExtensions',
        'customRevealExtensions'
      ]);
      if (conflict) return conflict;

      const nextNative = cur.alwaysNativeExtensions.filter(x => x !== ext);
      const patch = isHardForbiddenOpenExtension(ext)
        ? {
            alwaysNativeExtensions: nextNative,
            customOpenExtensions: cur.customOpenExtensions.filter(x => x !== ext),
            customRevealExtensions: [...new Set([...cur.customRevealExtensions, ext])]
          }
        : {
            alwaysNativeExtensions: nextNative,
            customOpenExtensions: [...new Set([...cur.customOpenExtensions, ext])],
            customRevealExtensions: cur.customRevealExtensions.filter(x => x !== ext)
          };
      const saved = safeSaveSettings(patch);
      if (!saved.ok) return saved;
      await broadcastPolicy();
      const policy = currentPolicy();
      const execOut = await executeVerifiedUri(win, { uri: msg.uri, source, reqGeneration });
      return { ...execOut, extension: ext, policy };
    }

    return { ok: false, code: 'UNSUPPORTED_CHOICE', error: '不支持的选择操作' };
  }

  async function handleBindingCall(win, params) {
    if (stopped || win.isRemoteSsh) return;
    if (params?.name !== DISPATCH_BINDING_NAME) return;
    // Strict context isolation: reject calls from any context other than our main-frame isolated world.
    if (!Number.isInteger(params?.executionContextId) || params.executionContextId !== win.isolatedContextId) {
      return;
    }

    let msg;
    try { msg = JSON.parse(params.payload || '{}'); } catch { return; }
    const requestId = typeof msg.requestId === 'string' ? msg.requestId : '';
    const reqContextId = params.executionContextId;
    const reqGeneration = win.generation;
    if (!requestId) return;
    if (msg.generation !== reqGeneration) {
      await replyToWindow(win, {
        reqContextId,
        reqGeneration,
        requestId,
        payload: { ok: false, code: 'STALE_GENERATION', error: '窗口上下文已刷新' }
      });
      return;
    }

    // Re-check local window identity before any disk probe or OS action.
    const envCheck = await probeWindowEnvironment(win).catch(() => ({ isLocal: false, isRemoteSsh: true, canReveal: false }));
    if (!envCheck.isLocal) {
      win.isRemoteSsh = true;
      await disposeWindowScripts(win);
      return;
    }
    win.canNativeReveal = envCheck.canReveal;

    if (msg.type === 'probeHover') {
      const probed = probeLocalUriForHover(msg.uri, { platform, driveChecker });
      await replyToWindow(win, { reqContextId, reqGeneration, requestId, payload: probed });
      return;
    }

    const source = msg.source === 'fileTree' ? 'fileTree' : 'chat';

    if (msg.type === 'applyPromptChoice') {
      const payload = await handlePromptChoice(win, { msg, source, reqGeneration });
      await replyToWindow(win, { reqContextId, reqGeneration, requestId, payload });
      return;
    }

    if (msg.type !== 'execute') {
      await replyToWindow(win, {
        reqContextId,
        reqGeneration,
        requestId,
        payload: { ok: false, code: 'UNSUPPORTED_REQUEST', error: '不支持的请求类型' }
      });
      return;
    }

    const payload = await executeVerifiedUri(win, { uri: msg.uri, source, reqGeneration });
    await replyToWindow(win, { reqContextId, reqGeneration, requestId, payload });
  }

  async function ensureWindow(target) {
    const existing = clients.get(target.id);
    if (existing && existing.cdp.socket.readyState === WebSocket.OPEN) {
      if (existing.isRemoteSsh) {
        // Re-probe periodically so a transient probe failure can recover if window is local.
        await setupIsolatedWorld(existing);
        return existing;
      }
      if (!existing.isolatedContextId) {
        await setupIsolatedWorld(existing);
      } else {
        const alive = await pushPolicyToWindow(existing).catch(() => false);
        if (!alive) {
          await setupIsolatedWorld(existing);
        }
      }
      return existing;
    }

    if (existing) {
      existing.cdp.close();
      clients.delete(target.id);
    }

    const cdp = await connectCdpSocket(target.webSocketDebuggerUrl);
    const win = {
      id: target.id,
      title: String(target.title || ''),
      cdp,
      mainFrameId: '',
      isolatedContextId: null,
      generation: 1,
      bindingRegistered: false,
      isRemoteSsh: true,
      canNativeReveal: false
    };

    cdp.socket.addEventListener('close', () => {
      if (clients.get(target.id) === win) {
        clients.delete(target.id);
      }
    });

    cdp.onEvent(msg => {
      if (stopped) return;
      if (msg.method === 'Runtime.bindingCalled') {
        void handleBindingCall(win, msg.params).catch(err => {
          pushLog({
            status: 'error',
            source: 'bridge',
            action: 'none',
            detail: String(err?.message || err).slice(0, 180)
          });
        });
      } else if (msg.method === 'Page.frameNavigated') {
        if (msg.params?.frame?.id && msg.params.frame.id === win.mainFrameId) {
          win.isolatedContextId = null;
          win.generation += 1;
          void setupIsolatedWorld(win).catch(() => {});
        }
      } else if (msg.method === 'Runtime.executionContextDestroyed') {
        if (msg.params?.executionContextId === win.isolatedContextId) {
          win.isolatedContextId = null;
          win.generation += 1;
        }
      }
    });

    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    clients.set(target.id, win);
    await setupIsolatedWorld(win);
    return win;
  }

  async function pollOnce() {
    if (stopped || polling) return;
    polling = true;
    try {
      const port = readDebugPort(portFile);
      lastDebugPort = port;
      if (!port) {
        lastPollError = '未检测到 Antigravity 本地调试端口 (DevToolsActivePort)';
        logStatus(lastPollError);
        return;
      }
      const res = await fetch(`http://127.0.0.1:${port}/json/list`, {
        redirect: 'error',
        signal: AbortSignal.timeout(3000)
      });
      if (!res.ok) {
        lastPollError = `CDP 列表读取失败 (HTTP ${res.status})`;
        return;
      }
      const targets = await res.json();
      const pages = Array.isArray(targets) ? targets.filter(t => isAntigravityPageTarget(t, port)) : [];
      const activeIds = new Set(pages.map(t => t.id));
      for (const [id, win] of clients) {
        if (!activeIds.has(id)) {
          win.cdp.close();
          clients.delete(id);
        }
      }
      for (const target of pages) {
        try {
          await ensureWindow(target);
        } catch (err) {
          const old = clients.get(target.id);
          if (old) {
            old.cdp.close();
            clients.delete(target.id);
          }
          lastPollError = String(err?.message || err);
        }
      }
      const localCount = [...clients.values()].filter(w => !w.isRemoteSsh && w.isolatedContextId).length;
      const sshCount = [...clients.values()].filter(w => w.isRemoteSsh).length;
      lastPollError = '';
      logStatus(`Smart Open active: ${localCount} local window(s), ${sshCount} SSH skipped`);
    } catch (err) {
      lastPollError = String(err?.message || err);
      logStatus(`CDP unavailable: ${lastPollError}`);
    } finally {
      polling = false;
    }
  }

  async function broadcastPolicy() {
    if (stopped) return;
    for (const win of clients.values()) {
      if (!win.isRemoteSsh && win.isolatedContextId && win.cdp.socket.readyState === WebSocket.OPEN) {
        try {
          await pushPolicyToWindow(win);
        } catch {}
      }
    }
  }

  async function stop() {
    if (stopped) return;
    stopped = true;
    const list = [...clients.values()];
    clients.clear();
    await Promise.allSettled(list.map(async win => {
      await disposeWindowScripts(win);
      win.cdp.close();
    }));
  }

  function status() {
    const windows = [...clients.values()].map(w => ({
      title: w.title,
      local: !w.isRemoteSsh,
      attached: Boolean(!w.isRemoteSsh && w.isolatedContextId)
    }));
    const attachedCount = windows.filter(w => w.attached).length;
    const sshSkippedCount = windows.filter(w => !w.local).length;
    return {
      connected: attachedCount > 0,
      debugPort: lastDebugPort,
      attachedWindows: attachedCount,
      sshSkippedWindows: sshSkippedCount,
      windows,
      lastError: lastPollError,
      recentLogs: [...recentLogs]
    };
  }

  return {
    pollOnce,
    broadcastPolicy,
    stop,
    status,
    // Exposed for deterministic integration tests without needing live Electron windows.
    _applyPromptChoiceForTest(msg, { source = 'chat' } = {}) {
      const dummyWin = { isRemoteSsh: false, canNativeReveal: false, generation: 1, cdp: { socket: { readyState: 3 } } };
      return handlePromptChoice(dummyWin, { msg, source, reqGeneration: 1 });
    }
  };
}
