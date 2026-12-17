/**
 * Codex Prism — Local Rollout Token Telemetry Reader
 * Reads numeric token_count / token_usage_record / structural size metrics from local Codex session logs.
 * Never reads or retains conversation text, credentials, or external network data.
 * Licensed under GPL-3.0-only
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const THREAD_ID_RE = /^[0-9a-f-]{8,64}$/i;
const MAX_INDEX_TAIL_BYTES = 64 * 1024;
const MAX_SCAN_FILES = 160;
const RECENT_FALLBACK_MS = 5 * 60 * 1000;
const QUOTA_SCAN_INTERVAL_MS = 30 * 1000;

function parseTs(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value > 1e12 ? value : value * 1000;
  }
  if (typeof value === 'string' && value) {
    const t = Date.parse(value);
    if (Number.isFinite(t)) return t;
  }
  return 0;
}

function num(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function estimateStringTokens(str) {
  if (typeof str !== 'string' || !str.length) return 0;
  let cjk = 0;
  const len = str.length;
  // Sample large blobs to keep incremental parsing sub-millisecond.
  const step = len > 4096 ? Math.ceil(len / 2048) : 1;
  for (let i = 0; i < len; i += step) {
    const code = str.charCodeAt(i);
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3400 && code <= 0x4dbf) ||
      (code >= 0x3000 && code <= 0x303f) ||
      (code >= 0xff00 && code <= 0xffef)
    ) {
      cjk += step;
    }
  }
  const other = Math.max(0, len - cjk);
  return Math.round(cjk * 0.72 + other * 0.27);
}

function estimatePayloadTokens(value, depth = 0) {
  if (value == null || depth > 5) return 0;
  if (typeof value === 'string') return estimateStringTokens(value);
  if (Array.isArray(value)) {
    let sum = 0;
    for (let i = 0; i < value.length; i++) sum += estimatePayloadTokens(value[i], depth + 1);
    return sum;
  }
  if (typeof value === 'object') {
    let sum = 0;
    for (const key of Object.keys(value)) {
      if (key === 'encrypted_content' || key === 'signature' || key === 'image_url') continue;
      sum += estimatePayloadTokens(value[key], depth + 1);
    }
    return sum;
  }
  return 0;
}

function normalizeUsage(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const input = num(raw.input_tokens ?? raw.inputTokens);
  const cached = Math.min(input, num(raw.cached_input_tokens ?? raw.cachedInputTokens));
  const cacheWrite = num(raw.cache_write_input_tokens ?? raw.cacheWriteInputTokens);
  const output = num(raw.output_tokens ?? raw.outputTokens);
  const reasoning = Math.min(output, num(raw.reasoning_output_tokens ?? raw.reasoningOutputTokens));
  const total = num(raw.total_tokens ?? raw.totalTokens, input + output);
  if (input === 0 && output === 0 && total === 0) return null;
  return {
    inputTokens: input,
    cachedInputTokens: cached,
    cacheWriteInputTokens: cacheWrite,
    outputTokens: output,
    reasoningOutputTokens: reasoning,
    totalTokens: total || input + output,
  };
}

function normalizeRateWindow(raw, observedAt) {
  if (!raw || typeof raw !== 'object') return null;
  const usedRaw = raw.used_percent ?? raw.usedPercent ?? raw.percent_used;
  const remRaw = raw.remaining_percent ?? raw.remainingPercent;
  let usedPercent = Number.isFinite(Number(usedRaw)) ? Number(usedRaw) : null;
  if (usedPercent == null && Number.isFinite(Number(remRaw))) {
    usedPercent = 100 - Number(remRaw);
  }
  if (usedPercent == null) return null;
  usedPercent = Math.max(0, Math.min(100, usedPercent));
  const windowMinutes = num(raw.window_minutes ?? raw.windowMinutes ?? raw.limit_window_seconds / 60, 0);
  let resetsAt = parseTs(raw.resets_at ?? raw.resetsAt);
  if (!resetsAt) {
    const resetsInSec = num(raw.resets_in_seconds ?? raw.resetsInSeconds, 0);
    if (resetsInSec > 0 && observedAt > 0) resetsAt = observedAt + resetsInSec * 1000;
  }
  return {
    usedPercent: Math.round(usedPercent * 10) / 10,
    remainingPercent: Math.round((100 - usedPercent) * 10) / 10,
    windowMinutes: Math.round(windowMinutes),
    resetsAt: resetsAt || 0,
    observedAt: observedAt || 0,
  };
}

function normalizeRateLimits(raw, observedAt) {
  if (!raw || typeof raw !== 'object') return null;
  const primary = normalizeRateWindow(raw.primary, observedAt);
  const secondary = normalizeRateWindow(raw.secondary, observedAt);
  if (!primary && !secondary) return null;
  return {
    limitId: typeof raw.limit_id === 'string' ? raw.limit_id : (typeof raw.limitId === 'string' ? raw.limitId : 'codex'),
    planType: typeof raw.plan_type === 'string' ? raw.plan_type : (typeof raw.planType === 'string' ? raw.planType : ''),
    primary,
    secondary,
    observedAt: observedAt || Date.now(),
  };
}

function createFileState() {
  return {
    threadId: '',
    model: '',
    effort: '',
    contextWindow: 0,
    lastUsage: null,
    totalUsage: null,
    prevInputTokens: 0,
    calls: 0,
    turns: 0,
    turnCalls: 0,
    turnTools: 0,
    totalTools: 0,
    // Structural token estimates for system / messages / tools segmentation
    estSystem: 0,
    estMessages: 0,
    estTools: 0,
    // Timing state for TTFT and generation throughput
    reqStartMs: 0,
    firstOutputMs: 0,
    sawUsageRecordInCycle: false,
    activeTaskStartedAt: 0,
    speedTokPerSec: null,
    ttftSec: null,
    lastDurationSec: null,
    rateLimits: null,
    updatedAt: 0,
  };
}

function applyParsedLine(state, obj) {
  if (!obj || typeof obj !== 'object') return;
  const ts = parseTs(obj.timestamp);
  if (ts > state.updatedAt) state.updatedAt = ts;
  const type = obj.type;
  const payload = obj.payload;

  if (type === 'session_meta' && payload) {
    if (typeof payload.id === 'string' && THREAD_ID_RE.test(payload.id)) state.threadId = payload.id;
    if (typeof payload.model === 'string' && payload.model) state.model = payload.model;
    const winSize = num(payload.context_window ?? payload.contextWindow, 0);
    if (winSize > 0 && !state.contextWindow) state.contextWindow = winSize;
    return;
  }

  if (type === 'turn_context' && payload) {
    if (typeof payload.model === 'string' && payload.model) state.model = payload.model;
    if (typeof payload.effort === 'string' && payload.effort) state.effort = payload.effort;
    return;
  }

  if (type === 'response_item' && payload) {
    const pType = payload.type;
    const role = payload.role;
    if (pType === 'additional_tools') {
      state.estSystem += estimatePayloadTokens(payload);
    } else if (pType === 'message') {
      const est = estimatePayloadTokens(payload.content ?? payload.text);
      if (role === 'system' || role === 'developer') {
        state.estSystem += est;
      } else {
        state.estMessages += est;
        if (role === 'user' && ts > 0) {
          if (state.sawUsageRecordInCycle || !state.reqStartMs || !state.firstOutputMs) {
            state.reqStartMs = ts;
            state.firstOutputMs = 0;
            state.sawUsageRecordInCycle = false;
          }
        } else if (role === 'assistant' && ts > 0 && state.reqStartMs && !state.firstOutputMs && ts >= state.reqStartMs) {
          state.firstOutputMs = ts;
        }
      }
    } else if (pType === 'reasoning') {
      state.estMessages += Math.max(24, estimatePayloadTokens(payload.summary));
      if (ts > 0 && state.reqStartMs && !state.firstOutputMs && ts >= state.reqStartMs) {
        state.firstOutputMs = ts;
      }
    } else if (pType === 'custom_tool_call' || pType === 'function_call') {
      state.estTools += Math.max(16, estimatePayloadTokens(payload.input ?? payload.arguments ?? payload.name));
      state.turnTools += 1;
      state.totalTools += 1;
      if (ts > 0 && state.reqStartMs && !state.firstOutputMs && ts >= state.reqStartMs) {
        state.firstOutputMs = ts;
      }
    } else if (pType === 'custom_tool_call_output' || pType === 'function_call_output') {
      state.estTools += Math.max(16, estimatePayloadTokens(payload.output));
      if (ts > 0) {
        state.reqStartMs = ts;
        state.firstOutputMs = 0;
        state.sawUsageRecordInCycle = false;
      }
    }
    return;
  }

  if (type === 'token_usage_record' && payload) {
    if (typeof payload.model === 'string' && payload.model) state.model = payload.model;
    if (typeof payload.thread_id === 'string' && THREAD_ID_RE.test(payload.thread_id)) state.threadId = payload.thread_id;
    const usage = normalizeUsage(payload.usage);
    const threadTotal = normalizeUsage(payload.thread_token_usage ?? payload.turn_token_usage);
    if (usage) {
      if (state.prevInputTokens > 16000 && usage.inputTokens < state.prevInputTokens * 0.65) {
        // Context compaction detected — reset accumulated message/tool estimates.
        state.estMessages = Math.round(state.estMessages * 0.2);
        state.estTools = 0;
      }
      state.prevInputTokens = usage.inputTokens;
      state.lastUsage = usage;
      state.calls += 1;
      state.turnCalls += 1;
      recordTiming(state, usage, ts);
      state.sawUsageRecordInCycle = true;
    }
    if (threadTotal) {
      state.totalUsage = threadTotal;
    }
    return;
  }

  if (type === 'event_msg' && payload) {
    const pType = payload.type;
    if (pType === 'task_started') {
      state.turns += 1;
      state.turnCalls = 0;
      state.turnTools = 0;
      state.speedTokPerSec = null;
      state.ttftSec = null;
      if (ts > 0) {
        state.reqStartMs = ts;
        state.firstOutputMs = 0;
        state.sawUsageRecordInCycle = false;
        state.activeTaskStartedAt = ts;
      }
      return;
    }
    if (pType === 'task_complete' || pType === 'turn_aborted') {
      state.sawUsageRecordInCycle = true;
      state.activeTaskStartedAt = 0;
      return;
    }
    if (pType === 'token_count') {
      const info = payload.info;
      if (info && typeof info === 'object') {
        const winSize = num(info.model_context_window ?? info.modelContextWindow, 0);
        if (winSize > 0) state.contextWindow = winSize;
        const last = normalizeUsage(info.last_token_usage ?? info.lastTokenUsage);
        const total = normalizeUsage(info.total_token_usage ?? info.totalTokenUsage);
        if (last) {
          const isNewCall =
            !state.sawUsageRecordInCycle &&
            (!state.lastUsage ||
              last.inputTokens !== state.lastUsage.inputTokens ||
              last.outputTokens !== state.lastUsage.outputTokens);
          if (state.prevInputTokens > 16000 && last.inputTokens < state.prevInputTokens * 0.65) {
            state.estMessages = Math.round(state.estMessages * 0.2);
            state.estTools = 0;
          }
          state.prevInputTokens = last.inputTokens;
          state.lastUsage = last;
          if (isNewCall) {
            state.calls += 1;
            state.turnCalls += 1;
            recordTiming(state, last, ts);
          }
        }
        if (total && (!state.totalUsage || total.totalTokens >= state.totalUsage.totalTokens)) {
          state.totalUsage = total;
        }
      }
      const rl = normalizeRateLimits(payload.rate_limits ?? payload.rateLimits, ts);
      if (rl) state.rateLimits = rl;
    }
  }
}

function recordTiming(state, usage, ts) {
  if (!ts || !state.reqStartMs || ts <= state.reqStartMs) return;
  const totalSec = (ts - state.reqStartMs) / 1000;
  if (totalSec < 0.05 || totalSec > 600) return;

  const ttft = state.firstOutputMs >= state.reqStartMs ? (state.firstOutputMs - state.reqStartMs) / 1000 : totalSec;
  if (ttft >= 0.02 && ttft <= 300) {
    state.ttftSec = Math.round(ttft * 100) / 100;
  }
  state.lastDurationSec = Math.round(totalSec * 100) / 100;

  const out = usage.outputTokens;
  const visibleOut = Math.max(0, out - usage.reasoningOutputTokens);
  const genSec = state.firstOutputMs > state.reqStartMs && ts > state.firstOutputMs ? (ts - state.firstOutputMs) / 1000 : 0;

  let rawSpeed = 0;
  if (genSec >= 0.45 && visibleOut >= 40) {
    rawSpeed = visibleOut / genSec;
  } else if (totalSec >= 0.15 && out > 0) {
    rawSpeed = out / totalSec;
  }
  if (rawSpeed > 0) {
    const clamped = Math.max(0.1, Math.min(999.9, rawSpeed));
    if (out >= 25 || state.speedTokPerSec == null) {
      state.speedTokPerSec = Math.round(clamped * 10) / 10;
    }
  }
  state.reqStartMs = ts;
  state.firstOutputMs = 0;
}

function computeBreakdown(state, usedTokens) {
  if (!usedTokens || usedTokens <= 0) {
    return { system: 0, messages: 0, tools: 0 };
  }
  const sysEst = Math.max(0, state.estSystem);
  const msgEst = Math.max(0, state.estMessages);
  const toolEst = Math.max(0, state.estTools);
  const visibleSum = sysEst + msgEst + toolEst;
  if (visibleSum <= 0) {
    return { system: usedTokens, messages: 0, tools: 0 };
  }
  if (usedTokens >= visibleSum) {
    // Remaining tokens represent Codex's hidden system instructions & tool schemas.
    const hiddenSys = usedTokens - visibleSum;
    return {
      system: Math.round(sysEst + hiddenSys),
      messages: Math.round(msgEst),
      tools: Math.round(toolEst),
    };
  }
  const scale = usedTokens / visibleSum;
  const sys = Math.round(sysEst * scale);
  const msg = Math.round(msgEst * scale);
  const tools = Math.max(0, usedTokens - sys - msg);
  return { system: sys, messages: msg, tools };
}

export function buildSnapshot(state, globalRateLimits = null, now = Date.now()) {
  const last = state?.lastUsage || null;
  const total = state?.totalUsage || last || null;
  const contextWindow = state?.contextWindow || 0;
  const contextTokens = last ? (last.totalTokens || last.inputTokens + last.outputTokens) : 0;
  const usedPercent = contextWindow > 0 && contextTokens > 0
    ? Math.min(100, Math.round((contextTokens / contextWindow) * 1000) / 10)
    : 0;
  // Keep the prior context size while waiting for the first usage of a new turn.
  const pendingUsage = state?.turns > 0 && state.turnCalls === 0;
  const cacheLastPct = !pendingUsage && last && last.inputTokens > 0
    ? Math.round((last.cachedInputTokens / last.inputTokens) * 1000) / 10
    : null;
  const cacheAvgPct = total && total.inputTokens > 0
    ? Math.round((total.cachedInputTokens / total.inputTokens) * 1000) / 10
    : null;
  const breakdown = computeBreakdown(state || createFileState(), contextTokens);

  const rl = state?.rateLimits || globalRateLimits || null;
  const formatQuotaWin = w => {
    if (!w) return null;
    const expired = w.resetsAt > 0 && w.resetsAt <= now;
    return {
      usedPercent: expired ? 0 : w.usedPercent,
      remainingPercent: expired ? 100 : w.remainingPercent,
      windowMinutes: w.windowMinutes,
      resetsAt: w.resetsAt,
      expired,
    };
  };
  const primary = formatQuotaWin(rl?.primary);
  const secondary = formatQuotaWin(rl?.secondary);
  const quotaAvailable = Boolean(primary || secondary);

  const snapshot = {
    hasSession: Boolean(last || total || state?.threadId),
    threadId: state?.threadId || '',
    model: state?.model || '',
    effort: state?.effort || '',
    contextTokens,
    contextWindow,
    usedPercent,
    remainingPercent: Math.max(0, Math.round((100 - usedPercent) * 10) / 10),
    breakdown,
    speedTokPerSec: state?.speedTokPerSec ?? null,
    ttftSec: state?.ttftSec ?? null,
    cacheLastPct,
    cacheAvgPct,
    calls: state?.calls || 0,
    turns: state?.turns || 0,
    turnCalls: state?.turnCalls || 0,
    turnSteps: state?.turnTools || 0,
    totalSteps: state?.totalTools || 0,
    lastUsage: last,
    totalUsage: total,
    quota: {
      available: quotaAvailable,
      limitId: rl?.limitId || 'codex',
      planType: rl?.planType || '',
      primary,
      secondary,
    },
    activeTaskStartedAt: state?.activeTaskStartedAt || 0,
    updatedAt: state?.updatedAt || 0,
  };
  snapshot._key = [
    snapshot.threadId,
    snapshot.model,
    snapshot.contextTokens,
    snapshot.contextWindow,
    snapshot.speedTokPerSec ?? '',
    snapshot.ttftSec ?? '',
    snapshot.cacheLastPct ?? '',
    snapshot.cacheAvgPct ?? '',
    snapshot.totalUsage?.totalTokens ?? 0,
    snapshot.calls,
    snapshot.turns,
    snapshot.turnSteps,
    snapshot.totalSteps,
    snapshot.activeTaskStartedAt,
    snapshot.quota.primary?.usedPercent ?? '',
    snapshot.quota.secondary?.usedPercent ?? '',
    Math.floor((snapshot.quota.primary?.resetsAt || 0) / 60000),
    Math.floor((snapshot.quota.secondary?.resetsAt || 0) / 60000),
  ].join('|');
  return snapshot;
}

export function createTokenTelemetryReader({ homeDir = os.homedir(), codexDir = '' } = {}) {
  const root = codexDir || path.join(homeDir, '.codex');
  const sessionsDir = path.join(root, 'sessions');
  const archivedDir = path.join(root, 'archived_sessions');
  const indexFile = path.join(root, 'session_index.jsonl');

  const fileCache = new Map(); // filePath -> { size, mtimeMs, offset, remainder, state }
  const threadPathMap = new Map(); // threadId -> filePath
  let lastDirScanAt = 0;
  let recentFiles = []; // [{ path, threadId, mtimeMs }]
  let globalRateLimits = null;
  let lastQuotaScanAt = 0;

  function extractThreadIdsFromName(fileName) {
    // Codex Desktop writes both `...-<threadId>.jsonl` and continuation files
    // named `...-<threadId>_<segmentId>.jsonl`. Index both IDs so the newest
    // active continuation file is always resolved for `<threadId>`.
    const m = fileName.match(
      /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}))?\.jsonl$/i
    );
    if (!m) return [];
    const ids = [m[1].toLowerCase()];
    if (m[2]) ids.push(m[2].toLowerCase());
    return ids;
  }

  function scanRecentSessionFiles(force = false) {
    const now = Date.now();
    if (!force && now - lastDirScanAt < 1500 && recentFiles.length) return recentFiles;
    lastDirScanAt = now;
    const found = [];

    function collect(dir, depth = 0) {
      if (depth > 4 || !fs.existsSync(dir)) return;
      let entries;
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      // Sort descending so newest years/months/days/files are visited first.
      entries.sort((a, b) => (a.name < b.name ? 1 : a.name > b.name ? -1 : 0));
      for (const ent of entries) {
        if (found.length >= MAX_SCAN_FILES) return;
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) {
          collect(full, depth + 1);
        } else if (ent.isFile() && ent.name.endsWith('.jsonl')) {
          try {
            const st = fs.statSync(full);
            const tids = extractThreadIdsFromName(ent.name);
            found.push({ path: full, threadId: tids[0] || '', threadIds: tids, mtimeMs: st.mtimeMs, size: st.size });
          } catch {}
        }
      }
    }

    collect(sessionsDir, 0);
    if (found.length < MAX_SCAN_FILES) collect(archivedDir, 0);
    found.sort((a, b) => (b.mtimeMs - a.mtimeMs) || (b.size - a.size));
    threadPathMap.clear();
    for (const item of found) {
      for (const tid of item.threadIds) {
        if (!threadPathMap.has(tid)) threadPathMap.set(tid, item.path);
      }
    }
    recentFiles = found;
    return recentFiles;
  }

  function lookupThreadIdByTitle(title) {
    if (!title || typeof title !== 'string' || !fs.existsSync(indexFile)) return '';
    const needle = title.trim();
    if (!needle) return '';
    try {
      const st = fs.statSync(indexFile);
      const start = Math.max(0, st.size - MAX_INDEX_TAIL_BYTES);
      const fd = fs.openSync(indexFile, 'r');
      const buf = Buffer.alloc(st.size - start);
      try {
        fs.readSync(fd, buf, 0, buf.length, start);
      } finally {
        fs.closeSync(fd);
      }
      const lines = buf.toString('utf8').split(/\r?\n/);
      for (let i = lines.length - 1; i >= 0; i--) {
        const line = lines[i].trim();
        if (!line) continue;
        try {
          const rec = JSON.parse(line);
          if (rec?.thread_name === needle && typeof rec.id === 'string' && THREAD_ID_RE.test(rec.id)) {
            return rec.id.toLowerCase();
          }
        } catch {}
      }
    } catch {}
    return '';
  }

  function resolveFile({ threadId = '', title = '', isHome = false } = {}, { forceScan = false, requireMatch = false } = {}) {
    if (isHome || (requireMatch && !threadId && !title)) return '';
    scanRecentSessionFiles(forceScan);
    const cleanId = typeof threadId === 'string' && THREAD_ID_RE.test(threadId.trim()) ? threadId.trim().toLowerCase() : '';
    if (cleanId) {
      const cached = threadPathMap.get(cleanId);
      if (cached && fs.existsSync(cached)) return cached;
      if (!forceScan && !requireMatch) {
        scanRecentSessionFiles(true);
        const hit = threadPathMap.get(cleanId);
        if (hit && fs.existsSync(hit)) return hit;
      }
    }

    // A window with an explicit ID must never borrow a different thread's log.
    if (requireMatch && threadId) return '';
    if (title) {
      const matchedId = lookupThreadIdByTitle(title);
      if (matchedId) {
        const cached = threadPathMap.get(matchedId);
        if (cached && fs.existsSync(cached)) return cached;
        if (!forceScan) {
          scanRecentSessionFiles(true);
          const hit = threadPathMap.get(matchedId);
          if (hit && fs.existsSync(hit)) return hit;
        }
      }
    }

    if (!requireMatch) {
      const newest = recentFiles[0];
      if (newest && Date.now() - newest.mtimeMs <= RECENT_FALLBACK_MS) {
        return newest.path;
      }
    }
    return '';
  }

  function parseFileIncremental(filePath) {
    if (!filePath) return null;
    let st;
    try {
      st = fs.statSync(filePath);
    } catch {
      fileCache.delete(filePath);
      return null;
    }
    let entry = fileCache.get(filePath);
    if (entry && entry.size === st.size && entry.mtimeMs === st.mtimeMs) {
      return entry.state;
    }
    if (!entry || st.size < entry.offset) {
      entry = { size: 0, mtimeMs: 0, offset: 0, remainder: '', state: createFileState() };
      fileCache.set(filePath, entry);
      // Bound cache size to avoid unbounded memory growth over long daemon uptime.
      if (fileCache.size > 24) {
        const oldestKey = fileCache.keys().next().value;
        if (oldestKey && oldestKey !== filePath) fileCache.delete(oldestKey);
      }
    }

    const deltaBytes = st.size - entry.offset;
    if (deltaBytes > 0) {
      const fd = fs.openSync(filePath, 'r');
      const buf = Buffer.alloc(deltaBytes);
      let bytesRead = 0;
      try {
        bytesRead = fs.readSync(fd, buf, 0, deltaBytes, entry.offset);
      } finally {
        fs.closeSync(fd);
      }
      entry.offset += bytesRead;
      const chunk = entry.remainder + buf.subarray(0, bytesRead).toString('utf8');
      const lines = chunk.split(/\r?\n/);
      entry.remainder = lines.pop() || '';
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (!line) continue;
        try {
          applyParsedLine(entry.state, JSON.parse(line));
        } catch {}
      }
    }
    entry.size = st.size;
    entry.mtimeMs = st.mtimeMs;
    if (entry.state.rateLimits && (!globalRateLimits || entry.state.rateLimits.observedAt >= globalRateLimits.observedAt)) {
      globalRateLimits = entry.state.rateLimits;
    }
    return entry.state;
  }

  function refreshGlobalQuotaIfNeeded() {
    const now = Date.now();
    if (now - lastQuotaScanAt < QUOTA_SCAN_INTERVAL_MS) return;
    lastQuotaScanAt = now;
    const files = scanRecentSessionFiles(false);
    for (let i = 0; i < Math.min(3, files.length); i++) {
      const st = parseFileIncremental(files[i].path);
      if (st?.rateLimits) break;
    }
  }

  function read(ctx = {}, opts = {}) {
    const filePath = resolveFile(ctx, opts);
    const state = filePath ? parseFileIncremental(filePath) : null;
    // Both IDs of a continuation file resolve to the same cached state.
    // Label just this snapshot with the requested ID for renderer matching.
    if (state && typeof ctx.threadId === 'string' && threadPathMap.get(ctx.threadId.toLowerCase()) === filePath) {
      return buildSnapshot({ ...state, threadId: ctx.threadId }, null);
    }
    return buildSnapshot(state, null);
  }

  return { read };
}
