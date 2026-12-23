export const UNKNOWN_EXTENSION_ACTIONS = Object.freeze([
  'prompt',
  'open',
  'reveal',
  'native'
]);

export const DOCUMENT_EXTENSIONS = Object.freeze([
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.xlsm', '.xlsb',
  '.ppt', '.pptx', '.csv', '.tsv', '.rtf',
  '.odt', '.ods', '.odp', '.epub',
  '.wps', '.et', '.dps',
  '.pages', '.numbers', '.key',
  '.xmind', '.vsdx', '.oxps', '.xps', '.ofd'
]);

export const PLAIN_TEXT_EXTENSIONS = Object.freeze([
  '.txt'
]);

export const MARKDOWN_EXTENSIONS = Object.freeze([
  '.md', '.markdown'
]);

export const IMAGE_EXTENSIONS = Object.freeze([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.ico',
  '.tif', '.tiff', '.svg', '.avif', '.heic', '.heif', '.jfif',
  '.psd', '.ai', '.eps', '.raw', '.cr2', '.nef', '.arw', '.dng', '.tga', '.exr'
]);

// Deliberately excludes .ts and .mts (TypeScript source files).
export const MEDIA_EXTENSIONS = Object.freeze([
  '.mp4', '.mkv', '.mov', '.avi', '.wmv', '.flv', '.webm', '.m4v',
  '.mpg', '.mpeg', '.m2ts', '.3gp', '.3g2', '.ogv', '.rmvb', '.rm', '.vob', '.asf', '.f4v',
  '.mp3', '.wav', '.flac', '.aac', '.ogg', '.oga', '.opus', '.m4a', '.wma',
  '.aiff', '.aif', '.mid', '.midi', '.amr', '.ape', '.alac', '.mka'
]);

// Default executable / script / installer / shortcut extensions -> reveal in folder.
// Deliberately excludes everyday source files (.js, .mjs, .cjs, .ts, .mts, .cts, .py, .sh) so they stay native.
export const EXECUTABLE_REVEAL_EXTENSIONS = Object.freeze([
  '.exe', '.msi', '.msp', '.msu', '.msix', '.msixbundle', '.appx', '.appxbundle', '.appinstaller', '.com',
  '.bat', '.cmd', '.ps1', '.psm1', '.psd1',
  '.vbs', '.vbe', '.jse', '.wsf', '.wsh', '.hta',
  '.scr', '.pif', '.reg', '.msc', '.cpl', '.lnk', '.url', '.jar',
  '.dmg', '.pkg', '.mpkg', '.app', '.appimage', '.deb', '.rpm', '.flatpak', '.flatpakref', '.snap',
  '.apk', '.xapk', '.apkm', '.ipa'
]);

// Hard security ceiling: NEVER allowed to use direct OS "open", even under "open all" or customOpenExtensions.
// Strictly includes OS-executable binaries, installers, shortcuts, and script types that OS shells/launchers execute directly
// (e.g. .js via Windows WSH, .py/.pyw via Python Launcher, .sh/.command via shell).
// Non-OS-runnable source/config extensions (.ts, .tsx, .mts, .cts, .jsx, .mjs, .cjs, .json, .fy, etc.) are allowed under scope B.
export const HARD_FORBIDDEN_OPEN_EXTENSIONS = Object.freeze([
  ...EXECUTABLE_REVEAL_EXTENSIONS,
  '.js',
  '.py', '.pyw', '.rb', '.pl', '.php',
  '.sh', '.bash', '.zsh', '.fish', '.command', '.tool',
  '.workflow', '.action', '.desktop', '.application', '.gadget',
  '.inf', '.scf', '.chm', '.cab', '.crx', '.xpi', '.vsix', '.nupkg',
  '.settingcontent-ms', '.library-ms', '.searchconnector-ms', '.website', '.diagcab',
  '.iso', '.img', '.vhd', '.vhdx',
  '.dll', '.sys', '.drv', '.ocx', '.bin', '.run', '.out', '.elf', '.so', '.dylib'
]);

