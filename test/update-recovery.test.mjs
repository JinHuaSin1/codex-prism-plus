/* Codex Prism · GPL-3.0-only · Modified 2026-12-20. Windows update recovery by Ghost1827 (#14). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { ARMED_RECOVERY_WINDOW_MS, recovery } from '../src/daemon/update-recovery.mjs';

const bare = { ok: true, bareCodexRunning: true, mainProcessCount: 10, updateAttempt: 'a' };
const exit = { ok: true, mainProcessCount: 0, activePort: 0 };
const clear = { ok: true, mainProcessCount: 0, activePort: 0 };

function harness({ answer = true, latest = clear, time = () => 0 } = {}) {
  const logs = [];
  let prompts = 0, launches = 0, probes = 0;
  const tick = recovery(
    message => logs.push(message),
    async () => { prompts++; return answer; },
    () => { launches++; return { action: 'launched_with_cdp' }; },
    options => { probes++; assert.deepEqual(options, { force: true }); return latest; },
    time,
  );
  return { tick, logs, get prompts() { return prompts; }, get launches() { return launches; }, get probes() { return probes; } };
}

async function arm(tick) {
  tick(bare);
  tick(bare);
  await Promise.resolve();
}

test('accepted recovery launches once after Codex exits inside the 10-minute window', async () => {
  let now = 0;
  const h = harness({ time: () => now });
  await arm(h.tick);
  now = ARMED_RECOVERY_WINDOW_MS - 1;
  h.tick(exit);
  assert.equal(h.prompts, 1);
  assert.equal(h.probes, 1);
  assert.equal(h.launches, 1);
});

test('accepted recovery expires and is cleared at the 10-minute deadline', async () => {
  let now = 0;
  const h = harness({ time: () => now });
  await arm(h.tick);
  now = ARMED_RECOVERY_WINDOW_MS;
  h.tick(exit);
  assert.equal(h.probes, 0);
  assert.equal(h.launches, 0);
  assert.deepEqual(h.logs, ['Prism recovery armed', 'Prism recovery expired']);
});

test('the manual-relaunch race does not invoke launch or focus', async () => {
  const h = harness({ latest: { ok: true, mainProcessCount: 1, activePort: 0 } });
  await arm(h.tick);
  h.tick(exit);
  assert.equal(h.probes, 1);
  assert.equal(h.launches, 0);
  assert.deepEqual(h.logs, ['Prism recovery armed']);
});

test('recovery skips quietly when a verified port reappears before launch', async () => {
  const h = harness({ latest: { ok: true, mainProcessCount: 0, activePort: 43127 } });
  await arm(h.tick);
  h.tick(exit);
  assert.equal(h.launches, 0);
  assert.deepEqual(h.logs, ['Prism recovery armed']);
});

test('recovery fails closed when its immediate pre-launch probe fails', async () => {
  const h = harness({ latest: { ok: false } });
  await arm(h.tick);
  h.tick(exit);
  assert.equal(h.launches, 0);
  assert.deepEqual(h.logs, ['Prism recovery armed', 'Prism recovery check unavailable']);
});

test('declining recovery never probes or launches', async () => {
  const h = harness({ answer: false });
  await arm(h.tick);
  h.tick(exit);
  assert.equal(h.prompts, 1);
  assert.equal(h.probes, 0);
  assert.equal(h.launches, 0);
});

test('a normal bare launch without an update attempt does not prompt', () => {
  const h = harness();
  h.tick({ ...bare, updateAttempt: '' });
  h.tick({ ...bare, updateAttempt: '' });
  assert.equal(h.prompts, 0);
});

test('a connection or a new update attempt invalidates an armed recovery', async () => {
  for (const interrupt of [{ ok: true }, { ...bare, updateAttempt: 'b' }]) {
    const h = harness();
    await arm(h.tick);
    h.tick(interrupt);
    h.tick(exit);
    assert.equal(h.launches, 0);
  }
});

test('an exit before the prompt answer invalidates that answer', async () => {
  let resolve;
  const logs = [];
  let launches = 0;
  const tick = recovery(message => logs.push(message), () => new Promise(r => { resolve = r; }), () => { launches++; return {}; }, () => clear);
  tick(bare);
  tick(bare);
  tick(exit);
  resolve(true);
  await Promise.resolve();
  assert.equal(launches, 0);
});

test('a launch failure is logged', async () => {
  const logs = [];
  const tick = recovery(message => logs.push(message), async () => true, () => { throw new Error('launch failed'); }, () => clear);
  await arm(tick);
  tick(exit);
  assert.match(logs.at(-1), /Prism recovery failed: launch failed/);
});
