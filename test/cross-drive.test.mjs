/* Codex Prism · GPL-3.0-only · Modified 2026-12-20. Windows update recovery by Ghost1827 (#14). */
/* Codex Prism · GPL-3.0-only · Windows package paths and offline repairs. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';

const windows={skip:process.platform!=='win32'};
const native=fileURLToPath(new URL('../src/platform/win-codex-native.cs',import.meta.url));
function temp(t){
  const parent=fs.realpathSync(os.tmpdir());
  const dir=fs.mkdtempSync(path.join(parent,"Prism 联接 & O'Brien-"));
  t.after(()=>{
    assert.equal(path.dirname(fs.realpathSync(dir)),parent);
    fs.rmSync(dir,{recursive:true,force:true});
  });
  return dir;
}
function verify(root,image,source=native){
  return execFileSync(path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile','-NonInteractive','-Command',`
      $ErrorActionPreference='Stop'
      Add-Type -LiteralPath $env:TEST_NATIVE
      [CodexPrismNative]::ConfigureExecutable('app/ChatGPT.exe')
      [CodexPrismNative]::MatchesPackageImage($env:TEST_ROOT,$env:TEST_IMAGE)
    `],{encoding:'utf8',windowsHide:true,timeout:15000,env:{...process.env,TEST_ROOT:root,TEST_IMAGE:image,TEST_NATIVE:source}}).trim();
}
test('package identity accepts a junction and rejects a different same-named executable',windows,t=>{
  const dir=temp(t),real=path.join(dir,'Package'),alias=path.join(dir,'WindowsApps');
  const rel='app/ChatGPT.exe',other=path.join(dir,'other',rel);
  assert.equal(path.basename(other),path.basename(path.join(real,rel)));
  for(const f of [path.join(real,rel),other]){
    fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,'fixture');
  }
  fs.symlinkSync(real,alias,'junction');
  assert.equal(verify(alias,path.join(real,rel)),'True');
  assert.equal(verify(real,path.toNamespacedPath(path.join(alias,rel))),'True');
  assert.equal(verify(path.toNamespacedPath(alias),path.join(real,rel.toUpperCase())),'True');
  assert.equal(verify(alias,other),'False');
  assert.equal(verify(alias,path.join(dir,'missing',rel)),'False');
});

test('standalone drive repair only replaces a known helper and preserves the original',windows,t=>{
  const home=temp(t),root=path.join(home,'Prism copy'),dest=path.join(root,'src/platform/win-codex-native.cs');
  const data=path.join(home,'.codex-prism'),cli=path.join(root,'bin/codex-prism.mjs');
  for(const folder of [data,path.dirname(dest),path.dirname(cli)])fs.mkdirSync(folder,{recursive:true});
  fs.writeFileSync(cli,'');
  fs.writeFileSync(path.join(root,'package.json'),'{"name":"codex-prism","version":"0.3.5"}');
  fs.writeFileSync(path.join(data,'LaunchCodexPrism.ps1'),"$cliPath = '"+cli.replaceAll("'","''")+"'\r\nthrow 'never run'");
  const tool=path.join(home,'Repair-Prism-Drive.cmd');
  execFileSync(process.execPath,[fileURLToPath(new URL('../src/tools/pack-drive.mjs',import.meta.url)),home],{windowsHide:true});
  const run=()=>execFileSync(process.env.ComSpec,['/d','/c','Repair-Prism-Drive.cmd'],{
    cwd:home,env:{...process.env,USERPROFILE:home},encoding:'utf8',windowsHide:true,timeout:20000,input:'\r\n'});
  fs.writeFileSync(dest,'local edits');
  assert.throws(run,e=>e.status===1 && e.stdout.includes('unrecognized'));
  assert.equal(fs.readFileSync(dest,'utf8'),'local edits');
  const current=fs.readFileSync(native,'utf8').replaceAll('\r\n','\n');
  fs.writeFileSync(dest,current);
  assert.match(run(),/Prism: current/);
  const prior=process.env.PRISM_PREVIOUS_DIR;
  if(!prior)return;
  const legacy=fs.readFileSync(path.join(prior,'src/platform/win-codex-native.cs'),'utf8').replace(/\r?\n/g,'\r\n');
  if(legacy.replaceAll('\r\n','\n')===current)return;
  fs.writeFileSync(dest,legacy);
  assert.match(run(),/Prism: repaired/);
  assert.equal(fs.readFileSync(dest,'utf8').replaceAll('\r\n','\n'),current);
  assert.equal(fs.readFileSync(dest+'.prism-backup','utf8'),legacy);
  assert.match(run(),/Prism: current/);
  assert.equal(fs.readFileSync(dest+'.prism-backup','utf8'),legacy);
});
