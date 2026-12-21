/* Codex Prism · GPL-3.0-only · Modified 2026-12-21 by XiGuaOhh for v0.3.11. */
// SPDX-License-Identifier: GPL-3.0-only
export function movie(rev, mime = 'video/mp4', externalMusic = false, directURL, factory, period) {
  let stream;
  const image = mime.startsWith('image/');
  let music,
    musicURL,
    musicFailed = false;
  if (window.__codexPrismEngineMedia || window.__codexPrismEnginePanel?.read(-1, '').revision !== rev)
    return false;
  const l = document.getElementById('codex-prism-wallpaper-layer'),
    old = l?.querySelector('video.cp-wp-media,img.cp-wp-media');
  if (!old) throw Error('Missing original');
  const source = old.dataset.source,
    v = document.createElement(image ? 'img' : 'video'),
    style = document.createElement('style');
  const video = old.tagName === 'VIDEO',
    op = Object.getOwnPropertyDescriptor(old, 'play'),
    oq = Object.getOwnPropertyDescriptor(old, 'pause');
  let live = true,
    ready = false,
    resume = !video || !old.paused || document.hasFocus(),
    misses = 0,
    beat = Date.now(),
    audible = false;
  const chunks = [];
  let url;
  // Avoid cropping most of a phone wallpaper away on landscape displays.
  // A single small, blurred still fills the margins without a second decoder.
  let backdrop;
  const resize = new ResizeObserver(adapt);
  function adapt() {
    if (!live || !ready || !v.videoWidth || !v.videoHeight || !l.clientWidth || !l.clientHeight) return;
    const ratio = (l.clientWidth * v.videoHeight) / (l.clientHeight * v.videoWidth);
    if (Math.min(ratio, 1 / ratio) >= 0.7) {
      backdrop?.remove();
      v.style.removeProperty('object-fit');
      v.style.removeProperty('inset');
      v.style.removeProperty('width');
      v.style.removeProperty('height');
      return;
    }
    Object.assign(v.style, { objectFit: 'contain', inset: '0', width: '100%', height: '100%' });
    if (!backdrop) {
      backdrop = document.createElement('canvas');
      backdrop.className = 'we-video-backdrop';
      backdrop.width = 128;
      backdrop.height = 96;
      backdrop.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;opacity:.78';
      const paint = () => {
        if (!live) return;
        try {
          const ctx = backdrop.getContext('2d');
          ctx.filter = 'blur(7px)';
          ctx.drawImage(v, -16, -16, 160, 128);
        } catch {
          // Keep the original composition even if canvas drawing is disabled.
        }
      };
      if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(paint);
      else requestAnimationFrame(paint);
    }
    if (!backdrop.isConnected) l.insertBefore(backdrop, v);
  }
  v.className = 'cp-wp-media we-gallery-video';
  v.muted = true;
  v.volume = 0.2;
  v.loop = true;
  v.playsInline = true;
  style.textContent =
    '#codex-prism-wallpaper-layer > :is(video,img,.cp-reading-frame).cp-wp-media:not(.we-gallery-video){visibility:hidden!important}';
  function sync() {
    if (!live || !url) return;
    if (image) return;
    const quiet = !audible || !document.hasFocus() || document.hidden;
    v.muted = externalMusic || quiet;
    if (music) {
      music.muted = quiet;
      if (quiet || !resume || old.__cpPresentationPaused) music.pause();
      else if (music.paused && !musicFailed)
        music.play().catch((e) => {
          if (e.name !== 'AbortError') musicFailed = true;
        });
    }
    if (document.hidden || !resume || old.__cpPresentationPaused) v.pause();
    else if (v.paused)
      v.play().catch((e) => {
        if (!live || e.name === 'AbortError') return;
        if (stats.windowed) stream.fallback();
        else clean();
      });
  }
  const p = async () => {
      resume = true;
      sync();
    },
    q = () => {
      resume = false;
      sync();
    };
  function clean() {
    if (!live) return;
    live = false;
    clearInterval(timer);
    window.removeEventListener('keydown', key, true);
    for (const ev of ['blur', 'focus', 'visibilitychange']) window.removeEventListener(ev, sync, true);

    v.onerror = null;
    if (image) v.onload = null;
    else v.onloadeddata = null;
    stream?.dispose();
    stream = null;
    resize.disconnect();
    backdrop?.remove();
    if (music) {
      music.pause();
      music.removeAttribute('src');
      music.load();
      URL.revokeObjectURL(musicURL);
    }
    if (!image) v.pause();
    v.remove();
    v.removeAttribute('src');
    if (!image) v.load();
    chunks.length = 0;
    if (url) URL.revokeObjectURL(url);
    style.remove();
    for (const [k, f, desc] of [
      ['play', p, op],
      ['pause', q, oq],
    ])
      if (old[k] === f) {
        if (desc) Object.defineProperty(old, k, desc);
        else delete old[k];
      }
    delete window.__codexPrismEngineMedia;
    if (ready && video && old.isConnected && resume && document.hasFocus()) old.play().catch(() => {});
  }
  const key = (e) => {
    if (e.altKey && e.shiftKey && e.code === 'KeyW') {
      e.preventDefault();
      window.__codexPrismEnginePanel?.disable();
      clean();
    }
  };
  const timer = setInterval(() => {
    if (
      (Date.now() - beat > 9000 && ++misses >= 2) ||
      !old.isConnected ||
      source !== old.dataset.source ||
      (ready && !v.isConnected)
    )
      clean();
  }, 1200);
  window.addEventListener('keydown', key, true);
  for (const ev of ['blur', 'focus', 'visibilitychange']) window.addEventListener(ev, sync, true);
  v.onerror = () => {
    if (stats.windowed) stream.fallback();
    else clean();
  };
  v[image ? 'onload' : 'onloadeddata'] = () => {
    if (!live || ready) return;
    ready = true;
    if (video) {
      resume = !old.paused || document.hasFocus();
      old.pause();
      Object.defineProperties(old, {
        play: { configurable: true, value: p },
        pause: { configurable: true, value: q },
      });
    }
    l.insertBefore(v, l.querySelector('.cp-wp-dim'));
    adapt();
    resize.observe(l);
    l.append(style);
    sync();
  };
  const stats = { frames: 0 };
  window.__codexPrismEngineMedia = {
    clean,
    stats,
    append(id, b, soundtrack = false) {
      if (!live || id !== rev || (soundtrack ? !externalMusic || !url || music : url)) return false;
      beat = Date.now();
      misses = 0;
      if (b) chunks.push(new Blob([Uint8Array.fromBase64(b)]));
      else {
        if (soundtrack) {
          musicURL = URL.createObjectURL(new Blob(chunks, { type: 'audio/mpeg' }));
          chunks.length = 0;
          music = new Audio();
          music.loop = true;
          music.volume = 0.2;
          music.onerror = () => {
            musicFailed = true;
          };
          music.src = musicURL;
          sync();
          return true;
        }
        url = URL.createObjectURL(new Blob(chunks, { type: mime }));
        chunks.length = 0;
        v.src = url;
        if (!image) v.load();
      }
      return true;
    },
    tick(sound) {
      beat = Date.now();
      misses = 0;
      audible = !!sound;
      sync();
      if (stats.windowed) stream.check();
      stats.audioFailed = musicFailed;
      stats.frames = ready ? (image ? 1 : Math.max(1, v.getVideoPlaybackQuality().totalVideoFrames)) : 0;
      return {
        ...stats,
        hidden: document.hidden,
        focus: document.hasFocus(),
        paused: v.paused,
        width: v.videoWidth,
        muted: v.muted,
      };
    },
  };

  if (directURL) {
    stats.direct = true;
    url = directURL;
    if (factory) stream = factory(v, url, stats, period, sync);
    if (!stream) v.src = url;
    v.load();
  }
  return true;
}
export function mount(eco, rev) {
  const cache = [],
    soundParts = [];
  let music,
    audioUrl,
    decoding = false,
    audioFailed = false;
  let cadence = 1000 / 24,
    lastArrival = 0,
    elapsed = 0;
  let cursor = 0,
    loopTimer,
    due,
    fade = 0,
    bytes = 0;
  const tail = document.createElement('canvas');
  tail.width = 1280;
  tail.height = 720;
  // Decode at most one cached JPEG in advance. Keep presentation on the
  // playback clock rather than adding variable decode time to each interval.
  let prepared = null, skipFraction = 0;
  function prepare() {
    const item = cache[cursor];
    if (!active || prepared || !item || item.bad || blocked() || document.hidden) return;
    const slot = (prepared = { bitmap: null });
    createImageBitmap(item.blob)
      .then((bitmap) => {
        if (active && prepared === slot) slot.bitmap = bitmap;
        else bitmap.close();
      })
      .catch(() => {
        if (prepared === slot) prepared = null;
      });
  }
  function play() {
    if (!active) return;
    if (document.hidden || blocked()) {
      due = performance.now();
      loopTimer = setTimeout(play, 100);
      return;
    }
    const now = performance.now();
    if (now < due - 1) {
      loopTimer = setTimeout(play, due - now);
      return;
    }
    // Skip before JPEG decode, keeping the original timeline and canvas.
    const focused = document.hasFocus();
    const budget = focused && (old.__cpTypingBudget || old.__cpScrollBudget);
    const interval = !focused ? 125 : budget ? Math.max(cadence, 1000 / 16) : cadence;
    if (!decoding) {
      if (!cursor) {
        tail.getContext('2d').drawImage(cv, 0, 0);
        tailLevel = level;
        fade = 12;
        stats.loops++;
      }
      const next = prepared;
      prepared = null;
      draw(cache[cursor], next?.bitmap);
      if (budget) skipFraction += interval / cadence - 1;
      else skipFraction = 0;
      const skip = Math.floor(skipFraction);
      skipFraction -= skip;
      cursor += 1 + skip;
      if (cursor >= cache.length) cursor = 0;
      prepare();
    }
    due = Math.max(now - 20, due) + interval;
    loopTimer = setTimeout(play, Math.max(1, due - performance.now() - 1));
  }

  const l = document.querySelector('#codex-prism-wallpaper-layer'),
    old = l?.querySelector('video.cp-wp-media,img.cp-wp-media');
  if (!old || window.__codexPrismEngineMedia || !Uint8Array.fromBase64) throw Error('Unavailable or active');
  const cv = document.createElement('canvas'),
    ctx = cv.getContext('2d', { alpha: false });
  cv.width = 1280;
  cv.height = 720;
  cv.className = 'cp-wp-media';
  cv.style.isolation = 'isolate';
  const style = document.createElement('style');
  style.textContent =
    '#codex-prism-wallpaper-layer > :is(video,img,.cp-reading-frame).cp-wp-media{visibility:hidden!important}';
  const stats = { frames: 0 };
  // Give queued heartbeats a turn after a long main-thread stall.
  let misses = 0, heartbeat = Date.now(),
    active = true,
    resume = !old.paused;
  const source = old.dataset.source;
  const video = old.tagName === 'VIDEO';
  const origPlay = Object.getOwnPropertyDescriptor(old, 'play'),
    origPause = Object.getOwnPropertyDescriptor(old, 'pause');
  const playProxy = async () => {
      resume = true;
    },
    pauseProxy = () => {
      resume = false;
    };
  const blocked = () => (video ? !resume : !!old.__cpPresentationPaused);
  function take() {
    if (!video) return;
    resume = !old.paused || document.hasFocus();
    old.pause();
    Object.defineProperties(old, {
      play: { configurable: true, value: playProxy },
      pause: { configurable: true, value: pauseProxy },
    });
  }
  function release() {
    for (const [name, proxy, descriptor] of [
      ['play', playProxy, origPlay],
      ['pause', pauseProxy, origPause],
    ]) {
      if (old[name] === proxy) {
        if (descriptor) Object.defineProperty(old, name, descriptor);
        else delete old[name];
      }
    }
  }
  // Wallpaper Engine can deliver a uniform grey surface while loading.
  const meter = document.createElement('canvas');
  meter.width = 16;
  meter.height = 9;
  const gauge = meter.getContext('2d', { willReadFrequently: true });
  stats.rejected = 0;
  stats.peak = 0;
  stats.softened = 0;
  let level, tailLevel, brightRun = 0;
  function flash(frame, item) {
    gauge.drawImage(frame, 0, 0, 16, 9);
    const d = gauge.getImageData(0, 0, 16, 9).data;
    let sum = 0, neutral = 0;
    for (let i = 0; i < d.length; i += 4) {
      sum += d[i] + 2 * d[i + 1] + d[i + 2];
      if (Math.abs(d[i] - 178) < 6 && Math.abs(d[i + 1] - 178) < 6 && Math.abs(d[i + 2] - 178) < 6)
        neutral++;
    }
    // Cache the estimate, never a second image or a readback of the live canvas.
    const y = (item.level = Math.round(sum / (4 * 144)));
    stats.peak = Math.max(stats.peak, y);
    if (neutral >= 140 || (y > 245 && d.every((v, i) => i % 4 === 3 || Math.abs(v - y) < 4))) {
      stats.rejected++;
      return true;
    }
    return false;
  }
  function clean() {
    if (!active) return;
    active = false;
    clearTimeout(loopTimer);
    prepared?.bitmap?.close();
    prepared = null;
    cache.length = 0;
    clearInterval(timer);

    release();
    window.removeEventListener('keydown', key, true);
    cv.remove();
    style.remove();
    if (music) {
      music.pause();
      music.removeAttribute('src');
      music.load();
    }
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    soundParts.length = 0;
    window.removeEventListener('blur', mute);
    document.removeEventListener('visibilitychange', mute);
    delete window.__codexPrismEngineMedia;
    if (old.isConnected && resume && old.tagName === 'VIDEO' && document.hasFocus())
      old.play().catch(() => {});
  }
  const key = (e) => {
    if (e.altKey && e.shiftKey && e.code === 'KeyW') {
      e.preventDefault();
      window.__codexPrismEnginePanel?.disable();
      clean();
    }
  };
  function mute() {
    music?.pause();
  }
  window.addEventListener('blur', mute);
  document.addEventListener('visibilitychange', mute);
  async function draw(item, bitmap) {
    if (!active || decoding || item.bad || (stats.frames && blocked())) {
      bitmap?.close();
      return;
    }
    decoding = true;
    let f;
    try {
      f = bitmap ?? (await createImageBitmap(item.blob));
      if (!active || (stats.frames && blocked()) || (item.bad ??= flash(f, item))) return;
      // Blend abrupt full-frame flashes into the existing opaque surface.
      // A sustained scene change reaches full brightness within a few frames.
      const rise = item.level - level;
      if (rise > 65 || (brightRun && rise > 20)) {
        ctx.globalAlpha = Math.min(1, (12 + 14 * brightRun++) / rise);
        stats.softened++;
      } else brightRun = 0;
      ctx.drawImage(f, 0, 0, 1280, 720);
      level = level === undefined ? item.level : level + rise * ctx.globalAlpha;
      ctx.globalAlpha = 1;
      if (fade) {
        ctx.globalAlpha = fade-- / 13;
        ctx.drawImage(tail, 0, 0);
        if (tailLevel !== undefined) level += (tailLevel - level) * ctx.globalAlpha;
        ctx.globalAlpha = 1;
      }
      if (!stats.frames++) {
        l.insertBefore(cv, l.querySelector('.cp-wp-dim'));
        l.append(style);
        take();
      }
    } catch {
      // A single corrupt JPEG must not uncover the original wallpaper.
      item.bad = true;
      stats.rejected++;
      ctx.globalAlpha = 1;
    } finally {
      f?.close();
      decoding = false;
    }
  }
  const timer = setInterval(() => {
    if (
      (Date.now() - heartbeat > 9000 && ++misses >= 2) ||
      old.dataset.source !== source ||
      !old.isConnected ||
      (stats.frames && !cv.isConnected)
    )
      clean();
  }, 1500);
  window.addEventListener('keydown', key, true);
  window.__codexPrismEngineMedia = {
    stats,
    clean,
    append(id, b) {
      if (!active || id !== rev || audioUrl) return false;
      if (b) soundParts.push(new Blob([Uint8Array.fromBase64(b)]));
      else {
        audioUrl = URL.createObjectURL(new Blob(soundParts, { type: 'audio/mpeg' }));
        soundParts.length = 0;
        music = new Audio(audioUrl);
        music.volume = 0.2;
        music.loop = true;
        music.onerror = () => {
          audioFailed = true;
        };
      }
      return true;
    },
    frame(id, b) {
      if (!active || id !== rev || stats.cached || (!eco && stats.frames && (blocked() || decoding))) return;
      const item = { blob: new Blob([Uint8Array.fromBase64(b)], { type: 'image/jpeg' }) };
      draw(item);
      if (eco) {
        const now = performance.now();
        if (lastArrival) elapsed += Math.min(100, now - lastArrival);
        lastArrival = now;
        const full = bytes + item.blob.size > 80 * 1024 * 1024;
        if (!full) {
          cache.push(item);
          bytes += item.blob.size;
        }
        if (full || cache.length >= 576 || elapsed >= 24000) {
          cadence = Math.max(1000 / 24, elapsed / Math.max(1, cache.length - 1));
          stats.cached = cache.length;
          stats.bytes = bytes;
          stats.loops = 0;
          due = performance.now() + 1000 / 24;
          prepare();
          loopTimer = setTimeout(play, 41);
        }
      }
    },
    tick(sound) {
      heartbeat = Date.now();
      misses = 0;
      if (music && !audioFailed) {
        if (!sound || document.hidden || !document.hasFocus()) mute();
        else if (music.paused)
          music.play().catch((e) => {
            if (e.name !== 'AbortError') audioFailed = true;
          });
      }
      stats.audioFailed = audioFailed;
      stats.musicReady = !!music && music.readyState >= 2;
      return { ...stats, paused: blocked(), hidden: document.hidden, focus: document.hasFocus() };
    },
  };
  return true;
}

