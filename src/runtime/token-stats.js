/* Codex Prism · GPL-3.0-only
 * Inline composer token telemetry pill & interactive 3D glass test-tube popover.
 * Passive display of in-window usage reports and local Prism rollout metrics. */

// One stream per visible conversation. Both sources report inclusive totals.
// Only the rollout knows tool counts, model details, TTFT and task timing.
function createTokenStream() {
  let log = null, live = null, clock = null, turn = '', previousTurn = '';
  let turnStartTotal = null, revision = 0;
  const count = n => Number.isSafeInteger(n) && n >= 0;
  const percent = (part, total) => total ? Math.min(100, Math.round(part / total * 1000) / 10) : null;
  const totalOf = s => s?.totalUsage?.totalTokens || 0;

  function usage(raw) {
    if (!raw || !count(raw.inputTokens)) return null;
    const { inputTokens, cachedInputTokens, outputTokens = 0, reasoningOutputTokens = 0 } = raw;
    const totalTokens = raw.totalTokens ?? inputTokens + outputTokens;
    if (!count(cachedInputTokens) || cachedInputTokens > inputTokens || !count(outputTokens) ||
        !count(reasoningOutputTokens) || reasoningOutputTokens > outputTokens ||
        !count(totalTokens) || totalTokens < inputTokens + outputTokens) return null;
    return { inputTokens, cachedInputTokens, outputTokens, reasoningOutputTokens, totalTokens };
  }

  function snapshot() {
    if (!log && !live) return null;
    const result = { ...log, _key: ++revision };
    if (live) {
      const { threadId, lastUsage, totalUsage, speedTokPerSec } = live;
      const contextWindow = live.contextWindow || log?.contextWindow || 0;
      const contextTokens = lastUsage?.totalTokens || log?.contextTokens || 0;
      const usedPercent = percent(contextTokens, contextWindow) || 0;
      const parts = log?.breakdown;
      // Keep the rollout's estimated proportions until its next token_count.
      const scale = parts && log.contextTokens ? contextTokens / log.contextTokens : 0;
      const system = scale ? Math.round(parts.system * scale) : 0;
      const messages = scale ? Math.min(contextTokens - system, Math.round(parts.messages * scale)) : 0;
      Object.assign(result, {
        hasSession: true, threadId, totalUsage, lastUsage, contextTokens, contextWindow, usedPercent,
        remainingPercent: Math.round((100 - usedPercent) * 10) / 10,
        breakdown: { system, messages, tools: scale ? contextTokens - system - messages : 0 },
        cacheLastPct: lastUsage && percent(lastUsage.cachedInputTokens, lastUsage.inputTokens),
        cacheAvgPct: percent(totalUsage.cachedInputTokens, totalUsage.inputTokens),
        speedTokPerSec: speedTokPerSec ?? (totalOf(log) === totalOf(live) ? log?.speedTokPerSec : null),
      });
    }
    // Live usage can advance before the rollout has timing for this turn.
    if (turnStartTotal !== null) {
      if (totalOf(log) <= turnStartTotal) result.ttftSec = null;
      if (totalOf(result) <= turnStartTotal) result.cacheLastPct = result.speedTokPerSec = null;
    }
    return result;
  }

  function receive(next) {
    if (log && next.updatedAt && next.updatedAt < log.updatedAt) return;
    if (totalOf(next) < totalOf(log)) {
      // A continuation may already contain new tools but no token_count.
      // Keep the last counters and take only newer task metadata.
      if (!(next.updatedAt > log.updatedAt)) return;
      const { turns, turnSteps, totalSteps, calls, turnCalls, activeTaskStartedAt, updatedAt } = next;
      log = { ...log, turns, turnSteps, totalSteps, calls, turnCalls, activeTaskStartedAt, updatedAt };
    } else log = next;
    // A lagging rollout can still supply newer step counts. Hand usage back
    // to it only when its cumulative total overtakes the event stream.
    if (totalOf(log) > totalOf(live)) live = null;
    return snapshot();
  }

  function notify(method, params, now) {
    const key = params.turnId || params.turn?.id;
    const started = method === 'turn/started';
    if (key === previousTurn || (started && key === turn)) return;
    const raw = params.tokenUsage;
    const totalUsage = usage(raw?.total);
    const lastUsage = usage(raw?.last);
    const latest = live || log;
    if (!started && (!totalUsage || (raw.last != null && !lastUsage) ||
        (turnStartTotal !== null && totalUsage.totalTokens <= turnStartTotal) ||
        totalUsage.totalTokens < totalOf(latest) || totalUsage.totalTokens < (lastUsage?.totalTokens || 0) ||
        totalUsage.outputTokens < (latest?.totalUsage?.outputTokens || 0))) return;
    if (turn !== key) {
      previousTurn = turn;
      turn = key;
      clock = null;
    }
    if (started) {
      turnStartTotal = totalOf(latest);
      return snapshot();
    }

    // Repeated cache reports do not restart the clock. Very short bursts
    // during reconnect are unsuitable for an output rate estimate.
    const output = totalUsage.outputTokens;
    if (!clock || output !== clock.output) {
      const elapsed = clock && now - clock.at;
      const rate = elapsed >= 250 ? (output - clock.output) * 1000 / elapsed : null;
      clock = { output, at: now, speed: rate > 0 ? Math.round(rate * 10) / 10 : null };
    }
    live = {
      threadId: params.threadId, totalUsage, lastUsage, speedTokPerSec: clock.speed,
      contextWindow: count(raw.modelContextWindow) && raw.modelContextWindow > 0 ? raw.modelContextWindow : latest?.contextWindow || 0,
    };
    return snapshot();
  }
  return { receive, notify };
}

