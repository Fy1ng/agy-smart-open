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
    this.value = '';
    this.disabled = false;
    this.isConnected = true;
    this._listeners = new Map();
    this.syntheticClickCount = 0;
    if (parent) parent.children.push(this);
  }
  addEventListener(type, fn) {
    if (!this._listeners.has(type)) this._listeners.set(type, new Set());
    this._listeners.get(type).add(fn);
  }
  removeEventListener(type, fn) {
    this._listeners.get(type)?.delete(fn);
  }
  click() {
    this.syntheticClickCount += 1;
  }
  triggerOwnEvent(type, ev = {}) {
    const event = {
      type,
      target: this,
      isTrusted: ev.isTrusted !== undefined ? ev.isTrusted : true,
      preventDefault() {},
      stopPropagation() {},
      ...ev
    };
    for (const fn of [...(this._listeners.get(type) || [])]) {
      fn(event);
    }
    return event;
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

function createTwoWorldHarness({
  policyOverrides = {},
  leaseMs = 25_000,
  allowedLocalDrives = ['C'],
  posixMountPolicy = null,
  navigatorPlatform = 'Win32'
} = {}) {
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
    navigator: { platform: navigatorPlatform },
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

  const policy = buildClientPolicy({ ...DEFAULT_SETTINGS, ...policyOverrides }, { version: 3, leaseMs, allowedLocalDrives, posixMountPolicy });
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

  // 5. Unlisted extension in explicit native mode -> NEVER intercepted; in default prompt mode -> opens modal
  const hNative = createTwoWorldHarness({ policyOverrides: { unknownExtensionAction: 'native' } });
  const respNative = new FakeElement('div', { 'data-testid': 'agent-response' }, hNative.body);
  const tsLinkNative = new FakeElement('a', { href: 'file:///C:/Repo/app.ts' }, respNative);
  assert.equal(hNative.fireClick(tsLinkNative).prevented, false);
  assert.equal(hNative.dispatched.length, 0);

  // In default prompt mode, clicking .ts opens prompt modal without directly dispatching execute
  const evTs = h.fireClick(tsLink);
  assert.equal(evTs.prevented, true);
  assert.equal(h.isolatedWorld.__agySmartOpenBridge.getState().promptOpen, true);
  assert.equal(h.dispatched.length, 2);
  // Close modal via Escape key check / dispose
  h.isolatedWorld.__agySmartOpenBridge.syncPolicy(buildClientPolicy(DEFAULT_SETTINGS, { version: 4, allowedLocalDrives: ['C'] }), 1);

  // 6. Nested action button inside link, tab bar, or Powertools overlay -> NEVER intercepted
  assert.equal(h.fireClick(innerBtn).prevented, false);
  assert.equal(h.fireClick(tabLink).prevented, false);
  assert.equal(h.fireClick(ptLink).prevented, false);
  assert.equal(h.dispatched.length, 2);
});

