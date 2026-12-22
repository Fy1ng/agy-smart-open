import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { buildClientPolicy } from '../lib/classifier.mjs';
import { DEFAULT_SETTINGS } from '../lib/settings.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAIN_HELPER_SRC = fs.readFileSync(path.join(ROOT, 'lib', 'page-main-helper.js'), 'utf8');
const ISOLATED_SRC = fs.readFileSync(path.join(ROOT, 'lib', 'page-isolated-script.js'), 'utf8');

class FakeElement {
  constructor(tag, attrs = {}, parent = null) {
    this.tagName = tag.toUpperCase();
    this.attrs = new Map(Object.entries(attrs));
    this.parentElement = parent;
    this.children = [];
    this.style = {};
    this.textContent = '';
    if (parent) parent.children.push(this);
  }
  getAttribute(name) {
    return this.attrs.has(name) ? String(this.attrs.get(name)) : null;
  }
  setAttribute(name, val) {
    this.attrs.set(name, String(val));
  }
  removeAttribute(name) {
    this.attrs.delete(name);
  }
  appendChild(child) {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }
  remove() {
    if (this.parentElement) {
      const idx = this.parentElement.children.indexOf(this);
      if (idx >= 0) this.parentElement.children.splice(idx, 1);
    }
  }
  contains(node) {
    for (let n = node; n; n = n.parentElement) {
      if (n === this) return true;
    }
    return false;
  }
  matches(selector) {
    const parts = selector.split(',').map(s => s.trim()).filter(Boolean);
    for (const part of parts) {
      if (matchSimple(this, part)) return true;
    }
    return false;
  }
  closest(selector) {
    for (let n = this; n; n = n.parentElement) {
      if (n.matches(selector)) return n;
    }
    return null;
  }
  querySelector(selector) {
    for (const child of this.children) {
      if (child.matches(selector)) return child;
      const deep = child.querySelector(selector);
      if (deep) return deep;
    }
    return null;
  }
}

function matchSimple(el, sel) {
  let rest = sel;
  const tagMatch = rest.match(/^([a-zA-Z0-9-]+)/);
  if (tagMatch) {
    if (el.tagName !== tagMatch[1].toUpperCase()) return false;
    rest = rest.slice(tagMatch[1].length);
  }
  const attrRe = /\[([^\]=^$*]+)(?:(\^=|\*=|=)"([^"]*)"(?:\s*i)?)?\]/g;
  let m;
  let matchedAny = Boolean(tagMatch);
  while ((m = attrRe.exec(rest)) !== null) {
    matchedAny = true;
    const [, name, op, expected] = m;
    const actual = el.getAttribute(name);
    if (actual === null) return false;
    if (op === '=') {
      if (actual !== expected) return false;
    } else if (op === '^=') {
      if (!actual.startsWith(expected)) return false;
    } else if (op === '*=') {
      if (!actual.toLowerCase().includes(expected.toLowerCase())) return false;
    }
  }
  return matchedAny;
}

