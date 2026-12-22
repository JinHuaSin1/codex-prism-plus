/**
 * Codex Prism — Unit Test Suite (node:test)
 * Licensed under GPL-3.0-only
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { isEligibleCodexTarget } from '../src/cdp/target-filter.mjs';
import { createDefaultConfig, normalizeConfig } from '../src/config/schema.mjs';
import { clearWallpaper, readConfig, saveWallpaperBuffer, updateConfigPatch } from '../src/config/store.mjs';
import { compileRuntimeBundle } from '../src/runtime/bundle-compiler.mjs';
import { createTokenTelemetryReader } from '../src/daemon/token-telemetry.mjs';
import { createUsageHeatmapReader } from '../src/daemon/usage-heatmap.mjs';
import { runPrivacyAndLicenseGate } from '../src/tools/privacy-gate.mjs';

test('schema normalization clamps ranges and rejects unsafe filenames', () => {
  const norm = normalizeConfig({
    darkPalette: 'invalid',
    wallpaper: {
      enabled: true,
      file: '../../secret.png',
      mime: 'image/png',
      dim: 999,
      blur: -5,
      convOverlay: 120,
    },
    mascot: {
      species: 'dragon_unknown',
      size: 'sm',
    },
  });
  assert.equal(norm.darkPalette, 'obsidian');
  assert.equal(norm.wallpaper.file, '');
  assert.equal(norm.wallpaper.enabled, false);
  assert.equal(norm.wallpaper.kind, 'none');
  assert.equal(norm.wallpaper.dim, 90);
  assert.equal(norm.wallpaper.blur, 0);
  assert.equal(norm.wallpaper.convOverlay, 85);
  assert.equal(norm.mascot.species, 'cat');
  assert.equal(norm.mascot.size, 'sm');
});

test('target filter accepts main & detached windows while rejecting avatar-overlay and devtools', () => {
  assert.equal(
    isEligibleCodexTarget({
      type: 'page',
      url: 'app://-/index.html',
      webSocketDebuggerUrl: 'ws://127.0.0.1:53749/devtools/page/1',
    }),
    true
  );
  assert.equal(
    isEligibleCodexTarget({
      type: 'page',
      url: 'app://-/detached-window.html?threadId=123',
      webSocketDebuggerUrl: 'ws://127.0.0.1:53749/devtools/page/2',
    }),
    true
  );
  assert.equal(
    isEligibleCodexTarget({
      type: 'page',
      url: 'app://-/index.html?initialRoute=/avatar-overlay',
      webSocketDebuggerUrl: 'ws://127.0.0.1:53749/devtools/page/3',
    }),
    false
  );
  assert.equal(
    isEligibleCodexTarget({
      type: 'page',
      url: 'devtools://devtools/bundled/inspector.html',
      webSocketDebuggerUrl: 'ws://127.0.0.1:53749/devtools/page/4',
    }),
    false
  );
});

test('runtime bundle compiles with valid JavaScript syntax and no unresolved placeholders', () => {
  const { version, script } = compileRuntimeBundle(createDefaultConfig());
  assert.match(version, /^[0-9a-f]{12}$/);
  assert.equal(script.includes('__CODEX_PRISM_VERSION__'), false);
  assert.equal(script.includes('__CODEX_PRISM_CSS__'), false);
  assert.equal(script.includes('__CODEX_PRISM_INITIAL_CONFIG__'), false);
  assert.doesNotThrow(() => new Function(script));
});

test('store persists config and wallpaper atomically in isolated temp dir', () => {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-prism-test-'));
  try {
    const def = readConfig(tmpHome);
    assert.equal(def.darkPalette, 'obsidian');

    const patched = updateConfigPatch({ darkPalette: 'warm', mascot: { species: 'whale' } }, tmpHome);
    assert.equal(patched.darkPalette, 'warm');
    assert.equal(patched.mascot.species, 'whale');

    const fakePng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const saved = saveWallpaperBuffer({ buffer: fakePng, name: 'test.png', mime: 'image/png' }, tmpHome);
    assert.equal(saved.config.wallpaper.enabled, true);
    assert.equal(saved.config.wallpaper.kind, 'image');
    assert.equal(fs.existsSync(saved.target), true);

    const cleared = clearWallpaper(tmpHome);
    assert.equal(cleared.wallpaper.enabled, false);
    assert.equal(cleared.wallpaper.file, '');
    assert.equal(fs.existsSync(saved.target), false);
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test('only pinned public codes and wallpaper assets pass the media check', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-support-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const images = path.join(dir, 'src/runtime/support');
  fs.mkdirSync(images, { recursive: true });
  fs.writeFileSync(path.join(images, 'extra.png'), 'unexpected');
  const assets = path.join(dir, 'assets/spectrum');
  fs.mkdirSync(assets, { recursive: true });
  fs.writeFileSync(path.join(assets, 'Prism-Spectrum.mp4'), 'changed');
  fs.writeFileSync(path.join(assets, 'other.mp4'), 'other');
  const { errors } = runPrivacyAndLicenseGate({ rootDir: dir });
  assert.ok(errors.some(msg => msg.includes('modified wallpaper asset: assets/spectrum/Prism-Spectrum.mp4')));
  assert.ok(errors.some(msg => msg.includes('media artifact inside repository: assets/spectrum/other.mp4')));
  assert.ok(errors.some(msg => msg.includes('media artifact inside repository: src/runtime/support/extra.png')));
});

test('token telemetry reader parses rollout usage incrementally and computes context, cache and speed', t => {
  const tmpCodex = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-telemetry-'));
  t.after(() => fs.rmSync(tmpCodex, { recursive: true, force: true }));
  const dayDir = path.join(tmpCodex, 'sessions', '2026', '12', '15');
  fs.mkdirSync(dayDir, { recursive: true });
  const tid = '01a27935-a193-7fe0-995a-088ceab9e0d5';
  const rollout = path.join(dayDir, `rollout-2026-12-15T18-00-00-${tid}.jsonl`);
  const lines = [
    { timestamp: '2026-12-15T10:00:00.000Z', type: 'session_meta', payload: { id: tid } },
    { timestamp: '2026-12-15T10:00:00.010Z', type: 'turn_context', payload: { model: 'gpt-6.3-astra', effort: 'ultra' } },
    { timestamp: '2026-12-15T10:00:00.020Z', type: 'event_msg', payload: { type: 'task_started' } },
    { timestamp: '2026-12-15T10:00:00.050Z', type: 'response_item', payload: { type: 'message', role: 'user', content: 'hello world' } },
    { timestamp: '2026-12-15T10:00:02.050Z', type: 'response_item', payload: { type: 'reasoning', summary: 'thinking' } },
    { timestamp: '2026-12-15T10:00:04.050Z', type: 'response_item', payload: { type: 'custom_tool_call', name: 'read', input: 'file' } },
    {
      timestamp: '2026-12-15T10:00:04.550Z',
      type: 'token_usage_record',
      payload: {
        thread_id: tid,
        model: 'gpt-6.3-astra',
        usage: { input_tokens: 50000, cached_input_tokens: 45000, output_tokens: 300, reasoning_output_tokens: 50, total_tokens: 50300 },
        thread_token_usage: { input_tokens: 100000, cached_input_tokens: 80000, output_tokens: 600, reasoning_output_tokens: 100, total_tokens: 100600 },
      },
    },
    {
      timestamp: '2026-12-15T10:00:04.600Z',
      type: 'event_msg',
      payload: { type: 'token_count', info: { model_context_window: 200000 } },
    },
  ];
  fs.writeFileSync(rollout, lines.map(x => JSON.stringify(x)).join('\n') + '\n');

  const reader = createTokenTelemetryReader({ codexDir: tmpCodex });
  const snap = reader.read({ threadId: tid });
  assert.equal(snap.hasSession, true);
  assert.equal(snap.model, 'gpt-6.3-astra');
  assert.equal(snap.usedPercent, 25.2);
  assert.equal(snap.cacheLastPct, 90);
  assert.equal(snap.cacheAvgPct, 80);
  assert.equal(snap.ttftSec, 2);
  assert.equal(snap.speedTokPerSec, 100);
  assert.equal(snap.breakdown.system + snap.breakdown.messages + snap.breakdown.tools, 50300);

  fs.appendFileSync(rollout, JSON.stringify({
    timestamp: '2026-12-15T10:00:10.000Z', type: 'event_msg', payload: { type: 'task_started' },
  }) + '\n');
  const pending = reader.read({ threadId: tid });
  assert.equal(pending.totalUsage.totalTokens, snap.totalUsage.totalTokens);
  assert.deepEqual([pending.speedTokPerSec, pending.cacheLastPct, pending.ttftSec], [null, null, null]);

  const norm = normalizeConfig({ tokenStats: false, tokenStyle: 'ring', tokenWarnAt: 85 });
  assert.equal(norm.tokenStats, false);
  assert.equal(norm.tokenStyle, 'ring');
  assert.equal(norm.tokenWarnAt, 85);
});

test('mcp-notification usage stays ahead of lagging rollouts without losing real turns, tool steps or timing', () => {
  const source = fs.readFileSync(new URL('../src/runtime/token-stats.js', import.meta.url), 'utf8');
  const stream = vm.runInNewContext(source + '\ncreateTokenStream()');
  const threadId = '01a27da7-0665-77a3-bed2-9f2fb8bf9317';
  const log = {
    hasSession: true, threadId, updatedAt: 1000, model: 'test-model', contextTokens: 500, contextWindow: 2000,
    totalUsage: { inputTokens: 800, outputTokens: 100, totalTokens: 900 },
    breakdown: { system: 100, messages: 350, tools: 50 },
    turns: 3, turnSteps: 2, totalSteps: 7, calls: 4, activeTaskStartedAt: 1234, ttftSec: 1.5,
  };
  stream.receive(log);
  const report = (outputTokens, now, turnId = 'first') => stream.notify('thread/tokenUsage/updated', {
    threadId, turnId, tokenUsage: {
      total: { inputTokens: 2000, cachedInputTokens: 1500, outputTokens },
      last: { inputTokens: 1000, cachedInputTokens: 900, outputTokens: 50 },
    },
  }, now);
  assert.equal(report(150, 0).speedTokPerSec, null);
  report(150, 1000);
  const latest = report(234, 2000);
  assert.equal(latest.speedTokPerSec, 42);
  assert.equal(latest.cacheLastPct, 90);
  assert.equal(latest.cacheAvgPct, 75);
  assert.equal(latest.usedPercent, 52.5);
  assert.equal(latest.breakdown.system + latest.breakdown.messages + latest.breakdown.tools, 1050);
  const merged = stream.receive({ ...log, turnSteps: 3, totalSteps: 8 });
  assert.equal(merged.totalUsage.totalTokens, 2234);
  assert.equal(merged.speedTokPerSec, 42);
  assert.equal(merged.activeTaskStartedAt, 1234);
  assert.deepEqual([merged.turns, merged.turnSteps, merged.totalSteps, merged.calls], [3, 3, 8, 4]);
  assert.equal(report(180, 2200), undefined);
  const next = stream.notify('turn/started', { threadId, turn: { id: 'second' } }, 2500);
  assert.equal(next.totalUsage.totalTokens, 2234);
  assert.equal(next.speedTokPerSec, null);
  assert.equal(next.cacheLastPct, null);
  // A reconnect can replay the previous totals under the new turn ID.
  assert.equal(report(234, 2600, 'second'), undefined);
  assert.equal(report(250, 3000), undefined);
  const fresh = report(255, 3100, 'second');
  assert.equal(fresh.speedTokPerSec, null);
  assert.equal(fresh.cacheLastPct, 90);
  assert.equal(fresh.ttftSec, null);
  assert.equal(stream.receive(log).ttftSec, null);
  assert.equal(stream.notify('turn/started', { threadId, turn: { id: 'second' } }, 3300), undefined);
  assert.equal(report(275, 4100, 'second').speedTokPerSec, 20);
  const caughtUp = stream.receive({ ...log, turns: 4, ttftSec: 0.8, contextTokens: 300,
    totalUsage: { totalTokens: 3000, outputTokens: 300 } });
  assert.equal(caughtUp.ttftSec, 0.8);
  assert.equal(caughtUp.contextTokens, 300);
  assert.equal(caughtUp.totalUsage.totalTokens, 3000);
  const continuation = stream.receive({ ...log, updatedAt: 3000, totalUsage: null, turnSteps: 4, totalSteps: 9 });
  assert.equal(continuation.totalUsage.totalTokens, 3000);
  assert.equal(continuation.turnSteps, 4);
  assert.equal(stream.receive({ ...log, updatedAt: 2000 }), undefined);
});

test('token telemetry switches automatically to newer continuation rollout files and tracks active task start', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-prism-cont-'));
  const dayDir = path.join(tmpDir, 'sessions', '2026', '12', '16');
  fs.mkdirSync(dayDir, { recursive: true });
  const tid = '01a27da7-0665-77a3-bed2-9f2fb8bf9317';
  const seg = '01a27daa-2931-7863-92d3-d9c9f6470ef7';
  const initialFile = path.join(dayDir, `rollout-2026-12-16T15-00-28-${tid}.jsonl`);
  fs.writeFileSync(
    initialFile,
    [
      { timestamp: '2026-12-16T07:00:28.000Z', type: 'session_meta', payload: { id: tid, context_window: 258400 } },
      { timestamp: '2026-12-16T07:00:29.000Z', type: 'event_msg', payload: { type: 'task_started' } },
      { timestamp: '2026-12-16T07:00:35.000Z', type: 'token_usage_record', payload: { thread_id: tid, model: 'gpt-6.3-astra', usage: { input_tokens: 19000, cached_input_tokens: 9000, output_tokens: 250, total_tokens: 19250 }, thread_token_usage: { input_tokens: 19000, cached_input_tokens: 9000, output_tokens: 250, total_tokens: 19250 } } },
      { timestamp: '2026-12-16T07:00:36.000Z', type: 'event_msg', payload: { type: 'task_complete' } },
    ].map(x => JSON.stringify(x)).join('\n') + '\n'
  );
  const oldTime = new Date(Date.now() - 60_000);
  fs.utimesSync(initialFile, oldTime, oldTime);

  const reader = createTokenTelemetryReader({ codexDir: tmpDir });
  const firstSnap = reader.read({ threadId: tid }, { forceScan: true });
  assert.equal(firstSnap.calls, 1);
  assert.equal(firstSnap.contextTokens, 19250);
  assert.equal(firstSnap.contextWindow, 258400);
  assert.equal(firstSnap.activeTaskStartedAt, 0);

  // Codex spawns a continuation rollout file `<tid>_<seg>.jsonl` for the same thread.
  const contFile = path.join(dayDir, `rollout-2026-12-16T15-03-53-${tid}_${seg}.jsonl`);
  const startedIso = '2026-12-16T07:05:00.000Z';
  fs.writeFileSync(
    contFile,
    [
      { timestamp: '2026-12-16T07:03:53.000Z', type: 'session_meta', payload: { id: tid, context_window: 258400 } },
      { timestamp: '2026-12-16T07:03:54.000Z', type: 'event_msg', payload: { type: 'task_started' } },
      { timestamp: '2026-12-16T07:03:56.000Z', type: 'response_item', payload: { type: 'custom_tool_call', name: 'exec_command', input: 'ls' } },
      { timestamp: '2026-12-16T07:04:00.000Z', type: 'event_msg', payload: { type: 'turn_aborted' } },
      { timestamp: startedIso, type: 'event_msg', payload: { type: 'task_started' } },
      { timestamp: '2026-12-16T07:05:02.000Z', type: 'response_item', payload: { type: 'custom_tool_call', name: 'exec_command', input: 'git status' } },
      { timestamp: '2026-12-16T07:05:05.000Z', type: 'response_item', payload: { type: 'function_call', name: 'read_file', arguments: '{}' } },
      { timestamp: '2026-12-16T07:05:10.000Z', type: 'token_usage_record', payload: { thread_id: tid, model: 'gpt-6.3-astra', usage: { input_tokens: 120000, cached_input_tokens: 114000, output_tokens: 1500, total_tokens: 121500 }, thread_token_usage: { input_tokens: 5500000, cached_input_tokens: 5100000, output_tokens: 38000, total_tokens: 5538000 } } },
    ].map(x => JSON.stringify(x)).join('\n') + '\n'
  );

  const nextSnap = reader.read({ threadId: tid }, { forceScan: true });
  assert.equal(nextSnap.contextTokens, 121500);
  assert.equal(nextSnap.totalUsage.totalTokens, 5538000);
  assert.equal(nextSnap.activeTaskStartedAt, Date.parse(startedIso));
  assert.equal(nextSnap.turns, 2);
  assert.equal(nextSnap.turnSteps, 2);
  assert.equal(nextSnap.totalSteps, 3);
  assert.equal(nextSnap.cacheLastPct, 95);
  const alias = reader.read({ threadId: seg }, { requireMatch: true });
  assert.equal(alias.threadId, seg);
  assert.equal(alias.totalUsage.totalTokens, 5538000);
  assert.equal(reader.read({ threadId: 'deadbeef' }, { requireMatch: true }).hasSession, false);
});

test('usage heatmap reader aggregates daily tokens, cache and models across sessions', async t => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-heatmap-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const day1 = path.join(tmpDir, 'sessions', '2026', '12', '14');
  const day2 = path.join(tmpDir, 'sessions', '2026', '12', '15');
  fs.mkdirSync(day1, { recursive: true });
  fs.mkdirSync(day2, { recursive: true });
  const tid1 = '01a27935-a193-7fe0-995a-088ceab9e001';
  const tid2 = '01a27935-a193-7fe0-995a-088ceab9e002';
  fs.writeFileSync(
    path.join(day1, `rollout-2026-12-14T10-00-00-${tid1}.jsonl`),
    [
      { timestamp: '2026-12-14T02:00:00.000Z', type: 'session_meta', payload: { id: tid1, cwd: 'D:/work/alpha' } },
      { timestamp: '2026-12-14T02:00:01.000Z', type: 'turn_context', payload: { model: 'gpt-6.3-astra' } },
      { timestamp: '2026-12-14T02:00:02.000Z', type: 'response_item', payload: { type: 'message', role: 'user', content: 'hi' } },
      {
        timestamp: '2026-12-14T02:00:05.000Z',
        type: 'token_usage_record',
        payload: { thread_id: tid1, model: 'gpt-6.3-astra', usage: { input_tokens: 10000, cached_input_tokens: 8000, output_tokens: 500, total_tokens: 10500 } },
      },
    ].map(x => JSON.stringify(x)).join('\n') + '\n'
  );
  fs.writeFileSync(
    path.join(day2, `rollout-2026-12-15T10-00-00-${tid2}.jsonl`),
    [
      { timestamp: '2026-12-15T02:00:00.000Z', type: 'session_meta', payload: { id: tid2, cwd: 'D:/work/beta' } },
      {
        timestamp: '2026-12-15T02:00:05.000Z',
        type: 'token_usage_record',
        payload: { thread_id: tid2, model: 'gpt-6.1-sol', usage: { input_tokens: 20000, cached_input_tokens: 18000, output_tokens: 1000, total_tokens: 21000 } },
      },
    ].map(x => JSON.stringify(x)).join('\n') + '\n'
  );

  const reader = createUsageHeatmapReader({ codexDir: tmpDir, cacheFile: path.join(tmpDir, 'cache.json') });
  const snap = await reader.refresh({ force: true });
  assert.equal(snap.rows.length, 2);
  assert.equal(snap.rows.reduce((s, r) => s + r[3], 0), 31500);
  assert.equal(snap.rows.reduce((s, r) => s + r[7], 0), 2);
  assert.equal(snap.models.includes('gpt-6.3-astra'), true);
  assert.equal(snap.models.includes('gpt-6.1-sol'), true);

  const norm = normalizeConfig({ homeHeatmap: false, heatmapRange: '7d', heatmapCompact: true });
  assert.equal(norm.homeHeatmap, false);
  assert.equal(norm.heatmapRange, '7d');
  assert.equal(norm.heatmapCompact, true);
});

test('sidebarStatusGlow normalizes color config safely and compiles vertical bar, orb spinner and dock pickers', () => {
  const def = createDefaultConfig();
  assert.equal(def.sidebarStatusGlow, true);
  assert.equal(def.sidebarGlowMode, 'follow');
  assert.equal(def.sidebarGlowColor, '#64bef2');
  assert.equal(def.sidebarGlowColor2, '#e9b65f');
  assert.equal(def.composerGlowSpeed, 50);
  assert.equal(def.composerGlowSize, 2);
  const norm = normalizeConfig({
    sidebarStatusGlow: false,
    sidebarGlowMode: 'custom',
    sidebarGlowColor: '#0Af',
    sidebarGlowColor2: 'javascript:alert(1)',
    composerGlowSpeed: 180,
    composerGlowSize: 0,
  });
  assert.equal(norm.sidebarStatusGlow, false);
  assert.equal(norm.sidebarGlowMode, 'custom');
  assert.equal(norm.sidebarGlowColor, '#00aaff');
  assert.equal(norm.sidebarGlowColor2, '#e9b65f');
  assert.equal(norm.composerGlowSpeed, 100);
  assert.equal(norm.composerGlowSize, 1);
  assert.equal(normalizeConfig({ sidebarStatusGlow: 'invalid', sidebarGlowMode: 'bad', composerGlowSize: 99 }).composerGlowSize, 6);
  assert.equal(normalizeConfig({ sidebarStatusGlow: 'invalid', sidebarGlowMode: 'bad' }).sidebarGlowMode, 'follow');
  const { script } = compileRuntimeBundle(createDefaultConfig());
  assert.equal(script.includes('data-codex-prism-sidebar-glow=\\"1\\"'), true);
  assert.equal(script.includes('data-codex-prism-sidebar-glow-mode=\\"custom\\"'), true);
  assert.equal(script.includes('--codex-prism-sidebar-glow-c1'), true);
  assert.equal(script.includes('--codex-prism-rim-speed'), true);
  assert.equal(script.includes('--codex-prism-rim-size'), true);
  assert.equal(script.includes('[data-loading-indicator]'), true);
  assert.equal(script.includes('cp-prism-orb-spin'), true);
  assert.equal(script.includes('cp-glow-orbit'), true);
  assert.equal(script.includes('sidebarGlowColor'), true);
  assert.equal(script.includes('composerGlowSpeed'), true);
  assert.equal(script.includes('composerGlowSize'), true);
});

test('privacy and GPL-3.0 compliance gate passes cleanly', () => {
  const res = runPrivacyAndLicenseGate();
  assert.equal(res.ok, true, `Gate errors: ${res.errors.join('; ')}`);
});

test('gate CLI checks the tree even through a directory junction', t=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'prism-gate-'));
  const link=path.join(tmp,'checkout');
  t.after(()=>{
    if(fs.existsSync(link))fs.unlinkSync(link);
    fs.rmdirSync(tmp);
  });
  fs.symlinkSync(path.resolve(import.meta.dirname,'..'),link,'junction');
  const result=execFileSync(process.execPath,[path.join(link,'src/tools/privacy-gate.mjs')],{encoding:'utf8'});
  assert.ok(result.trim(),'gate returned success without checking the tree');
  const report=JSON.parse(result);
  assert.equal(report.ok,true);
  assert.ok(report.checkedFiles>0);
});

test('merged v0.3.0 runtime integrates hideNativeRing, Wallpaper Engine hooks, task clocks and Plus telemetry', () => {
  const cfg = normalizeConfig({ hideNativeRing: true, tokenStats: true, homeHeatmap: true });
  assert.equal(cfg.hideNativeRing, true);
  const { version, script } = compileRuntimeBundle(cfg);
  assert.match(version, /^[0-9a-f]{12}$/);
  assert.doesNotThrow(() => new Function(script));
  for (const symbol of [
    'hideNativeRing',
    'data-cp-context-source',
    'engineGallery',
    'engineSupport',
    '__codexPrismEnginePanel',
    'mountTaskClocks',
    'refreshProgress',
    'mountTokenStats',
    'mountHomeHeatmap',
  ]) {
    assert.equal(script.includes(symbol), true, `Missing merged runtime symbol: ${symbol}`);
  }
});

test('tokenStats ignores client-new-thread placeholders, prefers active page markers and measures display:contents trailing controls', () => {
  const source = fs.readFileSync(new URL('../src/runtime/token-stats.js', import.meta.url), 'utf8');
  const makeEl = (tag = 'div', { attrs = {}, dataset = {}, rect = { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 } } = {}) => {
    const node = {
      tagName: tag.toUpperCase(),
      attributes: { ...attrs },
      dataset: { ...dataset },
      children: [],
      parentElement: null,
      isConnected: true,
      style: {},
      className: '',
      scrollWidth: 0,
      clientWidth: 0,
      get nextElementSibling() {
        const list = this.parentElement?.children || [];
        return list[list.indexOf(this) + 1] || null;
      },
      get firstElementChild() { return this.children[0] || null; },
      get childElementCount() { return this.children.length; },
      getAttribute(k) { return Object.hasOwn(this.attributes, k) ? this.attributes[k] : null; },
      setAttribute(k, v) { this.attributes[k] = String(v); },
      removeAttribute(k) { delete this.attributes[k]; },
      hasAttribute(k) { return Object.hasOwn(this.attributes, k); },
      getBoundingClientRect() { return { ...rect }; },
      addEventListener() {},
      remove() {
        if (!this.parentElement) return;
        this.parentElement.children = this.parentElement.children.filter(c => c !== this);
        this.parentElement = null;
      },
      append(...items) {
        for (const it of items) {
          if (!it || typeof it === 'string') continue;
          if (it._frag) { this.append(...it.children); continue; }
          it.parentElement = this;
          this.children.push(it);
        }
      },
      insertBefore(it, ref) {
        it.parentElement = this;
        const idx = this.children.indexOf(ref);
        if (idx >= 0) this.children.splice(idx, 0, it);
        else this.children.push(it);
      },
      replaceChildren(...items) { this.children = []; this.append(...items); },
      matches(sel) {
        return sel.split(',').some(part => {
          const s = part.trim();
          if (s.includes('[data-app-action-sidebar-thread-selected="true"]')) return this.dataset.appActionSidebarThreadSelected === 'true' && !!this.dataset.appActionSidebarThreadId;
          if (s === '[data-above-composer-conversation-id]') return 'aboveComposerConversationId' in this.dataset;
          if (s === '[data-response-update-thread]') return 'responseUpdateThread' in this.dataset;
          if (s === '[data-response-annotation-conversation]') return 'responseAnnotationConversation' in this.dataset;
          if (s === '[data-composer-trailing-controls]') return 'composerTrailingControls' in this.dataset;
          if (s === '[data-app-shell-active-page="true"]') return this.attributes['data-app-shell-active-page'] === 'true';
          if (s === '[data-thread-scroll-footer]') return 'threadScrollFooter' in this.dataset;
          if (s === '[data-app-shell-frame]') return 'appShellFrame' in this.dataset;
          if (s === '[data-selected-reasoning-effort]') return 'selectedReasoningEffort' in this.dataset;
          if (s === 'button') return this.tagName === 'BUTTON';
          return false;
        });
      },
      closest(sel) {
        for (let cur = this; cur; cur = cur.parentElement) if (cur.matches(sel)) return cur;
        return null;
      },
      contains(target) {
        for (let cur = target; cur; cur = cur.parentElement) if (cur === this) return true;
        return false;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = cur => {
          for (const c of cur.children) {
            if (c.matches(sel)) out.push(c);
            walk(c);
          }
        };
        walk(this);
        return out;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    };
    return node;
  };

  const root = makeEl('div', { attrs: { id: 'root' }, dataset: { appShellFrame: 'true' } });
  const sidebarRow = makeEl('div', { dataset: { appActionSidebarThreadSelected: 'true', appActionSidebarThreadHostId: 'local', appActionSidebarThreadId: 'local:client-new-thread:d2ca351f-1749-4098-94ac-d1c20ee5f473' } });
  const page = makeEl('main', { attrs: { 'data-app-shell-active-page': 'true' } });
  const aboveConv = makeEl('div', { dataset: { aboveComposerConversationId: '01a29706-5c3d-7901-833d-68d2b45c8312' } });
  const footerWrap = makeEl('div', { dataset: { threadScrollFooter: 'true' } });
  const box = makeEl('div', { dataset: { composerPlacement: 'thread' }, rect: { left: 0, top: 0, right: 736, bottom: 98, width: 736, height: 98 } });
  const footer = makeEl('div', { rect: { left: 10, top: 50, right: 726, bottom: 78, width: 716, height: 28 } });
  const leadBtn = makeEl('button', { rect: { left: 20, top: 52, right: 120, bottom: 76, width: 100, height: 24 } });
  const trailing = makeEl('div', { dataset: { composerTrailingControls: 'true' }, rect: { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 } });
  const modelBtn = makeEl('button', { dataset: { selectedReasoningEffort: 'high' }, rect: { left: 530, top: 52, right: 690, bottom: 76, width: 160, height: 24 } });
  trailing.append(modelBtn);
  footer.append(leadBtn, trailing);
  box.append(footer);
  footerWrap.append(aboveConv, box);
  page.append(footerWrap);
  root.append(sidebarRow, page);

  const sent = [];
  class NoopObserver { observe() {} disconnect() {} unobserve() {} }
  const doc = {
    getElementById: id => id === 'root' ? root : null,
    createElement: tag => makeEl(tag),
    createElementNS: (_ns, tag) => makeEl(tag),
    createDocumentFragment: () => Object.assign(makeEl('frag'), { _frag: true }),
    hidden: false,
    title: 'Thread',
  };
  const ctx = {
    win: { addEventListener() {}, location: { origin: 'app://-' } },
    doc,
    de: { lang: 'zh-CN' },
    location: { pathname: '/index.html', search: '' },
    config: { enabled: true, tokenStats: true, tokenStyle: 'tube', tokenWarnAt: 80, language: 'zh-CN' },
    disposed: false,
    listen() {},
    inactiveSurface: () => false,
    sendHost: payload => sent.push(payload),
    effects: null,
    dock: null,
    el: (tag, cls, ...children) => { const n = makeEl(tag); n.className = cls; n.append(...children); return n; },
    setAttr: (n, k, v) => v == null ? n.removeAttribute(k) : n.setAttribute(k, v),
    text: zh => zh,
    icon: () => makeEl('svg'),
    patchConfig() {},
    mode: () => 'dark',
    moving: () => false,
    MutationObserver: NoopObserver,
    ResizeObserver: NoopObserver,
    requestAnimationFrame: () => 1,
    cancelAnimationFrame() {},
    setTimeout,
    clearTimeout,
    URLSearchParams,
    performance,
  };
  const stats = vm.runInNewContext(source + '\nmountTokenStats()', ctx);
  stats.apply(box, page);
  assert.equal(sent.at(-1).threadId, '01a29706-5c3d-7901-833d-68d2b45c8312');
  assert.equal(sent.at(-1).isHome, false);
  // Display:contents trailing has 0x0 outer rect, so avail uses inner modelBtn (530 - 120 - 10 = 400 -> full).
  const pill = footer.querySelector('button');
  assert.equal(footer.children[1].getAttribute('data-compact'), null);

  // Shrink available space by moving modelBtn left (260 - 120 - 10 = 130 -> 'mid').
  Object.assign(modelBtn, { getBoundingClientRect: () => ({ left: 260, top: 52, right: 690, bottom: 76, width: 430, height: 24 }) });
  stats.apply(box, page);
  assert.equal(footer.children[1].getAttribute('data-compact'), 'mid');

  // When only client-new-thread placeholder exists (no page marker), never leak placeholder UUID.
  aboveConv.remove();
  stats.apply(box, page);
  assert.equal(sent.at(-1).threadId, '');
});

test('v0.4.0 runtime merges Linux/menu/caret updates and scales tokenStats geometry under CSS zoom', () => {
  const { script } = compileRuntimeBundle(createDefaultConfig());
  for (const symbol of [
    'syncThreadFade',
    'currentCSSZoom',
    '--app-color-background-application-menu',
    '--color-codex-application-menu',
    'iconRepair === \'unsupported\'',
    'mountTokenStats',
    'mountHomeHeatmap',
  ]) {
    assert.equal(script.includes(symbol), true, `Missing v0.4.0 runtime symbol: ${symbol}`);
  }

  const source = fs.readFileSync(new URL('../src/runtime/token-stats.js', import.meta.url), 'utf8');
  let curWidth = 850;
  const makeEl = (tag = 'div', { attrs = {}, dataset = {}, rect } = {}) => {
    const listeners = {};
    const node = {
      tagName: tag.toUpperCase(),
      attributes: { ...attrs },
      dataset: { ...dataset },
      children: [],
      parentElement: null,
      isConnected: true,
      style: {},
      className: '',
      scrollWidth: 0,
      clientWidth: 0,
      currentCSSZoom: 1,
      get nextElementSibling() {
        const list = this.parentElement?.children || [];
        return list[list.indexOf(this) + 1] || null;
      },
      get firstElementChild() { return this.children[0] || null; },
      get childElementCount() { return this.children.length; },
      getAttribute(k) { return Object.hasOwn(this.attributes, k) ? this.attributes[k] : null; },
      setAttribute(k, v) { this.attributes[k] = String(v); },
      removeAttribute(k) { delete this.attributes[k]; },
      hasAttribute(k) { return Object.hasOwn(this.attributes, k); },
      getBoundingClientRect() { return typeof rect === 'function' ? rect() : { ...(rect || { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }) }; },
      addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
      trigger(type, ev = { preventDefault() {}, stopPropagation() {} }) { for (const fn of listeners[type] || []) fn(ev); },
      remove() {
        if (!this.parentElement) return;
        this.parentElement.children = this.parentElement.children.filter(c => c !== this);
        this.parentElement = null;
      },
      append(...items) {
        for (const it of items) {
          if (!it || typeof it === 'string') continue;
          if (it._frag) { this.append(...it.children); continue; }
          it.parentElement = this;
          this.children.push(it);
        }
      },
      insertBefore(it, ref) {
        it.parentElement = this;
        const idx = this.children.indexOf(ref);
        if (idx >= 0) this.children.splice(idx, 0, it);
        else this.children.push(it);
      },
      replaceChildren(...items) { this.children = []; this.append(...items); },
      matches(sel) {
        return sel.split(',').some(part => {
          const s = part.trim();
          if (s === '[data-composer-trailing-controls]') return 'composerTrailingControls' in this.dataset;
          if (s === '[data-selected-reasoning-effort]') return 'selectedReasoningEffort' in this.dataset;
          if (s === 'button') return this.tagName === 'BUTTON';
          return false;
        });
      },
      closest() { return null; },
      contains(target) {
        for (let cur = target; cur; cur = cur.parentElement) if (cur === this) return true;
        return false;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = cur => {
          for (const c of cur.children) {
            if (c.matches(sel)) out.push(c);
            walk(c);
          }
        };
        walk(this);
        return out;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    };
    return node;
  };

  const body = makeEl('body');
  const box = makeEl('div', {
    dataset: { composerPlacement: 'thread' },
    rect: () => ({ left: 0, top: 0, right: curWidth, bottom: 120, width: curWidth, height: 120 }),
  });
  box.currentCSSZoom = 1.25;
  const footer = makeEl('div', { rect: { left: 10, top: 50, right: 840, bottom: 80, width: 830, height: 30 } });
  const leadBtn = makeEl('button', { rect: { left: 20, top: 52, right: 120, bottom: 76, width: 100, height: 24 } });
  const trailing = makeEl('div', { dataset: { composerTrailingControls: 'true' }, rect: { left: 700, top: 52, right: 820, bottom: 76, width: 120, height: 24 } });
  footer.append(leadBtn, trailing);
  box.append(footer);
  const page = makeEl('main', { attrs: { 'data-app-shell-active-page': 'true' } });
  page.append(box);

  let popoverEl = null;
  const rafQueue = [];
  class NoopObserver { observe() {} disconnect() {} unobserve() {} }
  const doc = {
    body,
    getElementById: () => null,
    createElement(tag) {
      if (tag === 'section') {
        popoverEl = makeEl('section', { rect: { left: 0, top: 0, right: 500, bottom: 400, width: 500, height: 400 } });
        popoverEl.currentCSSZoom = 1.25;
        return popoverEl;
      }
      return makeEl(tag, { rect: { left: 785, top: 600, right: 875, bottom: 630, width: 90, height: 30 } });
    },
    createElementNS: (_ns, tag) => makeEl(tag),
    createDocumentFragment: () => Object.assign(makeEl('frag'), { _frag: true }),
    hidden: false,
    title: 'Thread',
  };
  const ctx = {
    win: { addEventListener() {}, location: { origin: 'app://-' } },
    doc,
    de: { lang: 'zh-CN' },
    location: { pathname: '/index.html', search: '' },
    innerWidth: 1000,
    innerHeight: 800,
    config: { enabled: true, tokenStats: true, tokenStyle: 'tube', tokenWarnAt: 80, language: 'zh-CN' },
    disposed: false,
    listen() {},
    inactiveSurface: () => false,
    sendHost() {},
    effects: null,
    dock: null,
    el: (tag, cls, ...children) => { const n = makeEl(tag); n.className = cls; n.append(...children); return n; },
    setAttr: (n, k, v) => v == null ? n.removeAttribute(k) : n.setAttribute(k, v),
    text: zh => zh,
    icon: () => makeEl('svg'),
    patchConfig() {},
    mode: () => 'dark',
    moving: () => false,
    MutationObserver: NoopObserver,
    ResizeObserver: NoopObserver,
    requestAnimationFrame: fn => { rafQueue.push(fn); return rafQueue.length; },
    cancelAnimationFrame() {},
    setTimeout,
    clearTimeout,
    URLSearchParams,
    performance,
  };

  const stats = vm.runInNewContext(source + '\nmountTokenStats()', ctx);
  stats.apply(box, page);
  const pill = footer.children[1];
  // Under 1.25 zoom, 850px box corresponds to 680 CSS px -> full width; 687.5px -> 550 CSS px -> 'tight'.
  assert.equal(pill.getAttribute('data-compact'), null);
  curWidth = 687.5;
  stats.apply(box, page);
  assert.equal(pill.getAttribute('data-compact'), 'tight');

  pill.trigger('click');
  while (rafQueue.length) rafQueue.shift()();
  assert.equal(popoverEl.style.maxWidth, '776px');
  assert.equal(popoverEl.style.left, '300px');
  assert.equal(popoverEl.style.top, '148px');
});
