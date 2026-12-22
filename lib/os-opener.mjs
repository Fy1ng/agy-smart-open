import { spawn } from 'node:child_process';
import { once } from 'node:events';
import path from 'node:path';

const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;
const WINDOWS_ROOT_RE = /^[a-zA-Z]:\\?$/;

export function cleanGuiEnv(env = process.env) {
  const copy = { ...(env || {}) };
  for (const key of Object.keys(copy)) {
    const upper = key.toUpperCase();
    if (
      upper === 'ELECTRON_RUN_AS_NODE' ||
      upper === 'NODE_OPTIONS' ||
      upper === 'NODE_USE_ENV_PROXY' ||
      upper.startsWith('ANTIGRAVITY_') ||
      upper.startsWith('AGY_POWERTOOLS_') ||
      upper.startsWith('AGY_SWITCH_') ||
      upper.startsWith('AGY_PROXY_') ||
      upper.startsWith('AGY_SMART_OPEN_')
    ) {
      delete copy[key];
    }
  }
  return copy;
}

function assertSafeSpawnPath(filePath) {
  if (typeof filePath !== 'string' || !filePath.trim()) {
    throw new Error('文件路径无效');
  }
  if (CONTROL_CHAR_RE.test(filePath) || filePath.includes('"')) {
    throw new Error('文件路径包含不安全字符，已拦截');
  }
}

export function normalizeWindowsLaunchPath(filePath) {
  assertSafeSpawnPath(filePath);
  const slashNorm = filePath.replace(/\//g, '\\');
  if (WINDOWS_ROOT_RE.test(slashNorm)) {
    return `${slashNorm.slice(0, 2)}\\`;
  }
  return slashNorm.replace(/\\+$/, '');
}

export function buildOsLaunchSpec({
  action,
  filePath,
  isDirectory = false,
  platform = process.platform,
  env = process.env
}) {
  if (action !== 'open' && action !== 'reveal') {
    throw new Error(`不支持的操作类型: ${action}`);
  }
  assertSafeSpawnPath(filePath);
  const baseOptions = {
    detached: true,
    stdio: 'ignore',
    shell: false,
    env: cleanGuiEnv(env)
  };

  if (platform === 'win32') {
    const sysRoot = (env && env.SystemRoot) ? env.SystemRoot : 'C:\\Windows';
    const command = path.win32.join(sysRoot, 'explorer.exe');
    const cleanPath = normalizeWindowsLaunchPath(filePath);
    const isRoot = WINDOWS_ROOT_RE.test(cleanPath);
    if (action === 'reveal') {
      return {
        command,
        args: isRoot ? [`"${cleanPath}"`] : [`/select,"${cleanPath}"`],
        options: { ...baseOptions, windowsVerbatimArguments: true },
        method: 'explorer-reveal',
        degradedToParentDir: false
      };
    }
    // Always wrap the full path verbatim in quotes so commas/spaces/&/% never split Explorer arguments.
    return {
      command,
      args: [`"${cleanPath}"`],
      options: { ...baseOptions, windowsVerbatimArguments: true },
      method: 'explorer-open',
      degradedToParentDir: false
    };
  }

  if (platform === 'darwin') {
    return {
      command: '/usr/bin/open',
      args: action === 'reveal' ? ['-R', filePath] : [filePath],
      options: baseOptions,
      method: action === 'reveal' ? 'mac-open-reveal' : 'mac-open',
      degradedToParentDir: false
    };
  }

  // Linux / POSIX fallback spec (DBus FileManager1 is attempted first for reveal in executeOsAction).
  const target = action === 'reveal'
    ? (isDirectory ? filePath : path.posix.dirname(filePath))
    : filePath;
  return {
    command: 'xdg-open',
    args: [target],
    options: baseOptions,
    method: action === 'reveal' ? 'xdg-open-parent-dir' : 'xdg-open',
    degradedToParentDir: action === 'reveal' && !isDirectory
  };
}

async function tryLinuxFileManagerReveal(verifiedUri, { spawnProcess = spawn, env = process.env, timeoutMs = 2500 } = {}) {
  if (!verifiedUri || typeof verifiedUri !== 'string' || !verifiedUri.startsWith('file://')) {
    return false;
  }
  // Safe GVariant string literal for gdbus: reject quotes/control chars.
  if (CONTROL_CHAR_RE.test(verifiedUri) || verifiedUri.includes("'") || verifiedUri.includes('"')) {
    return false;
  }
  return new Promise(resolve => {
    let settled = false;
    let timer;
    const finish = ok => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(ok);
    };
    let child;
    try {
      child = spawnProcess(
        'gdbus',
        [
          'call',
          '--session',
          '--dest', 'org.freedesktop.FileManager1',
          '--object-path', '/org/freedesktop/FileManager1',
          '--method', 'org.freedesktop.FileManager1.ShowItems',
          `['${verifiedUri}']`,
          ''
        ],
        {
          stdio: 'ignore',
          shell: false,
          env: cleanGuiEnv(env)
        }
      );
    } catch {
      finish(false);
      return;
    }
    timer = setTimeout(() => {
      try { child?.kill?.(); } catch {}
      finish(false);
    }, timeoutMs);
    child.once('error', () => finish(false));
    child.once('close', code => finish(code === 0));
  });
}

async function spawnDetachedAndVerify(command, args, options, { spawnProcess = spawn, timeoutMs = 4000 } = {}) {
  let child;
  try {
    child = spawnProcess(command, args, options);
  } catch (err) {
    throw new Error(`启动系统程序失败: ${err?.message || err}`);
  }
  let timer;
  try {
    await Promise.race([
      once(child, 'spawn'),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('启动系统程序超时')), timeoutMs);
      })
    ]);
  } catch (err) {
    throw new Error(`启动系统程序失败: ${err?.message || err}`);
  } finally {
    clearTimeout(timer);
  }
  child.on('error', () => {});
  child.unref?.();
}

/**
 * Executes a verified OS open or reveal action.
 * Never falls back from reveal -> open.
 */
export async function executeOsAction({
  action,
  filePath,
  verifiedUri = '',
  isDirectory = false,
  platform = process.platform,
  env = process.env,
  spawnProcess = spawn,
  nativeReveal = null
}) {
  if (action !== 'open' && action !== 'reveal') {
    throw new Error(`不支持的操作类型: ${action}`);
  }
  assertSafeSpawnPath(filePath);

  if (action === 'reveal') {
    // Prefer Antigravity native revealInFilePicker (reuses existing Explorer/Finder window) using server-verified URI.
    if (typeof nativeReveal === 'function' && verifiedUri && !isDirectory) {
      try {
        const nativeOk = await nativeReveal(verifiedUri);
        if (nativeOk === true) {
          return {
            ok: true,
            submitted: true,
            action: 'reveal',
            method: 'electron-native-reveal',
            degradedToParentDir: false
          };
        }
      } catch {
        // Fall through to OS reveal command (never to open).
      }
    }

    if (platform !== 'win32' && platform !== 'darwin') {
      const dbusOk = await tryLinuxFileManagerReveal(verifiedUri, { spawnProcess, env });
      if (dbusOk) {
        return {
          ok: true,
          submitted: true,
          action: 'reveal',
          method: 'freedesktop-filemanager1',
          degradedToParentDir: false
        };
      }
    }
  }

  const spec = buildOsLaunchSpec({ action, filePath, isDirectory, platform, env });
  await spawnDetachedAndVerify(spec.command, spec.args, spec.options, { spawnProcess });
  return {
    ok: true,
    submitted: true,
    action,
    method: spec.method,
    degradedToParentDir: spec.degradedToParentDir
  };
}
