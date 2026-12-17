# Codex Prism - GPL-3.0-only. Shared by setup, the dock and the portable repair tool.
param(
  [ValidateSet('Install','Repair')][string]$Mode = 'Repair',
  [string]$DataRoot = (Join-Path $env:USERPROFILE '.codex-prism'),
  [string]$ShortcutPath = (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Codex (Prism).lnk'),
  [string]$PackageRoot
)
$ErrorActionPreference = 'Stop'

function Read-ApplicationIcon {
  param([string]$Root)
  if (!$Root) { return }
  Add-Type -AssemblyName System.Drawing
  foreach ($name in 'app\resources\icon-chatgpt.ico','app\resources\app.ico','app\ChatGPT.exe','app\Codex.exe') {
    $file = Join-Path $Root $name
    if (![IO.File]::Exists($file)) { continue }
    $stream = $null
    $image = $null
    try {
      $stream = [IO.MemoryStream]::new()
      if ($name.EndsWith('.ico')) {
        if ([IO.FileInfo]::new($file).Length -gt 4194304) { continue }
        $bytes = [IO.File]::ReadAllBytes($file)
        $stream.Write($bytes,0,$bytes.Length)
        $stream.Position = 0
        $image = [Drawing.Icon]::new($stream)
      } else {
        $image = [Drawing.Icon]::ExtractAssociatedIcon($file)
        $image.Save($stream)
      }
      if ($image.Width -gt 0) { return ,$stream.ToArray() }
    } catch {
      # A later package layout may still offer the executable's embedded icon.
    } finally {
      if ($image) { $image.Dispose() }
      if ($stream) { $stream.Dispose() }
    }
  }
}

function Save-Icon([string]$Path, [byte[]]$Bytes) {
  $temp = "$Path.$([guid]::NewGuid().ToString('N')).tmp"
  try {
    [IO.File]::WriteAllBytes($temp,$Bytes)
    if ([IO.File]::Exists($Path)) {
      [IO.File]::Replace($temp,$Path,"$temp.bak")
    } else {
      [IO.File]::Move($temp,$Path)
    }
  } finally {
    [IO.File]::Delete($temp)
    [IO.File]::Delete("$temp.bak")
  }
}

function Set-PrismShortcut {
  $launcher = Join-Path $DataRoot 'LaunchCodexPrism.vbs'
  $icon = Join-Path $DataRoot 'CodexPrism.ico'
  $exe = Join-Path $env:SystemRoot 'System32\wscript.exe'
  $arguments = '//B //NoLogo "' + $launcher + '"'
  $exists = [IO.File]::Exists($ShortcutPath)
  if (![IO.File]::Exists($launcher) -or (!$exists -and $Mode -eq 'Repair')) { return 'missing' }
  foreach ($path in $DataRoot,$icon,$launcher,$ShortcutPath,[IO.Path]::GetDirectoryName($ShortcutPath)) {
    if ((Test-Path -LiteralPath $path) -and ([IO.File]::GetAttributes($path) -band [IO.FileAttributes]::ReparsePoint)) {
      return 'foreign'
    }
  }
  $shell = New-Object -ComObject WScript.Shell
  $link = $shell.CreateShortcut($ShortcutPath)
  if ($exists -and ($link.TargetPath -ne $exe -or $link.Arguments -ne $arguments)) { return 'foreign' }
  $location = $link.IconLocation
  # Prism 0.1-0.3.2 stored the absolute path of the Store package at setup time.
  $legacy = '\\OpenAI\.Codex_[^\\]+\\app\\(ChatGPT\.exe|Codex\.exe|resources\\(app|icon-chatgpt)\.ico),\s*0$'
  if ($exists -and $location -and $location -ne ',0' -and $location -ne "$icon,0" -and $location -notmatch $legacy) {
    return 'custom'
  }
  if (!$PackageRoot) {
    $PackageRoot = (Get-AppxPackage -Name OpenAI.Codex | Sort-Object Version -Descending | Select-Object -First 1).InstallLocation
  }
  $bytes = Read-ApplicationIcon $PackageRoot
  if (!$bytes -and $Mode -eq 'Repair') { return 'unavailable' }
  if ($bytes) {
    $matchesSource = [IO.File]::Exists($icon) -and [IO.FileInfo]::new($icon).Length -eq $bytes.Length -and
      [Linq.Enumerable]::SequenceEqual([IO.File]::ReadAllBytes($icon),[byte[]]$bytes)
    if ($matchesSource -and $location -eq "$icon,0" -and $Mode -eq 'Repair') { return 'current' }
    if (!$matchesSource) { Save-Icon $icon $bytes }
  }
  if ($Mode -eq 'Install') {
    $link.TargetPath = $exe
    $link.Arguments = $arguments
    $link.WorkingDirectory = $DataRoot
    $link.Description = 'OpenAI Codex with Codex Prism (GPL-3.0)'
  }
  if ($bytes) { $link.IconLocation = "$icon,0" }
  $link.Save()
  if (!$bytes) { return 'unavailable' }
  if ($shell.CreateShortcut($ShortcutPath).IconLocation -ne "$icon,0") { throw 'Icon change not saved' }
  return 'repaired'
}

Set-PrismShortcut
