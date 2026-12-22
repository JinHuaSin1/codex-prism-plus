/* Codex Prism · GPL-3.0-only · Linux desktop package and listener checks. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function configHome() {
  const dir = process.env.XDG_CONFIG_HOME;
  return dir && path.isAbsolute(dir) ? dir : path.join(os.homedir(), '.config');
}

export function linuxProfile() {
  const profileDir = path.join(configHome(), 'Codex');
  return { profileDir, portFile: path.join(profileDir, 'DevToolsActivePort') };
}

// Use the packaged desktop binary, never "codex" on PATH (usually the CLI).
function linuxPackage() {
  const override = process.env.PRISM_CODEX_DIR;
  const roots = override ? [override] : ['/usr/lib/chatgpt', '/usr/lib/codex'];
  for (const root of roots) {
    if (!path.isAbsolute(root)) continue;
    try {
      const installLocation = fs.realpathSync(root);
      const resources = path.join(installLocation, 'resources');
      const meta = JSON.parse(fs.readFileSync(path.join(resources, 'linux-package-metadata.json'), 'utf8'));
      const name = meta.codexAppBrand === 'chatgpt' ? 'ChatGPT' : meta.codexAppBrand === 'codex' ? 'Codex' : null;
      if (!name || !meta.version) continue;
      const executable = path.join(installLocation, name);
      if (!fs.lstatSync(executable).isFile()) continue;
      fs.accessSync(executable, fs.constants.X_OK);
      return { ok: true, packageFamily: 'Codex', icon: meta.codexAppBrand, version: meta.version,
        installLocation, executable, ...linuxProfile() };
    } catch { /* not an available desktop package */ }
  }
  return { ok: false, error: 'Linux desktop package not found. Set PRISM_CODEX_DIR to its absolute installation directory.' };
}

// Chromium's per-profile SingletonLock points to hostname-pid. It is only a
// hint. Confirm the UID and the actual executable before trusting that PID.
function profileProcess(pkg) {
  if (!pkg.ok) return null;
  try {
    const lock = fs.readlinkSync(path.join(pkg.profileDir, 'SingletonLock'));
    const pid = /-([1-9]\d*)$/.exec(lock)?.[1];
    if (!pid) return null;
    const proc = '/proc/' + pid;
    if (fs.statSync(proc).uid !== process.getuid() || fs.readlinkSync(proc + '/exe') !== pkg.executable) return null;
    return proc;
  } catch { return null; }
}

export function ownsLinuxPort(port, pkg = linuxPackage()) {
  const proc = profileProcess(pkg);
  if (!proc) return false;
  try {
    // /proc/net/tcp stores the IPv4 loopback address in host byte order.
    const loopback = os.endianness() === 'LE' ? '0100007F:' : '7F000001:';
    const address = loopback + port.toString(16).toUpperCase().padStart(4, '0');
    const listeners = fs.readFileSync('/proc/net/tcp', 'utf8').split('\n')
      .map(line => line.trim().split(/\s+/))
      .filter(cols => cols[1] === address && cols[3] === '0A' && Number(cols[7]) === process.getuid());
    if (listeners.length !== 1) return false;
    const socket = 'socket:[' + listeners[0][9] + ']';
    return fs.readdirSync(proc + '/fd').some(fd => {
      try { return fs.readlinkSync(proc + '/fd/' + fd) === socket; }
      catch { return false; } // descriptor closed during enumeration
    });
  } catch { return false; }
}

export function probeLinuxPackage(readPort) {
  const pkg = linuxPackage();
  if (!pkg.ok) return pkg;
  const running = Boolean(profileProcess(pkg));
  const port = running && readPort(pkg.portFile)?.port;
  const activePort = port && ownsLinuxPort(port, pkg) ? port : 0;
  return { ...pkg, activePort, mainProcessCount: Number(running), bareCodexRunning: running && !activePort };
}
