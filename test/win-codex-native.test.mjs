/* Codex Prism · GPL-3.0-only · Modified 2026-12-20. Windows update recovery by Ghost1827 (#14). */
/* Codex Prism · GPL-3.0-only · WindowsApps junction path regression guard. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const source = fs.readFileSync(new URL('../src/platform/win-codex-native.cs', import.meta.url), 'utf8');
const helper = fs.readFileSync(new URL('../src/platform/win-codex-helper.ps1', import.meta.url), 'utf8');

test('official-process and port checks share the WindowsApps junction check', () => {
  // Keep this wiring check runnable on non-Windows CI. cross-drive.test.mjs
  // compiles the helper and exercises real junctions and extended paths.
  assert.match(source, /GetFinalPathNameByHandleW/);
  assert.match(source, /FinalImageName\(image\)/);
  assert.match(source, /actual != null && String\.Equals\(actual, FinalImageName\(expected\), StringComparison\.OrdinalIgnoreCase\)/);
  const check = source.slice(source.indexOf('public static bool IsOfficialProcess('));
  assert.match(check, /PackageFamily\(pid\)[\s\S]+QueryFullProcessImageName[\s\S]+MatchesPackageImage\(/);
  assert.match(check, /OfficialMainProcessCount\([\s\S]+IsOfficialProcess\(\(uint\)process\.Id, family\)/);
  assert.match(check, /VerifyPortOwner\([\s\S]+IsOfficialProcess\(pid, family\)/);
});

test('update-attempt detection verifies each process ID against the installed package', () => {
  assert.match(helper, /IsOfficialProcess\(\[uint32\]\$p\.ProcessId, \$family\)/);
  assert.doesNotMatch(helper, /\$p\.ExecutablePath\s+-eq\s+\$exe/);
});

test('recovery launch checks for an existing process or verified port before activation', () => {
  const recovery = helper.slice(helper.indexOf("if ($Action -eq 'recovery-launch')"), helper.indexOf("if ($Action -eq 'launch')"));
  assert.match(recovery, /\$mainCount -gt 0 -or \$detectedPort -gt 0/);
  assert.match(recovery, /action = 'skipped_existing'/);
  assert.ok(recovery.indexOf("action = 'skipped_existing'") < recovery.indexOf('[CodexPrismNative]::Launch'));
  assert.doesNotMatch(recovery, /action = 'focused_bare'/);
});
