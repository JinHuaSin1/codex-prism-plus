/* Codex Prism · GPL-3.0-only
 * Inline composer token telemetry pill & interactive 3D glass test-tube popover.
 * Purely passive display fed by local rollout token metrics from the Prism daemon. */
function mountTokenStats() {
  let box = null, activePane = null, footer = null, pill = null, popover = null;
  let open = false, data = null, lastCtxKey = '', lastRenderKey = '';
  let resizeObs = null, posFrame = 0, copyTimer = 0;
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

  function readActiveContext() {
    const scope = (activePane?.isConnected ? activePane : null) ||
      box?.closest('[data-app-shell-main-surface],main') ||
      doc.querySelector('[data-app-shell-main-pane]') || doc;
    const nodes = scope.querySelectorAll('[data-response-update-thread],[data-response-annotation-conversation]');
    let threadId = '';
    for (let i = nodes.length - 1; i >= 0; i--) {
      const n = nodes[i];
      if (inactiveSurface(n)) continue;
      threadId = n.getAttribute('data-response-update-thread') || n.getAttribute('data-response-annotation-conversation') || '';
      if (threadId) break;
    }
    const isHome = !box || !box.closest('[data-composer-placement="thread"],[data-thread-find-composer],[data-thread-scroll-footer]');
    if (!threadId && !isHome) {
      const selRow = doc.querySelector('[data-sidebar-navigation-root] .sidebar-item:is([data-app-action-sidebar-thread-selected="true"],[aria-current="page"])[data-sidebar-archive-thread-id]');
      const sid = selRow?.getAttribute('data-sidebar-archive-thread-id') || '';
      if (/^[0-9a-f-]{8,64}$/i.test(sid)) threadId = sid;
    }
    const title = (doc.title || '').trim().slice(0, 140);
    return { threadId, title, isHome: Boolean(isHome && !threadId) };
  }

  function reportContext(force = false) {
    if (disposed || !config.enabled || !config.tokenStats) return;
    const ctx = readActiveContext();
    const key = [ctx.threadId, ctx.isHome ? 1 : 0, ctx.title].join('|');
    if (!force && key === lastCtxKey) return;
    lastCtxKey = key;
    sendHost({ type: 'telemetryContext', ...ctx });
  }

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

  function ensurePill() {
    if (!box?.isConnected || !config.enabled || !config.tokenStats) {
      removePill();
      return null;
    }
    const trailing = box.querySelector('[data-composer-trailing-controls]');
    const nextFooter = trailing?.parentElement;
    if (!nextFooter) return null;
    if (pill && pill.parentElement === nextFooter && pill.nextElementSibling === trailing) {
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
    if (!resizeObs) resizeObs = new ResizeObserver(() => { updateCompactClass(); if (open) schedulePosition(); });
    resizeObs.observe(box);
    updateCompactClass();
    return pill;
  }

  function updateCompactClass() {
    if (!pill || !box?.isConnected) return;
    const w = box.getBoundingClientRect().width;
    setAttr(pill, 'data-compact', w < 560 ? 'tight' : w < 670 ? 'mid' : null);
  }

  function removePill() {
    resizeObs?.disconnect();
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
    const pw = popover.offsetWidth || 452;
    const ph = popover.offsetHeight || 356;
    let left = anchor.right - pw;
    left = Math.max(12, Math.min(innerWidth - pw - 12, left));
    let top = anchor.top - ph - 12;
    if (top < 12) top = Math.min(innerHeight - ph - 12, anchor.bottom + 10);
    popover.style.left = Math.round(left) + 'px';
    popover.style.top = Math.round(top) + 'px';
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
    const modelName = s.model || text('未检测到活跃会话', 'No active session');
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
    sendHost({ type: 'telemetryRefresh' });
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

  function apply(nextBox, nextPane = null) {
    box = nextBox || null;
    activePane = nextPane || null;
    if (!config.enabled || !config.tokenStats || !box) {
      closePopover();
      removePill();
      return;
    }
    ensurePill();
    renderPill();
    reportContext(false);
    if (open) renderPopover();
  }

  function receive(snapshot) {
    if (disposed || !snapshot || typeof snapshot !== 'object') return;
    data = snapshot;
    if (config.enabled && config.tokenStats && box?.isConnected) {
      renderPill();
      if (open) renderPopover();
    }
    effects?.telemetryChanged?.();
  }

  function refreshConfig() {
    if (!config.enabled || !config.tokenStats) {
      closePopover();
      removePill();
      return;
    }
    if (box?.isConnected) {
      ensurePill();
      renderPill();
      reportContext(true);
      if (open) renderPopover();
    }
  }

  function destroy() {
    clearTimeout(copyTimer);
    copyTimer = 0;
    closePopover();
    removePill();
    box = null;
    activePane = null;
    data = null;
    lastCtxKey = '';
    lastRenderKey = '';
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
