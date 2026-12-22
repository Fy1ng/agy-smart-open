(() => {
  const HELPER_KEY = '__agySmartOpenMainHelper';
  const EVENT_NAME = 'ptmod-smart-open:probe-tree';
  const ATTR_PREFIX = 'data-ptmod-so-probe-';

  if (globalThis[HELPER_KEY]?.dispose) {
    try { globalThis[HELPER_KEY].dispose(); } catch {}
  }

  function getReactFiber(el) {
    if (!el || typeof el !== 'object') return null;
    for (const key of Object.keys(el)) {
      if (key.startsWith('__reactFiber$') || key.startsWith('__reactInternalInstance$')) {
        return el[key];
      }
    }
    return null;
  }

  function readFileTreeEntry(row) {
    if (!row || typeof row.closest !== 'function') return null;
    const treeItem = row.closest('[role="treeitem"]');
    if (!treeItem) return null;

    for (let node = getReactFiber(treeItem), depth = 0; node && depth < 8; node = node.return, depth++) {
      const entry = node.memoizedProps?.entry;
      if (entry && typeof entry.uri === 'string' && entry.uri.startsWith('file://')) {
        return {
          uri: entry.uri,
          isDirectory: entry.fileType === 2 || entry.isDirectory === true
        };
      }
    }

    const iconEl = treeItem.querySelector?.('[data-testid="file-tree-node-icon"]');
    if (iconEl) {
      for (let node = getReactFiber(iconEl)?.child, depth = 0; node && depth < 8; node = node.child, depth++) {
        const props = node.memoizedProps;
        if (props && typeof props.uri === 'string' && props.uri.startsWith('file://')) {
          return {
            uri: props.uri,
            isDirectory: Boolean(props.isDirectory)
          };
        }
      }
    }
    return null;
  }

  const onProbe = event => {
    const nonce = typeof event?.detail === 'string' ? event.detail : '';
    if (!nonce || !/^[a-zA-Z0-9_-]{8,48}$/.test(nonce)) return;
    const target = event.target;
    if (!target || typeof target.setAttribute !== 'function') return;
    const entry = readFileTreeEntry(target);
    if (!entry) return;
    try {
      target.setAttribute(ATTR_PREFIX + nonce, JSON.stringify(entry));
    } catch {}
  };

  // Capture on document so isolated world's synchronous non-bubbling CustomEvent on treeItem is received.
  document.addEventListener(EVENT_NAME, onProbe, true);

  globalThis[HELPER_KEY] = {
    dispose() {
      document.removeEventListener(EVENT_NAME, onProbe, true);
      delete globalThis[HELPER_KEY];
    }
  };
})();
