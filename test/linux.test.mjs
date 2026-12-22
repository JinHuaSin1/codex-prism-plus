/* Codex Prism · GPL-3.0-only · Isolated native Linux desktop checks · Modified 2026-12-21. */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { ownsLinuxPort } from '../src/platform/linux-codex.mjs';
import { readPortFileDetails } from '../src/platform/codex-env.mjs';

import { startDialog } from '../src/platform/linux-launcher.mjs';

test('dialog startup rejects missing helpers, detects early failure and accepts a clean exit', async () => {
  await assert.rejects(startDialog(path.join(os.tmpdir(), 'prism-missing-' + process.pid), []), { code: 'ENOENT' });
  assert.equal(await startDialog(process.execPath, ['-e', 'process.exit(1)']), false);
  assert.equal(await startDialog(process.execPath, ['-e', 'process.exit(0)']), true);
});

const linux = { skip: process.platform !== 'linux' };
const cli = fileURLToPath(new URL('../bin/codex-prism.mjs', import.meta.url));

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-linux-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const root = path.join(home, 'Desktop 100% 中文');
  const env = { ...process.env, HOME: home, PRISM_CODEX_DIR: root,
    XDG_CONFIG_HOME: path.join(home, 'config'), XDG_DATA_HOME: path.join(home, 'data') };
  const run = (...args) => JSON.parse(execFileSync(process.execPath, [cli, ...args],
    { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 20000 }));
  const resources = path.join(root, 'resources');
  fs.mkdirSync(resources, { recursive: true });
  fs.writeFileSync(path.join(resources, 'linux-package-metadata.json'),
    JSON.stringify({ codexAppBrand: 'chatgpt', version: '1.2.3' }));
  return { home, root, env, run };
}

