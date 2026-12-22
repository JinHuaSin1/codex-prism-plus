/* Codex Prism · GPL-3.0-only
 * Home page Claude-Code-style weekly usage heatmap & local token overview card.
 * Strictly mounted only on the Codex Home view; follows Prism theme & accent colors. */
function mountHomeHeatmap() {
  let card = null, hostParent = null, tip = null;
  let activeBox = null, activePane = null, isHomeNow = false;
  let data = null, tab = 'overview', projectFilter = 'all';
  let lastRenderKey = '', requested = false;

  const BOOK_TOKENS = 37240; // ~37.2k tokens per "Alice in Wonderland"
  const WEEKS_TO_SHOW = 28; // 28 columns × 7 rows (~6.5 months)

  function fmtTokens(n) {
    const v = Number(n) || 0;
    if (v >= 1_000_000_000) return (v / 1_000_000_000).toFixed(2) + 'B';
    if (v >= 1_000_000) return (v / 1_000_000).toFixed(v >= 100_000_000 ? 0 : 1) + 'M';
    if (v >= 1000) return (v / 1000).toFixed(v >= 100_000 ? 0 : 1) + 'k';
    return String(Math.round(v));
  }

  function fmtInt(n) {
    return Math.round(Number(n) || 0).toLocaleString();
  }

  function parseDayKey(dayStr) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayStr || '');
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }

  function dayKeyFromDate(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${dd}`;
  }

  function addDays(d, delta) {
    const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + delta);
    return next;
  }

  function weekdayLabel(d) {
    const zh = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    const en = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    return text(zh[d.getDay()], en[d.getDay()]);
  }

  function monthLabel(monthIdx) {
    const en = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return text((monthIdx + 1) + '月', en[monthIdx]);
  }

  function rangeCutoffDay(todayDate, range) {
    if (range === '7d') return dayKeyFromDate(addDays(todayDate, -6));
    if (range === '30d') return dayKeyFromDate(addDays(todayDate, -29));
    return '';
  }

  function computeStats(snapshot, range, projId) {
    const todayDate = parseDayKey(snapshot?.today) || new Date();
    const todayKey = dayKeyFromDate(todayDate);
    const cutoff = rangeCutoffDay(todayDate, range);

    const rows = Array.isArray(snapshot?.rows) ? snapshot.rows : [];
    const projects = Array.isArray(snapshot?.projects) ? snapshot.projects : [];
    const models = Array.isArray(snapshot?.models) ? snapshot.models : [];

    // Resolve matching project indices (handle projectFilter === 'all' or specific id)
    const projIdx = projId === 'all' ? -1 : projects.findIndex(p => p.id === projId);

    const dayMap = new Map(); // day -> { tokens, input, cached, output, sessions, messages }
    const modelTotals = new Map(); // modelName -> { tokens, sessions, input, cached }
    let totalTokens = 0, totalInput = 0, totalCached = 0, totalOutput = 0;
    let totalSessions = 0, totalMessages = 0, subTokens = 0;

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const day = r[0];
      if (cutoff && day < cutoff) continue;
      if (projIdx >= 0 && r[1] !== projIdx) continue;
      const tot = r[3] || 0;
      const inp = r[4] || 0;
      const cac = r[5] || 0;
      const out = r[6] || 0;
      const sess = r[7] || 0;
      const msg = r[8] || 0;
      const sub = r[9] || 0;

      totalTokens += tot;
      totalInput += inp;
      totalCached += cac;
      totalOutput += out;
      totalSessions += sess;
      totalMessages += msg;
      subTokens += sub;

      let dRec = dayMap.get(day);
      if (!dRec) {
        dRec = { tokens: 0, input: 0, cached: 0, output: 0, sessions: 0, messages: 0 };
        dayMap.set(day, dRec);
      }
      dRec.tokens += tot;
      dRec.input += inp;
      dRec.cached += cac;
      dRec.output += out;
      dRec.sessions += sess;
      dRec.messages += msg;

      const mName = models[r[2]] || 'unknown';
      let mRec = modelTotals.get(mName);
      if (!mRec) {
        mRec = { name: mName, tokens: 0, sessions: 0, input: 0, cached: 0 };
        modelTotals.set(mName, mRec);
      }
      mRec.tokens += tot;
      mRec.sessions += sess;
      mRec.input += inp;
      mRec.cached += cac;
    }

    let peakDay = '', peakTokens = 0, activeDays = 0;
    const positiveTotals = [];
    for (const [day, rec] of dayMap.entries()) {
      if (rec.tokens > 0) {
        activeDays += 1;
        positiveTotals.push(rec.tokens);
        if (rec.tokens > peakTokens) {
          peakTokens = rec.tokens;
          peakDay = day;
        }
      }
    }

    // Build quantile thresholds so color ramp stays rich even when one day spikes heavily.
    positiveTotals.sort((a, b) => a - b);
    const q = frac => positiveTotals.length ? positiveTotals[Math.min(positiveTotals.length - 1, Math.floor(positiveTotals.length * frac))] : 0;
    const thresholds = [q(0.25), q(0.55), q(0.82)];

    function levelFor(tokens) {
      if (!tokens || tokens <= 0) return 0;
      if (positiveTotals.length <= 2) {
        const ratio = peakTokens > 0 ? tokens / peakTokens : 0;
        return ratio >= 0.75 ? 4 : ratio >= 0.45 ? 3 : ratio >= 0.2 ? 2 : 1;
      }
      if (tokens <= thresholds[0]) return 1;
      if (tokens <= thresholds[1]) return 2;
      if (tokens <= thresholds[2]) return 3;
      return 4;
    }

    // Build WEEKS_TO_SHOW columns ending on the Sunday of the current week (Monday = row 0 .. Sunday = row 6).
    const dowMon0 = (todayDate.getDay() + 6) % 7; // Mon=0 .. Sun=6
    const endOfWeek = addDays(todayDate, 6 - dowMon0);
    const startGrid = addDays(endOfWeek, -(WEEKS_TO_SHOW * 7 - 1));

    const weeks = [];
    const monthMarks = [];
    let lastMonth = -1;
    for (let w = 0; w < WEEKS_TO_SHOW; w++) {
      const col = [];
      let colMonth = -1;
      for (let r = 0; r < 7; r++) {
        const d = addDays(startGrid, w * 7 + r);
        const key = dayKeyFromDate(d);
        const isFuture = key > todayKey;
        const inRange = !isFuture && (!cutoff || key >= cutoff);
        const rec = inRange ? dayMap.get(key) : null;
        const tokens = rec?.tokens || 0;
        if (r === 0 || (d.getDate() === 1 && colMonth === -1)) {
          colMonth = d.getMonth();
        }
        col.push({
          date: d,
          key,
          isFuture,
          inRange,
          isToday: key === todayKey,
          tokens,
          sessions: rec?.sessions || 0,
          cachePct: rec && rec.input > 0 ? (rec.cached / rec.input) * 100 : null,
          level: inRange ? levelFor(tokens) : 0,
        });
      }
      const firstInCol = col[0].date;
      const m = firstInCol.getMonth();
      if (m !== lastMonth) {
        if (monthMarks.length && w - monthMarks.at(-1).col < 2) {
          monthMarks.pop();
        }
        monthMarks.push({ col: w, label: monthLabel(m) });
        lastMonth = m;
      }
      weeks.push(col);
    }

    const sortedModels = [...modelTotals.values()].sort((a, b) => b.tokens - a.tokens);
    const topModel = sortedModels[0] || null;
    const cachePct = totalInput > 0 ? (totalCached / totalInput) * 100 : null;

    // Build deduplicated project list sorted by tokens descending.
    const namedProjects = projects
      .filter(p => p.name && p.tokens > 0)
      .sort((a, b) => b.tokens - a.tokens)
      .slice(0, 24);
    const nameCounts = new Map();
    const projectOptions = namedProjects.map(p => {
      const n = (nameCounts.get(p.name) || 0) + 1;
      nameCounts.set(p.name, n);
      return { id: p.id, label: n > 1 ? `${p.name} (${n})` : p.name };
    });

    return {
      todayKey,
      totalTokens,
      totalSessions,
      totalMessages,
      activeDays,
      avgPerActiveDay: activeDays > 0 ? totalTokens / activeDays : 0,
      cachePct,
      subPct: totalTokens > 0 ? Math.round((subTokens / totalTokens) * 100) : 0,
      peakDay,
      peakTokens,
      topModel,
      models: sortedModels,
      weeks,
      monthMarks,
      projectOptions,
    };
  }

  function hideTip() {
    tip?.remove();
    tip = null;
  }

  function showTip(cellEl, cell) {
    if (!cellEl || !cell || cell.isFuture || disposed) return hideTip();
    if (!tip) {
      tip = doc.createElement('div');
      tip.id = 'codex-prism-hm-tip';
      tip.className = 'cp-hm-tooltip';
      tip.setAttribute('role', 'tooltip');
      doc.body.append(tip);
    }
    const header = `${cell.key} · ${weekdayLabel(cell.date)}`;
    const primary = cell.tokens > 0
      ? `${fmtTokens(cell.tokens)} tokens`
      : text('无用量', 'No usage');
    const details = [];
    if (cell.sessions > 0) details.push(text(`${cell.sessions} 个会话`, `${cell.sessions} sessions`));
    if (cell.cachePct != null) details.push(text(`缓存 ${cell.cachePct.toFixed(1)}%`, `Cache ${cell.cachePct.toFixed(1)}%`));
    tip.replaceChildren(
      el('div', 'cp-hm-tip-date', header),
      el('div', 'cp-hm-tip-val', primary),
      details.length ? el('div', 'cp-hm-tip-meta', details.join(' · ')) : null
    );

    const r = cellEl.getBoundingClientRect();
    // Tooltip lives on body, so convert viewport rects through its own CSS zoom.
    const zoom = tip.currentCSSZoom || 1;
    const pad = 10 * zoom;
    const gap = 8 * zoom;
    const maxWidth = Math.max(0, innerWidth / zoom - 20) + 'px';
    if (tip.style.maxWidth !== maxWidth) tip.style.maxWidth = maxWidth;
    const tr = tip.getBoundingClientRect?.();
    const tw = tr?.width || (tip.offsetWidth || 160) * zoom;
    const th = tr?.height || (tip.offsetHeight || 48) * zoom;
    let left = r.left + r.width / 2 - tw / 2;
    left = Math.max(pad, Math.min(innerWidth - tw - pad, left));
    let top = r.top - th - gap;
    if (top < pad) top = Math.max(pad, Math.min(innerHeight - th - pad, r.bottom + gap));
    tip.style.left = Math.round(left / zoom) + 'px';
    tip.style.top = Math.round(top / zoom) + 'px';
  }

  function findHomeMountPoint(box, pane) {
    if (!box?.isConnected || !pane?.isConnected) return null;
    let anchor = box.closest('[data-composer-placement="home"]') || box.parentElement;
    if (!anchor || !pane.contains(anchor)) return { parent: pane, after: null };
    let parent = anchor.parentElement;
    while (parent && parent !== pane && getComputedStyle(parent).display === 'contents') {
      anchor = parent;
      parent = parent.parentElement;
    }
    if (!parent || !pane.contains(parent)) return { parent: pane, after: null };
    const cs = getComputedStyle(parent);
    // Only insert as sibling if parent flows vertically; otherwise step up one level.
    if (cs.display.includes('flex') && cs.flexDirection.startsWith('row') && parent.parentElement && pane.contains(parent.parentElement)) {
      anchor = parent;
      parent = parent.parentElement;
    }
    return { parent, after: anchor };
  }

  function unmount() {
    hideTip();
    if (hostParent) {
      hostParent.removeAttribute('data-cp-hm-host');
      hostParent = null;
    }
    card?.remove();
    card = null;
    lastRenderKey = '';
  }

  function ensureCard() {
    if (!config.enabled || !config.homeHeatmap || !isHomeNow || !activeBox?.isConnected || !activePane?.isConnected) {
      unmount();
      return null;
    }
    const target = findHomeMountPoint(activeBox, activePane);
    if (!target?.parent) {
      unmount();
      return null;
    }
    if (card && card.isConnected && card.parentElement === target.parent &&
        (!target.after || card.nextElementSibling === target.after)) {
      return card;
    }
    unmount();
    card = doc.createElement('section');
    card.id = 'codex-prism-home-heatmap';
    card.className = 'cp-home-heatmap';
    card.setAttribute('aria-label', text('本地用量热力图', 'Local usage heatmap'));
    hostParent = target.parent;
    setAttr(hostParent, 'data-cp-hm-host', '1');
    if (target.after && target.after.parentElement === target.parent) {
      target.parent.insertBefore(card, target.after);
    } else {
      target.parent.prepend(card);
    }
    return card;
  }

  function render() {
    const node = ensureCard();
    if (!node || disposed) return;

    const range = config.heatmapRange || 'all';
    const compact = config.heatmapCompact === true;
    const renderKey = JSON.stringify([
      data?._key || 'loading',
      tab,
      range,
      projectFilter,
      compact,
      config.language,
      de.lang,
      mode(),
      palette(),
      config.accent,
    ]);
    if (renderKey === lastRenderKey && node.childElementCount > 0) return;
    lastRenderKey = renderKey;
    setAttr(node, 'data-compact', compact ? '1' : null);

    // Validate projectFilter against available projects
    if (projectFilter !== 'all' && data && !data.projects?.some(p => p.id === projectFilter)) {
      projectFilter = 'all';
    }

    const stats = computeStats(data, range, projectFilter);

    // ---- Top Tabs Bar: 概览 | 模型 ----
    const tabsRow = el('div', 'cp-hm-tabs');
    for (const [id, lbl] of [['overview', text('概览', 'Overview')], ['models', text('模型', 'Models')]]) {
      const b = el('button', 'cp-hm-tab' + (tab === id ? ' is-active' : ''), lbl);
      b.type = 'button';
      setAttr(b, 'aria-pressed', tab === id);
      b.onclick = () => { tab = id; render(); };
      tabsRow.append(b);
    }

    // ---- Filter Toolbar: Project Select | Range (全部 / 30天 / 7天) | Compact toggle ----
    const projSelect = el('select', 'cp-hm-select');
    projSelect.setAttribute('aria-label', text('按项目筛选', 'Filter by project'));
    const allOpt = el('option', '', text('全部项目', 'All projects'));
    allOpt.value = 'all';
    projSelect.append(allOpt);
    for (const opt of stats.projectOptions) {
      const o = el('option', '', opt.label);
      o.value = opt.id;
      projSelect.append(o);
    }
    projSelect.value = projectFilter;
    projSelect.onchange = () => { projectFilter = projSelect.value; render(); };

    const rangeBar = el('div', 'cp-hm-ranges');
    rangeBar.setAttribute('role', 'group');
    rangeBar.setAttribute('aria-label', text('时间范围', 'Time range'));
    for (const [val, lbl] of [['all', text('全部', 'All')], ['30d', text('30 天', '30d')], ['7d', text('7 天', '7d')]]) {
      const b = el('button', 'cp-hm-range-btn' + (range === val ? ' is-active' : ''), lbl);
      b.type = 'button';
      setAttr(b, 'aria-pressed', range === val);
      b.onclick = () => patchConfig({ heatmapRange: val });
      rangeBar.append(b);
    }

    const compactBtn = el('button', 'cp-hm-icon-btn', compact ? '⤢' : '⤡');
    compactBtn.type = 'button';
    compactBtn.title = compact ? text('展开完整概览', 'Expand full overview') : text('切换紧凑模式', 'Switch to compact view');
    compactBtn.setAttribute('aria-label', compactBtn.title);
    compactBtn.onclick = () => patchConfig({ heatmapCompact: !compact });

    const toolbar = el('div', 'cp-hm-toolbar',
      projSelect,
      el('div', 'cp-hm-toolbar-right', rangeBar, compactBtn));

    const body = el('div', 'cp-hm-body');

    if (!data) {
      body.append(el('div', 'cp-hm-loading', text('正在统计本机用量…', 'Aggregating local usage…')));
    } else if (tab === 'overview') {
      if (compact) {
        const strip = el('div', 'cp-hm-compact-strip',
          el('span', 'cp-hm-cs-item', el('em', '', text('Token 总量', 'Tokens')), el('strong', '', fmtTokens(stats.totalTokens))),
          el('span', 'cp-hm-cs-dot', '·'),
          el('span', 'cp-hm-cs-item', el('em', '', text('活跃天数', 'Active')), el('strong', '', text(`${stats.activeDays} 天`, `${stats.activeDays}d`))),
          el('span', 'cp-hm-cs-dot', '·'),
          el('span', 'cp-hm-cs-item', el('em', '', text('会话数', 'Sessions')), el('strong', '', fmtInt(stats.totalSessions))),
          stats.cachePct != null && el('span', 'cp-hm-cs-dot', '·'),
          stats.cachePct != null && el('span', 'cp-hm-cs-item', el('em', '', text('缓存', 'Cache')), el('strong', '', stats.cachePct.toFixed(1) + '%'))
        );
        body.append(strip);
      } else {
        const makeCard = (k, v, sub) => el('div', 'cp-hm-stat',
          el('span', 'cp-hm-stat-k', k),
          el('strong', 'cp-hm-stat-v', v),
          sub ? el('span', 'cp-hm-stat-sub', sub) : null);

        const mainPct = Math.max(0, 100 - stats.subPct);
        const tokenSub = stats.subPct > 0
          ? text(`主会话 ${mainPct}% · 子代理 ${stats.subPct}%`, `Main ${mainPct}% · Sub ${stats.subPct}%`)
          : (stats.activeDays > 0 ? text(`活跃日均 ${fmtTokens(stats.avgPerActiveDay)}`, `Avg ${fmtTokens(stats.avgPerActiveDay)}/day`) : '');

        const cacheVal = stats.cachePct != null ? stats.cachePct.toFixed(1) + '%' : '--';
        const cacheSub = stats.cachePct != null ? text('仅本地近期日志', 'Local recent logs') : text('暂无缓存明细', 'No cache logs');

        const peakVal = stats.peakTokens > 0 ? fmtTokens(stats.peakTokens) : '--';
        const peakSub = stats.peakDay ? stats.peakDay.slice(5) : '';

        const topModelName = stats.topModel ? stats.topModel.name : '--';
        const topModelSub = stats.topModel && stats.totalTokens > 0
          ? text(`占比 ${Math.round((stats.topModel.tokens / stats.totalTokens) * 100)}%`, `${Math.round((stats.topModel.tokens / stats.totalTokens) * 100)}% share`)
          : '';

        const grid6 = el('div', 'cp-hm-stats-grid',
          makeCard(text('会话数', 'Sessions'), fmtInt(stats.totalSessions), stats.totalMessages > 0 ? text(`已记录 ${fmtInt(stats.totalMessages)} 条消息`, `${fmtInt(stats.totalMessages)} msgs logged`) : ''),
          makeCard(text('活跃天数', 'Active days'), fmtInt(stats.activeDays), range === 'all' ? text('累计活跃日', 'All-time active') : text(range === '7d' ? '近 7 天内' : '近 30 天内', range === '7d' ? 'Last 7 days' : 'Last 30 days')),
          makeCard(text('Token 总量', 'Total tokens'), fmtTokens(stats.totalTokens), tokenSub),
          makeCard(text('缓存命中率', 'Cache hit rate'), cacheVal, cacheSub),
          makeCard(text('单日峰值', 'Peak day'), peakVal, peakSub),
          makeCard(text('最常用模型', 'Top model'), topModelName, topModelSub)
        );
        body.append(grid6);
      }

      // ---- Weekly Heatmap Grid (each column = 1 week, each cell = 1 day) ----
      const monthsRow = el('div', 'cp-hm-months');
      monthsRow.style.setProperty('--cp-hm-cols', String(stats.weeks.length));
      for (const mk of stats.monthMarks) {
        const span = el('span', 'cp-hm-month', mk.label);
        span.style.gridColumnStart = String(mk.col + 1);
        monthsRow.append(span);
      }

      const dayAxis = el('div', 'cp-hm-day-axis',
        el('span', '', text('一', 'M')),
        el('span', '', ''),
        el('span', '', text('三', 'W')),
        el('span', '', ''),
        el('span', '', text('五', 'F')),
        el('span', '', ''),
        el('span', '', text('日', 'S')));

      const gridEl = el('div', 'cp-hm-grid');
      gridEl.style.setProperty('--cp-hm-cols', String(stats.weeks.length));
      for (let w = 0; w < stats.weeks.length; w++) {
        const col = stats.weeks[w];
        const colEl = el('div', 'cp-hm-col');
        for (let r = 0; r < 7; r++) {
          const cell = col[r];
          const tile = el('button', 'cp-hm-cell');
          tile.type = 'button';
          tile.dataset.level = String(cell.level);
          if (cell.isFuture) tile.dataset.future = '1';
          if (!cell.inRange && !cell.isFuture) tile.dataset.out = '1';
          if (cell.isToday) tile.dataset.today = '1';
          tile.setAttribute('aria-label', `${cell.key}: ${cell.tokens > 0 ? fmtTokens(cell.tokens) + ' tokens' : text('无用量', 'No usage')}`);
          if (!cell.isFuture) {
            tile.addEventListener('pointerenter', () => showTip(tile, cell));
            tile.addEventListener('focus', () => showTip(tile, cell));
            tile.addEventListener('pointerleave', hideTip);
            tile.addEventListener('blur', hideTip);
          } else {
            tile.tabIndex = -1;
          }
          colEl.append(tile);
        }
        gridEl.append(colEl);
      }

      const heatmapWrap = el('div', 'cp-hm-matrix-wrap',
        el('div', 'cp-hm-matrix-head', el('span', 'cp-hm-axis-spacer'), monthsRow),
        el('div', 'cp-hm-matrix-body', dayAxis, gridEl));
      body.append(heatmapWrap);

      // ---- Legend & Fun Equivalent Footnote ----
      const legend = el('div', 'cp-hm-legend',
        el('span', '', text('少', 'Less')),
        el('i', 'cp-hm-swatch'),
        el('i', 'cp-hm-swatch'),
        el('i', 'cp-hm-swatch'),
        el('i', 'cp-hm-swatch'),
        el('i', 'cp-hm-swatch'),
        el('span', '', text('多', 'More')));
      [...legend.querySelectorAll('.cp-hm-swatch')].forEach((sw, idx) => { sw.dataset.level = String(idx); });

      const books = Math.max(1, Math.round(stats.totalTokens / BOOK_TOKENS));
      const funText = stats.totalTokens > 0
        ? text(`你的 Token 用量相当于 ${fmtInt(books)} 本《爱丽丝漫游奇境》。`, `Your tokens equal about ${fmtInt(books)} copies of Alice in Wonderland.`)
        : text('当前时间范围内暂无本机 Token 记录。', 'No local token usage recorded in this range.');

      body.append(el('div', 'cp-hm-footer',
        el('div', 'cp-hm-footer-left',
          el('p', 'cp-hm-fun', funText),
          el('span', 'cp-hm-note', text('仅统计本机已保存会话（不含云端）', 'Local saved sessions only (cloud excluded)'))),
        legend));
    } else {
      // ---- Models Breakdown Tab ----
      const list = el('div', 'cp-hm-model-list');
      if (!stats.models.length) {
        list.append(el('div', 'cp-hm-empty', text('当前筛选下暂无模型用量记录', 'No model usage in this filter')));
      } else {
        const maxTok = stats.models[0].tokens || 1;
        for (const m of stats.models.slice(0, 10)) {
          const share = stats.totalTokens > 0 ? (m.tokens / stats.totalTokens) * 100 : 0;
          const barW = Math.max(2, (m.tokens / maxTok) * 100);
          const fill = el('span', 'cp-hm-m-fill');
          fill.style.width = barW.toFixed(1) + '%';
          list.append(el('div', 'cp-hm-model-row',
            el('div', 'cp-hm-model-head',
              el('span', 'cp-hm-model-name', m.name),
              el('span', 'cp-hm-model-meta',
                `${fmtTokens(m.tokens)} · ${share.toFixed(1)}% · ${text(`${m.sessions} 会话`, `${m.sessions} sess`)}`)),
            el('div', 'cp-hm-m-rail', fill)));
        }
      }
      body.append(list);
    }

    node.replaceChildren(el('div', 'cp-hm-head', tabsRow, toolbar), body);
  }

  function apply(composer, pane, home) {
    const wasHome = isHomeNow;
    activeBox = composer || null;
    activePane = pane || null;
    isHomeNow = Boolean(home && composer);
    if (!config.enabled || !config.homeHeatmap || !isHomeNow) {
      unmount();
      return;
    }
    ensureCard();
    if (!requested || !wasHome) {
      requested = true;
      sendHost({ type: 'heatmapRequest' });
    }
    render();
  }

  function receive(snapshot) {
    if (disposed || !snapshot || typeof snapshot !== 'object') return;
    data = snapshot;
    if (config.enabled && config.homeHeatmap && isHomeNow) {
      render();
    }
  }

  function refreshConfig() {
    if (!config.enabled || !config.homeHeatmap || !isHomeNow) {
      unmount();
      return;
    }
    if (!requested) {
      requested = true;
      sendHost({ type: 'heatmapRequest' });
    }
    render();
  }

  function destroy() {
    unmount();
    activeBox = activePane = null;
    isHomeNow = false;
    data = null;
    requested = false;
  }

  return { apply, receive, refreshConfig, destroy };
}
