import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildClientPolicy,
  classifyTarget,
  extractFileExtension,
  normalizeExtensionList
} from '../lib/classifier.mjs';
import { DEFAULT_SETTINGS } from '../lib/settings.mjs';

test('default classification opens documents, plain text, images, media, and chat folders', () => {
  const openCases = [
    ['C:\\docs\\report.pdf', false, 'chat', 'document'],
    ['C:\\docs\\sheet.xlsx', false, 'chat', 'document'],
    ['C:\\docs\\slides.pptx', false, 'fileTree', 'document'],
    ['C:\\docs\\notes.md', false, 'chat', 'plainText'],
    ['C:\\docs\\readme.txt', false, 'chat', 'plainText'],
    ['C:\\pics\\photo.png', false, 'chat', 'image'],
    ['C:\\pics\\vector.svg', false, 'fileTree', 'image'],
    ['C:\\media\\clip.mp4', false, 'chat', 'media'],
    ['C:\\media\\song.flac', false, 'chat', 'media'],
    ['C:\\workspace\\assets', true, 'chat', 'folder']
  ];
  for (const [filePath, isDirectory, source, expectedCategory] of openCases) {
    const res = classifyTarget({ filePath, isDirectory, source, settings: DEFAULT_SETTINGS });
    assert.equal(res.action, 'open', `expected open for ${filePath}`);
    assert.equal(res.category, expectedCategory, `expected category ${expectedCategory} for ${filePath}`);
  }
});

test('default classification reveals executables, scripts, installers, and macOS app bundles', () => {
  const revealCases = [
    ['C:\\bin\\setup.exe', false],
    ['C:\\bin\\run.bat', false],
    ['C:\\bin\\deploy.cmd', false],
    ['C:\\bin\\script.ps1', false],
    ['C:\\bin\\macro.vbs', false],
    ['C:\\bin\\pkg.msi', false],
    ['C:\\bin\\shortcut.lnk', false],
    ['C:\\bin\\tool.jar', false],
    ['C:\\bin\\app.msixbundle', false],
    ['C:\\bin\\pkg.appxbundle', false],
    ['C:\\bin\\setup.appinstaller', false],
    ['C:\\bin\\patch.msu', false],
    ['C:\\bin\\pkg.flatpak', false],
    ['C:\\bin\\evil.exe.', false],
    ['C:\\bin\\evil.bat   ', false],
    ['/Applications/Demo.app', true],
    ['/Users/dev/Suite.mpkg', true]
  ];
  for (const [filePath, isDirectory] of revealCases) {
    const res = classifyTarget({ filePath, isDirectory, source: 'chat', settings: DEFAULT_SETTINGS });
    assert.equal(res.action, 'reveal', `expected reveal for ${filePath}`);
    assert.equal(res.category, 'executable', `expected executable category for ${filePath}`);
  }
});

test('everyday code and config files remain native by default (including .ts and .js)', () => {
  const nativeCases = [
    'C:\\src\\index.ts',
    'C:\\src\\module.mts',
    'C:\\src\\common.cts',
    'C:\\src\\app.tsx',
    'C:\\src\\main.js',
    'C:\\src\\helper.mjs',
    'C:\\src\\script.py',
    'C:\\src\\config.json',
    'C:\\src\\page.html',
    'C:\\src\\style.css',
    'C:\\src\\Makefile',
    'C:\\src\\.gitignore'
  ];
  for (const filePath of nativeCases) {
    const res = classifyTarget({ filePath, isDirectory: false, source: 'chat', settings: DEFAULT_SETTINGS });
    assert.equal(res.action, 'native', `expected native for ${filePath}`);
  }
});

test('file tree directories preserve native expand/collapse unless openFileTreeFolders is enabled', () => {
  const preserved = classifyTarget({
    filePath: 'C:\\repo\\src',
    isDirectory: true,
    source: 'fileTree',
    settings: DEFAULT_SETTINGS
  });
  assert.equal(preserved.action, 'native');
  assert.equal(preserved.reason, 'file-tree-folder-preserved');

  const opened = classifyTarget({
    filePath: 'C:\\repo\\src',
    isDirectory: true,
    source: 'fileTree',
    settings: { ...DEFAULT_SETTINGS, openFileTreeFolders: true }
  });
  assert.equal(opened.action, 'open');
  assert.equal(opened.reason, 'folder-default-open');
});

test('hard security ceiling blocks customOpenExtensions from direct-opening runnable or script files', () => {
  const riskySettings = {
    ...DEFAULT_SETTINGS,
    categories: { ...DEFAULT_SETTINGS.categories, executables: false },
    customOpenExtensions: ['.exe', '.bat', '.js', '.py', '.sh', '.msixbundle', '.appxbundle', '.appinstaller', '.msu', '.zip']
  };
  for (const dangerous of [
    'C:\\a.exe', 'C:\\b.bat', 'C:\\c.js', 'C:\\d.py', 'C:\\e.sh',
    'C:\\f.msixbundle', 'C:\\g.appxbundle', 'C:\\h.appinstaller', 'C:\\i.msu'
  ]) {
    const res = classifyTarget({ filePath: dangerous, isDirectory: false, source: 'chat', settings: riskySettings });
    assert.equal(res.action, 'reveal', `${dangerous} must be forced to reveal`);
    assert.equal(res.reason, 'forced-reveal-runnable');
  }
  const safeCustom = classifyTarget({ filePath: 'C:\\archive.zip', isDirectory: false, source: 'chat', settings: riskySettings });
  assert.equal(safeCustom.action, 'open');
  assert.equal(safeCustom.category, 'customOpen');
});

test('alwaysNativeExtensions takes highest precedence and normalizeExtensionList sanitizes input', () => {
  assert.deepEqual(
    normalizeExtensionList(' md, *.PDF ; .svg  invalid/ext  .PDF  '),
    ['.md', '.pdf', '.svg']
  );
  assert.equal(extractFileExtension('C:\\dir\\file.PDF... '), '.pdf');
  assert.equal(extractFileExtension('C:\\dir\\.env'), '');

  const settings = {
    ...DEFAULT_SETTINGS,
    alwaysNativeExtensions: ['.md', '.exe', '.app']
  };
  assert.equal(classifyTarget({ filePath: 'C:\\doc.md', isDirectory: false, source: 'chat', settings }).action, 'native');
  assert.equal(classifyTarget({ filePath: 'C:\\run.exe', isDirectory: false, source: 'chat', settings }).action, 'native');
  assert.equal(classifyTarget({ filePath: '/Applications/A.app', isDirectory: true, source: 'chat', settings }).action, 'native');
});

test('buildClientPolicy reflects disabled toggles and normalized rules', () => {
  const policy = buildClientPolicy({
    ...DEFAULT_SETTINGS,
    enabled: false,
    customOpenExtensions: ['zip', '.7Z']
  }, { version: 7, leaseMs: 12000 });
  assert.equal(policy.version, 7);
  assert.equal(policy.leaseMs, 12000);
  assert.equal(policy.enabled, false);
  assert.deepEqual(policy.customOpenExtensions, ['.zip', '.7z']);
  assert.equal(policy.builtin.media.includes('.ts'), false);
  assert.equal(policy.builtin.media.includes('.mts'), false);
});