test('first click on unlisted extension (.fy) opens modal supporting single-ext, open-all, always-native replay, and inline custom settings', async () => {
  const h = createTwoWorldHarness({ allowedLocalDrives: ['C'] });
  const resp = new FakeElement('div', { 'data-testid': 'agent-response' }, h.body);
  const fyLink = new FakeElement('a', { href: 'file:///C:/Work/design.fy' }, resp);

  // 1. Clicking .fy opens modal synchronously without immediate execute dispatch
  const ev1 = h.fireClick(fyLink);
  assert.equal(ev1.prevented, true);
  assert.equal(h.dispatched.length, 0);
  const modal = h.body.querySelector('[data-ptmod-smart-open-root="prompt-modal"]');
  assert.ok(modal, 'prompt modal must be mounted');

  const btnAddExt = modal.querySelector('[data-ptmod-action="add-ext-open"]');
  const btnAddReveal = modal.querySelector('[data-ptmod-action="add-ext-reveal"]');
  const btnOpenAll = modal.querySelector('[data-ptmod-action="open-all-unknown"]');
  const btnNative = modal.querySelector('[data-ptmod-action="add-ext-native"]');
  const btnCustom = modal.querySelector('[data-ptmod-action="open-custom"]');
  assert.ok(btnAddExt && btnAddReveal && btnOpenAll && btnNative && btnCustom);

  // 2. Untrusted synthetic click on modal button is ignored (prevents page scripts tampering settings)
  btnAddExt.triggerOwnEvent('click', { isTrusted: false });
  assert.equal(h.dispatched.length, 0);

  // 3. Trusted click on "add-ext-open" dispatches applyPromptChoice with addExtOpen
  btnAddExt.triggerOwnEvent('click', { isTrusted: true });
  assert.equal(h.dispatched.length, 1);
  assert.equal(h.dispatched[0].type, 'applyPromptChoice');
  assert.equal(h.dispatched[0].choice, 'addExtOpen');
  assert.equal(h.dispatched[0].basePolicyVersion, 3);
  assert.equal(h.dispatched[0].uri, 'file:///C:/Work/design.fy');

  // Host replies ok with updated policy -> modal closes
  h.isolatedWorld.__agySmartOpenBridge.onHostReply(h.dispatched[0].requestId, {
    ok: true,
    action: 'open',
    displayName: 'design.fy',
    policy: buildClientPolicy({ ...DEFAULT_SETTINGS, customOpenExtensions: ['.fy'] }, { version: 4, allowedLocalDrives: ['C'] })
  });
  await new Promise(r => setTimeout(r, 5));
  assert.equal(h.isolatedWorld.__agySmartOpenBridge.getState().promptOpen, false);

  // 4. Subsequent click on .fy no longer prompts — directly dispatches execute!
  const ev2 = h.fireClick(fyLink);
  assert.equal(ev2.prevented, true);
  assert.equal(h.dispatched.length, 2);
  assert.equal(h.dispatched[1].type, 'execute');
  assert.equal(h.dispatched[1].expectedAction, 'open');

  // 5. Click another unlisted extension (.sketch) and pick "always-native" -> saves & replays native click
  const sketchLink = new FakeElement('a', { href: 'file:///C:/Work/mock.sketch' }, resp);
  h.fireClick(sketchLink);
  const modal2 = h.body.querySelector('[data-ptmod-smart-open-root="prompt-modal"]');
  modal2.querySelector('[data-ptmod-action="add-ext-native"]').triggerOwnEvent('click', { isTrusted: true });
  assert.equal(h.dispatched.length, 3);
  assert.equal(h.dispatched[2].choice, 'addExtNative');
  h.isolatedWorld.__agySmartOpenBridge.onHostReply(h.dispatched[2].requestId, {
    ok: true,
    action: 'native',
    policy: buildClientPolicy({ ...DEFAULT_SETTINGS, customOpenExtensions: ['.fy'], alwaysNativeExtensions: ['.sketch'] }, { version: 5, allowedLocalDrives: ['C'] })
  });
  await new Promise(r => setTimeout(r, 5));
  assert.equal(sketchLink.syntheticClickCount, 1, 'must replay native click after always-native choice');

  // 6. Click a third unlisted extension (.blend), expand inline custom settings and save
  const blendLink = new FakeElement('a', { href: 'file:///C:/Work/scene.blend' }, resp);
  h.fireClick(blendLink);
  const modal3 = h.body.querySelector('[data-ptmod-smart-open-root="prompt-modal"]');
  modal3.querySelector('[data-ptmod-action="open-custom"]').triggerOwnEvent('click', { isTrusted: true });
  const selectEl = modal3.querySelector('[data-ptmod-input="unknownAction"]');
  selectEl.value = 'open';
  modal3.querySelector('[data-ptmod-action="save-custom-open"]').triggerOwnEvent('click', { isTrusted: true });
  assert.equal(h.dispatched.length, 4);
  assert.equal(h.dispatched[3].choice, 'saveCustomPatch');
  assert.deepEqual(h.dispatched[3].patch, { unknownExtensionAction: 'open' }, 'must submit only changed fields');
  assert.equal(h.dispatched[3].basePolicyVersion, 5);
  assert.equal(h.dispatched[3].executeAfterSave, true);
});