// Directory-shaped bundles (especially macOS) must never be treated as plain folders for direct "open".
export const BUNDLE_DIRECTORY_EXTENSIONS = Object.freeze([
  '.app', '.bundle', '.pkg', '.mpkg', '.prefpane', '.action', '.workflow',
  '.plugin', '.kext', '.framework', '.xpc', '.appex'
]);

const DOCUMENT_SET = new Set(DOCUMENT_EXTENSIONS);
const PLAIN_TEXT_SET = new Set(PLAIN_TEXT_EXTENSIONS);
const MARKDOWN_SET = new Set(MARKDOWN_EXTENSIONS);
const IMAGE_SET = new Set(IMAGE_EXTENSIONS);
const MEDIA_SET = new Set(MEDIA_EXTENSIONS);
const EXECUTABLE_REVEAL_SET = new Set(EXECUTABLE_REVEAL_EXTENSIONS);
const HARD_FORBIDDEN_OPEN_SET = new Set(HARD_FORBIDDEN_OPEN_EXTENSIONS);
const BUNDLE_DIRECTORY_SET = new Set(BUNDLE_DIRECTORY_EXTENSIONS);

const SAFE_EXTENSION_RE = /^\.[a-z0-9][a-z0-9+-]{0,23}$/;
export const MAX_CUSTOM_EXTENSIONS = 128;

export function normalizeExtension(raw) {
  if (typeof raw !== 'string') return '';
  let s = raw.trim().toLowerCase();
  if (!s) return '';
  while (s.startsWith('*')) s = s.slice(1).trim();
  if (!s.startsWith('.')) s = `.${s}`;
  if (!SAFE_EXTENSION_RE.test(s)) return '';
  return s;
}

export function normalizeExtensionList(input) {
  const rawItems = Array.isArray(input)
    ? input
    : (typeof input === 'string' ? input.split(/[\s,;，；]+/) : []);
  const out = [];
  const seen = new Set();
  for (const item of rawItems) {
    const ext = normalizeExtension(String(item || ''));
    if (!ext || seen.has(ext)) continue;
    seen.add(ext);
    out.push(ext);
    if (out.length >= MAX_CUSTOM_EXTENSIONS) break;
  }
  return out;
}

export function extractFileExtension(filePathOrName) {
  if (typeof filePathOrName !== 'string') return '';
  const trimmed = filePathOrName.trim();
  if (!trimmed) return '';
  const withoutTrailingSlashes = trimmed.replace(/[\\/]+$/, '');
  if (!withoutTrailingSlashes) return '';
  const slashIdx = Math.max(withoutTrailingSlashes.lastIndexOf('/'), withoutTrailingSlashes.lastIndexOf('\\'));
  const base = slashIdx >= 0 ? withoutTrailingSlashes.slice(slashIdx + 1) : withoutTrailingSlashes;
  // Strip trailing dots and spaces so Windows names like "evil.exe." cannot dodge extension checks.
  const cleanedBase = base.replace(/[. ]+$/, '');
  if (!cleanedBase || cleanedBase === '.' || cleanedBase === '..') return '';
  const dotIdx = cleanedBase.lastIndexOf('.');
  // Dotfiles without a second extension (e.g. ".gitignore", ".env") have no extension.
  if (dotIdx <= 0) return '';
  const ext = cleanedBase.slice(dotIdx).toLowerCase();
  return SAFE_EXTENSION_RE.test(ext) ? ext : '';
}

export function isHardForbiddenOpenExtension(ext) {
  return Boolean(ext && HARD_FORBIDDEN_OPEN_SET.has(String(ext).toLowerCase()));
}

export function isBundleDirectoryExtension(ext) {
  return Boolean(ext && BUNDLE_DIRECTORY_SET.has(String(ext).toLowerCase()));
}