function createTwoWorldHarness({ policyOverrides = {}, leaseMs = 25_000, allowedLocalDrives = ['C'] } = {}) {
  const winListeners = new Map();
  const docListeners = new Map();
  const dispatched = [];

  const body = new FakeElement('body');

  function addListener(map, type, fn) {
    if (!map.has(type)) map.set(type, new Set());
    map.get(type).add(fn);
  }
  function removeListener(map, type, fn) {
    map.get(type)?.delete(fn);
  }

  // Share the same DOM tree while keeping JS globals strictly separated between main world and isolated world!
  const sharedDoc = {
    body,
    createElement: tag => new FakeElement(tag),
    addEventListener: (type, fn) => addListener(docListeners, type, fn),
    removeEventListener: (type, fn) => removeListener(docListeners, type, fn)
  };
  const sharedWindow = {
    addEventListener: (type, fn) => addListener(winListeners, type, fn),
    removeEventListener: (type, fn) => removeListener(winListeners, type, fn)
  };

  FakeElement.prototype.dispatchEvent = function (ev) {
    ev.target = this;
    for (const fn of [...(docListeners.get(ev.type) || [])]) {
      fn(ev);
    }
    return true;
  };

  class FakeCustomEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
      this.bubbles = Boolean(init.bubbles);
      this.cancelable = Boolean(init.cancelable);
    }
  }

  const mainWorld = vm.createContext({
    document: sharedDoc,
    window: sharedWindow,
    CustomEvent: FakeCustomEvent,
    Object, Array, JSON, String, Boolean, RegExp, Error, console
  });
  mainWorld.globalThis = mainWorld;

  const isolatedWorld = vm.createContext({
    document: sharedDoc,
    window: sharedWindow,
    navigator: { platform: 'Win32' },
    URL,
    CustomEvent: FakeCustomEvent,
    setTimeout,
    clearTimeout,
    Date,
    Math,
    Object, Array, Map, Set, Promise, JSON, String, Number, Boolean, RegExp, Error, Uint8Array, console,
    __agySmartOpenDispatch(raw) {
      const payload = JSON.parse(raw);
      dispatched.push(payload);
    }
  });
  isolatedWorld.globalThis = isolatedWorld;

  vm.runInContext(MAIN_HELPER_SRC, mainWorld);
  vm.runInContext(ISOLATED_SRC, isolatedWorld);

  const policy = buildClientPolicy({ ...DEFAULT_SETTINGS, ...policyOverrides }, { version: 3, leaseMs, allowedLocalDrives });
  isolatedWorld.__agySmartOpenBridge.syncPolicy(policy, 1);

  function fireClick(target, opts = {}) {
    const ev = {
      type: 'click',
      target,
      isTrusted: opts.isTrusted !== undefined ? opts.isTrusted : true,
      button: opts.button !== undefined ? opts.button : 0,
      detail: opts.detail !== undefined ? opts.detail : 1,
      altKey: Boolean(opts.altKey),
      ctrlKey: Boolean(opts.ctrlKey),
      metaKey: Boolean(opts.metaKey),
      shiftKey: Boolean(opts.shiftKey),
      cancelable: opts.cancelable !== undefined ? opts.cancelable : true,
      defaultPrevented: Boolean(opts.defaultPrevented),
      prevented: false,
      stopped: false,
      immediateStopped: false,
      preventDefault() { this.prevented = true; this.defaultPrevented = true; },
      stopPropagation() { this.stopped = true; },
      stopImmediatePropagation() { this.immediateStopped = true; }
    };
    for (const fn of [...(winListeners.get('click') || [])]) {
      fn(ev);
    }
    return ev;
  }

  function fireHover(target) {
    const ev = { type: 'pointerenter', target };
    for (const fn of [...(docListeners.get('pointerenter') || [])]) {
      fn(ev);
    }
  }

  return { body, mainWorld, isolatedWorld, dispatched, fireClick, fireHover };
}