function mountTokenStats() {
  let box = null, activePane = null, footer = null, pill = null, popover = null;
  let open = false, data = null, lastRenderKey = '';
  let resizeObs = null, obsTargets = new Set(), posFrame = 0, copyTimer = 0;
  let copied = false;

  const NS = 'http://www.w3.org/2000/svg';
  const RING_R = 5.4;
  const RING_C = 2 * Math.PI * RING_R;
  const BIG_R = 44;
  const BIG_C = 2 * Math.PI * BIG_R;

  function fmtTokens(n) {
    const v = Number(n) || 0;
    if (v >= 1_000_000) return (v / 1_000_000).toFixed(v >= 10_000_000 ? 1 : 2) + 'M';
    if (v >= 1000) return (v / 1000).toFixed(v >= 100_000 ? 0 : 1) + 'k';
    return String(Math.round(v));
  }
  function fmtScale(n) {
    const v = Number(n) || 0;
    if (v >= 1_000_000) return (v / 1_000_000).toFixed(1) + 'M';
    if (v >= 1000) return Math.round(v / 1000) + 'k';
    return String(Math.round(v));
  }
  function fmtPct(v, digits = 1) {
    if (v == null || !Number.isFinite(v)) return '--';
    return digits === 0 ? Math.round(v) + '%' : Number(v).toFixed(digits) + '%';
  }
  function fmtSec(v) {
    if (v == null || !Number.isFinite(v)) return '--';
    return v >= 100 ? Math.round(v) + '' : Number(v).toFixed(v >= 10 ? 1 : 2);
  }
  function statusBand(pct) {
    const warn = config.tokenWarnAt || 0;
    if (pct >= 92) return 'high';
    if (warn > 0 && pct >= warn) return 'near';
    return 'normal';
  }

  const selected = ':is([data-app-action-sidebar-thread-selected="true"],[aria-current="page"])' +
    ':is([data-app-action-sidebar-thread-id],[data-sidebar-archive-thread-id])';
  const activeMarker = '[data-above-composer-conversation-id],[data-response-update-thread],[data-response-annotation-conversation]';
  const validId = id => typeof id === 'string' && /^[\w-]{1,100}$/.test(id);
  const isPlaceholderId = id => typeof id === 'string' && /(?:^|:)client-new-thread(?::|$)/i.test(id);
  const detached = location.pathname === '/detached-window.html';
  let context = null, contextId = 0, stream = createTokenStream();
  let renderFrame = 0;
  const identity = new MutationObserver(changes => {
    if (!context || disposed || !box?.isConnected) return;
    if ((context.node && !context.node.isConnected) || changes.some(({ target, attributeName }) =>
      target === context.node || target.matches(selected) || attributeName === 'data-app-shell-active-page' ||
      attributeName === 'data-above-composer-conversation-id' || attributeName?.startsWith('data-response-') ||
      (!context.node && attributeName === 'aria-current')))
      reportContext();
  });

  function readActiveContext(notification) {
    const scope = (activePane?.isConnected ? activePane : null) ||
      box.closest('[data-app-shell-main-surface],main,[data-app-shell-main-pane]') || box.parentElement;
    const pageScope = box.closest('[data-app-shell-active-page="true"]') || scope;
    const frame = box.closest('[data-app-shell-frame]') || doc.getElementById('root');
    const inThread = detached || box.closest('[data-composer-placement="thread"],[data-thread-find-composer],[data-thread-scroll-footer]');
    const visible = node => node?.isConnected && !inactiveSurface(node);
    const markerValue = el => {
      const raw = el?.dataset.aboveComposerConversationId || el?.dataset.responseUpdateThread ||
        el?.dataset.responseAnnotationConversation || '';
      return raw && !isPlaceholderId(raw) ? raw : '';
    };
    let node = null, threadId = '', hostId = '', turnKey = '';
    const active = visible(box);
    if (active) {
      // Prefer the active page's authoritative conversation markers over sidebar rows,
      // because new threads keep a `client-new-thread:` placeholder in the sidebar.
      if (inThread) {
        const footerMarker = box.closest('[data-thread-scroll-footer]')?.querySelector('[data-above-composer-conversation-id]');
        if (visible(footerMarker) && markerValue(footerMarker)) {
          node = footerMarker;
          threadId = markerValue(footerMarker);
        }
        if (!threadId) {
          const aboveMarkers = pageScope.querySelectorAll('[data-above-composer-conversation-id]');
          const hit = [...aboveMarkers].findLast(el => visible(el) && markerValue(el));
          if (hit) { node = hit; threadId = markerValue(hit); }
        }
        if (!threadId) {
          const markers = pageScope.querySelectorAll('[data-response-update-thread],[data-response-annotation-conversation]');
          const hit = [...markers].findLast(el => visible(el) && markerValue(el));
          if (hit) { node = hit; threadId = markerValue(hit); }
        }
      }
      if (!threadId && inThread && !detached) {
        const row = [...frame.querySelectorAll(selected)].find(visible);
        const rawRowId = row?.dataset.appActionSidebarThreadId || row?.dataset.sidebarArchiveThreadId || '';
        if (rawRowId && !isPlaceholderId(rawRowId)) {
          node = row;
          hostId = row.dataset.appActionSidebarThreadHostId || '';
          threadId = rawRowId;
        }
      }
      if (!threadId && detached) {
        const qId = new URLSearchParams(location.search).get('threadId') || '';
        if (qId && !isPlaceholderId(qId)) threadId = qId;
      }
      // A detached or virtualized view can identify only the turn. Never
      // infer ownership from whichever window happened to send the last event.
      if (!threadId && inThread) {
        const bound = context?.turnKey && visible(context.node) && scope.contains(context.node) &&
          context.node.dataset.contentSearchTurnKey === context.turnKey;
        const key = notification && (notification.params.turnId || notification.params.turn?.id);
        if (bound) ({ node, threadId, hostId, turnKey } = context);
        if (key && key !== turnKey && (!bound || (threadId === notification.params.threadId &&
            (!hostId || hostId === notification.hostId)))) {
          const marker = pageScope.querySelector('[data-content-search-turn-key="' + key + '"]');
          if (visible(marker)) {
            node = marker;
            turnKey = key;
            threadId = notification.params.threadId;
            hostId = notification.hostId || '';
          }
        }
      }
    }
    const colon = threadId.lastIndexOf(':');
    if (colon >= 0) {
      hostId ||= threadId.slice(0, colon);
      threadId = threadId.slice(colon + 1);
    }
    if (!validId(threadId) || isPlaceholderId(threadId)) { threadId = turnKey = ''; node = null; }
    const isHome = !active || (!inThread && !threadId);
    const title = isHome || threadId ? '' : (doc.title || '').trim().slice(0, 140);
    return { threadId, hostId, title, isHome, node, turnKey, frame, box };
  }

  function reportContext(force = false, notification = null) {
    if (disposed || !config.enabled || !config.tokenStats || !box?.isConnected) return;
    const next = readActiveContext(notification);
    const { threadId, hostId, title, isHome, node, frame } = next;
    const changed = !context || threadId !== context.threadId || hostId !== context.hostId ||
      isHome !== context.isHome || title !== context.title || (!threadId && box !== context.box);
    if (frame !== context?.frame || node !== context?.node) {
      identity.disconnect();
      identity.observe(frame, { subtree: true, attributes: true, attributeFilter: [
        'data-app-action-sidebar-thread-id', 'data-app-action-sidebar-thread-selected',
        'data-app-action-sidebar-thread-host-id', 'data-sidebar-archive-thread-id', 'aria-current',
        'data-above-composer-conversation-id', 'data-response-update-thread', 'data-response-annotation-conversation',
        'data-content-search-turn-key', 'data-app-shell-active-page',
      ] });
      if (node?.parentElement && node.parentElement !== frame) identity.observe(node.parentElement, { childList: true });
    }
    context = next;
    if (!changed && !force) return;
    if (changed) {
      contextId++;
      stream = createTokenStream();
      data = null;
      lastRenderKey = '';
      clearTimeout(copyTimer);
      copied = false;
      renderPill();
      if (open) renderPopover();
      effects?.telemetryChanged?.();
    }
    sendHost({ type: 'telemetryContext', contextId, threadId, title, isHome });
  }

  function publish(next) {
    if (next === undefined) return;
    data = next;
    if (renderFrame) return;
    renderFrame = requestAnimationFrame(() => {
      renderFrame = 0;
      if (disposed || !box?.isConnected || !config.enabled || !config.tokenStats) return;
      renderPill();
      if (open) renderPopover();
      effects?.telemetryChanged?.();
    });
  }

  listen(win, 'message', event => {
    const msg = event.data;
    if (msg?.type !== 'mcp-notification' || !['thread/tokenUsage/updated', 'turn/started'].includes(msg.method)) return;
    if (event.source !== win || event.origin !== win.location.origin || doc.hidden || disposed ||
        !config.enabled || !config.tokenStats || !box?.isConnected || inactiveSurface(box)) return;
    const params = msg.params;
    const key = params?.turnId || params?.turn?.id;
    if (!validId(params?.threadId) || !validId(key) ||
        (msg.hostId != null && (typeof msg.hostId !== 'string' || msg.hostId.length > 256))) return;
    // A stable active marker or selected row needs no transcript scan on each report.
    if (!context?.node?.isConnected || context.turnKey || inactiveSurface(context.node) ||
        (!context.node.matches(activeMarker) && !(context.node.matches(selected) && context.threadId === params.threadId)))
      reportContext(false, msg);
    if (context.turnKey && context.turnKey !== key && msg.method !== 'turn/started') return;
    if (context.isHome || context.threadId !== params.threadId || (context.hostId && context.hostId !== msg.hostId)) return;
    publish(stream.notify(msg.method, params, performance.now()));
  });

  function makeSvgRing(size, r, strokeW, pct, cls) {
    const svg = doc.createElementNS(NS, 'svg');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
    svg.setAttribute('aria-hidden', 'true');
    if (cls) svg.setAttribute('class', cls);
    const half = size / 2;
    const circ = 2 * Math.PI * r;
    const track = doc.createElementNS(NS, 'circle');
    track.setAttribute('cx', String(half));
    track.setAttribute('cy', String(half));
    track.setAttribute('r', String(r));
    track.setAttribute('fill', 'none');
    track.setAttribute('stroke-width', String(strokeW));
    track.setAttribute('class', 'cp-tk-ring-track');
    const bar = doc.createElementNS(NS, 'circle');
    bar.setAttribute('cx', String(half));
    bar.setAttribute('cy', String(half));
    bar.setAttribute('r', String(r));
    bar.setAttribute('fill', 'none');
    bar.setAttribute('stroke-width', String(strokeW));
    bar.setAttribute('stroke-linecap', 'round');
    bar.setAttribute('stroke-dasharray', circ.toFixed(2));
    const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
    bar.setAttribute('stroke-dashoffset', (circ * (1 - clamped / 100)).toFixed(2));
    bar.setAttribute('transform', `rotate(-90 ${half} ${half})`);
    bar.setAttribute('class', 'cp-tk-ring-fill');
    svg.append(track, bar);
    return svg;
  }

  function syncLayoutObservers(trailing) {
    if (!resizeObs) resizeObs = new ResizeObserver(() => { updateCompactClass(); if (open) schedulePosition(); });
    const modelBtn = box?.querySelector('[data-selected-reasoning-effort],[data-composer-navigation-target="reasoning"]');
    // Observe trailing children as well because trailing itself can use display:contents.
    const nextTargets = new Set([box, footer, trailing, trailing?.firstElementChild, modelBtn].filter(Boolean));
    for (const target of obsTargets) {
      if (!nextTargets.has(target)) resizeObs.unobserve(target);
    }
    for (const target of nextTargets) {
      if (!obsTargets.has(target)) resizeObs.observe(target);
    }
    obsTargets = nextTargets;
  }

  function ensurePill() {
    if (!box?.isConnected || !config.enabled || !config.tokenStats) {
      removePill();
      return null;
    }
    const trailing = box.querySelector('[data-composer-trailing-controls]');
    const nextFooter = trailing?.parentElement;
    if (!nextFooter) return null;
    if (pill && pill.parentElement === nextFooter && pill.nextElementSibling === trailing) {
      syncLayoutObservers(trailing);
      return pill;
    }
    removePill();
    footer = nextFooter;
    pill = doc.createElement('button');
    pill.type = 'button';
    pill.id = 'codex-prism-token-pill';
    pill.className = 'cp-token-pill no-drag';
    pill.setAttribute('aria-haspopup', 'dialog');
    pill.setAttribute('aria-expanded', String(open));
    pill.setAttribute('aria-label', text('Token 统计与上下文窗口', 'Token statistics and context window'));
    pill.addEventListener('click', ev => {
      ev.preventDefault();
      ev.stopPropagation();
      togglePopover(!open);
    });
    footer.insertBefore(pill, trailing);
    syncLayoutObservers(trailing);
    updateCompactClass();
    return pill;
  }

  function updateCompactClass() {
    if (!pill || !box?.isConnected) return;
    // Client rectangles include ancestor CSS zoom while layout thresholds use unzoomed CSS pixels.
    const zoom = box.currentCSSZoom || 1;
    const w = box.getBoundingClientRect().width / zoom;
    let avail = Infinity;
    const trailing = footer?.isConnected ? box.querySelector('[data-composer-trailing-controls]') : null;
    if (trailing) {
      const tr = trailing.getBoundingClientRect();
      let trLeft = tr.left, trTop = tr.top, trBottom = tr.bottom;
      let hasTrailRect = tr.width > 0 && tr.height > 0;
      if (!hasTrailRect) {
        // Newer Codex builds apply display:contents on [data-composer-trailing-controls].
        trLeft = Infinity; trTop = Infinity; trBottom = -Infinity;
        for (const node of trailing.querySelectorAll('button,[role="button"],[aria-haspopup],[data-cp-context]')) {
          const r = node.getBoundingClientRect();
          if (!r.width || !r.height) continue;
          hasTrailRect = true;
          if (r.left < trLeft) trLeft = r.left;
          if (r.top < trTop) trTop = r.top;
          if (r.bottom > trBottom) trBottom = r.bottom;
        }
      }
      if (hasTrailRect) {
        let leftRight = footer.getBoundingClientRect().left;
        const leftCtrls = footer.querySelectorAll('button,[role="button"],[aria-haspopup],[data-composer-leading-controls] button');
        for (const ctrl of leftCtrls) {
          if (ctrl === pill || pill.contains(ctrl) || trailing.contains(ctrl)) continue;
          const cr = ctrl.getBoundingClientRect();
          if (!cr.width || !cr.height || cr.bottom <= trTop || cr.top >= trBottom) continue;
          if (cr.left + cr.width / 2 < trLeft && cr.right > leftRight) leftRight = cr.right;
        }
        const modelBtn = box.querySelector('[data-selected-reasoning-effort],[data-composer-navigation-target="reasoning"]');
        const squeeze = modelBtn && modelBtn.scrollWidth > modelBtn.clientWidth + 2
          ? modelBtn.scrollWidth - modelBtn.clientWidth : 0;
        avail = (trLeft - leftRight) / zoom - 10 - squeeze;
      }
    }
    const compact = (w < 560 || avail < 128) ? 'tight' : (w < 670 || avail < 205) ? 'mid' : null;
    setAttr(pill, 'data-compact', compact);
  }

  function removePill() {
    resizeObs?.disconnect();
    obsTargets.clear();
    pill?.remove();
    pill = null;
    footer = null;
  }

  function renderPill() {
    const node = ensurePill();
    if (!node) return;
    const s = data;
    const has = Boolean(s?.hasSession && (s.contextTokens > 0 || s.totalUsage?.totalTokens > 0));
    const pct = has ? s.usedPercent : 0;
    const band = statusBand(pct);
    setAttr(node, 'data-band', band);
    setAttr(node, 'data-open', open ? '1' : null);
    setAttr(node, 'aria-expanded', String(open));

    const parts = [];
    if (has && s.speedTokPerSec != null) {
      const sp = el('span', 'cp-tp-pill-item cp-tp-pill-speed',
        el('strong', '', Number(s.speedTokPerSec).toFixed(1)),
        el('span', 'cp-tp-pill-unit', 'tok/s'));
      parts.push(sp);
    }
    if (has && s.cacheLastPct != null) {
      const ca = el('span', 'cp-tp-pill-item cp-tp-pill-cache',
        el('span', 'cp-tp-pill-label', text('缓存', 'Cache')),
        el('strong', '', fmtPct(s.cacheLastPct, 1)));
      parts.push(ca);
    }
    const ctxSpan = el('span', 'cp-tp-pill-item cp-tp-pill-ctx',
      makeSvgRing(14, RING_R, 1.8, pct, 'cp-tp-mini-ring'),
      el('strong', '', has ? Math.round(pct) + '%' : '0%'));
    parts.push(ctxSpan);

    const frag = doc.createDocumentFragment();
    parts.forEach((part, idx) => {
      if (idx > 0) frag.append(el('span', 'cp-tp-dot', '·'));
      frag.append(part);
    });
    node.replaceChildren(frag);
    updateCompactClass();
  }

  function schedulePosition() {
    if (!open || !popover || posFrame || disposed) return;
    posFrame = requestAnimationFrame(positionPopover);
  }

  function positionPopover() {
    posFrame = 0;
    if (!open || !popover || !pill?.isConnected) return;
    const anchor = pill.getBoundingClientRect();
    // Fixed popover sits on body, whose CSS zoom can differ from the composer.
    const zoom = popover.currentCSSZoom || 1;
    const gap = 12 * zoom;
    const maxWidth = Math.max(0, innerWidth / zoom - 24) + 'px';
    if (popover.style.maxWidth !== maxWidth) popover.style.maxWidth = maxWidth;
    const pr = popover.getBoundingClientRect?.();
    const pw = pr?.width || (popover.offsetWidth || 452) * zoom;
    const ph = pr?.height || (popover.offsetHeight || 356) * zoom;
    let left = anchor.right - pw;
    left = Math.max(gap, Math.min(innerWidth - pw - gap, left));
    let top = anchor.top - ph - gap;
    if (top < gap) top = Math.max(gap, Math.min(innerHeight - ph - gap, anchor.bottom + 10 * zoom));
    popover.style.left = Math.round(left / zoom) + 'px';
    popover.style.top = Math.round(top / zoom) + 'px';
  }

  function buildCopySummary(s) {
    const model = s.model || 'Codex';
    const ctx = s.contextWindow > 0
      ? `${fmtPct(s.usedPercent, 1)} (${fmtTokens(s.contextTokens)}/${fmtTokens(s.contextWindow)})`
      : fmtTokens(s.contextTokens);
    const speed = s.speedTokPerSec != null ? `${Number(s.speedTokPerSec).toFixed(1)} tok/s` : '--';
    const cache = s.cacheLastPct != null ? `${fmtPct(s.cacheLastPct, 1)} (avg ${fmtPct(s.cacheAvgPct, 0)})` : '--';
    const total = s.totalUsage ? fmtTokens(s.totalUsage.totalTokens) : '--';
    const steps = s.totalSteps > 0
      ? ` | ${s.turns || 1}T ${s.turnSteps || 0}/${s.totalSteps} steps`
      : (s.turns > 0 ? ` | ${s.turns}T ${s.calls || 0} calls` : '');
    return `${model} | CTX ${ctx} | ${speed} | Cache ${cache} | Total ${total}${steps}`;
  }

  function renderPopover() {
    if (!open || disposed) return;
    if (!popover) {
      popover = doc.createElement('section');
      popover.id = 'codex-prism-token-popover';
      popover.className = 'cp-token-popover';
      popover.setAttribute('role', 'dialog');
      popover.setAttribute('aria-label', text('上下文与 Token 统计', 'Context and Token Statistics'));
      doc.body.append(popover);
    }

    const s = data || {
      hasSession: false, model: '', effort: '', contextTokens: 0, contextWindow: 0,
      usedPercent: 0, remainingPercent: 100, breakdown: { system: 0, messages: 0, tools: 0 },
      speedTokPerSec: null, ttftSec: null, cacheLastPct: null, cacheAvgPct: null,
      calls: 0, turns: 0, turnCalls: 0, turnSteps: 0, totalSteps: 0, lastUsage: null, totalUsage: null,
    };
    const pct = Math.max(0, Math.min(100, Number(s.usedPercent) || 0));
    const pctInt = Math.round(pct);
    const rem = Math.max(0, 100 - pctInt);
    const band = statusBand(pct);
    const styleMode = config.tokenStyle === 'ring' ? 'ring' : 'tube';
    const warnAt = config.tokenWarnAt || 0;
    const renderKey = JSON.stringify([s._key || 'empty', styleMode, warnAt, copied, config.language, de.lang, mode(), moving()]);
    if (renderKey === lastRenderKey && popover.childElementCount > 0) {
      schedulePosition();
      return;
    }
    lastRenderKey = renderKey;
    setAttr(popover, 'data-band', band);
    setAttr(popover, 'data-still', moving() ? null : '1');
    setAttr(popover, 'data-style', styleMode);

    // ---- Left Column: 3D Test Tube or Ring Gauge ----
    const leftCol = el('div', 'cp-tp-left');
    leftCol.append(el('div', 'cp-tp-ctx-head',
      el('span', 'cp-tp-ctx-tag', 'CTX'),
      el('strong', 'cp-tp-ctx-pct', pctInt + '%')));

    if (styleMode === 'tube') {
      const winSize = s.contextWindow > 0 ? s.contextWindow : 256000;
      const fillPct = pct > 0 ? Math.max(3, pct) : 0;
      const bubbles = el('div', 'cp-tp-bubbles',
        el('i', 'b1'), el('i', 'b2'), el('i', 'b3'), el('i', 'b4'), el('i', 'b5'));
      const liquid = el('div', 'cp-tp-liquid', el('div', 'cp-tp-meniscus'), bubbles);
      liquid.style.height = fillPct.toFixed(1) + '%';
      const tube = el('div', 'cp-tp-tube',
        liquid,
        el('div', 'cp-tp-glass-glare'),
        el('div', 'cp-tp-glass-rim'));
      const ticks = el('div', 'cp-tp-ticks',
        el('span', 'cp-tp-tick', fmtScale(winSize * 0.75)),
        el('span', 'cp-tp-tick', fmtScale(winSize * 0.5)),
        el('span', 'cp-tp-tick', fmtScale(winSize * 0.25)));
      leftCol.append(el('div', 'cp-tp-vessel-wrap', tube, ticks));
    } else {
      const ringSvg = makeSvgRing(104, BIG_R, 7.5, pct, 'cp-tp-big-ring');
      const ringCenter = el('div', 'cp-tp-ring-center',
        el('strong', '', pctInt + '%'),
        el('small', '', s.contextWindow > 0 ? fmtTokens(s.contextTokens) : text('待机', 'Idle')));
      leftCol.append(el('div', 'cp-tp-ring-wrap', ringSvg, ringCenter));
    }

    const speedFoot = s.speedTokPerSec != null
      ? Number(s.speedTokPerSec).toFixed(1) + ' tok/s'
      : text('等待响应', 'Waiting');
    leftCol.append(el('div', 'cp-tp-left-foot', speedFoot));

    // ---- Right Column ----
    const rightCol = el('div', 'cp-tp-right');

    // Top bar: Title + Settings gear + 实体试管 toggle
    const gearBtn = el('button', 'cp-tp-icon-btn', icon('system', 14));
    gearBtn.type = 'button';
    gearBtn.title = text('在 Prism Dock 中设置', 'Settings in Prism Dock');
    gearBtn.setAttribute('aria-label', gearBtn.title);
    gearBtn.onclick = () => {
      togglePopover(false);
      dock?.openTab?.('motion');
    };

    const modeLabel = styleMode === 'tube' ? text('实体试管', 'Test tube') : text('简约环形', 'Ring gauge');
    const modeBtn = el('button', 'cp-tp-mode-pill', el('i', 'cp-tp-mode-dot'), modeLabel);
    modeBtn.type = 'button';
    modeBtn.title = text('切换试管 / 环形样式', 'Toggle test tube / ring style');
    modeBtn.onclick = () => {
      patchConfig({ tokenStyle: styleMode === 'tube' ? 'ring' : 'tube' });
    };

    rightCol.append(el('div', 'cp-tp-top-row',
      el('span', 'cp-tp-title', text('上下文窗口', 'Context Window')),
      el('div', 'cp-tp-top-actions', gearBtn, modeBtn)));

    // Hero stat row
    const capText = s.contextWindow > 0
      ? `${fmtTokens(s.contextTokens)} / ${fmtTokens(s.contextWindow)}`
      : (s.contextTokens > 0 ? fmtTokens(s.contextTokens) : '--');
    rightCol.append(el('div', 'cp-tp-hero-row',
      el('div', 'cp-tp-hero-left',
        el('strong', 'cp-tp-hero-pct', pctInt + '%'),
        el('span', 'cp-tp-hero-sub', text(`已用 · ${rem}% 剩余`, `used · ${rem}% free`))),
      el('span', 'cp-tp-hero-cap', capText)));

    // Model row
    const modelName = s.model || (s.hasSession ? 'Codex' : text('未检测到活跃会话', 'No active session'));
    const modelRow = el('div', 'cp-tp-model-row',
      el('i', 'cp-tp-model-dot'),
      el('span', 'cp-tp-model-name', modelName));
    if (s.effort) modelRow.append(el('span', 'cp-tp-effort', s.effort));
    rightCol.append(modelRow);

    // 3-segment bar (系统 / 消息 / 工具) + warning threshold tick
    const denom = s.contextWindow > 0 ? s.contextWindow : Math.max(1, s.contextTokens);
    const segSys = Math.min(100, (s.breakdown.system / denom) * 100);
    const segMsg = Math.min(100 - segSys, (s.breakdown.messages / denom) * 100);
    const segTool = Math.min(100 - segSys - segMsg, (s.breakdown.tools / denom) * 100);
    const track = el('div', 'cp-tp-seg-track');
    const barSys = el('span', 'cp-tp-seg is-sys'); barSys.style.width = segSys.toFixed(2) + '%';
    const barMsg = el('span', 'cp-tp-seg is-msg'); barMsg.style.width = segMsg.toFixed(2) + '%';
    const barTool = el('span', 'cp-tp-seg is-tool'); barTool.style.width = segTool.toFixed(2) + '%';
    track.append(barSys, barMsg, barTool);
    if (warnAt > 0) {
      const marker = el('span', 'cp-tp-warn-mark');
      marker.style.left = warnAt + '%';
      marker.title = text(`预警线 ${warnAt}%`, `Warning at ${warnAt}%`);
      track.append(marker);
    }
    const legend = el('div', 'cp-tp-seg-legend',
      el('span', 'cp-tp-leg-item', el('i', 'is-sys'), text('系统', 'System'), s.breakdown.system > 0 && el('em', '', fmtTokens(s.breakdown.system))),
      el('span', 'cp-tp-leg-item', el('i', 'is-msg'), text('消息', 'Messages'), s.breakdown.messages > 0 && el('em', '', fmtTokens(s.breakdown.messages))),
      el('span', 'cp-tp-leg-item', el('i', 'is-tool'), text('工具', 'Tools'), s.breakdown.tools > 0 && el('em', '', fmtTokens(s.breakdown.tools))));
    rightCol.append(track, legend);

    // 3-column metrics box: 速率 | 首字 | 缓存·单轮
    const metricGrid = el('div', 'cp-tp-metric-grid',
      el('div', 'cp-tp-metric-cell',
        el('span', 'cp-tp-metric-k', text('速率', 'Speed')),
        el('div', 'cp-tp-metric-v',
          el('strong', '', s.speedTokPerSec != null ? Number(s.speedTokPerSec).toFixed(1) : '--'),
          el('small', '', 'tok/s'))),
      el('div', 'cp-tp-metric-cell',
        el('span', 'cp-tp-metric-k', text('首字', 'First block')),
        el('div', 'cp-tp-metric-v',
          el('strong', '', fmtSec(s.ttftSec)),
          el('small', '', 's'))),
      el('div', 'cp-tp-metric-cell',
        el('span', 'cp-tp-metric-k', text('缓存 · 单轮', 'Cache · Last')),
        el('div', 'cp-tp-metric-v',
          el('strong', '', fmtPct(s.cacheLastPct, 1)),
          s.cacheAvgPct != null && el('small', 'cp-tp-avg', text('均值 ', 'avg ') + fmtPct(s.cacheAvgPct, 0)))));
    rightCol.append(metricGrid);

    // Middle section: Session Cumulative Consumption (API / Relay Key optimized, no 5h/weekly quota)
    const tot = s.totalUsage;
    const totIn = tot?.inputTokens || 0;
    const totCached = tot?.cachedInputTokens || 0;
    const totMiss = Math.max(0, totIn - totCached);
    const totOut = tot?.outputTokens || 0;
    const totReason = tot?.reasoningOutputTokens || 0;
    const totAll = tot?.totalTokens || 0;
    const cacheBarPct = totIn > 0 ? Math.min(100, (totCached / totIn) * 100) : 0;
    const outSharePct = totAll > 0 ? Math.min(100, Math.max(totOut > 0 ? 3 : 0, ((totMiss + totOut) / totAll) * 100)) : 0;

    const turns = Number(s.turns) || 0;
    const turnSteps = Number(s.turnSteps) || 0;
    const totalSteps = Number(s.totalSteps) || 0;
    let badgeText = text('待机', 'Idle');
    if (turns > 0 && totalSteps > 0) {
      badgeText = turns > 1 && turnSteps > 0 && turnSteps < totalSteps
        ? text(`第 ${turns} 轮 · ${turnSteps}/${totalSteps} 步`, `T${turns} · ${turnSteps}/${totalSteps} steps`)
        : text(`${turns} 轮 · ${totalSteps} 步`, `${turns}T · ${totalSteps} steps`);
    } else if (totalSteps > 0) {
      badgeText = text(`${totalSteps} 步`, `${totalSteps} steps`);
    } else if (s.calls > 0) {
      badgeText = turns > 0
        ? text(`${turns} 轮 · ${s.calls} 次请求`, `${turns}T · ${s.calls} calls`)
        : text(`${s.calls} 次请求`, `${s.calls} calls`);
    }
    const badge = el('span', 'cp-tp-badge', badgeText);
    if (turns > 0 || totalSteps > 0 || s.calls > 0) {
      badge.title = text(
        `共 ${turns} 轮 · 当前轮次 ${turnSteps} 步 · 累计 ${totalSteps} 步 · ${s.calls || 0} 次请求`,
        `${turns} turns · ${turnSteps} steps this turn · ${totalSteps} total steps · ${s.calls || 0} calls`
      );
    }

    const sessionHead = el('div', 'cp-tp-sec-head',
      el('div', 'cp-tp-sec-title',
        el('strong', '', text('会话消耗', 'Session Usage')),
        badge),
      el('span', 'cp-tp-sec-total', totAll > 0 ? text('总计 ', 'Total ') + fmtTokens(totAll) : '--'));

    const cacheFill = el('span', 'cp-tp-bar-fill is-cache');
    cacheFill.style.width = cacheBarPct.toFixed(1) + '%';
    const rowCache = el('div', 'cp-tp-bar-row',
      el('span', 'cp-tp-bar-name', text('累计缓存', 'Cached')),
      el('div', 'cp-tp-bar-rail', cacheFill),
      el('span', 'cp-tp-bar-val', totIn > 0 ? `${fmtPct(s.cacheAvgPct, 0)} · ${fmtTokens(totCached)}` : '--'));

    const missFill = el('span', 'cp-tp-bar-fill is-out');
    missFill.style.width = outSharePct.toFixed(1) + '%';
    const outText = totAll > 0
      ? (totReason > 0
        ? `${text('未命中', 'Miss')} ${fmtTokens(totMiss)} · ${text('输出', 'Out')} ${fmtTokens(totOut)}`
        : `${text('输入', 'In')} ${fmtTokens(totMiss)} · ${text('输出', 'Out')} ${fmtTokens(totOut)}`)
      : '--';
    const rowOut = el('div', 'cp-tp-bar-row',
      el('span', 'cp-tp-bar-name', text('新增/输出', 'Uncached')),
      el('div', 'cp-tp-bar-rail', missFill),
      el('span', 'cp-tp-bar-val', outText));
    if (totReason > 0) rowOut.title = text(`其中思考输出 ${fmtTokens(totReason)}`, `Includes ${fmtTokens(totReason)} reasoning tokens`);

    rightCol.append(el('div', 'cp-tp-section', sessionHead, rowCache, rowOut));

    // Bottom section: Context Warning Threshold + Copy Summary
    const copyBtn = el('button', 'cp-tp-action-btn', copied ? text('已复制', 'Copied') : text('复制统计', 'Copy stats'));
    copyBtn.type = 'button';
    copyBtn.onclick = async () => {
      try {
        await navigator.clipboard.writeText(buildCopySummary(s));
        copied = true;
        clearTimeout(copyTimer);
        copyTimer = setTimeout(() => { copied = false; renderPopover(); }, 1600);
        renderPopover();
      } catch {}
    };

    const warnChoices = [
      [0, text('关闭', 'Off')],
      [75, '75%'],
      [80, '80%'],
      [85, '85%'],
      [90, '90%'],
    ];
    const segGroup = el('div', 'cp-tp-warn-group');
    for (const [val, lbl] of warnChoices) {
      const b = el('button', 'cp-tp-warn-btn' + (warnAt === val ? ' is-active' : ''), lbl);
      b.type = 'button';
      setAttr(b, 'aria-pressed', warnAt === val);
      b.onclick = () => patchConfig({ tokenWarnAt: val });
      segGroup.append(b);
    }

    rightCol.append(el('div', 'cp-tp-section cp-tp-bottom',
      el('div', 'cp-tp-sec-head',
        el('strong', 'cp-tp-bottom-title', text('预警阈值', 'Warning threshold')),
        copyBtn),
      segGroup));

    popover.replaceChildren(leftCol, rightCol);
    schedulePosition();
  }

  function closePopover() {
    if (!open) return;
    open = false;
    cancelAnimationFrame(posFrame);
    posFrame = 0;
    popover?.remove();
    popover = null;
    lastRenderKey = '';
    renderPill();
  }

  function togglePopover(next) {
    if (next === open) return;
    if (!next) return closePopover();
    open = true;
    reportContext(true);
    renderPill();
    renderPopover();
  }

  listen(doc, 'pointerdown', ev => {
    if (!open) return;
    if (popover?.contains(ev.target) || pill?.contains(ev.target)) return;
    closePopover();
  }, { capture: true });

  listen(win, 'keydown', ev => {
    if (open && ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      closePopover();
    }
  }, { capture: true });

  listen(win, 'resize', () => {
    updateCompactClass();
    if (open) schedulePosition();
  });

  function resetContext() {
    identity.disconnect();
    cancelAnimationFrame(renderFrame);
    clearTimeout(copyTimer);
    renderFrame = copyTimer = 0;
    copied = false;
    data = context = null;
    stream = createTokenStream();
    closePopover();
    removePill();
  }

  function apply(nextBox, nextPane = null) {
    box = nextBox || null;
    activePane = nextPane || null;
    if (!config.enabled || !config.tokenStats || !box) return resetContext();
    reportContext();
    renderPill();
    if (open) renderPopover();
  }

  function receive(snapshot) {
    if (disposed || !snapshot || !config.enabled || !config.tokenStats || !box?.isConnected ||
        !context || context.isHome || (snapshot.contextId != null && snapshot.contextId !== contextId)) return;
    // Older services have no contextId. Still reject the previous window's
    // snapshot, including a recent-file fallback for an as yet unwritten log.
    if (context.threadId && context.threadId !== snapshot.threadId) return;
    if (!snapshot.hasSession || (!context.threadId && data && snapshot.threadId !== data.threadId)) return;
    publish(stream.receive(snapshot));
  }

  function refreshConfig() {
    if (!config.enabled || !config.tokenStats) return resetContext();
    if (box?.isConnected) apply(box, activePane);
  }

  function destroy() {
    box = activePane = null;
    resetContext();
  }

  function getActiveTaskStart() {
    const t = Number(data?.activeTaskStartedAt || 0);
    return Number.isFinite(t) && t > 0 ? t : 0;
  }

  function getTaskProgress() {
    if (!data?.hasSession) return null;
    return {
      turns: Number(data.turns) || 0,
      turnSteps: Number(data.turnSteps) || 0,
      totalSteps: Number(data.totalSteps) || 0,
      calls: Number(data.calls) || 0,
    };
  }

  return { apply, receive, refreshConfig, reportContext, getActiveTaskStart, getTaskProgress, destroy };
}
