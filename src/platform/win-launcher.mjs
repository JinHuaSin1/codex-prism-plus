/**
 * Codex Prism — Windows Silent Entrypoints, Start Menu Shortcut & Scheduled Task Manager
 * Licensed under GPL-3.0-only
 */
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { appendLog, atomicWriteFileSync, ensureDataDirs, getPaths } from '../config/store.mjs';
import { launchCodexViaHelperSync, probeCodexPackageSync } from './codex-env.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const BIN_CLI = path.join(REPO_ROOT, 'bin', 'codex-prism.mjs');
const HELPER_PS1 = path.join(__dirname, 'win-codex-helper.ps1');
const TASK_NAME = 'CodexPrismDaemon';

function getStartMenuShortcutPath() {
  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  return path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Codex (Prism).lnk');
}

const psExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const shortcutScript = path.join(__dirname, 'win-shortcut.ps1');
const runAsync = promisify(execFile);
const shortcutOptions = { encoding:'utf8', timeout:20000, windowsHide:true };

function shortcutArgs(homeDir, mode) {
  return ['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',shortcutScript,'-Mode',mode,
    '-DataRoot',getPaths(homeDir).root,'-ShortcutPath',getStartMenuShortcutPath()];
}

// No file names, paths or command strings from the renderer.
export async function repairShortcutIcon(homeDir = os.homedir()) {
  const {stdout} = await runAsync(psExe, shortcutArgs(homeDir,'Repair'), shortcutOptions);
  return stdout.trim();
}

function runPowerShellInline(scriptText, timeoutMs = 12000) {
  return execFileSync(psExe, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', scriptText], {
    encoding: 'utf8',
    timeout: timeoutMs,
    windowsHide: true,
  });
}

export function buildLaunchPs1Content(nodeExe, cliPath) {
  return `param([switch]$NoWait)
$ErrorActionPreference = 'Stop'
$nodeExe = '${nodeExe.replace(/'/g, "''")}'
$cliPath = '${cliPath.replace(/'/g, "''")}'
$result = & $nodeExe $cliPath launch | Out-String
if ($NoWait -or $LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
$launch = $result | ConvertFrom-Json
if ($launch.ok -eq $true -and $launch.action -ceq 'focused_bare') {
  # Only the interactive Prism shortcut offers a retry. Never wait for a process to exit.
  $message = 'Prism cannot connect yet. If Codex is starting, give it a moment. If Prism is still missing, finish your work, quit Codex from the system tray, then choose Retry to open it with local debugging. Cancel to keep using Codex as is.'
  if ((Get-UICulture).TwoLetterISOLanguageName -eq 'zh') {
    $message = 'Prism 暂时无法连接。如果 Codex 正在启动，请稍候。若仍未恢复，请先完成工作，从系统托盘退出 Codex，再选“重试”以启用本地调试并重开。选“取消”可保持现状。'
  }
  # Retry/Cancel, information icon, default Cancel, above normal windows.
  $buttons = 0x05 -bor 0x40 -bor 0x100 -bor 0x1000
  $retry = 4
  $choice = (New-Object -ComObject WScript.Shell).Popup($message, 120, 'Codex Prism', $buttons)
  if ($choice -eq $retry) {
    & $nodeExe $cliPath launch | Out-Null
    exit $LASTEXITCODE
  }
}
`;
}

export function buildVbsRunner(commandLine) {
  const escaped = commandLine.replace(/"/g, '""');
  return Buffer.from(`\uFEFF' Codex Prism silent launcher (zero console window)\nSet shell = CreateObject("WScript.Shell")\nshell.Run "${escaped}", 0, False\n`, 'utf16le');
}

function buildOfficialFallbackCmd(appId) {
  return `@echo off\r\nrem Launch unmodified official OpenAI Codex without Codex Prism\r\nstart "" explorer.exe "shell:AppsFolder\\${appId}"\r\n`;
}

export function installEntrypoints(homeDir = os.homedir()) {
  const paths = ensureDataDirs(homeDir);
  const pkg = probeCodexPackageSync({ force: true });
  if (!pkg?.ok) {
    throw new Error(`OpenAI.Codex package unavailable: ${pkg?.error || 'unknown'}`);
  }

  const nodeExe = process.execPath;
  const launchPs1 = path.join(paths.root, 'LaunchCodexPrism.ps1');
  atomicWriteFileSync(launchPs1, '\uFEFF'+buildLaunchPs1Content(nodeExe, BIN_CLI));

  // Silent VBS for Start Menu shortcut (launches Codex with CDP + ensures daemon runs)
  const launchCmd = `"${psExe}" -NoLogo -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "${launchPs1}"`;
  atomicWriteFileSync(paths.launcherVbs, buildVbsRunner(launchCmd));

  // Silent VBS for daemon startup (used by Scheduled Task & background respawn)
  const daemonCmd = `"${nodeExe}" "${BIN_CLI}" daemon`;
  atomicWriteFileSync(paths.daemonVbs, buildVbsRunner(daemonCmd));

  // Unmodified official Codex fallback script
  atomicWriteFileSync(paths.officialCmd, buildOfficialFallbackCmd(pkg.appId));

  // Create Start Menu shortcut: Codex (Prism).lnk
  const shortcutPath = getStartMenuShortcutPath();
  const iconStatus = execFileSync(psExe, [...shortcutArgs(homeDir,'Install'),
    '-PackageRoot',pkg.installLocation], shortcutOptions).trim();
  const wscriptExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'wscript.exe');

  // Register user-level logon autostart: try user-scoped Scheduled Task first, fall back to HKCU Run
  let scheduledTaskRegistered = false;
  let registryRunRegistered = false;
  const regTaskPs = `
$userId = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$action = New-ScheduledTaskAction -Execute '${wscriptExe.replace(/'/g, "''")}' -Argument '//B //NoLogo "${paths.daemonVbs.replace(/'/g, "''")}"'
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $userId
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Days 0)
Register-ScheduledTask -TaskName '${TASK_NAME}' -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
`;
  try {
    runPowerShellInline(regTaskPs);
    scheduledTaskRegistered = true;
  } catch (err) {
    appendLog(`User ScheduledTask registration failed (${err?.message || err}); falling back to HKCU Run`, homeDir);
    try {
      const runVal = `"${wscriptExe}" //B //NoLogo "${paths.daemonVbs}"`;
      const regRunPs = `Set-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run' -Name '${TASK_NAME}' -Value '${runVal.replace(/'/g, "''")}'`;
      runPowerShellInline(regRunPs);
      registryRunRegistered = true;
    } catch (regErr) {
      appendLog(`HKCU Run registration failed: ${regErr?.message || regErr}`, homeDir);
    }
  }

  return {
    shortcutPath,
    iconStatus,
    launcherVbs: paths.launcherVbs,
    daemonVbs: paths.daemonVbs,
    officialCmd: paths.officialCmd,
    scheduledTask: TASK_NAME,
    scheduledTaskRegistered,
    registryRunRegistered,
    autostartRegistered: scheduledTaskRegistered || registryRunRegistered,
    packageFamily: pkg.packageFamily,
    codexVersion: pkg.version,
  };
}

