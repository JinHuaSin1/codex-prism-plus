/* Codex Prism · GPL-3.0-only · Modified 2026-12-20. Windows update recovery by Ghost1827 (#14). */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { launchCodexForRecoverySync, probeCodexPackageSync } from '../platform/codex-env.mjs';

export const ARMED_RECOVERY_WINDOW_MS = 10 * 60 * 1000;

async function promptForRecovery() {
  const script = `
    if ((Get-UICulture).TwoLetterISOLanguageName -eq 'zh') {
      $message = 'Codex 更新后，Prism 暂时无法连接。是否在你下次从托盘退出 Codex 后自动重开一次？请先保存工作。选择“是”后，请在 10 分钟内从托盘退出 Codex。选择“否”或 90 秒不操作将跳过本次恢复。'
    }
    else {
      $message = 'Prism cannot connect after a Codex update. Reopen Codex once after you quit from the tray? Save your work first. After choosing Yes, quit Codex from the tray within 10 minutes. No or a 90-second timeout skips recovery.'
    }
    (New-Object -ComObject WScript.Shell).Popup($message, 90, 'Codex Prism', 0x124)
  `;
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  const { stdout } = await promisify(execFile)('powershell.exe',
    ['-NoProfile', '-EncodedCommand', encoded], { windowsHide: true, timeout: 100000 });
  return stdout.trim() === '6';
}

// Polling continues while the user decides. Ignore replies for an obsolete attempt.
export function recovery(
  log,
  ask = promptForRecovery,
  launch = launchCodexForRecoverySync,
  probe = probeCodexPackageSync,
  now = Date.now,
) {
  const seen = new Set();
  let pending = null;
  return info => {
    if (!info?.ok) return;
    if (pending?.armed && now() >= pending.expiresAt) {
      pending = null;
      log('Prism recovery expired');
    }
    const key = info.bareCodexRunning && info.mainProcessCount > 0 && info.updateAttempt;
    if (!key) {
      const run = pending?.armed && info.mainProcessCount === 0 && info.activePort === 0;
      pending = null;
      if (run) {
        try {
          const current = probe({ force: true });
          if (!current?.ok) {
            log('Prism recovery check unavailable');
            return;
          }
          if (current.mainProcessCount > 0 || current.activePort > 0) return;
          log('Prism recovery: ' + launch().action);
        } catch (err) {
          log('Prism recovery failed: ' + err.message);
        }
      }
      return;
    }

    // Require a second bare probe to give the debug endpoint time to start.
    if (pending?.key !== key) {
      pending = { key, armed: false };
      return;
    }
    if (seen.has(key)) return;
    seen.add(key);
    const attempt = pending;
    ask().then(ok => {
      if (pending !== attempt) return;
      attempt.armed = Boolean(ok);
      if (attempt.armed) attempt.expiresAt = now() + ARMED_RECOVERY_WINDOW_MS;
      log('Prism recovery ' + (ok ? 'armed' : 'skipped'));
    }).catch(err => log('Prism prompt failed: ' + err.message));
  };
}
