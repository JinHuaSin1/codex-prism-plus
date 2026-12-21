// SPDX-License-Identifier: GPL-3.0-only
// Narrow fast path for large VP9 wallpapers. The default frame duration is
// required for a frame-aligned loop; leave other layouts to the native player.
export function framePeriod(header, size) {
  if (size < 256 * 1024 ** 2 || !header.includes('A_OPUS')) return 0;
  const track = header.indexOf('V_VP9');
  if (track < 0) return 0;
  const i = header.indexOf(Buffer.from([0x23, 0xe3, 0x83]), track + 5);
  if (i < 0 || i - track > 64) return 0;
  const length = header[i + 3] - 128;
  if (!(length === 3 || length === 4) || i + 4 + length > header.length) return 0;
  const seconds = header.readUIntBE(i + 4, length) / 1e9;
  return seconds >= 0.008 && seconds <= 0.05 ? seconds : 0;
}

// Serialized into the player. Read only its already-authorized local Blob.
// Keep one reusable read buffer. A completed append or playback advancement
// requests the next chunk, so the queue stops growing while paused.
export function windowedVideo(v, url, stats, period, sync) {
  const type = 'video/webm; codecs="vp9,opus"';
  if (!url.startsWith('blob:') || !window.MediaSource?.isTypeSupported(type)) return;
  const source = new MediaSource(),
    link = URL.createObjectURL(source);
  const events = new AbortController(),
    { signal } = events;
  let buffer,
    reader,
    busy = false,
    trim = 0,
    cycle = 0,
    first = 0,
    view = new Uint8Array(1024 * 1024);
  let lastTime = -1,
    lastProgress = 0;
  // Use the existing player heartbeat. Some WebM files have unusually long
  // keyframe intervals or timeline gaps, so a seek-free loop may stall.
  function check() {
    if (signal.aborted) return;
    if (v.paused || document.hidden || lastTime !== v.currentTime) {
      lastTime = v.currentTime;
      lastProgress = performance.now();
    } else if (performance.now() - lastProgress > 4000) fallback();
  }
  function dispose() {
    if (signal.aborted) return;
    events.abort();
    reader?.cancel().catch(() => {});
    reader = null;
    if (buffer && source.readyState === 'open') {
      try {
        source.removeSourceBuffer(buffer);
      } catch {}
    }
    buffer = null;
    view = null;
    URL.revokeObjectURL(link);
    stats.windowed = false;
  }
  function fallback() {
    if (signal.aborted) return;
    dispose();
    v.loop = true;
    v.src = url;
    v.load();
    sync();
  }
  async function pump() {
    if (signal.aborted || busy || !buffer || buffer.updating) return;
    busy = true;
    try {
      const t = v.currentTime,
        r = buffer.buffered,
        n = r.length,
        end = n ? r.end(n - 1) : 0;
      if (n && !trim && !cycle) first = r.start(0);
      if (n > 1 || (n && r.start(0) > t + 0.12)) return fallback();
      if (n && t - r.start(0) > 3.2 && t - trim > 0.7) {
        trim = t;
        buffer.remove(0, t - 2.6);
        return;
      }
      if (end - t > 1.1) return;
      if (!reader) {
        const response = await fetch(url, { signal });
        if (signal.aborted) return;
        reader = response.body.getReader({ mode: 'byob' });
      }
      const { done, value } = await reader.read(view, { min: 512 * 1024 });
      if (signal.aborted) return;
      view = new Uint8Array(value.buffer);
      // BYOB reads can return the final partial block with done=true.
      // Append it before changing timestamps, after updateend.
      if (done && !value.byteLength) {
        reader.releaseLock();
        reader = null;
        // Container duration may include Opus padding. Align repeated timestamps
        // to the picture cadence instead of accumulating a gap on every pass.
        if (!cycle) cycle = Math.round((end - first) / period) * period;
        if (!Number.isFinite(cycle) || cycle < 8) return fallback();
        buffer.timestampOffset += cycle;
        stats.loops = (stats.loops || 0) + 1;
        queueMicrotask(pump);
      } else buffer.appendBuffer(value);
    } catch {
      fallback();
    } finally {
      busy = false;
    }
  }
  source.addEventListener(
    'sourceopen',
    () => {
      try {
        buffer = source.addSourceBuffer(type);
        buffer.addEventListener('updateend', pump, { signal });
        buffer.addEventListener('error', fallback, { signal });
        v.addEventListener('timeupdate', pump, { signal });
        v.addEventListener('waiting', pump, { signal });
        pump();
      } catch {
        fallback();
      }
    },
    { once: true, signal },
  );
  stats.windowed = true;
  v.loop = false;
  v.src = link;
  return { dispose, fallback, check };
}