export function uninstallEntrypoints({ purge = false } = {}, homeDir = os.homedir()) {
  const paths = getPaths(homeDir);
  const shortcutPath = getStartMenuShortcutPath();
  const removed = [];

  let taskRemoved = false;
  try {
    execFileSync('schtasks.exe', ['/Delete', '/TN', TASK_NAME, '/F'], {
      stdio: 'ignore',
      windowsHide: true,
    });
    taskRemoved = true;
  } catch {}
  try {
    const out = runPowerShellInline(`$t = Get-ScheduledTask -TaskName '${TASK_NAME}' -ErrorAction SilentlyContinue; if ($t) { Unregister-ScheduledTask -TaskName '${TASK_NAME}' -Confirm:$false -ErrorAction Stop; '1' } else { '0' }`);
    if (String(out || '').trim() === '1') taskRemoved = true;
  } catch {}
  if (taskRemoved) removed.push(`ScheduledTask:${TASK_NAME}`);

  try {
    runPowerShellInline(`if (Get-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run' -Name '${TASK_NAME}' -ErrorAction SilentlyContinue) { Remove-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run' -Name '${TASK_NAME}' -ErrorAction Stop }`);
    removed.push(`HKCU_Run:${TASK_NAME}`);
  } catch {}

  if (fs.existsSync(shortcutPath)) {
    try {
      fs.unlinkSync(shortcutPath);
      removed.push(shortcutPath);
    } catch {}
  }

  const runtimeFiles = [
    path.join(paths.root, 'LaunchCodexPrism.ps1'),
    paths.launcherVbs,
    paths.daemonVbs,
    paths.officialCmd,
    paths.stateFile,
    paths.pidFile,
    paths.stopFlagFile,
    paths.logFile,
    path.join(paths.root,'ui-update.json'),
    path.join(paths.root,'heatmap-cache.json'),
    path.join(paths.root,'CodexPrism.ico'),
  ];
  for (const f of runtimeFiles) {
    if (fs.existsSync(f)) {
      try {
        fs.unlinkSync(f);
        removed.push(f);
      } catch {}
    }
  }

  if (purge && fs.existsSync(paths.root)) {
    fs.rmSync(paths.root, { recursive: true, force: true });
    removed.push(paths.root);
  }

  return { removed, purged: Boolean(purge), taskName: TASK_NAME, shortcutPath };
}

export function startDaemonDetached(homeDir = os.homedir()) {
  const paths = ensureDataDirs(homeDir);
  const wscriptExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'wscript.exe');
  if (!fs.existsSync(paths.daemonVbs)) {
    const daemonCmd = `"${process.execPath}" "${BIN_CLI}" daemon`;
    atomicWriteFileSync(paths.daemonVbs, buildVbsRunner(daemonCmd));
  }
  execFileSync(wscriptExe, ['//B', '//NoLogo', paths.daemonVbs], {
    stdio: 'ignore',
    windowsHide: true,
    timeout: 5000,
  });
}

export function launchCodexAndEnsureDaemon(homeDir = os.homedir()) {
  const launchRes = launchCodexViaHelperSync();
  startDaemonDetached(homeDir);
  return launchRes;
}

export function getScheduledTaskStatus() {
  let task = { exists: false };
  try {
    const out = runPowerShellInline(
      `$t = Get-ScheduledTask -TaskName '${TASK_NAME}' -ErrorAction SilentlyContinue; if ($t) { @{ exists=$true; state=[string]$t.State } | ConvertTo-Json -Compress } else { '{"exists":false}' }`
    );
    task = JSON.parse(String(out || '').trim() || '{"exists":false}');
  } catch {}
  let registryRun = false;
  try {
    const out = runPowerShellInline(
      `$v = Get-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run' -Name '${TASK_NAME}' -ErrorAction SilentlyContinue; if ($v) { '1' } else { '0' }`
    );
    registryRun = String(out || '').trim() === '1';
  } catch {}
  return { ...task, registryRun, autostartEnabled: Boolean(task.exists || registryRun) };
}

export { TASK_NAME, HELPER_PS1, getStartMenuShortcutPath };
