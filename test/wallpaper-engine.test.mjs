// SPDX-License-Identifier: GPL-3.0-only
import { frameReader } from '../src/daemon/wallpaper-engine/service.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { preferenceStore, preferences } from '../src/daemon/wallpaper-engine/preferences.mjs';

const library = [
  { id: '1', audio: true },
  { id: '2', audio: false },
];
test('Wallpaper Engine stores only selection and switches across restarts', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-engine-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const db = preferenceStore(root, library);
  assert.deepEqual(db.read(), { uid: '1', on: false, mode: 'eco', audible: false });
  for (const on of [true, false]) {
    const state = { uid: '1', mode: 'live', audible: true, on };
    assert.ok(db.save({ ...state, thumb: 'private', file: 'private' }));
    assert.deepEqual(preferenceStore(root, library).read(), state);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, 'wallpaper-engine.json'))), state);
    assert.equal(db.save({ ...state, uid: 'unknown' }), false);
    assert.equal(db.save({ ...state, mode: 'invalid' }), false);
    assert.deepEqual(db.read(), state);
  }
  fs.writeFileSync(path.join(root, 'wallpaper-engine.json'), '{');
  assert.equal(db.read().on, false);
});
test('Missing scene never autoplays a replacement or enables audio', () => {
  const previous = { uid: 'lost', mode: 'live', audible: true, on: true };
  assert.deepEqual(preferences(previous, library), { uid: '1', on: false, mode: 'live', audible: false });
  assert.equal(preferences({ ...previous, uid: '2' }, library).audible, false);
  assert.equal(preferences({ ...previous, uid: '1', on: 'false' }, library).on, false);
});

test('Scene frames survive arbitrary Windows pipe boundaries without overwriting older frames', () => {
  const packets = [Buffer.from('first'), Buffer.alloc(180000, 73), Buffer.from('last')];
  const stream = Buffer.concat(
    packets.flatMap((p) => {
      const prefix = Buffer.alloc(4);
      prefix.writeUInt32LE(p.length);
      return [prefix, p];
    }),
  );
  for (const step of [3, 65536, stream.length]) {
    const read = frameReader(),
      frames = [];
    for (let i = 0; i < stream.length; i += step)
      read(stream.subarray(i, i + step), (frame) => frames.push(frame));
    assert.deepEqual(frames, packets);
  }
  for (const n of [0, 1, 4000001]) {
    const prefix = Buffer.alloc(4);
    prefix.writeUInt32LE(n);
    assert.throws(() => frameReader()(prefix, () => {}), /Invalid frame length/);
  }
});

test('Users without Engine get no startup scans, polling, renderer injection or preferences', async (t) => {
  const { createEngine } = await import('../src/daemon/wallpaper-engine/service.mjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-optional-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const result of [[], new Error('Steam absent')]) {
    let scans = 0,
      calls = 0;
    const entry = {
      ready: true,
      session: {
        closed: false,
        evaluate() {
          calls++;
        },
      },
    };
    const engine = createEngine(root, {
      platform: 'win32',
      scan: async () => {
        scans++;
        if (result instanceof Error) throw result;
        return result;
      },
    });
    for (let i = 0; i < 100; i++) engine.attach(entry);
    assert.equal(scans, 0);
    assert.equal(engine.open instanceof Function, true);
    await engine.open(entry);
    for (let i = 0; i < 100; i++) {
      engine.attach(entry);
      await engine.open(entry);
    }
    await engine.stop();
    assert.equal(scans, 1);
    assert.equal(calls, 0);
    assert.deepEqual(fs.readdirSync(root), []);
  }
});

