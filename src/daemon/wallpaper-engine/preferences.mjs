// SPDX-License-Identifier: GPL-3.0-only
import path from 'node:path';
import fs from 'node:fs';
import { atomicWriteFileSync, assertNoSymlink } from '../../config/store.mjs';

export function preferences(value, library) {
  const item = library.find((it) => it.id === value?.uid);
  return {
    uid: item?.id ?? library[0]?.id ?? '',
    on: !!item && value.on === true,
    mode: value?.mode === 'live' ? 'live' : 'eco',
    audible: !!item?.audio && value.audible === true,
  };
}
export function restoreRequested(root) {
  try {
    const p = assertNoSymlink(path.join(root, 'wallpaper-engine.json'));
    if (!fs.existsSync(p) || fs.statSync(p).size > 4096) return false;
    const state = JSON.parse(fs.readFileSync(p, 'utf8'));
    return state?.on === true && typeof state.uid === 'string' && !!state.uid;
  } catch {
    return false;
  }
}
export function preferenceStore(root, library) {
  const file = path.join(root, 'wallpaper-engine.json');
  function read() {
    let value;
    try {
      value = JSON.parse(fs.readFileSync(assertNoSymlink(file), 'utf8'));
    } catch {}
    return preferences(value, library);
  }
  function save(value) {
    if (
      !library.some((a) => a.id === value?.uid) ||
      typeof value.on !== 'boolean' ||
      typeof value.audible !== 'boolean' ||
      !['eco', 'live'].includes(value.mode)
    )
      return false;
    atomicWriteFileSync(file, JSON.stringify(preferences(value, library), null, 2) + '\n');
    return true;
  }
  return { read, save };
}