test('isolated world intercepts trusted clicks on docs/media/exe, ignores synthetic clicks, modifiers, code, and excluded containers', () => {
  const h = createTwoWorldHarness();
  assert.equal('__agySmartOpenDispatch' in h.mainWorld, false, 'main world must never see dispatch binding');

  const resp = new FakeElement('div', { 'data-testid': 'agent-response' }, h.body);
  const pdfLink = new FakeElement('a', { href: 'file:///C:/Docs/plan.pdf' }, resp);
  const exeLink = new FakeElement('a', { href: 'file:///C:/Tools/setup.exe' }, resp);
  const tsLink = new FakeElement('a', { href: 'file:///C:/Repo/app.ts' }, resp);
  const innerBtn = new FakeElement('button', { 'aria-label': 'Remove' }, pdfLink);
  const tabBtn = new FakeElement('button', { 'data-tab-id': 'file__C:/Docs/plan.pdf' }, h.body);
  const tabLink = new FakeElement('a', { href: 'file:///C:/Docs/plan.pdf' }, tabBtn);
  const ptRoot = new FakeElement('div', { 'data-agy-powertools-root': 'office' }, resp);
  const ptLink = new FakeElement('a', { href: 'file:///C:/Docs/plan.pdf' }, ptRoot);

  // 1. Trusted click on PDF -> intercepted & dispatched as open
  const evPdf = h.fireClick(pdfLink);
  assert.equal(evPdf.prevented, true);
  assert.equal(evPdf.immediateStopped, true);
  assert.equal(h.dispatched.length, 1);
  assert.equal(h.dispatched[0].expectedAction, 'open');
  assert.equal(h.dispatched[0].uri, 'file:///C:/Docs/plan.pdf');

  // 2. Trusted click on EXE -> intercepted & dispatched as reveal
  const evExe = h.fireClick(exeLink);
  assert.equal(evExe.prevented, true);
  assert.equal(h.dispatched.length, 2);
  assert.equal(h.dispatched[1].expectedAction, 'reveal');

  // 3. Synthetic click (e.g. Powertools right-click Office preview .click()) -> NEVER intercepted
  const evSynth = h.fireClick(pdfLink, { isTrusted: false });
  assert.equal(evSynth.prevented, false);
  assert.equal(h.dispatched.length, 2);

  // 4. Modifier escape hatch (Alt / Ctrl / Shift / Meta) -> NEVER intercepted
  for (const mod of [{ altKey: true }, { ctrlKey: true }, { shiftKey: true }, { metaKey: true }]) {
    const evMod = h.fireClick(pdfLink, mod);
    assert.equal(evMod.prevented, false);
  }
  assert.equal(h.dispatched.length, 2);

  // 5. TypeScript code file -> NEVER intercepted
  const evTs = h.fireClick(tsLink);
  assert.equal(evTs.prevented, false);

  // 6. Nested action button inside link, tab bar, or Powertools overlay -> NEVER intercepted
  assert.equal(h.fireClick(innerBtn).prevented, false);
  assert.equal(h.fireClick(tabLink).prevented, false);
  assert.equal(h.fireClick(ptLink).prevented, false);
  assert.equal(h.dispatched.length, 2);
});

test('file tree Fiber bridge reads entries synchronously, preserves folder toggle, and skips chevrons', () => {
  const h = createTwoWorldHarness();
  const pdfRow = new FakeElement('div', { role: 'treeitem' }, h.body);
  pdfRow.__reactFiber$test = { memoizedProps: { entry: { uri: 'file:///C:/Work/spec.pdf', fileType: 1 } } };
  const pdfLabel = new FakeElement('span', {}, pdfRow);

  const dirRow = new FakeElement('div', { role: 'treeitem' }, h.body);
  dirRow.__reactFiber$test = { memoizedProps: { entry: { uri: 'file:///C:/Work/assets', fileType: 2 } } };
  const dirChevron = new FakeElement('span', { 'data-testid': 'file-tree-chevron' }, dirRow);
  const dirLabel = new FakeElement('span', {}, dirRow);

  // Clicking PDF in file tree -> intercepted
  const evPdf = h.fireClick(pdfLabel);
  assert.equal(evPdf.prevented, true);
  assert.equal(h.dispatched.length, 1);
  assert.equal(h.dispatched[0].source, 'fileTree');
  assert.equal(h.dispatched[0].expectedAction, 'open');

  // Clicking directory in file tree with default settings -> preserved native
  assert.equal(h.fireClick(dirLabel).prevented, false);
  assert.equal(h.dispatched.length, 1);

  // Enable openFileTreeFolders -> directory label opens, chevron STILL expands natively!
  const nextPolicy = buildClientPolicy({ ...DEFAULT_SETTINGS, openFileTreeFolders: true }, { version: 4, allowedLocalDrives: ['C'] });
  h.isolatedWorld.__agySmartOpenBridge.syncPolicy(nextPolicy, 1);

  assert.equal(h.fireClick(dirChevron).prevented, false);
  const evDir = h.fireClick(dirLabel);
  assert.equal(evDir.prevented, true);
  assert.equal(h.dispatched.length, 2);
  assert.equal(h.dispatched[1].uri, 'file:///C:/Work/assets');
});