test('modal add-ext-reveal option persists reveal-in-folder rule, ignores untrusted clicks, and deduplicates for hard-forbidden scripts', async () => {
  const h = createTwoWorldHarness({ allowedLocalDrives: ['C'] });
  const resp = new FakeElement('div', { 'data-testid': 'agent-response' }, h.body);
  const fyLink = new FakeElement('a', { href: 'file:///C:/Work/archive.fy' }, resp);
  const pyLink = new FakeElement('a', { href: 'file:///C:/Work/tool.py' }, resp);

  // 1. Normal unlisted extension shows both add-ext-open and add-ext-reveal
  assert.equal(h.fireClick(fyLink).prevented, true);
  const modalFy = h.body.querySelector('[data-ptmod-smart-open-root="prompt-modal"]');
  assert.ok(modalFy.querySelector('[data-ptmod-action="add-ext-open"]'));
  const btnRevealFy = modalFy.querySelector('[data-ptmod-action="add-ext-reveal"]');
  assert.ok(btnRevealFy, 'normal unlisted extension modal must offer add-ext-reveal');

  // Untrusted click on add-ext-reveal must be ignored
  btnRevealFy.triggerOwnEvent('click', { isTrusted: false });
  assert.equal(h.dispatched.length, 0);

  // Trusted click dispatches addExtReveal with basePolicyVersion
  btnRevealFy.triggerOwnEvent('click', { isTrusted: true });
  assert.equal(h.dispatched.length, 1);
  assert.equal(h.dispatched[0].type, 'applyPromptChoice');
  assert.equal(h.dispatched[0].choice, 'addExtReveal');
  assert.equal(h.dispatched[0].basePolicyVersion, 3);
  assert.equal(h.dispatched[0].uri, 'file:///C:/Work/archive.fy');

  h.isolatedWorld.__agySmartOpenBridge.onHostReply(h.dispatched[0].requestId, {
    ok: true,
    action: 'reveal',
    displayName: 'archive.fy',
    policy: buildClientPolicy({ ...DEFAULT_SETTINGS, customRevealExtensions: ['.fy'] }, { version: 4, allowedLocalDrives: ['C'] })
  });
  await new Promise(r => setTimeout(r, 5));
  assert.equal(h.isolatedWorld.__agySmartOpenBridge.getState().promptOpen, false);

  // Subsequent click on .fy directly dispatches execute with expectedAction='reveal'
  const evFy2 = h.fireClick(fyLink);
  assert.equal(evFy2.prevented, true);
  assert.equal(h.dispatched.length, 2);
  assert.equal(h.dispatched[1].type, 'execute');
  assert.equal(h.dispatched[1].expectedAction, 'reveal');

  // 2. Hard-forbidden script (.py) omits add-ext-open and shows a single add-ext-reveal button
  assert.equal(h.fireClick(pyLink).prevented, true);
  const modalPy = h.body.querySelector('[data-ptmod-smart-open-root="prompt-modal"]');
  assert.equal(modalPy.querySelector('[data-ptmod-action="add-ext-open"]'), null, 'hard-forbidden modal must omit direct open button');
  const btnRevealPy = modalPy.querySelector('[data-ptmod-action="add-ext-reveal"]');
  assert.ok(btnRevealPy, 'hard-forbidden modal must show add-ext-reveal');
  btnRevealPy.triggerOwnEvent('click', { isTrusted: true });
  assert.equal(h.dispatched.length, 3);
  assert.equal(h.dispatched[2].choice, 'addExtReveal');
  assert.equal(h.dispatched[2].basePolicyVersion, 4);
  assert.equal(h.dispatched[2].uri, 'file:///C:/Work/tool.py');
});

