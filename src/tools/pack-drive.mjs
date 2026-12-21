/* Codex Prism · GPL-3.0-only. Build an offline repair for pre-0.3.6 installations. */
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../../',import.meta.url));
const {version}=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
const dest=process.argv[2] || path.join(root,'dist','v'+version);
const code=fs.readFileSync(path.join(root,'src/platform/win-codex-native.cs'),'utf8').replaceAll('\r\n','\n');
const digest=data=>createHash('sha256').update(data).digest('hex');
// The launcher is read as text only. Never run commands from the installation.
// All released v0.2.0–v0.3.5 helpers have the same normalized SHA-256.
const cmd=String.raw`@echo off
setlocal DisableDelayedExpansion
title Codex Prism - Cross-drive repair
set "PRISM_DRIVE_TOOL=%~f0"
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -NonInteractive -Command "$body=([IO.File]::ReadAllText($env:PRISM_DRIVE_TOOL) -split '(?m)^# PS-BEGIN\r?$',2)[1]; & ([ScriptBlock]::Create($body))"
set "result=%errorlevel%"
pause
exit /b %result%
# PS-BEGIN
$ErrorActionPreference = 'Stop'
function Get-PrismDigest([string]$value) {
  $sha = [Security.Cryptography.SHA256]::Create()
  try {
    $bytes = [Text.Encoding]::UTF8.GetBytes($value.Replace([string][char]13+[char]10,[string][char]10))
    return [BitConverter]::ToString($sha.ComputeHash($bytes)).Replace('-','')
  } finally { $sha.Dispose() }
}
function Repair-PrismDrive {
  $launcher = Join-Path $env:USERPROFILE '.codex-prism\LaunchCodexPrism.ps1'
  $root = [IO.Path]::GetDirectoryName($env:PRISM_DRIVE_TOOL)
  if ([IO.File]::Exists($launcher)) {
    $line = [IO.File]::ReadAllLines($launcher) | Where-Object { $_ -cmatch '^\$cliPath = ''(.+)''$' } | Select-Object -First 1
    if (!$line -or $line -cnotmatch '^\$cliPath = ''(.+)''$') { return 'missing' }
    $cli = $Matches[1].Replace("''","'")
    if ($cli -notmatch '^[A-Za-z]:\\.+\\bin\\codex-prism\.mjs$') { return 'missing' }
    $root = [IO.Path]::GetDirectoryName([IO.Path]::GetDirectoryName($cli))
    if (![IO.File]::Exists($cli)) { $root = [IO.Path]::GetDirectoryName($env:PRISM_DRIVE_TOOL) }
  }
  $package = Join-Path $root 'package.json'
  $file = Join-Path $root 'src\platform\win-codex-native.cs'
  if (![IO.File]::Exists($package) -or ![IO.File]::Exists($file) -or ![IO.File]::Exists((Join-Path $root 'bin\codex-prism.mjs'))) { return 'missing' }
  if (([IO.File]::ReadAllText($package) | ConvertFrom-Json).name -cne 'codex-prism') { return 'unrecognized' }
  $info = Get-Item -LiteralPath $file -Force
  if ($info.Length -gt 65536 -or ($info.Attributes -band [IO.FileAttributes]::ReparsePoint)) { return 'unrecognized' }
  $before = Get-PrismDigest ([IO.File]::ReadAllText($file))
  $target = '${digest(code)}'
  if ($before -eq $target) { return 'current' }
  if ($before -ne '90b98e0eb51221c5ce2b7112e5f63f2e807a1683a7ea58d9c34017308879dae1') { return 'unrecognized' }
  $backup = $file+'.prism-backup'
  if (Test-Path -LiteralPath $backup) { return 'backup' }
  $body = @'
${code}
'@
  if ((Get-PrismDigest $body) -ne $target) { return 'failed' }
  $tmp = $file+'.'+[Guid]::NewGuid().ToString('N')+'.tmp'
  try {
    [IO.File]::WriteAllText($tmp,$body.Replace([string][char]13+[char]10,[string][char]10))
    if ((Get-PrismDigest ([IO.File]::ReadAllText($tmp))) -ne $target) { return 'failed' }
    if ((Get-PrismDigest ([IO.File]::ReadAllText($file))) -ne $before) { return 'unrecognized' }
    [IO.File]::Replace($tmp,$file,$backup)
    return 'repaired'
  } finally { if ([IO.File]::Exists($tmp)) { [IO.File]::Delete($tmp) } }
}
try { $status = Repair-PrismDrive } catch { $status = 'failed' }
$messages = @{
  repaired = @('修复成功，原文件已备份。稍等几秒，若未连接请重新打开 Codex (Prism)。','Repaired and backed up. Allow a few seconds, then reopen Codex (Prism) if needed.')
  current = @('已支持跨盘安装，无需修复。','Already supported. No change needed.')
  missing = @('未定位到 Prism，请将此工具放在 Prism 的 package.json 旁再次运行。','Place this tool next to the installed Prism package.json and try again.')
  unrecognized = @('已保留无法识别或已修改的文件。请使用完整安装包。','Unrecognized or customized install preserved. Use the full package.')
  backup = @('已有备份，已停止。请保留备份并使用完整安装包。','Existing backup preserved. Use the full package.')
  failed = @('修复未完成。请检查权限或使用完整安装包。','Repair failed. Check permissions or use the full package.')
}
$i = if ([Globalization.CultureInfo]::CurrentUICulture.Name -like 'zh*') { 0 } else { 1 }
Write-Host "Codex Prism: $status"
Write-Host $messages[$status][$i]
if ($status -notin 'repaired','current') { exit 1 }
`.replace(/\r?\n/g,'\r\n');
fs.mkdirSync(dest,{recursive:true});
const out=path.join(dest,'Repair-Prism-Drive.cmd');
fs.writeFileSync(out,cmd,{flag:'wx'});
console.log(path.basename(out),digest(cmd));