export function isApprovedOpenExtension(ext, settings = {}) {
  const lower = String(ext || '').toLowerCase();
  if (!lower || HARD_FORBIDDEN_OPEN_SET.has(lower)) return false;
  const customOpen = normalizeExtensionList(settings.customOpenExtensions);
  if (customOpen.includes(lower)) return true;
  const categories = settings.categories || {};
  if (DOCUMENT_SET.has(lower)) return categories.documents !== false;
  if (PLAIN_TEXT_SET.has(lower)) return categories.plainText !== false;
  if (MARKDOWN_SET.has(lower)) return categories.markdown === true;
  if (IMAGE_SET.has(lower)) return categories.images !== false;
  if (MEDIA_SET.has(lower)) return categories.media !== false;
  if (EXECUTABLE_REVEAL_SET.has(lower)) return false;
  return normalizeUnknownAction(settings.unknownExtensionAction) === 'open';
}

export function normalizeUnknownAction(raw) {
  return UNKNOWN_EXTENSION_ACTIONS.includes(raw) ? raw : 'prompt';
}

/**
 * Pure classification decision used on both renderer (isolated world) and sidecar (authoritative).
 * Returns: { action: 'open' | 'reveal' | 'prompt' | 'native', category: string, reason: string, extension: string, isHardForbidden?: boolean }
 */
export function classifyTarget({
  filePath = '',
  isDirectory = false,
  source = 'chat',
  settings = {}
} = {}) {
  const ext = extractFileExtension(filePath);

  if (settings.enabled === false) {
    return { action: 'native', category: 'disabled', reason: 'plugin-disabled', extension: ext };
  }
  if (source === 'chat' && settings.interceptChatLinks === false) {
    return { action: 'native', category: 'scope-disabled', reason: 'chat-links-disabled', extension: ext };
  }
  if (source === 'fileTree' && settings.interceptFileTree === false) {
    return { action: 'native', category: 'scope-disabled', reason: 'file-tree-disabled', extension: ext };
  }

  const categories = settings.categories && typeof settings.categories === 'object'
    ? settings.categories
    : {};
  const alwaysNative = new Set(normalizeExtensionList(settings.alwaysNativeExtensions));
  const customReveal = new Set(normalizeExtensionList(settings.customRevealExtensions));
  const customOpen = new Set(normalizeExtensionList(settings.customOpenExtensions));

  // Bundle directories (e.g. macOS .app / .pkg) take precedence over generic folder open.
  if (isDirectory && isBundleDirectoryExtension(ext)) {
    if (alwaysNative.has(ext)) {
      return { action: 'native', category: 'alwaysNative', reason: 'always-native-override', extension: ext };
    }
    if (customReveal.has(ext) || categories.executables !== false || customOpen.has(ext)) {
      return { action: 'reveal', category: 'executable', reason: 'bundle-directory-reveal', extension: ext };
    }
    return { action: 'native', category: 'bundle', reason: 'executables-disabled', extension: ext };
  }

  if (isDirectory) {
    if (categories.folders === false) {
      return { action: 'native', category: 'folder', reason: 'folders-disabled', extension: ext };
    }
    if (source === 'fileTree' && settings.openFileTreeFolders !== true) {
      return { action: 'native', category: 'folder', reason: 'file-tree-folder-preserved', extension: ext };
    }
    return { action: 'open', category: 'folder', reason: 'folder-default-open', extension: ext };
  }

  if (!ext) {
    return { action: 'native', category: 'unknown', reason: 'no-extension', extension: '' };
  }

  if (alwaysNative.has(ext)) {
    return { action: 'native', category: 'alwaysNative', reason: 'always-native-override', extension: ext };
  }

  if (customReveal.has(ext)) {
    return { action: 'reveal', category: 'customReveal', reason: 'custom-reveal', extension: ext };
  }

  if (categories.executables !== false && EXECUTABLE_REVEAL_SET.has(ext)) {
    return { action: 'reveal', category: 'executable', reason: 'executable-reveal', extension: ext };
  }

  if (customOpen.has(ext)) {
    if (HARD_FORBIDDEN_OPEN_SET.has(ext)) {
      return { action: 'reveal', category: 'executable', reason: 'forced-reveal-runnable', extension: ext };
    }
    return { action: 'open', category: 'customOpen', reason: 'custom-open', extension: ext };
  }

  if (DOCUMENT_SET.has(ext)) {
    return categories.documents !== false
      ? { action: 'open', category: 'document', reason: 'document-open', extension: ext }
      : { action: 'native', category: 'document', reason: 'category-disabled', extension: ext };
  }

  if (PLAIN_TEXT_SET.has(ext)) {
    return categories.plainText !== false
      ? { action: 'open', category: 'plainText', reason: 'plaintext-open', extension: ext }
      : { action: 'native', category: 'plainText', reason: 'category-disabled', extension: ext };
  }

  if (MARKDOWN_SET.has(ext)) {
    return categories.markdown === true
      ? { action: 'open', category: 'markdown', reason: 'markdown-open', extension: ext }
      : { action: 'native', category: 'markdown', reason: 'category-disabled', extension: ext };
  }

  if (IMAGE_SET.has(ext)) {
    return categories.images !== false
      ? { action: 'open', category: 'image', reason: 'image-open', extension: ext }
      : { action: 'native', category: 'image', reason: 'category-disabled', extension: ext };
  }

  if (MEDIA_SET.has(ext)) {
    return categories.media !== false
      ? { action: 'open', category: 'media', reason: 'media-open', extension: ext }
      : { action: 'native', category: 'media', reason: 'category-disabled', extension: ext };
  }

  if (EXECUTABLE_REVEAL_SET.has(ext)) {
    return { action: 'native', category: 'executable', reason: 'category-disabled', extension: ext };
  }

  const unknownAction = normalizeUnknownAction(settings.unknownExtensionAction);
  if (unknownAction === 'open') {
    if (HARD_FORBIDDEN_OPEN_SET.has(ext)) {
      return { action: 'reveal', category: 'executable', reason: 'forced-reveal-runnable', extension: ext };
    }
    return { action: 'open', category: 'unknownOpen', reason: 'unknown-default-open', extension: ext };
  }
  if (unknownAction === 'reveal') {
    return { action: 'reveal', category: 'unknownReveal', reason: 'unknown-default-reveal', extension: ext };
  }
  if (unknownAction === 'prompt') {
    return {
      action: 'prompt',
      category: 'unknown',
      reason: 'unknown-prompt',
      extension: ext,
      isHardForbidden: HARD_FORBIDDEN_OPEN_SET.has(ext)
    };
  }

  return { action: 'native', category: 'other', reason: 'unmatched-extension', extension: ext };
}