test('POSIX network mounts and unavailable mount table never intercept unknown extensions, and disabled categories stay native', () => {
  // Linux NFS/SMB mount -> unlisted .fy passes straight through without prompt or preventDefault
  const hNfs = createTwoWorldHarness({
    navigatorPlatform: 'Linux x86_64',
    allowedLocalDrives: null,
    posixMountPolicy: {
      ready: true,
      mounts: [
        { mountPoint: '/', isNetwork: false },
        { mountPoint: '/mnt/nfs', isNetwork: true }
      ]
    }
  });
  const respNfs = new FakeElement('div', { 'data-testid': 'agent-response' }, hNfs.body);
  const remoteFy = new FakeElement('a', { href: 'file:///mnt/nfs/proj/demo.fy' }, respNfs);
  const localFy = new FakeElement('a', { href: 'file:///home/user/demo.fy' }, respNfs);

  const evRemote = hNfs.fireClick(remoteFy);
  assert.equal(evRemote.prevented, false);
  assert.equal(hNfs.isolatedWorld.__agySmartOpenBridge.getState().promptOpen, false);
  assert.equal(hNfs.dispatched.length, 0);

  const evLocal = hNfs.fireClick(localFy);
  assert.equal(evLocal.prevented, true);
  assert.equal(hNfs.isolatedWorld.__agySmartOpenBridge.getState().promptOpen, true);

  // Mount table unavailable -> fail open natively
  const hUnavail = createTwoWorldHarness({
    navigatorPlatform: 'Linux x86_64',
    allowedLocalDrives: null,
    posixMountPolicy: { ready: false, mounts: [] }
  });
  const respUnavail = new FakeElement('div', { 'data-testid': 'agent-response' }, hUnavail.body);
  const unavailFy = new FakeElement('a', { href: 'file:///home/user/demo.fy' }, respUnavail);
  assert.equal(hUnavail.fireClick(unavailFy).prevented, false);
  assert.equal(hUnavail.isolatedWorld.__agySmartOpenBridge.getState().promptOpen, false);

  // Disabled documents category stays native even under unknownExtensionAction='prompt'
  const hDisabledDoc = createTwoWorldHarness({
    policyOverrides: { categories: { ...DEFAULT_SETTINGS.categories, documents: false } }
  });
  const respDoc = new FakeElement('div', { 'data-testid': 'agent-response' }, hDisabledDoc.body);
  const pdfLink = new FakeElement('a', { href: 'file:///C:/Docs/plan.pdf' }, respDoc);
  assert.equal(hDisabledDoc.fireClick(pdfLink).prevented, false);
  assert.equal(hDisabledDoc.isolatedWorld.__agySmartOpenBridge.getState().promptOpen, false);

  // Markdown (.md / .markdown) defaults to native even under unknownExtensionAction='open' or 'prompt', and opens only when categories.markdown is enabled
  for (const mode of ['prompt', 'open']) {
    const hMd = createTwoWorldHarness({ policyOverrides: { unknownExtensionAction: mode } });
    const respMd = new FakeElement('div', { 'data-testid': 'agent-response' }, hMd.body);
    const mdLink = new FakeElement('a', { href: 'file:///C:/Docs/README.md#L12' }, respMd);
    assert.equal(hMd.fireClick(mdLink).prevented, false, `md must stay native in mode=${mode}`);
    assert.equal(hMd.isolatedWorld.__agySmartOpenBridge.getState().promptOpen, false);
    assert.equal(hMd.dispatched.length, 0);
  }
  const hMdOpen = createTwoWorldHarness({
    policyOverrides: { categories: { ...DEFAULT_SETTINGS.categories, markdown: true } }
  });
  const respMdOpen = new FakeElement('div', { 'data-testid': 'agent-response' }, hMdOpen.body);
  const mdOpenLink = new FakeElement('a', { href: 'file:///C:/Docs/README.md' }, respMdOpen);
  assert.equal(hMdOpen.fireClick(mdOpenLink).prevented, true);
  assert.equal(hMdOpen.dispatched.length, 1);
  assert.equal(hMdOpen.dispatched[0].expectedAction, 'open');

  // Even if policy.categories omits markdown (undefined), isolated world must still keep .md native
  const legacyPolicy = buildClientPolicy({ ...DEFAULT_SETTINGS, unknownExtensionAction: 'open' }, { version: 9, allowedLocalDrives: ['C'] });
  delete legacyPolicy.categories.markdown;
  hMdOpen.isolatedWorld.__agySmartOpenBridge.syncPolicy(legacyPolicy, 1);
  assert.equal(hMdOpen.fireClick(mdOpenLink).prevented, false);
  assert.equal(hMdOpen.dispatched.length, 1);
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
