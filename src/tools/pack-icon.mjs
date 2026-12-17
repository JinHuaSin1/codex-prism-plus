/* GPL-3.0-only. One readable, offline Windows attachment. No embedded application icons. */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';

const root=fileURLToPath(new URL('../../',import.meta.url));
const {version}=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
const dest=process.argv[2] || path.join(root,'dist','v'+version);
const helper=fs.readFileSync(path.join(root,'src/platform/win-shortcut.ps1'),'utf8').trim();
// Use the very same default Repair action as the installed service. The path to this
// file is passed as data, including when it contains spaces, apostrophes or &.
const cmd=String.raw`@echo off
setlocal DisableDelayedExpansion
title Codex Prism - Start menu icon
set "PRISM_ICON_TOOL=%~f0"
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -NonInteractive -Command "$body=([IO.File]::ReadAllText($env:PRISM_ICON_TOOL) -split '(?m)^# PS-BEGIN\r?$',2)[1]; & ([ScriptBlock]::Create($body))"
set "result=%errorlevel%"
pause
exit /b %result%
# PS-BEGIN
try {
  $status = & {
${helper}
  }
} catch { $status = 'failed' }

$messages = @{
  repaired = @('开始菜单图标已修复。重新打开开始菜单即可查看。','Icon repaired. Reopen Start to see the change.')
  current = @('已使用独立图标，无需再次修复。','The shortcut already uses a local icon.')
  custom = @('已保留自定义图标。','Your custom icon was preserved.')
  missing = @('未找到 Prism 开始菜单快捷方式或启动文件。','Prism shortcut or launcher not found.')
  foreign = @('无法确认快捷方式属于 Prism，已跳过。','Could not confirm this is a Prism shortcut. Skipped.')
  unavailable = @('未找到可用的 Codex 图标。请检查商店版安装。','No usable Codex icon found. Check your Store installation.')
  failed = @('修复失败。请检查文件权限后重试。','Could not repair the icon. Check file permissions and retry.')
}
$lang = if ([Globalization.CultureInfo]::CurrentUICulture.Name -like 'zh*') { 0 } else { 1 }
Write-Host "Codex Prism: $status"
Write-Host $messages[$status][$lang]
if ($status -notin 'repaired','current','custom') { exit 1 }
`.replace(/\r?\n/g,'\r\n');
fs.mkdirSync(dest,{recursive:true});
const out=path.join(dest,'Repair-Prism-Icon.cmd');
fs.writeFileSync(out,cmd,{flag:'wx'});
console.log(path.basename(out),createHash('sha256').update(cmd).digest('hex'));
