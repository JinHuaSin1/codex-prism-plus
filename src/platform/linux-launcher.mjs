/* Codex Prism · GPL-3.0-only · Per-user Linux desktop and XDG autostart · Modified 2026-12-21. */
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertNoSymlink, atomicWriteFileSync, ensureDataDirs, getPaths } from '../config/store.mjs';
import { probeCodexPackageSync } from './codex-env.mjs';
import { configHome } from './linux-codex.mjs';

const cli = fileURLToPath(new URL('../../bin/codex-prism.mjs', import.meta.url));
const marker = 'X-Codex-Prism-Managed';
const startupKeys = ['Hidden', 'X-GNOME-Autostart-enabled'];

function entries() {
  const data = process.env.XDG_DATA_HOME;
  const dir = data && path.isAbsolute(data) ? data : path.join(os.homedir(), '.local', 'share');
  return {
    shortcutPath: path.join(dir, 'applications', 'codex-prism.desktop'),
    autostartPath: path.join(configHome(), 'autostart', 'codex-prism-daemon.desktop'),
  };
}

// Desktop Entry string escapes are decoded before Exec argument quoting
// and field codes. Never interpolate paths into a shell command.
function quote(arg) {
  if (/[\r\n\0]/.test(arg)) throw Error('Invalid desktop entry path');
  const escaped = arg.replace(/["`$\\]/g, '\\$&').replaceAll('\\', '\\\\').replaceAll('%', '%%');
  return '"' + escaped + '"';
}

function desktop(name, command, pkg, preferences = []) {
  const args = [process.execPath, cli, command];
  if (process.env.PRISM_CODEX_DIR) args.unshift('/usr/bin/env', 'PRISM_CODEX_DIR=' + pkg.installLocation);
  return [
    '[Desktop Entry]', 'Type=Application', marker + '=true', 'Name=' + name,
    'Exec=' + args.map(quote).join(' '), 'Icon=' + pkg.icon,
    'Terminal=false', 'Categories=Development;', ...preferences, '',
  ].join('\n');
}

function managedEntry(file, { installing = false } = {}) {
  assertNoSymlink(file);
  if (!fs.existsSync(file)) return null;
  const fields = new Map();
  let inEntry = false;
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('[')) inEntry = line === '[Desktop Entry]';
    const eq = line.indexOf('=');
    if (inEntry && eq > 0) fields.set(line.slice(0, eq).trim(), line.slice(eq + 1).trim());
  }
  if (fields.get(marker) === 'true') return fields;
  if (installing) throw Error('Unmanaged desktop entry: ' + file);
  return null;
}

function autostartEnabled(entry) {
  return !!entry && entry.get('Hidden') !== 'true' && entry.get('X-GNOME-Autostart-enabled') !== 'false';
}

export function getScheduledTaskStatus() {
  const { shortcutPath, autostartPath } = entries();
  const entry = managedEntry(autostartPath);
  return { exists: !!entry, autostartEnabled: autostartEnabled(entry), shortcutInstalled: !!managedEntry(shortcutPath), autostartPath };
}

function requirePackage() {
  const pkg = probeCodexPackageSync({ force: true });
  if (!pkg.ok) throw Error(pkg.error);
  return pkg;
}

export function installEntrypoints() {
  const pkg = requirePackage();
  const files = entries();
  managedEntry(files.shortcutPath, { installing: true });
  const previous = managedEntry(files.autostartPath, { installing: true });
  // Only carry over explicit booleans. Always regenerate Exec and the package paths.
  const preferences = startupKeys.filter(key => ['true', 'false'].includes(previous?.get(key)))
    .map(key => key + '=' + previous.get(key));
  atomicWriteFileSync(files.shortcutPath, desktop('Codex (Prism)', 'launch', pkg));
  atomicWriteFileSync(files.autostartPath, desktop('Codex Prism Daemon', 'daemon', pkg, preferences));
  return { ...files, autostartRegistered: true, codexVersion: pkg.version };
}

export function uninstallEntrypoints({ purge = false } = {}) {
  const paths = getPaths();
  const removed = [];
  for (const file of Object.values(entries())) {
    if (managedEntry(file)) {
      fs.unlinkSync(file);
      removed.push(file);
    }
  }
  assertNoSymlink(paths.root);
  if (purge) {
    fs.rmSync(paths.root, { recursive: true, force: true });
    removed.push(paths.root);
  } else {
    for (const file of [paths.stateFile, paths.pidFile, paths.stopFlagFile, paths.logFile]) {
      if (fs.existsSync(file)) {
        fs.unlinkSync(file);
        removed.push(file);
      }
    }
  }
  return { removed, purged: purge };
}

async function detached(executable, args) {
  const child = spawn(executable, args, { detached: true, stdio: 'ignore' });
  await once(child, 'spawn');
  child.unref();
  return child.pid;
}

export function startDaemonDetached() {
  ensureDataDirs();
  return detached(process.execPath, [cli, 'daemon']);
}

// A helper may spawn successfully but exit immediately without opening a display.
// Do not wait for the user to dismiss a working dialog.
export async function startDialog(tool, args) {
  const child = spawn(tool, args, { detached: true, stdio: 'ignore', windowsHide: true });
  await once(child, 'spawn');
  return new Promise(resolve => {
    function finish(ok) {
      clearTimeout(timer);
      child.off('exit', onExit);
      child.unref();
      resolve(ok);
    }
    function onExit(code) { finish(code === 0); }
    const timer = setTimeout(() => finish(true), 800);
    child.once('exit', onExit);
  });
}

async function showRestartNotice(message) {
  const title = 'Codex Prism';
  // A successful spawn can still fail to deliver to the notification service.
  const notice = spawnSync('notify-send', [title, message], { stdio: 'ignore', timeout: 3000, killSignal: 'SIGKILL' });
  if (notice.status === 0) return 'notify-send';
  // The menu entry has Terminal=false. Leave the dialog open independently
  // of the launcher and never issue a quit or restart to the running app.
  for (const [tool, args] of [
    ['zenity', ['--info', '--title', title, '--text', message]],
    ['kdialog', ['--title', title, '--msgbox', message]],
    ['xmessage', ['-center', '-title', title, '-buttons', 'OK:0', message]],
  ]) {
    try {
      if (await startDialog(tool, args)) return tool;
    } catch { /* try the next desktop's dialog helper */ }
  }
  console.error(title + ': ' + message);
  return 'stderr';
}

export async function launchCodexAndEnsureDaemon() {
  const pkg = requirePackage();
  const args = pkg.mainProcessCount ? [] : ['--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0'];
  const launchedPid = await detached(pkg.executable, args);
  await startDaemonDetached();
  if (pkg.bareCodexRunning) {
    const message = 'Save your work, fully quit the desktop app, then reopen Codex (Prism) to enable local debugging.';
    const notification = await showRestartNotice(message);
    return { ok: true, action: 'focused_bare', message, notification };
  }
  return { ok: true, action: pkg.activePort ? 'focused_existing' : 'launched_with_cdp', launchedPid };
}
