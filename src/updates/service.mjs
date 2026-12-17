/* Codex Prism · GPL-3.0-only · Two generations, one atomic commit. */
import fs from 'node:fs';
import path from 'node:path';
import {assertNoSymlink,atomicWriteFileSync,getPaths} from '../config/store.mjs';
import {BASE_VERSION,compileRuntimeBundle} from '../runtime/bundle-compiler.mjs';
import {compare,LIMIT,verifyPackage} from './release.mjs';
import {latest,latestTag,download} from './github.mjs';

const statusFile=home=>path.join(getPaths(home).root,'ui-update.json');
// Offline escape hatch for a signed UI that fails on a particular host.
// Run with the daemon stopped. Retain the old cache for diagnosis.
export function resetUi(homeDir){
  const file=assertNoSymlink(statusFile(homeDir));
  if(!fs.existsSync(file)) return false;
  const backup=assertNoSymlink(file+'.'+Date.now()+'.bak');
  if(fs.existsSync(backup)) throw Error('Backup already exists');
  fs.renameSync(file,backup);
  return true;
}
const label=slot=>slot?.ui.version||BASE_VERSION;
const CHECK_INTERVAL=6*60*60*1000;
const RETRY_INTERVAL=30*60*1000;
const busy=new Set(['checking','fetching','applying']);
const known=new Set(['rate','denied','unpublished','incompatible','download','expired','recovery','interrupted']);
const timedOut=err=>err?.name==='TimeoutError'||err?.cause?.name==='TimeoutError'||err?.cause?.code==='UND_ERR_CONNECT_TIMEOUT';

export function createUpdater({homeDir,notify=()=>{},request=fetch,verify=verifyPackage,now=Date.now,canAutoCheck=()=>true}={}){
  const file=statusFile(homeDir);
  let active=null,previous=null,canRollback=false,phase='idle',offer=null,job=null;
  let published=null,checkedAt=null,lookup=null,nextCheck=0,commandId=0;
  function slot(raw,expected) {
    const ui=verify(raw,expected);
    if(compare(ui.version,BASE_VERSION)<=0) throw Error('incompatible');
    compileRuntimeBundle(undefined,ui);
    return {raw,ui};
  }
  // A full installation supersedes a stale cache. Never trust stored scripts
  // or even their syntax across launches without checking the signature again.
  try {
    assertNoSymlink(file);
    if(fs.existsSync(file)){
      if(fs.statSync(file).size>4*LIMIT+2048) throw Error('limit');
      const saved=JSON.parse(fs.readFileSync(file,'utf8'));
      if(saved.base===BASE_VERSION && saved.active){
        active=slot(saved.active);
        canRollback=saved.canRollback===true;
        if(canRollback && saved.previous){
          previous=slot(saved.previous);
          if(compare(label(active),label(previous))<=0) throw Error('invalid');
        }
      }
    }
  } catch {
    active=previous=null;canRollback=false;phase='recovery';
  }
  function state(){
    return {phase,base:BASE_VERSION,published,checkedAt,current:label(active),previous:canRollback?label(previous):null,
      available:offer?.version||null,bytes:offer?.size||0,automatic:!!offer?.automatic};
  }
  function update(next,restore=null){
    phase=next;
    notify(state(),restore);
  }
  // Manual checks can join an in-flight poll. Only a confirmed install may fetch an asset.
  function lookupRelease(){
    return lookup??=latest(request).then(asset=>{
      nextCheck=now()+CHECK_INTERVAL;
      return asset;
    },err=>{
      nextCheck=now()+(err.message==='rate'?CHECK_INTERVAL:RETRY_INTERVAL);
      throw err;
    }).finally(()=>{lookup=null;});
  }
  function showRelease(asset,automatic=false){
    checkedAt=now();
    published=asset.version;
    offer=null;
    if(compare(asset.version,label(active))<=0)return update('current');
    offer={...asset,automatic,expires:checkedAt+600000};
    update(asset.tagOnly?'releaseOnly':asset.manual?'incompatible':'available');
  }
  async function checkIfDue(){
    if(lookup || now()<nextCheck || busy.has(phase) || phase==='recovery' || !canAutoCheck())return;
    const before=commandId;
    const relevant=()=>before===commandId && canAutoCheck();
    try {
      const asset=await lookupRelease().catch(async err=>{
        if(err.message!=='rate' || !relevant())throw err;
        return {version:await latestTag(request),manual:true,tagOnly:true};
      });
      // A manual command or opt-out takes precedence over a late background result.
      if(relevant() && !(asset.tagOnly && offer?.version===asset.version))showRelease(asset,true);
    } catch {
      // A failure belongs in Settings only. Never clear a previously discovered release.
      if(relevant() && ['idle','current'].includes(phase))update('autoFailed');
    }
  }
  async function command(entry,msg){
    if(busy.has(phase)||!['check','install','rollback'].includes(msg.action))return;
    commandId++;
    try {
      if(msg.action==='check'){
        offer=null;
        published=null;
        update('checking');
        return showRelease(await lookupRelease());
      }
      let next;
      if(msg.action==='install'){
        if(phase!=='available'||!offer||offer.manual||offer.version!==msg.version) throw Error('expired');
        const asset=offer;
        if(now()>=asset.expires){
          if(!asset.automatic)throw Error('expired');
          // A badge can outlive the ten-minute offer. Reconfirm any changed release.
          update('checking');
          const fresh=await lookupRelease();
          if(['version','id','size','digest'].some(key=>fresh[key]!==asset[key]))return showRelease(fresh);
        }
        update('fetching');
        let raw;
        try { raw=await download(asset,request); }
        catch(err){
          if(timedOut(err)||['integrity','limit','redirect','rate','denied'].includes(err.message)) throw err;
          throw Error('download');
        }
        next=slot(raw,asset.version);
      }else{
        if(!canRollback||msg.version!==label(previous)||msg.current!==label(active)) throw Error('expired');
        next=previous;
      }
      offer=null;
      job={entry,next,rollback:msg.action==='rollback'};
      update('applying');
    } catch(err){
      offer=null;
      update(timedOut(err)?'timeout':known.has(err.message)?err.message:phase==='checking'?'network':'rejected');
    }
  }
  // Only the daemon poll loop may switch bundles. A failed window or save
  // restores every touched session, including the one that failed mid-boot.
  async function apply(entries,activate){
    if(!job)return;
    const {entry,next,rollback}=job;
    job=null;
    const touched=[];
    try {
      if(!entries.includes(entry)) throw Error('interrupted');
      for(const current of entries){
        touched.push(current);
        await activate(current,next?.ui||null);
      }
      const saved={base:BASE_VERSION,active:next?.raw||null,
        previous:rollback?null:active?.raw||null,canRollback:!rollback};
      atomicWriteFileSync(file,JSON.stringify(saved));
      previous=rollback?null:active;
      canRollback=!rollback;
      active=next;
      update(rollback?'rolledBack':'installed',entry);
    } catch {
      let restored=true;
      for(const current of touched){
        try { await activate(current,active?.ui||null); } catch { restored=false; }
      }
      update(restored?'interrupted':'recovery',entry);
    }
  }
  return {command,checkIfDue,apply,state,get ui(){return active?.ui||null;},get pending(){return !!job;}};
}
