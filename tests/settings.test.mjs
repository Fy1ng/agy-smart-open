import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createSettingsStore } from '../lib/settings.mjs';

test('settings store persists atomically, increments versions, validates patches, and recovers corrupt files', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'smart-open-settings-'));
  try {
    const store = createSettingsStore(dir);
    assert.equal(store.getVersion(), 1);
    assert.equal(store.get().enabled, true);
    assert.equal(store.get().openFileTreeFolders, false);
    assert.equal(store.get().unknownExtensionAction, 'prompt');
    assert.equal(store.get().categories.markdown, false);

    const updated = store.set({
      openFileTreeFolders: true,
      unknownExtensionAction: 'open',
      categories: { plainText: false, markdown: true },
      customOpenExtensions: 'zip, .7z'
    });
    assert.equal(store.getVersion(), 2);
    assert.equal(updated.openFileTreeFolders, true);
    assert.equal(updated.unknownExtensionAction, 'open');
    assert.equal(updated.categories.plainText, false);
    assert.equal(updated.categories.markdown, true);
    assert.equal(updated.categories.documents, true);
    assert.deepEqual(updated.customOpenExtensions, ['.zip', '.7z']);

    // Reject unknown keys and bad types
    assert.throws(() => store.set({ unknownKey: true }), /Unknown setting key/);
    assert.throws(() => store.set({ enabled: 'yes' }), /boolean/);
    assert.throws(() => store.set({ unknownExtensionAction: 'exec' }), /Invalid unknownExtensionAction/);
    assert.throws(() => store.set({ categories: { documents: 123 } }), /Invalid category/);
    assert.equal(store.getVersion(), 2);

    // Reload from disk preserves settings
    const reloaded = createSettingsStore(dir);
    assert.equal(reloaded.get().openFileTreeFolders, true);
    assert.equal(reloaded.get().categories.plainText, false);
    assert.deepEqual(reloaded.get().customOpenExtensions, ['.zip', '.7z']);

    // Corrupt primary file -> automatically backs up corrupt copy & recovers from settings.backup.json
    fs.writeFileSync(path.join(dir, 'settings.json'), '{broken json', 'utf8');
    const recovered = createSettingsStore(dir);
    assert.equal(recovered.get().openFileTreeFolders, true);
    const corruptCopies = fs.readdirSync(dir).filter(n => n.startsWith('settings.json.corrupt-'));
    assert.equal(corruptCopies.length, 1);

    // Reset restores defaults and increments version
    const resetRes = recovered.reset();
    assert.equal(resetRes.openFileTreeFolders, false);
    assert.equal(resetRes.categories.plainText, true);
    assert.equal(resetRes.categories.markdown, false);
    assert.equal(recovered.getVersion(), 2);

    // Legacy settings.json without categories.markdown defaults markdown to false (native)
    fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({
      schemaVersion: 1,
      unknownExtensionAction: 'open',
      categories: { documents: true, plainText: true, images: true, media: true, folders: true, executables: true }
    }), 'utf8');
    const legacy = createSettingsStore(dir);
    assert.equal(legacy.get().unknownExtensionAction, 'open');
    assert.equal(legacy.get().categories.markdown, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