export function controls(initial, items) {
  if (window.__codexPrismEnginePanel || window.__codexPrismEngineMedia) return false;
  const preferred = initial.uid;
  let mode = initial.mode,
    on = initial.on,
    root,
    misses = 0,
    beat = Date.now(),
    status = '',
    revision = 0;
  const el = (tag, cls, label) => {
    const e = document.createElement(tag);
    e.className = cls;
    if (label) e.textContent = label;
    return e;
  };
  const card = el('section', 'dock-group'),
    head = el('div', 'section-head'),
    title = el('h3', '', 'Wallpaper Engine'),
    power = el('button', 'switch'),
    bar = el('div', 'segments wide'),
    note = el('p', 'hint');
  card.id = 'prism-wallpaper-engine';
  power.type = 'button';
  power.setAttribute('role', 'switch');
  power.setAttribute('aria-label', 'Wallpaper Engine');
  power.append(el('span', ''));
  head.append(title, power);
  bar.setAttribute('role', 'group');
  const row = el('div', 'setting'),
    label = el('span', 'setting-label'),
    sound = el('button', 'switch');
  let audible = initial.audible,
    error = false;
  sound.type = 'button';
  sound.setAttribute('role', 'switch');
  sound.append(el('span', ''));
  function save() {
    window.__codexPrismHostCall?.(
      JSON.stringify({ type: 'enginePreferences', uid: chosen.id, on, mode, audible }),
    );
  }
  sound.onclick = () => {
    audible = !audible;
    save();
    paint();
  };
  row.append(label, sound);
  const css = el(
    'style',
    '',
    `
#prism-wallpaper-engine .we-grid{display:grid;grid-auto-rows:72px;align-content:start;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px;max-height:169px;overflow:auto;overscroll-behavior:contain;padding:2px 3px 3px 2px;scrollbar-width:thin}
#prism-wallpaper-engine .we-pick{all:unset;min-width:0;position:relative;cursor:pointer;border-radius:9px;overflow:hidden;height:72px;display:flex;background:#202531;color:white;box-sizing:border-box}
#prism-wallpaper-engine .we-pick img{width:100%;height:100%;object-fit:cover}
#prism-wallpaper-engine .we-pick:hover img{filter:brightness(1.15)}
#prism-wallpaper-engine .we-pick span{position:absolute;bottom:0;left:0;right:0;font-size:10px;line-height:16px;padding:13px 6px 3px;white-space:nowrap;text-overflow:ellipsis;overflow:hidden;background:linear-gradient(transparent,#000c)}
#prism-wallpaper-engine .we-pick:focus-visible,#prism-wallpaper-engine .we-pick[aria-pressed=true]{outline:2px solid var(--cp-accent,#72dccc)}
#prism-wallpaper-engine .we-pick[aria-pressed=true]::after{content:'✓';position:absolute;top:4px;right:4px;color:#132432;background:#93f0df;border-radius:50%;width:16px;line-height:16px;text-align:center;font-size:11px;font-weight:bold}
#prism-wallpaper-engine .we-title{font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%;font-weight:600}
#prism-wallpaper-engine [hidden]{display:none!important}
`,
  );
  let chosen = items.find((x) => x.id === preferred) || items[0],
    filter = 'all';
  const grid = el('div', 'we-grid'),
    tabs = el('div', 'segments wide'),
    current = el('div', 'we-title');
  const picks = [];
  for (const id of [
    'all',
    'scene',
    'video',
    'local',
    ...(items.some((i) => i.kind === 'web') ? ['web'] : []),
  ]) {
    const b = el('button', 'segment');
    b.type = 'button';
    b.dataset.filter = id;
    b.onclick = () => {
      filter = id;
      paint();
      grid.scrollTop = 0;
    };
    tabs.append(b);
  }
  for (const item of items) {
    const b = el('button', 'we-pick'),
      img = el('img', '');
    b.type = 'button';
    b.title = item.title;
    b.setAttribute('aria-label', item.title);
    img.alt = '';
    if (item.thumb) img.src = item.thumb;
    b.append(img, el('span', '', item.title));
    b.onclick = () => {
      if (chosen === item && on && status !== 'error') return;
      if (!document.querySelector('#codex-prism-wallpaper-layer :is(video,img).cp-wp-media')) return;
      chosen = item;
      audible = false;
      error = false;
      revision++;
      on = true;
      status = '';
      window.__codexPrismEngineMedia?.clean();
      save();
      paint();
    };
    grid.append(b);
    picks.push([b, item]);
  }
  card.append(css, head, tabs, grid, current, bar, row, note);
  function change(next, m) {
    if (next !== on || (m !== mode && on)) {
      revision++;
      window.__codexPrismEngineMedia?.clean();
    }
    on = next;
    mode = m;
    status = '';
    save();
    paint();
  }
  power.onclick = () => change(!on, mode);
  for (const id of ['eco', 'live']) {
    const b = el('button', 'segment');
    b.type = 'button';
    b.onclick = () => change(on, id);
    b.dataset.mode = id;
    bar.append(b);
  }
  function paint() {
    const gallery = root?.querySelector('#prism-panel[data-active-tab="wallpaper"] .themes');
    if (!gallery) return;
    const cn = gallery.querySelector('.switch')?.getAttribute('aria-label') !== 'Wallpaper';
    const tr = (zh, en) => (cn ? zh : en);
    const available = !!document.querySelector('#codex-prism-wallpaper-layer :is(video,img).cp-wp-media');
    const names = cn ? ['全部', '场景', '视频', '本地', '网页'] : ['All', 'Scenes', 'Videos', 'Local', 'Web'];
    [...tabs.children].forEach((b, i) => {
      b.textContent = names[i];
      b.setAttribute('aria-pressed', String(b.dataset.filter === filter));
    });
    for (const [b, item] of picks) {
      if (item.kind === 'web') b.lastElementChild.textContent = tr('预览 · ', 'Preview · ') + item.title;
      b.hidden = filter !== 'all' && item.kind !== filter;
      b.setAttribute('aria-pressed', String(item === chosen));
    }
    const preview = chosen.kind === 'web';
    const isVideo = chosen.kind === 'video' || preview;
    bar.hidden = isVideo;
    current.textContent = chosen.title;
    current.title = chosen.title;
    label.textContent = !chosen.audio
      ? tr('无音轨', 'No audio')
      : error
        ? tr('壁纸音频不可用', 'Audio unavailable')
        : tr('壁纸音频', 'Wallpaper audio');
    sound.setAttribute('aria-label', label.textContent);
    sound.setAttribute('aria-checked', String(audible));
    sound.disabled = !on || error || !chosen.audio;
    sound.title = tr('仅播放此场景的音乐，失焦时静音。', 'Only this scene. Muted in background.');
    power.disabled = !available && !on;
    power.setAttribute('aria-checked', String(on));
    bar.setAttribute('aria-label', tr('播放模式', 'Playback mode'));
    for (const b of bar.children) {
      const eco = b.dataset.mode === 'eco';
      b.textContent = eco ? tr('省电循环', 'Eco loop') : tr('纯实时', 'Live');
      b.setAttribute('aria-pressed', String(mode === b.dataset.mode));
    }
    const tip = preview
      ? tr('仅显示预览图，不运行网页脚本。', 'Preview only. Web scripts are disabled.')
      : isVideo
        ? tr('原视频循环播放。', 'Loops the original video.')
        : mode === 'eco'
          ? tr('实时采集 24 秒后在内存循环，降低功耗。', 'Loops 24 seconds in memory to save power.')
          : tr('持续渲染场景，功耗较高。', 'Renders continuously at higher power.');
    const state = !available
      ? tr('请先开启图库壁纸', 'Enable gallery wallpaper first')
      : status === 'error'
        ? isVideo
          ? tr('播放失败，点击缩略图重试', 'Video unavailable. Select to retry.')
          : tr(
              '请先启动 64 位 Wallpaper Engine，点击缩略图重试',
              'Start 64-bit Wallpaper Engine and select to retry',
            )
        : !on
          ? tr('已关闭', 'Off')
          : status === 'loop'
            ? tr('循环中', 'Looping')
            : status === 'play'
              ? preview
                ? tr('预览', 'Preview')
                : tr('实时播放', 'Playing')
              : /^\d+%$/.test(status)
                ? tr('视频加载中 ', 'Loading video ') + status
                : tr('启动中', 'Starting');
    note.textContent = state + ' · ' + tip;
    if (gallery.nextElementSibling !== card) {
      gallery.after(card);
      const selected = grid.querySelector('[aria-pressed=true]');
      if (selected && !selected.hidden)
        grid.scrollTop = selected.offsetTop - grid.firstElementChild.offsetTop;
    }
  }
  const observer = new MutationObserver(() => {
    if (!card.isConnected) paint();
  });
  function bind() {
    const next = document.getElementById('codex-prism-dock-host')?.shadowRoot;
    if (root !== next) {
      observer.disconnect();
      root = next;
      if (root) observer.observe(root, { subtree: true, childList: true });
      paint();
    }
  }
  function dispose() {
    clearInterval(timer);
    observer.disconnect();
    card.remove();
    window.__codexPrismEngineMedia?.clean();
    delete window.__codexPrismEnginePanel;
  }
  const timer = setInterval(() => {
    if (Date.now() - beat > 15000 && ++misses >= 2) dispose();
    else bind();
  }, 1500);
  bind();
  window.__codexPrismEnginePanel = {
    dispose,
    disable: () => {
      if (on) change(false, mode);
    },
    read(rev, result, fault = false) {
      beat = Date.now();
      misses = 0;
      if (rev === revision && fault && !error) {
        error = true;
        audible = false;
        paint();
      }
      if (rev === revision && on) {
        if (result === 'off') change(false, mode);
        if (status !== result) {
          status = result;
          paint();
        }
      }
      return {
        revision,
        mode,
        on,
        audible,
        uid: chosen.id,
        available: !!document.querySelector('#codex-prism-wallpaper-layer :is(video,img).cp-wp-media'),
      };
    },
  };
  return true;
}