test('mapped network drive clicks in chat and file tree are never swallowed, and dotted trailing-slash folders open directly', () => {
  const h = createTwoWorldHarness({ allowedLocalDrives: ['C'] });
  const resp = new FakeElement('div', { 'data-testid': 'agent-response' }, h.body);
  const netPdf = new FakeElement('a', { href: 'file:///Z:/shared/doc.pdf' }, resp);
  const dottedDir = new FakeElement('a', { href: 'file:///C:/releases/v1.0/' }, resp);

  const netTreeRow = new FakeElement('div', { role: 'treeitem' }, h.body);
  netTreeRow.__reactFiber$test = { memoizedProps: { entry: { uri: 'file:///Z:/shared/spec.pdf', fileType: 1 } } };
  const netTreeLabel = new FakeElement('span', {}, netTreeRow);

  // Network drive Z: must pass through untouched (no preventDefault, no stopPropagation, no dispatch)
  const evNetChat = h.fireClick(netPdf);
  assert.equal(evNetChat.prevented, false);
  assert.equal(evNetChat.stopped, false);
  assert.equal(evNetChat.immediateStopped, false);

  const evNetTree = h.fireClick(netTreeLabel);
  assert.equal(evNetTree.prevented, false);
  assert.equal(evNetTree.stopped, false);
  assert.equal(h.dispatched.length, 0);

  // Dotted directory with explicit trailing slash (v1.0/) must be treated as directory -> open
  const evDottedDir = h.fireClick(dottedDir);
  assert.equal(evDottedDir.prevented, true);
  assert.equal(h.dispatched.length, 1);
  assert.equal(h.dispatched[0].uri, 'file:///C:/releases/v1.0/');
  assert.equal(h.dispatched[0].expectedAction, 'open');
});

test('extensionless chat link falls back natively on cache miss, opens after hover confirms local folder, and never probes UNC', async () => {
  const h = createTwoWorldHarness();
  const resp = new FakeElement('div', { 'data-testid': 'agent-response' }, h.body);
  const folderLink = new FakeElement('a', { href: 'file:///C:/Work/Reports' }, resp);
  const uncLink = new FakeElement('a', { href: 'file://fileserver/share/Reports' }, resp);

  // Cache miss -> unconditionally passes through natively
  assert.equal(h.fireClick(folderLink).prevented, false);
  assert.equal(h.dispatched.length, 0);

  // Hover UNC -> zero probe requests emitted
  h.fireHover(uncLink);
  assert.equal(h.dispatched.length, 0);

  // Hover local extensionless link -> emits single probeHover
  h.fireHover(folderLink);
  assert.equal(h.dispatched.length, 1);
  assert.equal(h.dispatched[0].type, 'probeHover');

  // Host replies confirming local non-symlink directory
  h.isolatedWorld.__agySmartOpenBridge.onHostReply(h.dispatched[0].requestId, {
    ok: true,
    isDirectory: true,
    isSymlink: false
  });
  await Promise.resolve();

  // Now click is synchronously intercepted and dispatched as open
  const evAfterHover = h.fireClick(folderLink);
  assert.equal(evAfterHover.prevented, true);
  assert.equal(h.dispatched.length, 2);
  assert.equal(h.dispatched[1].type, 'execute');
  assert.equal(h.dispatched[1].expectedAction, 'open');
});

test('expired lease auto-fails open and dispose removes all listeners cleanly', async () => {
  const h = createTwoWorldHarness({ leaseMs: 15 });
  const resp = new FakeElement('div', { 'data-testid': 'agent-response' }, h.body);
  const pdfLink = new FakeElement('a', { href: 'file:///C:/Docs/plan.pdf' }, resp);

  await new Promise(r => setTimeout(r, 40));
  assert.equal(h.fireClick(pdfLink).prevented, false);
  assert.equal(h.dispatched.length, 0);

  // Renew lease, verify active, then dispose
  const policy = buildClientPolicy(DEFAULT_SETTINGS, { version: 5, leaseMs: 25_000 });
  h.isolatedWorld.__agySmartOpenBridge.syncPolicy(policy, 2);
  assert.equal(h.fireClick(pdfLink).prevented, true);
  assert.equal(h.dispatched.length, 1);

  h.isolatedWorld.__agySmartOpenBridge.dispose();
  h.mainWorld.__agySmartOpenMainHelper.dispose();
  assert.equal(h.fireClick(pdfLink).prevented, false);
  assert.equal(h.dispatched.length, 1);
});
