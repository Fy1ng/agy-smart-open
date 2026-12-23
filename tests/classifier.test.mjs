import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildClientPolicy,
  classifyTarget,
  extractFileExtension,
  isApprovedOpenExtension,
  normalizeExtensionList
} from '../lib/classifier.mjs';
import { DEFAULT_SETTINGS } from '../lib/settings.mjs';

test('default classification opens documents, plain text, images, media, and chat folders', () => {
  const openCases = [
    ['C:\\docs\\report.pdf', false, 'chat', 'document'],
    ['C:\\docs\\sheet.xlsx', false, 'chat', 'document'],
    ['C:\\docs\\slides.pptx', false, 'fileTree', 'document'],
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

  // Markdown (.md / .markdown) stays native by default across all unknownExtensionAction modes unless explicitly opted in.
  for (const mode of ['prompt', 'open', 'reveal', 'native']) {
    const s = { ...DEFAULT_SETTINGS, unknownExtensionAction: mode };
    for (const mdPath of ['C:\\docs\\notes.md', 'C:\\docs\\guide.markdown']) {
      const res = classifyTarget({ filePath: mdPath, isDirectory: false, source: 'chat', settings: s });
      assert.equal(res.action, 'native', `expected native for ${mdPath} in mode=${mode}`);
      assert.equal(res.category, 'markdown');
    }
    assert.equal(isApprovedOpenExtension('.md', s), false);
    assert.equal(isApprovedOpenExtension('.markdown', s), false);
  }
  // Even when categories.markdown is omitted (undefined), markdown MUST still fail safe to native.
  assert.equal(classifyTarget({ filePath: 'C:\\docs\\notes.md', isDirectory: false, source: 'chat', settings: { unknownExtensionAction: 'open', categories: {} } }).action, 'native');
  assert.equal(isApprovedOpenExtension('.md', { unknownExtensionAction: 'open', categories: {} }), false);

  const mdEnabled = { ...DEFAULT_SETTINGS, categories: { ...DEFAULT_SETTINGS.categories, markdown: true } };
  assert.equal(classifyTarget({ filePath: 'C:\\docs\\notes.md', isDirectory: false, source: 'chat', settings: mdEnabled }).action, 'open');
  assert.equal(classifyTarget({ filePath: 'C:\\docs\\guide.markdown', isDirectory: false, source: 'fileTree', settings: mdEnabled }).action, 'open');
  assert.equal(isApprovedOpenExtension('.md', mdEnabled), true);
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

test('unlisted extensions prompt by default, stay native when configured, and open under scope B while hard-forbidden scripts stay reveal', () => {
  const promptCases = [
    ['C:\\work\\project.fy', false],
    ['C:\\src\\index.ts', false],
    ['C:\\src\\module.mts', false],
    ['C:\\src\\common.cts', false],
    ['C:\\src\\app.tsx', false],
    ['C:\\src\\config.json', false],
    ['C:\\src\\page.html', false],
    ['C:\\src\\style.css', false],
    ['C:\\src\\main.js', true],
    ['C:\\src\\script.py', true]
  ];
  for (const [filePath, expectHardForbidden] of promptCases) {
    const res = classifyTarget({ filePath, isDirectory: false, source: 'chat', settings: DEFAULT_SETTINGS });
    assert.equal(res.action, 'prompt', `expected prompt for ${filePath}`);
    assert.equal(res.isHardForbidden, expectHardForbidden, `unexpected isHardForbidden for ${filePath}`);
  }

  // Extensionless files remain native even under prompt or open mode
  for (const noExt of ['C:\\src\\Makefile', 'C:\\src\\.gitignore']) {
    assert.equal(classifyTarget({ filePath: noExt, isDirectory: false, source: 'chat', settings: DEFAULT_SETTINGS }).action, 'native');
    assert.equal(classifyTarget({ filePath: noExt, isDirectory: false, source: 'chat', settings: { ...DEFAULT_SETTINGS, unknownExtensionAction: 'open' } }).action, 'native');
  }

  // Explicit native mode preserves native for unlisted extensions
  const nativeSettings = { ...DEFAULT_SETTINGS, unknownExtensionAction: 'native' };
  for (const [filePath] of promptCases) {
    assert.equal(classifyTarget({ filePath, isDirectory: false, source: 'chat', settings: nativeSettings }).action, 'native');
  }

  // Scope B ("open"): unlisted non-runnable files (including .fy, .ts, .json) open; OS-runnable scripts (.js, .py, .sh) force reveal!
  const openAllSettings = { ...DEFAULT_SETTINGS, unknownExtensionAction: 'open' };
  for (const openable of ['C:\\work\\project.fy', 'C:\\src\\index.ts', 'C:\\src\\module.mts', 'C:\\src\\config.json', 'C:\\src\\helper.mjs']) {
    const res = classifyTarget({ filePath: openable, isDirectory: false, source: 'chat', settings: openAllSettings });
    assert.equal(res.action, 'open', `expected open under scope B for ${openable}`);
  }
  for (const runnable of ['C:\\src\\main.js', 'C:\\src\\script.py', 'C:\\src\\run.sh', 'C:\\bin\\setup.exe']) {
    const res = classifyTarget({ filePath: runnable, isDirectory: false, source: 'chat', settings: openAllSettings });
    assert.equal(res.action, 'reveal', `expected forced reveal under scope B for ${runnable}`);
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

test('disabled built-in categories stay native across all unknownExtensionAction modes unless explicitly customized', () => {
  const modes = ['prompt', 'open', 'reveal', 'native'];
  for (const mode of modes) {
    const disabledDocs = {
      ...DEFAULT_SETTINGS,
      unknownExtensionAction: mode,
      categories: { ...DEFAULT_SETTINGS.categories, documents: false, images: false, media: false, plainText: false, executables: false }
    };
    assert.equal(classifyTarget({ filePath: 'C:\\a.pdf', isDirectory: false, source: 'chat', settings: disabledDocs }).action, 'native', `pdf mode=${mode}`);
    assert.equal(classifyTarget({ filePath: 'C:\\b.png', isDirectory: false, source: 'chat', settings: disabledDocs }).action, 'native', `png mode=${mode}`);
    assert.equal(classifyTarget({ filePath: 'C:\\c.mp4', isDirectory: false, source: 'chat', settings: disabledDocs }).action, 'native', `mp4 mode=${mode}`);
    assert.equal(classifyTarget({ filePath: 'C:\\d.txt', isDirectory: false, source: 'chat', settings: disabledDocs }).action, 'native', `txt mode=${mode}`);
    assert.equal(classifyTarget({ filePath: 'C:\\d.md', isDirectory: false, source: 'chat', settings: disabledDocs }).action, 'native', `md mode=${mode}`);
    assert.equal(classifyTarget({ filePath: 'C:\\e.exe', isDirectory: false, source: 'chat', settings: disabledDocs }).action, 'native', `exe mode=${mode}`);

    // Explicit custom rule still overrides a disabled built-in category
    const withCustom = { ...disabledDocs, customOpenExtensions: ['.pdf'], customRevealExtensions: ['.exe'] };
    assert.equal(classifyTarget({ filePath: 'C:\\a.pdf', isDirectory: false, source: 'chat', settings: withCustom }).action, 'open');
    assert.equal(classifyTarget({ filePath: 'C:\\e.exe', isDirectory: false, source: 'chat', settings: withCustom }).action, 'reveal');
  }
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