test('Absent, empty and unsupported Steam layouts never start thumbnail or capture helpers', async (t) => {
  const { catalog } = await import('../src/daemon/wallpaper-engine/library.mjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-library-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  let calls = 0;
  const deps = {
    getSteam: async () => root,
    previews: async () => {
      calls++;
      return [];
    },
  };
  await assert.rejects(catalog(root, undefined, deps), /unavailable/);
  const base = path.join(root, 'steamapps');
  const install = path.join(base, 'common', 'wallpaper_engine');
  fs.mkdirSync(install, { recursive: true });
  fs.writeFileSync(path.join(install, 'wallpaper32.exe'), '');
  await assert.rejects(catalog(root, undefined, deps), /unavailable/);
  fs.writeFileSync(path.join(install, 'wallpaper64.exe'), '');
  assert.deepEqual(await catalog(root, undefined, deps), []);
  const dir = path.join(base, 'workshop', 'content', '431960', '1234');
  fs.mkdirSync(dir, { recursive: true });
  for (const source of [
    '{',
    '{"type":"web"}',
    '{"type":"video","file":"missing.mp4"}',
    '{"type":"scene","file":"scene.json"}',
  ]) {
    fs.writeFileSync(path.join(dir, 'project.json'), source);
    assert.deepEqual(await catalog(root, undefined, deps), []);
  }
  assert.equal(calls, 0);
});
test('Uninstall, disabled preferences, non-Windows and cancellation leave the gallery alone', async (t) => {
  const { createEngine } = await import('../src/daemon/wallpaper-engine/service.mjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-stop-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  let calls = 0,
    aborted = false;
  const entry = {
    ready: true,
    session: {
      closed: false,
      evaluate() {
        calls++;
      },
    },
  };
  const store = preferenceStore(root, library);
  store.save({ uid: '1', mode: 'live', on: false, audible: true });
  const off = createEngine(root, {
    platform: 'win32',
    scan: async () => {
      calls++;
      return [];
    },
  });
  off.attach(entry);
  await off.stop();
  assert.equal(calls, 0);
  store.save({ uid: '1', mode: 'live', on: true, audible: true });
  const mac = createEngine(root, {
    platform: 'darwin',
    scan: async () => {
      calls++;
      return [];
    },
  });
  mac.attach(entry);
  await mac.open(entry);
  assert.equal(calls, 0);
  const gone = createEngine(root, {
    platform: 'win32',
    scan: async () => {
      calls++;
      throw Error('uninstalled');
    },
  });
  await gone.attach(entry);
  await gone.attach(entry);
  assert.equal(calls, 1);
  assert.equal(store.read().on, true);
  const slow = createEngine(root, {
    platform: 'win32',
    scan: (_, signal) =>
      new Promise((resolve) => {
        signal.addEventListener(
          'abort',
          () => {
            aborted = true;
            resolve([]);
          },
          { once: true },
        );
      }),
  });
  slow.attach(entry);
  await slow.stop();
  assert.equal(aborted, true);
});

test('Stopped scene player restores ordinary wallpaper and backs off until Steam starts', async (t) => {
  const { createEngine } = await import('../src/daemon/wallpaper-engine/service.mjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-wait-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  let checks = 0,
    reads = 0,
    clean = 0,
    error = false;
  const engine = createEngine(root, {
    platform: 'win32',
    scan: async () => [{ id: '1', kind: 'scene', exe: 'example' }],
    isRunning: async () => {
      checks++;
      return false;
    },
  });
  const entry = {
    ready: true,
    session: {
      closed: false,
      async evaluate(code) {
        if (code === 'document.hidden') return false;
        if (code.startsWith('window.__codexPrismEnginePanel?.read(') && !code.includes('&&(')) {
          if (code.includes('"error"')) error = true;
          if (++reads > 2) return;
          return { on: true, available: true, uid: '1', revision: 0, mode: 'live' };
        }
        if (code.includes('?.tick(')) return { focus: true };
        if (code.endsWith('?.clean()')) clean++;
        return true;
      },
    },
  };
  await engine.open(entry);
  assert.equal(checks, 1);
  assert.equal(clean, 1);
  assert.equal(error, true);
  assert.equal(reads, 3);
});

test('Web presets resolve local VP9 and optional music, fall back to covers and never expose HTML', async (t) => {
  const { catalog } = await import('../src/daemon/wallpaper-engine/library.mjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-web-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const base = path.join(root, 'steamapps');
  const install = path.join(base, 'common', 'wallpaper_engine');
  fs.mkdirSync(install, { recursive: true });
  fs.writeFileSync(path.join(install, 'wallpaper64.exe'), '');
  const dir = path.join(base, 'workshop', 'content', '431960', '1234');
  fs.mkdirSync(path.join(dir, 'files'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'files', 'a.webm'), Buffer.from('\x1a\x45\xdf\xa3webmV_VP9', 'latin1'));
  fs.writeFileSync(path.join(dir, 'files', 'a.mp3'), 'ID3');
  fs.writeFileSync(path.join(dir, 'cover.jpg'), 'jpg');
  fs.writeFileSync(path.join(dir, 'index.html'), '<script></script>');
  async function scan(m) {
    fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify(m));
    return catalog(root, undefined, { getSteam: async () => root, previews: async () => [] });
  }
  const m = {
    dependency: '1',
    preview: 'cover.jpg',
    preset: { selectvideo: 'files/a.webm', selectmusic: 'files/a.mp3' },
  };
  const [video] = await scan(m);
  assert.equal(video.kind, 'video');
  assert.equal(video.audio, true);
  assert.equal(video.mime, 'video/webm');
  const { checkedMovie } = await import('../src/daemon/wallpaper-engine/library.mjs');
  assert.equal((await checkedMovie(video)).file, video.file);
  await assert.rejects(checkedMovie({ ...video }));
  const { createEngine } = await import('../src/daemon/wallpaper-engine/service.mjs');
  for (const supported of [true, false]) {
    const engine = createEngine(root, { platform: 'win32', scan: async () => [video] });
    let writes = 0,
      mounted = false,
      ticks = 0,
      attempts = 0;
    const session = {
      closed: false,
      async wallpaperURL(item) {
        attempts++;
        assert.equal(item, video);
        if (!supported) throw Error('Unavailable');
        return 'blob:test-video';
      },
      async evaluate(code) {
        if (code === 'document.hidden') return false;
        if (code.startsWith('window.__codexPrismEnginePanel?.read(')) {
          if (ticks) return;
          return { on: true, available: true, uid: video.id, revision: 0, mode: 'live' };
        }
        if (code.startsWith('(function movie')) mounted = code.includes('blob:test-video');
        if (code.startsWith('window.__codexPrismEngineMedia?.append(')) writes++;
        if (code.startsWith('window.__codexPrismEngineMedia?.tick(')) {
          ticks++;
          return { frames: 1 };
        }
        return true;
      },
    };
    await engine.open({ ready: true, session });
    assert.equal(attempts, 1);
    assert.equal(mounted, supported);
    assert.equal(writes, supported ? 0 : 2);
  }
  fs.appendFileSync(video.file, 'changed');
  await assert.rejects(checkedMovie(video));
  m.preset.selectmusic = 'files/../../secret.mp3';
  assert.equal((await scan(m))[0].audio, false);
  m.preset.selectvideo = 'files/../a.webm';
  assert.equal((await scan(m))[0].kind, 'web');
  const [web] = await scan({ type: 'web', file: 'index.html', preview: 'cover.jpg' });
  assert.equal(web.file, path.join(dir, 'cover.jpg'));
  assert.equal(web.audio, false);
  assert.deepEqual(await scan({ type: 'web', file: 'index.html', preview: 'index.html' }), []);
});

test('Large video transfers do not consume the decoder timeout', async (t) => {
  const { createEngine } = await import('../src/daemon/wallpaper-engine/service.mjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-video-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'test.webm');
  fs.writeFileSync(file, 'test');
  const engine = createEngine(root, {
    platform: 'win32',
    scan: async () => [{ id: '1', kind: 'video', mime: 'video/webm', file, size: 4 }],
  });
  let now = 1000,
    release,
    clean = 0,
    afterTransfer = 0,
    ticks = 0;
  t.mock.method(Date, 'now', () => now);
  const entry = {
    ready: true,
    session: {
      closed: false,
      async evaluate(code) {
        if (code === 'document.hidden') return false;
        if (code.startsWith('window.__codexPrismEnginePanel?.read(')) {
          if (ticks >= 4) return;
          return { on: true, available: true, uid: '1', revision: 0, mode: 'live' };
        }
        if (code.startsWith('window.__codexPrismEngineMedia?.append(')) {
          if (code.includes(',"",')) {
            afterTransfer = ticks;
            return true;
          }
          now += 30000;
          return new Promise((resolve) => {
            release = resolve;
          });
        }
        if (code.startsWith('window.__codexPrismEngineMedia?.tick(')) {
          ticks++;
          if (release) release(true);
          return { frames: ticks >= 4 ? 1 : 0, hidden: false };
        }
        if (code.endsWith('?.clean()')) clean++;
        return true;
      },
    },
  };
  await engine.open(entry);
  assert.ok(afterTransfer > 0 && afterTransfer < 4);
  assert.equal(clean, 0);
});

test('File binding stays private to catalog videos in the main window', async () => {
  const { CdpSession } = await import('../src/cdp/transport.mjs');
  const s = new CdpSession('ws://127.0.0.1:9999/devtools/page/demo', 9999);
  for (const method of ['DOM.setFileInputFiles', 'Page.createIsolatedWorld', 'Runtime.callFunctionOn'])
    assert.throws(() => s.send(method), /Disallowed/);
  const calls = [];
  let url = 'app://-/detached-window.html';
  s.ws = {
    readyState: 1,
    send(payload) {
      const { id, method } = JSON.parse(payload);
      calls.push(method);
      const call = s.pending.get(id);
      clearTimeout(call.timer);
      s.pending.delete(id);
      call.resolve({
        frameTree: { frame: { id: '1', url } },
        executionContextId: 7,
        result: { objectId: 'test' },
      });
    },
  };
  await assert.rejects(s.wallpaperURL({}), /main window/);
  assert.deepEqual(calls, ['Page.getFrameTree']);
  url = 'app://-/index.html';
  await assert.rejects(s.wallpaperURL({ file: 'untrusted.mp4' }));
  assert.equal(calls.includes('DOM.setFileInputFiles'), false);
  assert.equal(calls.at(-1), 'Runtime.releaseObject');
});

test('Windowed video requires a large VP9 + Opus file with a valid frame duration', async () => {
  const { framePeriod } = await import('../src/daemon/wallpaper-engine/webm.mjs');
  const header = Buffer.concat([
    Buffer.from('V_VP9'),
    Buffer.from([0x23, 0xe3, 0x83, 0x83, 0xfe, 0x50, 0x2a]),
    Buffer.from('A_OPUS'),
  ]);
  const size = 900 * 1024 ** 2;
  assert.ok(Math.abs(framePeriod(header, size) - 1 / 60) < 1e-8);
  assert.equal(framePeriod(header, 12 * 1024 ** 2), 0);
  assert.equal(framePeriod(header.subarray(2), size), 0);
  assert.equal(framePeriod(header.subarray(0, 12), size), 0);
  header[8] = 0xff;
  assert.equal(framePeriod(header, size), 0);
});
