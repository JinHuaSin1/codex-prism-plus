// SPDX-License-Identifier: GPL-3.0-only
import fs from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
import { windowedVideo } from './webm.mjs';
import { movie, mount, controls } from './renderer.mjs';
import { preferenceStore, restoreRequested } from './preferences.mjs';
import { catalog, isolate, checkedMovie } from './library.mjs';
import { capture, sceneRunning } from './windows.mjs';

// Named pipes can split the length prefix or pack several frames into a read.
export function frameReader() {
  const prefix = Buffer.alloc(4);
  let target = prefix,
    used = 0;
  return function read(chunk, emit) {
    let offset = 0;
    while (offset < chunk.length) {
      const n = Math.min(target.length - used, chunk.length - offset);
      chunk.copy(target, used, offset, offset + n);
      used += n;
      offset += n;
      if (used !== target.length) continue;
      used = 0;
      if (target === prefix) {
        const length = prefix.readUInt32LE();
        if (length < 2 || length > 4000000) throw Error('Invalid frame length');
        target = Buffer.allocUnsafe(length);
      } else {
        emit(target);
        target = prefix;
      }
    }
  };
}
// The main window alone owns the decoder, audio and optional scene process.
// A failed helper must not interfere with the daemon's regular UI polling.
export function createEngine(
  root,
  { platform = process.platform, scan = catalog, isRunning = sceneRunning } = {},
) {
  let owner,
    absent = false;
  const seen = new WeakSet();
  async function stop() {
    const old = owner;
    if (!old) return;
    old.stopped = true;
    old.abort.abort();
    // Leave room for the main daemon to dispose the dock before its deadline.
    await Promise.race([old.done, wait(6000, undefined, { ref: false })]);
  }
  function attach(entry, manual = false) {
    if (platform !== 'win32' || !entry || owner || absent || entry.session.closed || !entry.ready) return;
    if (!manual && (seen.has(entry) || !restoreRequested(root))) {
      seen.add(entry);
      return;
    }
    seen.add(entry);
    const task = (owner = { entry, isRunning, stopped: false, abort: new AbortController() });
    task.done = run(task, root, scan)
      .catch(() => {})
      .finally(() => {
        if (!task.stopped && task.empty) absent = true;
        if (task.mounted && !task.stopped) seen.delete(entry);
        if (owner === task) owner = null;
      });
    return task.done;
  }
  function save(entry, msg) {
    if (owner?.entry !== entry || owner.stopped) return;
    try {
      owner.store?.save(msg);
    } catch {}
  }
  return { attach, open: (entry) => attach(entry, true), stop, save };
}
async function run(task, root, scan) {
  const s = task.entry.session;
  const running = () => !task.stopped && task.entry.ready && !s.closed;
  const all = await scan(root, task.abort.signal).catch(() => []);
  if (!running()) return;
  if (!all.length) {
    task.empty = true;
    return;
  }
  const cards = all.map(({ id, title, thumb, kind, audio }) => ({ id, title, thumb, kind, audio }));
  const store = (task.store = preferenceStore(root, all));

  let current,
    feed,
    transfer,
    failed = false,
    owned = false,
    audioError = false,
    loaded = false;
  // Only the selected file crosses the verified Prism connection. Discard
  // in-flight chunks when a selection changes. No listener or local file URL.
  function sendFile(item, rev, music = false) {
    const range = item.track;
    const stream = (transfer = fs.createReadStream(music ? item.music : item.file || item.pkg, {
      highWaterMark: 512 * 1024,
      ...(range ? { start: range.start, end: range.start + range.length - 1 } : {}),
    }));
    loaded = !item.music || music;
    (async () => {
      for await (const chunk of stream) {
        if (transfer !== stream || !running()) return;
        const ok = await s.evaluate(
          'window.__codexPrismEngineMedia?.append(' +
            rev +
            ',"' +
            chunk.toString('base64') +
            '",' +
            music +
            ')',
        );
        if (!ok) return;
      }
      if (transfer === stream && running())
        await s.evaluate('window.__codexPrismEngineMedia?.append(' + rev + ',"",' + music + ')');
    })()
      .catch(() => {
        if (transfer === stream) {
          if (range || music) audioError = true;
          else failed = true;
        }
      })
      .finally(() => {
        if (transfer === stream) transfer = null;
      });
  }
  let direct = false,
    useBlob = false;
  async function localMovie(s, item, rev) {
    let url;
    if (item.kind === 'video' && s.wallpaperURL) {
      // Recheck even on fallback. A stale catalog entry must not become a file read.
      await checkedMovie(item);
      if (!useBlob) url = await s.wallpaperURL(item).catch(() => undefined);
      if (!url) await checkedMovie(item);
    }
    let mounted = false;
    try {
      if (!running()) return false;
      const args = JSON.stringify([rev, item.mime || 'video/mp4', !!item.music, url]);
      const stream = url && item.period ? ',' + windowedVideo.toString() + ',' + item.period : '';
      mounted = await s.evaluate('(' + movie.toString() + ')(...' + args + stream + ')');
      if (!mounted) return false;
      direct = !!url;
      if (!url) sendFile(item, rev);
      return true;
    } finally {
      if (url && !mounted && !s.closed)
        await s.evaluate('URL.revokeObjectURL(' + JSON.stringify(url) + ')').catch(() => {});
    }
  }
  async function start(item, rev) {
    const tmp = await isolate(item);
    if (!running()) {
      await tmp.cleanup();
      return;
    }
    let child;
    try {
      child = capture(item.exe, tmp.project);
    } catch (err) {
      await tmp.cleanup();
      throw err;
    }
    const obj = { child, rate: 24, since: Date.now(), sent: 0, closing: false };
    obj.done = new Promise((resolve) =>
      child.once('close', async () => {
        if (!obj.closing) failed = true;
        await tmp.cleanup();
        resolve();
      }),
    );
    child.stdin.on('error', () => {});
    child.on('error', () => {
      if (!obj.closing) failed = true;
    });
    child.stderr.resume();
    const reader = frameReader();
    let pending = 0;
    child.stdout.on('data', (chunk) => {
      if (obj.closing || failed) return;
      try {
        reader(chunk, (frame) => {
          if (pending >= 2) return;
          pending++;
          obj.sent++;
          s.evaluate('window.__codexPrismEngineMedia?.frame(' + rev + ',"' + frame.toString('base64') + '")')
            .catch(() => {
              if (!obj.closing) failed = true;
            })
            .finally(() => pending--);
        });
      } catch {
        failed = true;
      }
    });
    return obj;
  }
  async function halt() {
    if (!feed) return;
    feed.closing = true;
    feed.child.stdin.end('stop\n');
    const job = feed;
    const timeout = setTimeout(() => {
      if (job.child.exitCode === null) job.child.kill();
    }, 4000);
    try {
      await job.done;
    } finally {
      clearTimeout(timeout);
    }
    feed = null;
  }
  async function reset() {
    direct = false;
    const stream = transfer;
    transfer = null;
    stream?.destroy();
    loaded = false;
    audioError = false;
    await halt();
    failed = false;
  }
  try {
    const initial = store.read();
    owned = await s.evaluate(
      '(' + controls.toString() + ')(' + JSON.stringify(initial) + ',' + JSON.stringify(cards) + ')',
    );
    if (!owned) return;
    task.mounted = true;
    let rev = -1,
      result = '',
      hidden = 0,
      active = false,
      started = 0,
      delay = 15000,
      retry = 0;
    while (running()) {
      const state = await s.evaluate(
        'window.__codexPrismEnginePanel?.read(' + rev + ',' + JSON.stringify(result) + ',' + audioError + ')',
      );
      if (!state || !Number.isSafeInteger(state.revision) || state.revision < 0) break;
      if (rev !== state.revision) {
        await reset();
        active = false;
        result = '';
        hidden = 0;
        retry = 0;
        delay = 15000;
        useBlob = false;
        rev = state.revision;
        current = all.find((item) => item.id === state.uid);
        if (!current) break;
      }
      if (!state.on || !state.available || task.entry.attaching) {
        if (active) {
          await s.evaluate('window.__codexPrismEngineMedia?.clean()');
          await reset();
          active = false;
          result = '';
        }
        await wait(500);
        continue;
      }
      const eco = state.mode === 'eco',
        native = current.kind === 'video' || current.kind === 'web';
      if (!active) {
        if (Date.now() < retry || (await s.evaluate('document.hidden'))) {
          await wait(500);
          continue;
        }
        if (!running()) break;
        try {
          active = native
            ? await localMovie(s, current, rev)
            : await s.evaluate(
                'window.__codexPrismEnginePanel?.read(-1,"").revision===' +
                  rev +
                  '&&(' +
                  mount.toString() +
                  ')(' +
                  eco +
                  ',' +
                  rev +
                  ')',
              );
        } catch {
          result = 'error';
          retry = Infinity;
          continue;
        }
        if (!active) {
          await wait(300);
          continue;
        }
        started = Date.now();
      }
      const a = await s.evaluate(
        'window.__codexPrismEngineMedia?.tick(' + !!(state.audible && current.audio) + ')',
      );
      // Give the decoder its own startup window after the final chunk arrives.
      if ((a?.hidden || transfer) && !a?.frames) started = Date.now();
      if (a && !a.frames && !a.hidden && !transfer && Date.now() - started > 18000) failed = true;
      if (direct && (!a || failed)) {
        useBlob = true;
        await s.evaluate('window.__codexPrismEngineMedia?.clean()');
        await reset();
        active = false;
        continue;
      }
      if (!a || failed) {
        await s.evaluate('window.__codexPrismEngineMedia?.clean()');
        result = 'error';
        retry = native || failed ? Infinity : Date.now() + 2000;
        await reset();
        active = false;
        continue;
      }
      if (a.audioFailed) audioError = true;
      if ((current.music || (!native && current.track)) && state.audible && !loaded && !transfer && a.frames)
        sendFile(current, rev, !!current.music);
      result = a.cached
        ? 'loop'
        : a.frames
          ? 'play'
          : native && transfer && current.size
            ? Math.min(99, Math.floor((100 * transfer.bytesRead) / current.size)) + '%'
            : 'starting';
      if (!native) {
        const idle = a.hidden || (!eco && !a.focus && a.paused);
        if (a.cached) {
          await halt();
        } else if (!idle) {
          hidden = 0;
          if (!feed) {
            try {
              // Steam may start later than Prism. Avoid staging a large package until the engine is ready.
              if (!(await task.isRunning(current.exe, task.abort.signal))) {
                await s.evaluate('window.__codexPrismEngineMedia?.clean()');
                await reset();
                active = false;
                result = 'error';
                retry = Date.now() + delay;
                delay = Math.min(120000, delay * 2);
                continue;
              }
              if (!running()) break;
              delay = 15000;
              feed = await start(current, rev);
            } catch {
              failed = true;
            }
          }
        } else hidden++;
        if (feed) {
          const rate = idle ? 0 : eco ? 24 : a.paused ? 0 : a.focus ? 24 : 8;
          if (rate !== feed.rate) {
            feed.rate = rate;
            feed.child.stdin.write(rate + '\n');
          }
          if (hidden >= 5) await halt();
          if (feed && !hidden && !feed.sent && Date.now() - feed.since > 14000) failed = true;
        }
      }
      await wait(300);
    }
  } finally {
    direct = false;
    const stream = transfer;
    transfer = null;
    stream?.destroy();
    if (owned && !s.closed)
      await s.evaluate('window.__codexPrismEnginePanel?.dispose()', { timeoutMs: 1500 }).catch(() => {});
    await halt();
  }
}