export function buildClientPolicy(settings, { version = 1, leaseMs = 25_000, allowedLocalDrives = null, posixMountPolicy = null } = {}) {
  return {
    version: Number(version) || 1,
    leaseMs,
    allowedLocalDrives: Array.isArray(allowedLocalDrives)
      ? [...new Set(allowedLocalDrives.map(d => String(d || '').trim().slice(0, 1).toUpperCase()).filter(d => /^[A-Z]$/.test(d)))]
      : null,
    posixMountPolicy: posixMountPolicy && typeof posixMountPolicy === 'object'
      ? {
          ready: posixMountPolicy.ready === true,
          mounts: Array.isArray(posixMountPolicy.mounts)
            ? posixMountPolicy.mounts.map(m => ({
                mountPoint: String(m.mountPoint || ''),
                isNetwork: Boolean(m.isNetwork)
              }))
            : []
        }
      : null,
    enabled: settings.enabled !== false,
    interceptChatLinks: settings.interceptChatLinks !== false,
    interceptFileTree: settings.interceptFileTree !== false,
    openFileTreeFolders: settings.openFileTreeFolders === true,
    showToast: settings.showToast !== false,
    unknownExtensionAction: normalizeUnknownAction(settings.unknownExtensionAction),
    categories: {
      documents: settings.categories?.documents !== false,
      plainText: settings.categories?.plainText !== false,
      markdown: settings.categories?.markdown === true,
      images: settings.categories?.images !== false,
      media: settings.categories?.media !== false,
      folders: settings.categories?.folders !== false,
      executables: settings.categories?.executables !== false
    },
    customOpenExtensions: normalizeExtensionList(settings.customOpenExtensions),
    customRevealExtensions: normalizeExtensionList(settings.customRevealExtensions),
    alwaysNativeExtensions: normalizeExtensionList(settings.alwaysNativeExtensions),
    builtin: {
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