test('Linux validates the desktop package and uses XDG paths without touching unrelated entries', linux, t => {
  const { home, root, env, run } = fixture(t);
  assert.equal(run('doctor').package.ok, false);
  fs.writeFileSync(path.join(root, 'ChatGPT'), '#!/bin/sh\nexit 0\n', { mode: 0o700 });
  const pkg = run('doctor').package;
  assert.equal(pkg.version, '1.2.3');
  assert.equal(pkg.portFile, path.join(env.XDG_CONFIG_HOME, 'Codex', 'DevToolsActivePort'));
  const shortcut = path.join(env.XDG_DATA_HOME, 'applications', 'codex-prism.desktop');
  const autostart = path.join(env.XDG_CONFIG_HOME, 'autostart', 'codex-prism-daemon.desktop');
  fs.mkdirSync(path.dirname(autostart), { recursive: true });
  fs.writeFileSync(autostart, 'unrelated');
  assert.throws(() => run('install'), /Unmanaged desktop entry/);
  assert.equal(fs.existsSync(shortcut), false);
  run('uninstall');
  assert.equal(fs.readFileSync(autostart, 'utf8'), 'unrelated');
  fs.unlinkSync(autostart);

  try {
    const entry = run('install');
    assert.equal(entry.ok, true);
    assert.equal(entry.state.status, 'waiting-for-codex');
    assert.equal(entry.shortcutPath, shortcut);
    assert.equal(entry.autostartPath, autostart);
    assert.match(fs.readFileSync(shortcut, 'utf8'), /Desktop 100%% 中文".*"launch"/);
    assert.match(fs.readFileSync(autostart, 'utf8'), /"daemon"/);
    assert.equal(run('status').installed, true);
    fs.appendFileSync(autostart, 'Hidden=true\n');
    assert.equal(run('status').scheduledTask.autostartEnabled, false);
  } finally {
    run('uninstall');
  }
  assert.equal(fs.existsSync(shortcut), false);
  assert.equal(fs.existsSync(autostart), false);
  assert.equal(fs.existsSync(path.join(home, '.codex-prism', 'config.json')), true);
  run('uninstall', '--purge');
  assert.equal(fs.existsSync(path.join(home, '.codex-prism')), false);
});

test('Linux reinstall refreshes Exec while preserving each desktop autostart preference', linux, t => {
  const { root, run } = fixture(t);
  fs.writeFileSync(path.join(root, 'ChatGPT'), '#!/bin/sh\nexit 0\n', { mode: 0o700 });
  try {
    const { shortcutPath, autostartPath } = run('install');
    assert.equal(run('status').scheduledTask.autostartEnabled, true);
    const stale = fs.readFileSync(autostartPath, 'utf8').replace(/^Exec=.*$/m, 'Exec=/old/path');
    for (const [flags, enabled] of [
      [['Hidden=true'], false],
      [['X-GNOME-Autostart-enabled=false'], false],
      [['Hidden=false', 'X-GNOME-Autostart-enabled=true'], true],
    ]) {
      fs.writeFileSync(autostartPath, stale + flags.join('\r\n') + '\r\n[Desktop Action Other]\r\nHidden=true\r\n');
      assert.equal(run('install').ok, true);
      const entry = fs.readFileSync(autostartPath, 'utf8');
      assert.deepEqual(entry.match(/^(?:Hidden|X-GNOME-Autostart-enabled)=.*$/gm), flags);
      assert.match(entry, /^Exec=.*"daemon"$/m);
      assert.doesNotMatch(entry, /old\/path/);
      assert.doesNotMatch(fs.readFileSync(shortcutPath, 'utf8'), /Hidden=|X-GNOME-Autostart-enabled=/);
      assert.equal(run('status').scheduledTask.autostartEnabled, enabled);
    }
  } finally {
    run('uninstall');
  }
});

test('Linux bare launch shows a dialog when notification delivery is unavailable and keeps the session alive', linux, async t => {
  const { home, root, env, run } = fixture(t);
  // A private executable and matching lock exercise the real /proc check.
  // Its original process stays blocked on stdin until test cleanup.
  const executable = path.join(root, 'ChatGPT');
  fs.copyFileSync('/bin/sh', executable);
  const desktop = spawn(executable, ['-c', 'read line'], { env, stdio: ['pipe', 'ignore', 'ignore'] });
  await once(desktop, 'spawn');
  const profile = path.join(env.XDG_CONFIG_HOME, 'Codex');
  fs.mkdirSync(profile, { recursive: true });
  fs.symlinkSync('linux-host-' + desktop.pid, path.join(profile, 'SingletonLock'));
  env.PATH = path.join(home, 'tools');
  fs.mkdirSync(env.PATH);
  const helper = (name, script) => fs.writeFileSync(path.join(env.PATH, name), '#!/bin/sh\n' + script + '\n', { mode: 0o700 });
  const dialog = path.join(home, 'dialog');
  helper('zenity', 'printf "%s\\n" "$@" > "$HOME/dialog"');
  try {
    assert.equal(run('install').state.status, 'bare-codex-running');
    for (const exit of [null, 1, 0]) {
      if (exit !== null) helper('notify-send', 'exit ' + exit);
      const launch = run('launch');
      assert.equal(launch.action, 'focused_bare');
      assert.equal(launch.notification, exit === 0 ? 'notify-send' : 'zenity');
      if (exit !== 0) {
        for (let i = 0; i < 100 && !fs.existsSync(dialog); i++) await delay(10);
        const shown = fs.readFileSync(dialog, 'utf8');
        assert.match(shown, /--info/);
        assert.match(shown, /Save your work.*fully quit.*reopen Codex \(Prism\)/);
        fs.unlinkSync(dialog);
      }
      assert.equal(run('status').codexEndpoint.reachable, false);
      assert.equal(fs.existsSync(dialog), false);
      assert.equal(process.kill(desktop.pid, 0), true);
    }
    helper('notify-send', 'exit 1');
    helper('zenity', 'exit 1');
    helper('kdialog', 'exit 0');
    assert.equal(run('launch').notification, 'kdialog');
    helper('kdialog', 'exit 2');
    helper('xmessage', 'exit 0');
    assert.equal(run('launch').notification, 'xmessage');
    helper('xmessage', 'exit 1');
    assert.equal(run('launch').notification, 'stderr');
    assert.equal(process.kill(desktop.pid, 0), true);
  } finally {
    desktop.stdin.end();
    run('uninstall');
  }
});

test('Linux checks the profile lock, executable and listening socket, not just a port file', linux, async t => {
  const { home } = fixture(t);
  const pkg = { ok: true, profileDir: home, executable: fs.realpathSync(process.execPath) };
  const server = net.createServer();
  t.after(() => server.close());
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  const file = path.join(home, 'DevToolsActivePort');
  fs.writeFileSync(file, port + '\n/devtools/browser/test\n');
  assert.equal(readPortFileDetails(file).port, port);
  assert.equal(ownsLinuxPort(port, pkg), false);
  const lock = path.join(home, 'SingletonLock');
  fs.symlinkSync('linux-host-' + process.pid, lock);
  assert.equal(ownsLinuxPort(port, pkg), true);
  assert.equal(ownsLinuxPort(port, { ...pkg, executable: '/wrong/app' }), false);
  fs.symlinkSync(file, file + '.link');
  assert.equal(readPortFileDetails(file + '.link'), null);
  server.close();
  await once(server, 'close');
  assert.equal(ownsLinuxPort(port, pkg), false);
});
