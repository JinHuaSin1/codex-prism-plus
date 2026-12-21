// Codex Prism — Windows shortcut recovery (GPL-3.0-only)
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { buildLaunchPs1Content } from '../src/platform/win-launcher.mjs';

// Exercise the generated script with no installed app, dialog, daemon or user profile.
function shortcut(action, choice, { code = 0, retryCode = 0, noWait = false, ok = true } = {}) {
  const script = `
$ProgressPreference = 'SilentlyContinue'
$global:LASTEXITCODE = 0
$global:calls = 0
function MockNode($cli, $command) {
  if ($cli -ne "Prism's CLI" -or $command -ne 'launch') { throw 'unexpected command' }
  $global:calls++
  [Console]::WriteLine('launch')
  $global:LASTEXITCODE = if ($global:calls -eq 1) { ${code} } else { ${retryCode} }
  @{ ok = $${ok}; action = '${action}' } | ConvertTo-Json
}
function New-Object($ComObject) {
  if ($ComObject -ne 'WScript.Shell') { throw 'unexpected COM object' }
  $shell = [pscustomobject]@{}
  $shell | Add-Member ScriptMethod Popup {
    param($message, $seconds, $title, $buttons)
    if (!$message -or $seconds -ne 120 -or $buttons -ne 0x1145) { throw 'unexpected dialog options' }
    [Console]::WriteLine('prompt')
    return ${choice}
  }
  return $shell
}
& {
${buildLaunchPs1Content('MockNode', "Prism's CLI")}
} ${noWait ? '-NoWait' : ''}
exit $LASTEXITCODE`;
  return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand',
    Buffer.from(script, 'utf16le').toString('base64')], {
    encoding: 'utf8', stdio: 'pipe', windowsHide: true, timeout: 15000,
  }).trim().split(/\r?\n/);
}

const windows = { skip: process.platform !== 'win32' };
test('a new launch (including CDP startup) or an existing endpoint needs no prompt', windows, () => {
  for (const action of ['launched_with_cdp', 'focused_existing']) {
    assert.deepEqual(shortcut(action, 4), ['launch']);
  }
});

test('a failed result or a non-waiting shortcut never prompts', windows, () => {
  for (const options of [{ ok: false }, { noWait: true }]) {
    assert.deepEqual(shortcut('focused_bare', 4, options), ['launch']);
  }
});

test('a bare window stays open on Cancel or timeout', windows, () => {
  for (const choice of [2, -1]) {
    assert.deepEqual(shortcut('focused_bare', choice), ['launch', 'prompt']);
  }
});

test('Retry requests exactly one fresh launch even if Codex is still bare', windows, () => {
  assert.deepEqual(shortcut('focused_bare', 4), ['launch', 'prompt', 'launch']);
});

test('launcher errors propagate without another attempt', windows, () => {
  for (const [options, calls] of [[{ code: 7 }, ['launch']], [{ retryCode: 7 }, ['launch', 'prompt', 'launch']]]) {
    assert.throws(() => shortcut('focused_bare', 4, options), (err) => {
      assert.equal(err.status, 7);
      assert.deepEqual(err.stdout.trim().split(/\r?\n/), calls);
      return true;
    });
  }
});
