/* Codex Prism · GPL-3.0-only
 * One passive view of the current turn. No click handlers on the app's
 * controls, no reading messages, no simulated sends or approvals. */
// A monotonic clock with a common epoch for the main and detached windows.
const taskNow=()=>performance.timeOrigin+performance.now();
function mountTaskClocks(isActive,onChange){
  const records=new Map();
  let nodes,channel;
  const valid=id=>typeof id==='string' && /^[\w-]{1,100}$/.test(id);
  const enabled=()=>config.enabled && config.taskIsland && !disposed;
  const plausible=at=>Number.isFinite(at) && at<=taskNow()+1000 && taskNow()-at<7*86400000;
  // Same-origin windows from this daemon only. Exchange fingerprints,
  // time and its source on discovery or correction, never a stream of ticks.
  async function token(id){
    const bytes=new TextEncoder().encode(instance+'\n'+id);
    const hash=await win.crypto.subtle.digest('SHA-256',bytes);
    return Array.from(new Uint8Array(hash,0,16),n=>n.toString(16).padStart(2,'0')).join('');
  }
  function send(record,ask){
    if(channel && record.token)channel.postMessage({turn:record.token,group:record.group,at:record.at,reported:record.reported,ask});
  }
  // A host timestamp beats either window's first observation, even if later.
  // Only compare time order among equally reliable sources.
  function correct(record,at,reported){
    if(record.reported!==reported ? !reported : at>=record.at)return false;
    record.at=at;record.reported=reported;
    onChange(record);
    return true;
  }
  function receive({data}){
    if(!enabled() || !data?.turn || !plausible(data.at) || typeof data.ask!=='boolean' ||
        typeof data.group!=='string' || (data.group && !/^[a-f0-9]{32}$/.test(data.group)))return;
    let match;
    for(const item of records.values()){
      if(item.token!==data.turn)continue;
      // A detached conversation can lack a sidebar. Only a unique UUID
      // can bridge that gap. Never merge two known, different threads.
      if(item.group && data.group ? item.group!==data.group : !taskUUID(item.id))continue;
      if(match)return;
      match=item;
    }
    if(!match)return;
    // A sidebar-free window must retain the owner of an inherited start
    // before it can answer a third window.
    if(!match.group && data.group)match.group=data.group;
    const reported=data.reported===true;
    if(!correct(match,data.at,reported) && data.ask &&
        (match.reported!==reported || match.at<data.at))send(match,false);
  }
  async function connect(record){
    if(!win.BroadcastChannel || !win.crypto?.subtle)return;
    try{
      if(!channel){
        channel=new win.BroadcastChannel('codex-prism:task-clock-v1:'+instance);
        channel.onmessage=receive;
      }
      const key=record.key;
      const [turn,group]=await Promise.all([token(record.id),record.scope?token(record.scope):'']);
      if(!enabled() || records.get(key)!==record)return;
      record.token=turn;record.group=group;
      send(record,true);
    }catch{ /* Local clocks still work when window messaging is unavailable. */ }
  }
  // A UUID can arrive through the page or the start event first. A sidebar
  // row may still be showing the previous thread. Only bind an unambiguous
  // match, and never collapse two distinct owners reported by the host.
  function uniqueTurn(id){
    if(!taskUUID(id))return;
    let match;
    for(const item of records.values())if(item.id===id){
      if(match)return;
      match=item;
    }
    return match;
  }
  function makeRoom(){
    if(records.size<64)return;
    // Closed background views can miss terminal events. Evict a notification
    // with no visible turn first, never the currently displayed task.
    let oldest;
    for(const item of records.values()){
      if(isActive(item))continue;
      if(!item.seen){records.delete(item.key);return;}
      oldest??=item;
    }
    if(oldest)records.delete(oldest.key);
  }
  function remember(scope,id,at,{fromHost=false,reported=false}={}){
    const key=scope+'/'+id;
    let record=records.get(key);
    if(!record){
      const match=uniqueTurn(id);
      if(match && (!fromHost || !match.confirmed)){
        record=match;
        if(scope && (fromHost || !record.scope)){
          records.delete(record.key);
          record.key=key;record.scope=scope;
          record.token=record.group=null;
          records.set(key,record);
          connect(record);
        }
      }
    }
    if(!record){
      record={key,scope,id,at,reported};
      makeRoom();
      records.set(key,record);
      connect(record);
    }else if(correct(record,at,reported))send(record,false);
    if(fromHost)record.confirmed=true;
    return record;
  }
  listen(win,'message',event=>{
    const msg=event.data;
    if(msg?.type!=='mcp-notification' || (msg.method!=='turn/started' && msg.method!=='turn/completed') || !enabled() ||
       event.source!==win || event.origin!==win.location.origin)return;
    const {threadId,turnId,turn}=msg.params||{};
    const id=turnId || turn?.id;
    if(!valid(id) || !valid(threadId))return;
    const scope=taskThread(msg.hostId,threadId);
    if(msg.method==='turn/completed'){
      const record=records.get(scope+'/'+id);
      // Keep the visible clock until the host renders its final state.
      if(record && !isActive(record))records.delete(record.key);
      return;
    }
    const raw=turn?.startedAtMs ?? turn?.startedAt;
    const at=Number.isFinite(raw) && raw<1e11?raw*1000:raw;
    const reported=plausible(at);
    remember(scope,id,reported?Math.min(at,taskNow()):taskNow(),{fromHost:true,reported});
  });
  function resolve(box,turn,previous){
    if(!enabled())return previous || {at:taskNow()};
    const id=turn?.closest('[data-content-search-turn-key]')?.dataset.contentSearchTurnKey || turn?.dataset.turnId;
    nodes??=new WeakMap();
    const saved=nodes.get(turn);
    if(saved && saved.id===id && taskUUID(id) && records.get(saved.key)===saved)return saved;
    // The Stop button can appear before its transcript. Carry that provisional
    // start into the first identifiable turn, never into a different one.
    const at=previous && !previous.id?previous.at:taskNow();
    if(!valid(id)){
      if(!turn && !previous){
        // A switch may mount the editor first. Only borrow a start when the
        // selected thread has exactly one unseen host event. Never use that
        // estimate to re-key another turn when the transcript arrives.
        const scope=rowThread(selectedTaskRow(box));
        const starts=scope && [...records.values()].filter(item=>item.scope===scope && item.confirmed && !item.seen);
        if(starts?.length===1)return {id:starts[0].id,at:starts[0].at};
      }
      const fallback=previous || {at};
      if(turn)nodes.set(turn,fallback);
      return fallback;
    }
    const scope=rowThread(selectedTaskRow(box));
    if(!scope && !taskUUID(id)){
      // Short IDs can repeat across chats. Without an owner they belong
      // to this mounted view only, never the shared map or channel.
      const view=taskPage(box,box.closest('main')||box);
      if(saved?.id===id && saved.view===view)return saved;
      const local={id,view,at};
      nodes.set(turn,local);
      return local;
    }
    const record=remember(scope,id,at);
    record.seen=true;
    nodes.set(turn,record);
    return record;
  }
  function finish(record,turn){
    if(record?.key && records.get(record.key)===record)records.delete(record.key);
    if(turn)nodes?.delete(turn);
  }
  function clear(){
    channel?.close();channel=null;
    records.clear();nodes=null;
  }
  return {resolve,finish,clear};
}
function mountTaskFeedback(away = () => false) {
  let box,pane,bar,chip,label,clock,meta,glyph,beam,flowAnim,enter,expiry,clockTimer;
  let live={phase:'idle'}, demo, started=0, stamp='', lastPhase='idle', placed=false;
  const size=new ResizeObserver(position);
  // A first send can replace the home composer with a new thread composer.
  // Remember only its timing. A confirmed running state still gates the effect.
  let intent=-Infinity, timing;
  function setStart(at){
    if(started===at)return;
    started=at;
    if(clock)tick();
  }
  const isActive=record=>record===timing && live.phase==='working';
  const clocks=mountTaskClocks(isActive,record=>{
    if(!demo && isActive(record))setStart(record.at);
  });
  listen(doc,'keydown',e=>{
    if(e.key==='Enter' && !e.shiftKey && !e.isComposing && box?.contains(e.target))intent=performance.now();
  },{capture:true});
  listen(doc,'click',e=>{
    if(box?.contains(e.target) && e.target.closest?.('button:is([type=submit],[aria-label^="发送"],[aria-label^="Send" i])'))intent=performance.now();
  },{capture:true});
  function stopFlow(){
    flowAnim?.cancel();flowAnim=null;
    beam?.remove();beam=null;
  }
  function sweep(end=false){
    stopFlow();
    if(!config.taskFlow || !moving() || !box?.isConnected || doc.hidden || away())return;
    const w=box.offsetWidth,h=box.offsetHeight;
    if(w<40 || h<16)return;
    const ns='http://www.w3.org/2000/svg';
    beam=doc.createElementNS(ns,'svg');
    beam.classList.add('cp-task-flow');
    beam.setAttribute('aria-hidden','true');
    const radius=parseFloat(getComputedStyle(box).borderTopLeftRadius)||18;
    const path=doc.createElementNS(ns,'rect');
    for(const [k,v] of Object.entries({x:1,y:1,width:w-2,height:h-2,rx:radius-1,pathLength:1000})) path.setAttribute(k,v);
    beam.setAttribute('viewBox','0 0 '+w+' '+h);
    beam.setAttribute('preserveAspectRatio','none');
    beam.dataset.finish=String(end);
    beam.append(path.cloneNode(),path.cloneNode(),path.cloneNode(),path);
    box.append(beam);
    // Follow the perimeter from the send corner back toward the stage.
    const from=end?-965:-472,to=end?-1400:-1380;
    flowAnim=beam.animate([
      {strokeDashoffset:String(from),opacity:0},
      {opacity:1,offset:.12},{opacity:1,offset:.8},
      {strokeDashoffset:String(to),opacity:0}
    ],{duration:end?690:1020,easing:'cubic-bezier(.3,.12,.2,1)'});
    const animation=flowAnim;
    animation.onfinish=()=>{if(animation===flowAnim)stopFlow();};
  }
  function position(){
    if(!chip || !pane?.isConnected)return;
    const r=pane.getBoundingClientRect();
    const top=bar?.getBoundingClientRect();
    let x=r.left+r.width/2, y=r.top+22, space=r.width-26;
    if(top?.width && top.height>=31){
      // Keep a clear gap on either side of the header's live controls.
      let left=Math.max(top.left,r.left)+10,right=Math.min(top.right,r.right)-10;
      for(const node of bar.querySelectorAll('button,a,input,h1,[role="button"]')){
        const rect=node.getBoundingClientRect();
        if(!rect.width||rect.bottom<=top.top||rect.top>=top.bottom)continue;
        if(rect.left+rect.width/2<x)left=Math.max(left,rect.right+8);
        else right=Math.min(right,rect.left-8);
      }
      if(right-left>=154){
        space=right-left;
        const margin=Math.min(186,space/2);
        x=Math.max(left+margin,Math.min(right-margin,x));
        y=top.top+top.height/2;
      }else y=top.bottom+20;
    }
    chip.style.left=Math.round(x)+'px';
    chip.style.top=Math.round(y)+'px';
    chip.style.maxWidth=Math.max(60,Math.min(420,space))+'px';
    setAttr(chip,'data-compact',space<288?'':null);
  }
  function dropIsland(){
    clearTimeout(clockTimer);clockTimer=0;
    clearTimeout(expiry);expiry=0;
    enter?.cancel();enter=null;size.disconnect();
    chip?.remove();chip=bar=meta=glyph=label=clock=null;
    stamp='';placed=false;
  }
  function parseElapsedText(raw) {
    if (!raw || raw.length > 32) return -1;
    const s = raw.trim();
    if (!s) return -1;
    // Matches "15分钟 14秒", "1小时 2分钟 3秒", "42秒", "15分 14秒"
    let m = s.match(/^(?:(\d{1,2})\s*(?:小时|时)\s*)?(?:(\d{1,3})\s*(?:分钟|分)\s*)?(?:(\d{1,2})\s*秒)?$/);
    if (m && (m[1] != null || m[2] != null || m[3] != null)) {
      return (Number(m[1] || 0) * 3600) + (Number(m[2] || 0) * 60) + Number(m[3] || 0);
    }
    // Matches "15m 14s", "1h 2m 3s", "42s"
    m = s.match(/^(?:(\d{1,2})\s*h\s*)?(?:(\d{1,3})\s*m\s*)?(?:(\d{1,2})\s*s)?$/i);
    if (m && (m[1] != null || m[2] != null || m[3] != null)) {
      return (Number(m[1] || 0) * 3600) + (Number(m[2] || 0) * 60) + Number(m[3] || 0);
    }
    // Matches "15:14" or "1:02:03"
    m = s.match(/^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})$/);
    if (m) {
      return (Number(m[1] || 0) * 3600) + (Number(m[2]) * 60) + Number(m[3]);
    }
    return -1;
  }
  function readHostElapsedSec() {
    const scope = box?.closest('[data-thread-scroll-footer]');
    if (!scope) return -1;
    const nodes = scope.querySelectorAll('.tabular-nums,[data-elapsed],time');
    for (let i = nodes.length - 1; i >= 0; i--) {
      const n = nodes[i];
      if ((box && box.contains(n)) || inactiveSurface(n)) continue;
      const secs = parseElapsedText(n.textContent || '');
      if (secs >= 0) return secs;
    }
    return -1;
  }
  // Fall back to visible elapsed text or local rollout timing when host turn/started
  // lacked a start timestamp, without overriding an explicit host timestamp.
  function calibrateClock() {
    if (demo || live.phase !== 'working' || !timing || timing.reported) return;
    const now = taskNow();
    let at = 0;
    const hostSec = readHostElapsedSec();
    if (hostSec >= 0 && hostSec < 86400) {
      at = now - hostSec * 1000;
    } else {
      const ts = tokenStats?.getActiveTaskStart?.() || 0;
      if (ts > 0 && now - ts >= 0 && now - ts < 86400000) at = ts;
    }
    if (!at || at > now + 1000) return;
    if (at < timing.at - 1500 || (!timing.calibrated && Math.abs(at - timing.at) >= 2000)) {
      timing.at = at;
      timing.calibrated = true;
      setStart(at);
    }
  }
  function formatClock(secs) {
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    return h > 0
      ? h + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0')
      : m + ':' + String(s).padStart(2, '0');
  }
  function tick(running=true){
    clearTimeout(clockTimer);clockTimer=0;
    if(!clock)return;
    if(!demo && running && live.phase==='working') calibrateClock();
    const elapsed=Math.max(0,taskNow()-started),secs=Math.floor(elapsed/1000);
    clock.textContent=formatClock(secs);
    if(running && !doc.hidden)clockTimer=setTimeout(tick,Math.ceil(1000-elapsed%1000));
  }
  function updateIsland(state) {
    if(!config.taskIsland || !pane || doc.hidden || state.phase==='idle'){
      if(chip)dropIsland();
      return;
    }
    const {phase,activity='working',files,test}=state;
    const running=phase==='working', kind=running?activity:phase;
    const names={
      working:text('处理中','Working'),editing:text('正在编辑','Editing'),running:text('运行命令','Running'),
      testing:text('正在测试','Testing'),approval:text('等待确认','Needs input'),
      done:text('回复完成','Reply ready'),error:text('任务出错','Task error'),stopped:text('已停止','Stopped'),
    };
    if(!chip){
      label=el('span','cp-status-title');
      meta=el('span','cp-status-meta');
      glyph=el('span','cp-status-glyph');
      clock=el('span','cp-status-clock');
      clock.setAttribute('aria-hidden','true');
      glyph.setAttribute('aria-hidden','true');
      chip=el('div','cp-task-island',glyph,label,meta,clock);
      chip.setAttribute('role','status');
      chip.id='codex-prism-task-island';
      doc.body.append(chip);
      bar=[...doc.querySelectorAll('[data-app-shell-titlebar]')].find(n=>n.offsetWidth);
      size.observe(pane);if(bar)size.observe(bar);
      position();
    }
    const prog = !demo ? tokenStats?.getTaskProgress?.() : null;
    const pTurns = prog?.turns || 0;
    const pSteps = prog?.turnSteps || 0;
    if(running && !clockTimer)tick();
    const key=[kind,files,test,pTurns,pSteps,!!demo,config.language,de.lang,moving()].join(':');
    if(key===stamp)return;
    const prior=chip.dataset.phase;
    stamp=key;chip.dataset.phase=kind;
    setAttr(chip,'data-still',moving()?null:'');
    label.textContent=(demo?text('预览 · ','Preview · '):'')+names[kind];
    glyph.replaceChildren();
    if(running && kind!=='approval') {
      for(let i=0;i<5;i++)glyph.append(el('i'));
    }else glyph.append(kind==='done'?icon('check',15):kind==='stopped'?'■':'!');
    meta.replaceChildren();
    if(pTurns>0 && pSteps>0) {
      meta.append(el('span','',text(`第 ${pTurns} 轮 · ${pSteps} 步`,`T${pTurns} · ${pSteps} steps`)));
    } else if(pSteps>0) {
      meta.append(el('span','',text(`${pSteps} 步`,`${pSteps} steps`)));
    } else if(pTurns>1) {
      meta.append(el('span','',text(`第 ${pTurns} 轮`,`Turn ${pTurns}`)));
    }
    if(files>0)meta.append(el('span','',files+text(' 个文件',files===1?' file':' files')));
    if(test==='passed'||test==='failed'){
      const ok=test==='passed';
      meta.append(el('span',ok?'cp-pass':'cp-fail',ok?text('测试通过','Tests passed'):text('测试失败','Tests failed')));
    }
    if(!running)tick(false);
    if(moving() && prior!==kind) {
      enter?.cancel();
      enter=chip.animate(placed?[{transform:'scale(.975)'},{transform:'scale(1)'}]:
        [{transform:'translateY(-6px) scale(.86)',opacity:0},{transform:'scale(1)',opacity:1}],
        {duration:placed?180:330,easing:'cubic-bezier(.2,.85,.23,1.1)'});
    }
    placed=true;
    clearTimeout(expiry);
    if(!running && moving())expiry=setTimeout(()=>{
      if(chip)enter=chip.animate([{opacity:1},{opacity:0,transform:'translateY(-3px) scale(.96)'}],{duration:180,fill:'forwards'});
    },phase==='stopped'?810:2200);
  }
  function paint(state,trigger=false) {
    if(!box||!pane)return;
    const phase=state.phase;
    if(phase!==lastPhase || trigger){
      if(phase==='working'){
        if(demo)setStart(taskNow());
        if(trigger)sweep();
      } else if(phase==='done' && lastPhase==='working')sweep(true);
      else stopFlow();
      lastPhase=phase;
    }
    if(!config.taskFlow||!moving())stopFlow();
    mascot.apply(box,phase,state.activity,!!demo);
    updateIsland(state);
  }
  let demoTimer;
  function endDemo(){
    if(demo){lastPhase=live.phase;started=timing?.at||0;dropIsland();stopFlow();}
    clearTimeout(demoTimer);demo=null;
  }
  function clear(){
    endDemo();dropIsland();stopFlow();
    live={phase:'idle'};lastPhase='idle';pane=box=null;started=0;timing=null;
    if(disposed || !config.enabled)clocks.clear();
  }
  function apply(target,main,state) {
    if(!config.enabled || !config.taskIsland)clocks.clear();
    const same=box===target && pane===main;
    if(!same){clear();box=target;pane=main;}
    if(!box||!main){mascot.apply(null,'idle');return;}
    if(state.phase!==live.phase || !config.enabled)endDemo();
    const began=live.phase!=='working' && state.phase==='working';
    const start=began && (same || performance.now()-intent<2800);
    if(began)intent=-Infinity;
    if(state.phase==='working'){
      const next=clocks.resolve(box,state.turn,began?null:timing);
      timing=next;
      if(!demo){setStart(next.at);calibrateClock();}
    }else if(live.phase==='working' && state.phase!=='idle'){
      clocks.finish(timing,live.turn);
    }
    live=state;
    paint(demo||live,start);
  }
  function preview(activity) {
    if(!box || !config.enabled || doc.hidden)return false;
    endDemo();stopFlow();
    demo={phase:'working',activity};
    paint(demo,true);
    demoTimer=setTimeout(()=>{
      demo={phase:'done'};
      paint(demo);
      demoTimer=setTimeout(()=>{
        endDemo();paint(live);
      },1400);
    },2900);
    return true;
  }
  function refreshProgress(){
    if(!box || !pane || demo || live.phase==='idle') return;
    if(live.phase==='working') calibrateClock();
    updateIsland(live);
  }
  listen(win,'resize',position);
  return {apply,preview,clear,stopFlow,suspend:clear,refreshProgress};
}
