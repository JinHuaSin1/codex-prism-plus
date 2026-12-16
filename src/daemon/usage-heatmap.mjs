/**
 * Codex Prism — Local Daily Usage & Heatmap Aggregator
 * Combines local Codex rollout JSONL logs (per-day tokens, cache, messages) with
 * read-only snapshots from local state_*.sqlite (historical threads) and caches
 * parsed per-file summaries so refreshes stay sub-millisecond.
 * Never retains conversation text, secrets, or full OS user paths.
 * Licensed under GPL-3.0-only
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getPaths, atomicWriteFileSync } from '../config/store.mjs';

const CACHE_VERSION = 1;
const MIN_REFRESH_MS = 12_000;
const THREAD_ID_RE = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})?\.jsonl$/i;

let sqliteModulePromise = null;
async function loadSqlite() {
  if (!sqliteModulePromise) {
    sqliteModulePromise = import('node:sqlite').catch(() => null);
  }
  return sqliteModulePromise;
}

function toLocalDay(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const d = new Date(ms);
  const y = d.getFullYear();
  if (y < 2020 || y > 2100) return '';
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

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

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function safeProjectMeta(rawCwd) {
  if (typeof rawCwd !== 'string' || !rawCwd.trim()) {
    return { id: 'default', name: '' };
  }
  const normalized = rawCwd.trim().replace(/\\/g, '/').replace(/\/+$/, '');
  const base = path.posix.basename(normalized).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 48);
  const id = crypto.createHash('sha1').update(normalized.toLowerCase()).digest('hex').slice(0, 10);
  return { id, name: base || 'workspace' };
}

function parseRolloutFileSummary(filePath, fallbackDay) {
  let content;
  try {
    content = fs.readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }
  const fileMatch = path.basename(filePath).match(THREAD_ID_RE);
  let threadId = fileMatch ? fileMatch[1].toLowerCase() : '';
  let model = '';
  let project = { id: 'default', name: '' };
  let isSubagent = false;
  let sawUsageRecords = false;
  let lastTotal = 0;
  let lastInput = 0;
  let lastCached = 0;
  let lastOutput = 0;
  const days = Object.create(null); // day -> { total, input, cached, output, messages }

  const ensureDay = day => {
    const key = day || fallbackDay || '';
    if (!key) return null;
    if (!days[key]) days[key] = { total: 0, input: 0, cached: 0, output: 0, messages: 0 };
    return days[key];
  };

  let start = 0;
  const len = content.length;
  while (start < len) {
    let end = content.indexOf('\n', start);
    if (end === -1) end = len;
    const line = content.slice(start, end).trim();
    start = end + 1;
    if (!line || line.charCodeAt(0) !== 123) continue;

    // Fast prefilter before JSON.parse so large files parse in milliseconds.
    const maybeRelevant =
      line.includes('"token_usage_record"') ||
      line.includes('"token_count"') ||
      line.includes('"session_meta"') ||
      line.includes('"turn_context"') ||
      line.includes('"response_item"');
    if (!maybeRelevant) continue;

    let obj;
    try {
      obj = JSON.parse(line);
    } catch {
      continue;
    }
    const type = obj.type;
    const payload = obj.payload;
    if (!payload || typeof payload !== 'object') continue;
    const day = toLocalDay(parseTs(obj.timestamp)) || fallbackDay;

    if (type === 'session_meta') {
      if (typeof payload.id === 'string' && payload.id) threadId = payload.id.toLowerCase();
      if (typeof payload.model === 'string' && payload.model) model = payload.model;
      if (typeof payload.cwd === 'string' && payload.cwd) project = safeProjectMeta(payload.cwd);
      if (payload.parent_thread_id || payload.attached_thread_parent_id) isSubagent = true;
      continue;
    }

    if (type === 'turn_context') {
      if (typeof payload.model === 'string' && payload.model) model = payload.model;
      if (typeof payload.cwd === 'string' && payload.cwd && !project.name) project = safeProjectMeta(payload.cwd);
      continue;
    }

    if (type === 'response_item') {
      if (payload.type === 'message' && (payload.role === 'user' || payload.role === 'assistant')) {
        const bucket = ensureDay(day);
        if (bucket) bucket.messages += 1;
      }
      continue;
    }

    if (type === 'token_usage_record') {
      if (typeof payload.model === 'string' && payload.model) model = payload.model;
      if (typeof payload.thread_id === 'string' && payload.thread_id) threadId = payload.thread_id.toLowerCase();
      const u = payload.usage;
      if (u && typeof u === 'object') {
        const inp = num(u.input_tokens ?? u.inputTokens);
        const cac = Math.min(inp, num(u.cached_input_tokens ?? u.cachedInputTokens));
        const out = num(u.output_tokens ?? u.outputTokens);
        const tot = num(u.total_tokens ?? u.totalTokens) || inp + out;
        if (tot > 0) {
          sawUsageRecords = true;
          const bucket = ensureDay(day);
          if (bucket) {
            bucket.input += inp;
            bucket.cached += cac;
            bucket.output += out;
            bucket.total += tot;
          }
        }
      }
      continue;
    }

    if (type === 'event_msg' && payload.type === 'token_count' && !sawUsageRecords) {
      const totObj = payload.info?.total_token_usage ?? payload.info?.totalTokenUsage;
      if (totObj && typeof totObj === 'object') {
        const inp = num(totObj.input_tokens ?? totObj.inputTokens);
        const cac = Math.min(inp, num(totObj.cached_input_tokens ?? totObj.cachedInputTokens));
        const out = num(totObj.output_tokens ?? totObj.outputTokens);
        const tot = num(totObj.total_tokens ?? totObj.totalTokens) || inp + out;
        if (tot > lastTotal) {
          const dInp = inp >= lastInput ? inp - lastInput : inp;
          const dCac = cac >= lastCached ? cac - lastCached : cac;
          const dOut = out >= lastOutput ? out - lastOutput : out;
          const dTot = tot >= lastTotal ? tot - lastTotal : tot;
          const bucket = ensureDay(day);
          if (bucket) {
            bucket.input += dInp;
            bucket.cached += Math.min(dInp, dCac);
            bucket.output += dOut;
            bucket.total += dTot;
          }
          lastInput = inp;
          lastCached = cac;
          lastOutput = out;
          lastTotal = tot;
        }
      }
    }
  }

  return {
    threadId,
    model: model || 'unknown',
    projectId: project.id,
    projectName: project.name,
    isSubagent,
    days,
  };
}

function findLatestStateSqlite(codexDir) {
  if (!fs.existsSync(codexDir)) return '';
  let best = '';
  let bestVer = -1;
  try {
    for (const ent of fs.readdirSync(codexDir, { withFileTypes: true })) {
      if (!ent.isFile()) continue;
      const m = ent.name.match(/^state_(\d+)\.sqlite$/i);
      if (!m) continue;
      const ver = Number.parseInt(m[1], 10);
      if (ver > bestVer) {
        bestVer = ver;
        best = path.join(codexDir, ent.name);
      }
    }
  } catch {}
  return best;
}

async function readSqliteThreads(codexDir) {
  const dbPath = findLatestStateSqlite(codexDir);
  if (!dbPath) return [];
  const sqlite = await loadSqlite();
  if (!sqlite?.DatabaseSync) return [];
  let db;
  try {
    db = new sqlite.DatabaseSync(dbPath, { readOnly: true });
    const cols = new Set(db.prepare('PRAGMA table_info(threads)').all().map(c => c.name));
    if (!cols.has('id') || !cols.has('tokens_used')) return [];
    const selectParts = [
      'id',
      cols.has('updated_at') ? 'updated_at' : '0 AS updated_at',
      cols.has('created_at') ? 'created_at' : '0 AS created_at',
      'tokens_used',
      cols.has('model') ? 'model' : "'' AS model",
      cols.has('cwd') ? 'cwd' : "'' AS cwd",
      cols.has('attached_thread_parent_id') ? 'attached_thread_parent_id' : 'NULL AS attached_thread_parent_id',
    ];
    return db.prepare(`SELECT ${selectParts.join(', ')} FROM threads WHERE tokens_used > 0`).all();
  } catch {
    return [];
  } finally {
    try { db?.close(); } catch {}
  }
}

export function createUsageHeatmapReader({ homeDir = os.homedir(), codexDir = '', cacheFile = '' } = {}) {
  const root = codexDir || path.join(homeDir, '.codex');
  const sessionsDir = path.join(root, 'sessions');
  const archivedDir = path.join(root, 'archived_sessions');
  const persistPath = cacheFile || path.join(getPaths(homeDir).root, 'heatmap-cache.json');

  let diskCacheLoaded = false;
  let fileSummaries = Object.create(null); // filePath -> { size, mtimeMs, summary }
  let lastSnapshot = null;
  let lastRefreshAt = 0;
  let dirtyCache = false;

  function loadDiskCache() {
    if (diskCacheLoaded) return;
    diskCacheLoaded = true;
    try {
      if (!fs.existsSync(persistPath)) return;
      const raw = JSON.parse(fs.readFileSync(persistPath, 'utf8'));
      if (raw?.version === CACHE_VERSION && raw.files && typeof raw.files === 'object') {
        fileSummaries = Object.assign(Object.create(null), raw.files);
      }
    } catch {}
  }

  function saveDiskCache() {
    if (!dirtyCache) return;
    dirtyCache = false;
    try {
      const dir = path.dirname(persistPath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      atomicWriteFileSync(persistPath, JSON.stringify({ version: CACHE_VERSION, files: fileSummaries }));
    } catch {}
  }

  function collectRolloutFiles() {
    const list = [];
    function walk(dir, depth = 0) {
      if (depth > 4 || !fs.existsSync(dir)) return;
      let entries;
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const ent of entries) {
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) walk(full, depth + 1);
        else if (ent.isFile() && ent.name.endsWith('.jsonl')) {
          try {
            const st = fs.statSync(full);
            const dm = ent.name.match(/rollout-(\d{4}-\d{2}-\d{2})/);
            list.push({ path: full, size: st.size, mtimeMs: st.mtimeMs, fallbackDay: dm ? dm[1] : toLocalDay(st.mtimeMs) });
          } catch {}
        }
      }
    }
    walk(sessionsDir, 0);
    walk(archivedDir, 0);
    return list;
  }

  async function refresh({ force = false } = {}) {
    const now = Date.now();
    if (!force && lastSnapshot && now - lastRefreshAt < MIN_REFRESH_MS) {
      return lastSnapshot;
    }
    loadDiskCache();

    const files = collectRolloutFiles();
    const seenPaths = new Set();
    const jsonlByThread = new Map();

    for (const f of files) {
      seenPaths.add(f.path);
      const cached = fileSummaries[f.path];
      let summary = null;
      if (cached && cached.size === f.size && cached.mtimeMs === f.mtimeMs && cached.summary) {
        summary = cached.summary;
      } else {
        summary = parseRolloutFileSummary(f.path, f.fallbackDay);
        if (summary) {
          fileSummaries[f.path] = { size: f.size, mtimeMs: f.mtimeMs, summary };
          dirtyCache = true;
        }
      }
      if (summary) {
        const tid = summary.threadId || f.path;
        const prev = jsonlByThread.get(tid);
        if (!prev) {
          jsonlByThread.set(tid, summary);
        } else {
          const sumTok = s => Object.values(s.days || {}).reduce((acc, d) => acc + (d.total || 0), 0);
          if (sumTok(summary) >= sumTok(prev)) jsonlByThread.set(tid, summary);
        }
      }
    }
    for (const key of Object.keys(fileSummaries)) {
      if (!seenPaths.has(key)) {
        delete fileSummaries[key];
        dirtyCache = true;
      }
    }
    saveDiskCache();

    const sqliteRows = await readSqliteThreads(root);
    const projectMap = new Map(); // id -> { id, name, tokens }
    const modelMap = new Map(); // name -> idx
    const modelList = [];
    const projectList = [];

    const getProjectIdx = (id, name) => {
      const key = id || 'default';
      let entry = projectMap.get(key);
      if (!entry) {
        entry = { idx: projectList.length, id: key, name: name || '', tokens: 0 };
        projectMap.set(key, entry);
        projectList.push(entry);
      } else if (!entry.name && name) {
        entry.name = name;
      }
      return entry.idx;
    };

    const getModelIdx = name => {
      const clean = (name || 'unknown').trim() || 'unknown';
      let idx = modelMap.get(clean);
      if (idx == null) {
        idx = modelList.length;
        modelMap.set(clean, idx);
        modelList.push(clean);
      }
      return idx;
    };

    // Aggregate into (day, projectIdx, modelIdx) tuples for compact client-side filtering.
    const agg = new Map(); // `${day}|${pIdx}|${mIdx}` -> [day, pIdx, mIdx, total, input, cached, output, sessions, messages, subTokens]
    const touchRow = (day, pIdx, mIdx) => {
      const key = `${day}|${pIdx}|${mIdx}`;
      let row = agg.get(key);
      if (!row) {
        row = [day, pIdx, mIdx, 0, 0, 0, 0, 0, 0, 0];
        agg.set(key, row);
      }
      return row;
    };

    // Enrich JSONL threads with cwd/model from sqlite when available.
    const sqliteById = new Map();
    for (const r of sqliteRows) {
      if (typeof r.id === 'string' && r.id) sqliteById.set(r.id.toLowerCase(), r);
    }

    const consumedIds = new Set();

    // 1. Add rollout JSONL threads (richest per-day & cache breakdown).
    for (const [tid, s] of jsonlByThread.entries()) {
      consumedIds.add(tid);
      const sqlRow = sqliteById.get(tid);
      const projMeta = s.projectName
        ? { id: s.projectId, name: s.projectName }
        : safeProjectMeta(sqlRow?.cwd || '');
      const modelName = s.model && s.model !== 'unknown' ? s.model : (sqlRow?.model || 'unknown');
      const isSub = s.isSubagent || Boolean(sqlRow?.attached_thread_parent_id);
      const pIdx = getProjectIdx(projMeta.id, projMeta.name);
      const mIdx = getModelIdx(modelName);

      const dayEntries = Object.entries(s.days);
      let threadTotal = 0;
      let countedSession = false;
      for (const [day, d] of dayEntries) {
        if (d.total <= 0 && d.messages <= 0) continue;
        const row = touchRow(day, pIdx, mIdx);
        row[3] += d.total;
        row[4] += d.input;
        row[5] += d.cached;
        row[6] += d.output;
        if (!countedSession && d.total > 0) {
          row[7] += 1;
          countedSession = true;
        }
        row[8] += d.messages;
        if (isSub) row[9] += d.total;
        threadTotal += d.total;
      }
      // If rollout had zero parsed tokens but sqlite tracked tokens, backfill the difference.
      const sqlTok = num(sqlRow?.tokens_used);
      if (sqlTok > threadTotal && threadTotal === 0) {
        const day = toLocalDay(parseTs(sqlRow?.updated_at || sqlRow?.created_at));
        if (day) {
          const row = touchRow(day, pIdx, mIdx);
          row[3] += sqlTok;
          row[7] += 1;
          if (isSub) row[9] += sqlTok;
          threadTotal = sqlTok;
        }
      }
      projectList[pIdx].tokens += threadTotal;
    }

    // 2. Add historical SQLite threads not present in rollout JSONL files.
    for (const r of sqliteRows) {
      const tid = typeof r.id === 'string' ? r.id.toLowerCase() : '';
      if (tid && consumedIds.has(tid)) continue;
      const tok = num(r.tokens_used);
      if (tok <= 0) continue;
      const day = toLocalDay(parseTs(r.updated_at || r.created_at));
      if (!day) continue;
      const projMeta = safeProjectMeta(r.cwd || '');
      const pIdx = getProjectIdx(projMeta.id, projMeta.name);
      const mIdx = getModelIdx(r.model || 'unknown');
      const isSub = Boolean(r.attached_thread_parent_id);
      const row = touchRow(day, pIdx, mIdx);
      row[3] += tok;
      row[7] += 1;
      if (isSub) row[9] += tok;
      projectList[pIdx].tokens += tok;
    }

    const rows = [...agg.values()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    const projects = projectList.map(p => ({ id: p.id, name: p.name, tokens: p.tokens }));

    let totalSum = 0;
    let totalSessions = 0;
    let totalMessages = 0;
    for (const r of rows) {
      totalSum += r[3];
      totalSessions += r[7];
      totalMessages += r[8];
    }

    const today = toLocalDay(now);
    const snapshot = {
      today,
      projects,
      models: modelList,
      rows,
      generatedAt: now,
      _key: [today, rows.length, totalSum, totalSessions, totalMessages, modelList.length].join('|'),
    };
    lastSnapshot = snapshot;
    lastRefreshAt = now;
    return snapshot;
  }

  return { refresh };
}
