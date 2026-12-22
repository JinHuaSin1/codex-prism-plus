/* Codex Prism · GPL-3.0-only · Modified 2026-12-21 by XiGuaOhh for v0.3.11. */
/* Codex Prism · GPL-3.0-only · Modified 2026-12-20. Rendering optimizations by wmy5555 (#13). */
/* Codex Prism · GPL-3.0-only · 2026-12-14 · Modified 2026-12-18
 * Bind the upstream horizon, ripple field and pointer optics to visible Codex
 * surfaces. Never replace transcript nodes or animate historical turns. */
function mountConversation() {
  let pane, composer, rim, layer, sky, glyphs, waves, gridKey;
  let streaming = false, home = false, focused = false;
  let rescanId = 0, frameId = 0, last = 0, wakeUntil = 0, finishAt = 0;
  let pointer = null, lastPointer = 0, skyKey = '';
  let driftTimer=0, driftFrame=0, lastGlyph=0, scrollingList=false;
  let holdUntil = 0, idleTimer = 0, scrolled = false, inChat = false, pickerOpen = false;
  const settle=createScrollSettle(()=>{endScroll();resume();});
  let pendingScan = false, rimDirty = true, needsPaint = false, sleeping = false;
  let away = false, typing = false, composing = false, typeTimer = 0;
  const paused = () => scrolled || pickerOpen || !!idleTimer || away || typing;
  function focusBudget() {
    const next = config.enabled && config.blurSaver && (doc.hidden || !doc.hasFocus());
    if (next === away) return;
    away = next;
    setAttr(de,'data-codex-prism-win-blur',away?'1':null);
    if (away) {
      feedback.stopFlow();
      cancelAnimationFrame(frameId); frameId=wakeUntil=0;
      rim?.cancelPendingRaf();
    } else if (!sleeping) resume();
    syncDrift();
  }
  const host = doc.getElementById('root');
  let resting=false;
  const readingClock=mountReadingClock(reading=>{
    paper.reading(reading);
    resting=reading && config.onDemand;
    mascot.rest(resting);
    if (resting && !streaming) {
      rim?.cancelPendingRaf();
      if (last) {cancelAnimationFrame(frameId); frameId=wakeUntil=0;}
    }
  },()=>scrolled);
  const pacer=createFramePacer();
  const glass = mountLiquidGlass(pacer,()=>typing || scrolled);
  const feedback=mountTaskFeedback(()=>away);
  const historyWindow=mountHistoryWindow(()=>{
    if(!rim || sleeping || disposed)return;
    rimDirty=true;
    if(!paused())syncRim();
  });
  const controls = mountComposerControls(open => { pickerOpen = open; hold(180); });
  let taskTimer=0;
  const tasks = mountTaskSignals(scheduleTaskScan);
  const liveBlock = '[data-live-response-surface] :is(p,li,pre,h1,h2,h3), [data-response-update-host]';
  const watchFor = composerSel + ', ' + titlebarSel + ', [data-user-message-bubble], [data-app-shell-main-surface], [data-live-response-surface], [data-above-composer-conversation-id], [data-response-update-thread], ' + taskMarkers + ',' + taskKeyNode;
  const watchWithDetails = watchFor + ',' + taskDetails;
  const removedWithDetails = taskApproval + ',' + taskDetails;
  const active = new Set();
  const resize = new ResizeObserver(scheduleScan);
  const observed = new Set();
  // Linux positions the footer outside the scrolling column. Size the fade
  // when either box resizes. CSS tracks the scroll offset without JS writes.
  let fadeColumn, fadeFooter;
  const fadeResize = new ResizeObserver(entries=>{
    if (!fadeColumn) return;
    const style=fadeColumn.style;
    for (const entry of entries) {
      const height=entry.borderBoxSize[0].blockSize+'px';
      if (entry.target===fadeFooter) style.setProperty('--cp-footer-height',height);
      if (entry.target===fadeColumn.parentElement) {
        style.setProperty('--cp-port-height',height);
        style.setProperty('--cp-port-inset',entry.contentRect.y+'px');
      }
    }
    setAttr(fadeColumn,'data-cp-thread-fade','1');
  });
  function syncThreadFade(box) {
    const enabled = box && de.dataset.codexOs==='linux' && !config.performanceMode &&
      !config.reduceCodexMotion && (config.wallpaper.enabled || (config.ambientGlow && config.intensity>0));
    const footer = enabled ? box.closest('[data-thread-scroll-footer]')?.parentElement : null;
    const scroll = footer?.parentElement;
    const column = scroll?.matches('[data-app-action-timeline-scroll]') && scroll.firstElementChild;
    if (column===fadeColumn && footer===fadeFooter) return;
    if (fadeColumn) {
      fadeResize.disconnect();
      fadeColumn.removeAttribute('data-cp-thread-fade');
      for (const key of ['--cp-port-height','--cp-port-inset','--cp-footer-height']) fadeColumn.style.removeProperty(key);
      fadeColumn=fadeFooter=null;
    }
    if (!column || column===footer || !column.querySelector(':scope > [data-thread-user-message-navigation-content]')) return;
    fadeColumn=column;
    fadeFooter=footer;
    fadeResize.observe(scroll);
    fadeResize.observe(footer,{box:'border-box'});
  }
  function animate(el, frames, opts) {
    if (!moving() || config.reduceCodexMotion || paused() || !el?.animate) return;
    const anim = el.animate(frames, opts);
    active.add(anim);
    anim.onfinish = anim.oncancel = () => active.delete(anim);
  }
  function releaseRim() {
    rim?.teardown();
    rim = null;
    if (composer) {
      composer.removeAttribute('data-codex-prism-prism-box');
      for (const key of ['--ag-px','--ag-py']) composer.style.removeProperty(key);
    }
  }
  function syncRim() {
    if (!composer || !moving() || config.performanceMode || !config.intensity) {rimDirty=false;return releaseRim();}
    if (rim && !rimDirty) return;
    if (paused()) {rimDirty=true;return;}
    rimDirty=false;
    if (!rim) {
      setAttr(composer, 'data-codex-prism-prism-box', 1);
      rim = rimCore.createPrismRimCanvasController({
        isDestroyed: () => disposed, isDarkTheme: () => mode() === 'dark',
        motionReduced: () => !moving(), isSuspended:paused, getMinFrameGapMs:pacer.gap, getBubbles:historyWindow.bubbles,
        getActiveBox:()=>historyWindow.last()?composer:null,
        getAmbientIntensity: () => config.intensity / 100, getAccentTone: spectrum,
        canMountRealCanvas: el => el === composer || el.hasAttribute('data-user-message-bubble'),
        setAttrIfChanged: setAttr, runGuardedMut: fn => fn(), onComposerRimUpdate: mascot.light,
      });
    }
    rim.rescanNow();
  }
  // The home field keeps a slow clock of its own. Typing and sidebar
  // traversal may cancel the full scene without cancelling the next glyph.
  function canDrift(){
    return home && glyphs && glyphs.mode!=='none' && !disposed && !sleeping && !doc.hidden &&
      !away && !scrollingList && !config.performanceMode && moving();
  }
  function stopDrift(){
    clearTimeout(driftTimer);
    cancelAnimationFrame(driftFrame);
    driftTimer=driftFrame=0;
  }
  function syncDrift(){
    if(!canDrift())return stopDrift();
    if(driftTimer || driftFrame)return;
    const delay=glyphs.mode==='2d'?200:resting?160:100;
    driftTimer=setTimeout(()=>{
      driftTimer=0;
      if(!canDrift())return;
      if(frameId)return syncDrift();
      driftFrame=requestAnimationFrame(now=>{
        driftFrame=0;
        if(!canDrift())return;
        if(!frameId && now-lastGlyph>=delay-1 && glyphs.needsDraw(now,false))paintGlyphs(now,false);
        syncDrift();
      });
    },delay);
  }
  function releaseSky() {
    stopDrift();lastGlyph=0;
    cancelAnimationFrame(frameId);
    frameId = 0;
    sky?.dispose();
    glyphs?.dispose();
    layer?.remove();
    sky = glyphs = waves = layer = gridKey = pointer = null;
    skyKey=''; needsPaint=false; wakeUntil=last=0;
  }
  function syncSky() {
    const field = !config.performanceMode && (config.ripple === 'all' || (home && config.ripple === 'home'));
    if (config.performanceMode && (sky || glyphs)) releaseSky();
    if (!pane || !config.enabled || config.intensity === 0 || (!config.ambientGlow && !field)) return releaseSky();
    if (!layer) {
      layer = doc.createElement('div');
      layer.className = 'cp-atmosphere';
      layer.setAttribute('aria-hidden','true');
      pane.prepend(layer);
    }
    setAttr(layer,'data-home',+home);
    if (config.performanceMode) return;
    const w = pane.clientWidth, h = pane.clientHeight;
    const key=[w,h,devicePixelRatio,home,field,config.ambientGlow].join('/');
    if (!w || !h || skyKey===key) return;
    skyKey=key;
    if (config.ambientGlow && !sky) {
      const cv = doc.createElement('canvas');
      cv.className = 'cp-horizon';
      layer.prepend(cv);
      sky = rippleCore.mountBrandHorizonGlow(cv, { width:0, height:0, conv:!home });
    } else if (!config.ambientGlow && sky) {
      sky.dispose(); sky = null;
      layer.querySelector('.cp-horizon')?.remove();
    }
    sky?.resize(w, Math.min(h, home ? 540 : 340), Math.min(home ? 1 : .85, devicePixelRatio));
    sky?.invalidate();
    if (field && gridKey !== w + '/' + h) {
      const cols = Math.ceil(w / rippleCore.RIPPLE.cellWidth), rows = Math.ceil(h / rippleCore.RIPPLE.cellHeight);
      const cv = layer.querySelector('.cp-runes') || doc.createElement('canvas');
      cv.className = 'cp-runes';
      if (!cv.isConnected) layer.append(cv);
      cv.width = w; cv.height = h;
      waves = rippleCore.createWaveField(cols,rows);
      if (glyphs) glyphs.resize(cols,rows,waves,1);
      else glyphs = rippleCore.createGlyphField(cv,cols,rows,waves,{});
      gridKey = w + '/' + h;
    } else if (!field && glyphs) {
      glyphs.dispose();
      lastGlyph=0;
      glyphs = gridKey = waves = pointer = null;
      layer.querySelector('.cp-runes')?.remove();
    }
    glyphs?.invalidate();
    syncDrift();
    wake();
  }

  // Input must not start a WebGL burst. Only defer decorative work. Native
  // events, IME composition, scroll position and the caret stay synchronous.
  function suspendPaint() {
    if (frameId && !last) needsPaint=true;
    cancelAnimationFrame(frameId); frameId=0; wakeUntil=0;
    rim?.cancelPendingRaf();
    glass.suspend();
  }
  function hold(ms) {
    holdUntil=Math.max(holdUntil,performance.now()+ms);
    if (idleTimer) return;
    suspendPaint();
    idleTimer=setTimeout(resume,ms);
  }
  function endScroll(){
    if(!scrolled)return;
    settle.cancel();
    clearTimeout(taskTimer);taskTimer=0;
    scrolled=false;
    // A pending task may have ended while the window lost focus. Finish
    // reconciliation even when the decorative renderers must stay paused.
    if(pendingScan)scheduleScan();
    scrollingList=false;
    syncDrift();
    if(inChat){
      inChat=false;
      composer?.removeAttribute('data-cp-scrolling');
      rim?.invalidateGeometry();
    }
    controls.scrollHold(false);
    mascot.scrollHold(false);
    paper.scrolling(false);
    if(!disposed && !sleeping && !typing)glass.flush();
  }
  function resume() {
    clearTimeout(idleTimer); idleTimer=0;
    if(disposed) return;
    const remaining=holdUntil-performance.now();
    if(remaining>1){idleTimer=setTimeout(resume,remaining);return;}
    if(paused()) return;
    if(!pendingScan && rimDirty) syncRim();
    if(needsPaint) wake();
  }
  function beginScroll(chat,hover=false){
    if(!hover && !scrollingList){
      scrollingList=true;
      stopDrift();
    }
    if(!scrolled) {
      scrolled=true;
      suspendPaint();
      controls.scrollHold(true);
      mascot.scrollHold(config.adaptiveFps);
      paper.scrolling(true);
    }
    if(chat && !inChat){
      inChat=true;
      composer.setAttribute('data-cp-scrolling','');
    }
    settle.extend();
  }
  function scroll(ev) {
    if(!config.enabled || disposed || sleeping || doc.hidden || (config.performanceMode && !config.freezeOnScroll))return;
    const node=ev.target;
    if(!node?.nodeType)return;
    if(ev.type==='wheel' && (ev.ctrlKey || (!ev.deltaX && !ev.deltaY) ||
        node.closest?.(menuSurface+',[role="dialog"]')))return;
    if(node.closest?.(sidebarSurface))return beginScroll(false);
    if(!composer || !pane || composer.contains(node) ||
       (node!==doc && !pane.contains(node) && !node.contains?.(pane)))return;
    beginScroll(true);
  }
  function wake(duration = 0) {
    if (!layer || doc.hidden || disposed || config.performanceMode) return;
    if (paused() && !(away && !last)) {needsPaint=true;return;}
    needsPaint=false;
    if (moving() && doc.hasFocus() && (!resting || streaming)) wakeUntil = Math.max(wakeUntil, performance.now() + duration);
    if (!frameId) frameId = requestAnimationFrame(draw);
  }
  function draw(now) {
    frameId = 0;
    if (disposed || !layer || doc.hidden) return;
    const still = !moving() || !doc.hasFocus() || now >= wakeUntil;
    const dt = now - last;
    if (!still && dt < pacer.gap(now,'sky')) return wake();
    last = now;
    const dark = mode() === 'dark';
    const intensity = config.intensity / 100;
    const spectrumKey = spectrum();
    const complete = moving() ? Math.max(0, 1-(now-finishAt)/1250) : 0;
    const lift = streaming ? .16 : focused ? .12 : 0;
    sky?.draw(now, {
      dark, still, conv: !home, ambientIntensity: intensity, spectrum: spectrumKey,
      wpPalette: colors.colors, wpPaletteKey: colors.colors?.join(''),
      reach: (home ? .8 : .64) + lift, strength: (home ? .96 : .69) + lift,
      prism: .42 + lift, surge: finishAt ? complete*.58 : 0, speed: streaming ? 1.45 : .85,
    });
    if (glyphs) paintGlyphs(now,still && !canDrift());
    if (!still) wake();
  }
  function paintGlyphs(now,still){
    const dark=mode()==='dark',intensity=config.intensity/100;
    const dt=Math.min(.05,Math.max(0,now-lastGlyph)/1000);
    lastGlyph=now;
    waves.advance(still && waves.active() ? .05 : dt,12);
    const strength=still?0:Math.max(0,1-(now-lastPointer)/720);
    glyphs.draw(now, {
      dark, conv:!home, da:1, ink: dark ? [144,154,177] : [97,115,137],
      wave:dark ? [198,219,242] : [55,112,196], fontFamily:'Consolas, monospace',
      alphaScale:home ? .88 : .38, nebulaLiftScale:home ? 1 : .44,
      auraLiftScale:.8, prismStrength:intensity, ambientIntensity:intensity, spectrum:spectrum(),
      aura: pointer && strength ? { ...pointer, active:true, strength:strength*intensity, radius:198 } : null,
      auraPhase:now*.0006,
    },still);
  }
  let overNav=false, navY=0, navAt=0;
  function onPointer(ev) {
    if (!pane || !config.enabled || sleeping || doc.hidden) return;
    const press = ev.type === 'pointerdown';
    if(!press && ev.target.closest?.(sidebarSurface)){
      const now=performance.now(), distance=Math.abs(ev.clientY-navY);
      if(!overNav){
        rim?.onPointerMove(ev);
        glass.resetLight();
        overNav=true;
      }else if(config.adaptiveFps && !ev.buttons && now-navAt<130 && distance>=24){
        beginScroll(false,true);
      }
      if(!navAt || now-navAt>=130 || distance>=24){
        navAt=now;navY=ev.clientY;
      }
      return;
    }
    overNav=false;navAt=0;
    if (!moving() || paused() || config.performanceMode) return;
    // A portal can sit directly over the editor. Skip backdrop hit testing
    // and painting while traversing its trigger, slider or menu items.
    if (!press) {
      if (ev.target.closest?.(menuTarget)) return;
      rim?.onPointerMove(ev);
      glass.move(ev);
    }
    if (!pane.contains(ev.target) || ev.target.closest('button,input,textarea,select,[role="button"],[contenteditable="true"],a,.cp-home-heatmap')) return;
    if (press && home) mascot.notify('ripple', { x: ev.clientX - composer.getBoundingClientRect().left });
    if (!glyphs) return;
    const now = performance.now();
    if (!press && now - lastPointer < 30) return;
    const r = pane.getBoundingClientRect();
    pointer = { x: ev.clientX-r.left,y:ev.clientY-r.top };
    lastPointer = now;
    if (press) waves.disturb(Math.floor(pointer.x/7), Math.floor(pointer.y/15));
    glyphs.invalidate();
    wake(press ? 2050 : 790);
  }
  function scan() {
    rescanId = 0;
    if (disposed || sleeping) return;
    const candidates = config.enabled ? [...host.querySelectorAll(composerSel)] : [];
    const visible = candidates.filter(el => {
      if (el.closest('[role="dialog"]') || inactiveSurface(el)) return false;
      const r = el.getBoundingClientRect();
      return r.width > 90 && r.height > 10 && r.top < innerHeight && r.bottom > 0 && el.querySelector('.ProseMirror,[contenteditable="true"],textarea');
    });
    const next = visible.find(el => el.contains(doc.activeElement)) || visible.at(-1);
    const main = next?.closest('[data-app-shell-main-surface],main') || next?.closest('[data-app-shell-main-pane]');
    const same = next && composer === next;
    pendingScan=false;
    if (composer !== next) { endTyping(); endScroll(); releaseRim(); composer = next; rimDirty=true;pickerOpen=false; }
    if (pane !== main) { releaseSky(); pane = main; }
    const targets = new Set([...candidates, ...(pane ? [pane] : [])]);
    syncThreadFade(composer);
    for (const el of observed) if (!targets.has(el)) { resize.unobserve(el); observed.delete(el); }
    for (const el of targets) if (!observed.has(el)) { observed.add(el); resize.observe(el); }
    home = !!composer && !composer.closest('[data-composer-placement="thread"],[data-thread-find-composer],[data-thread-scroll-footer]');
    if(historyWindow.sync(pane)) rimDirty=true;
    const task=tasks.read(composer,pane,historyWindow.last());
    const running=task.busy;
    const finished = same && streaming && !running;
    const start = same && !streaming && running;
    if (start || finished) readingClock.touch();
    streaming = running;
    focused = !!composer?.contains(doc.activeElement);
    feedback.apply(composer,pane,task);
    controls.apply(composer);
    controls.sync();
    tokenStats?.apply(composer,pane);
    homeHeatmap?.apply(composer,pane,home);
    glass.apply(composer);
    syncRim();
    syncSky();
    if (start) {
      glyphs?.triggerLiftoffBurst();
      wake(1420);
    } else if (finished && task.phase==='done') {
      finishAt = performance.now();
      wake(1320);
    }
    if (!moving()) for (const anim of active) anim.cancel();
  }
  function scheduleScan() {
    if (sleeping) return;
    if (scrolled && composer?.isConnected) {pendingScan=true;return;}
    if (!rescanId && !disposed) rescanId = requestAnimationFrame(scan);
  }
  // Continuous scrolling can last longer than a whole task. Coalesce only
  // its signals here, leaving geometry and history maintenance for endScroll.
  function scheduleTaskScan(){
    scheduleScan();
    if(!scrolled || taskTimer || disposed || sleeping || doc.hidden)return;
    taskTimer=setTimeout(()=>{
      taskTimer=0;
      if(!scrolled || disposed || sleeping || doc.hidden || !composer?.isConnected ||
          !pane?.isConnected || inactiveSurface(composer))return;
      feedback.apply(composer,pane,tasks.refresh(composer,pane));
    },90);
  }
  const observer = new MutationObserver(changes => {
    if (disposed || !config.enabled) return;
    const details = needsTaskDetails();
    const added = details ? watchWithDetails : watchFor;
    const removed = details ? removedWithDetails : taskApproval;
    let count = 0;
    for (const change of changes) {
      // Replacing a text node cannot add controls or change turn identity.
      // Keep the existing deferred geometry pass while scrolling.
      if (!scrolled && change.type==='childList' &&
          (!details || (typing && composer?.contains(change.target) && change.target.closest?.(editorSel))) &&
          change.addedNodes.length<=1 && change.removedNodes.length<=1 &&
          change.addedNodes[0]?.nodeType!==1 && change.removedNodes[0]?.nodeType!==1) continue;
      if(!details && (change.attributeName==='data-tool-kind' || change.attributeName==='data-test-status' ||
          change.attributeName==='data-changed-file-count'))continue;
      if(change.attributeName==='data-app-action-sidebar-thread-selected') continue;
      // Virtualized navigation rows never contain a conversation surface.
      if (change.target.closest?.(sidebarSurface)) continue;
      // Cached pages reconcile when activated. Their background task traffic
      // must not run the foreground layout or approval checks.
      if(change.attributeName!=='data-app-shell-active-page' &&
          change.target.closest?.('[data-app-shell-active-page="false"]'))continue;
      // One reconciliation after a burst of recycled turns. Don't walk each
      // newly added subtree for markers that cannot be painted mid-scroll.
      if(scrolled && change.type==='childList' && composer?.isConnected &&
          change.target.closest?.('[data-app-action-timeline-scroll]') &&
          !composer.contains(change.target) && !change.target.closest('[data-thread-scroll-footer]')){
        pendingScan=rimDirty=true;
        if(!taskTimer && tasks.affectsTask(change))scheduleTaskScan();
        if(config.longChat && !change.target.closest('[data-turn-transcript]'))historyWindow.dirty();
        continue;
      }
      if (change.type === 'attributes') {
        if(change.attributeName==='data-app-shell-active-page'){
          endScroll();
          historyWindow.dirty();
          dock?.schedulePosition();
        }
        // The last layout pass can predate a task started during auto-scroll.
        // Follow that task even when a reused button leaves the control set.
        if (change.attributeName !== 'aria-label' || (details && tasks.active && change.target.closest('[data-turn-summary-slot],[data-turn-disclosure-button]')) || (composer?.contains(change.target) &&
            (change.target.matches(taskControls) || (tasks.active && change.target.matches('button'))))) scheduleTaskScan();
        continue;
      }
      if(config.longChat && pane && change.removedNodes.length && !change.target.closest?.('[data-turn-transcript],'+composerSel)) {
        for(const node of change.removedNodes) if(node.nodeType===1 &&
            (node.hasAttribute('data-turn-transcript') || node.querySelector('[data-turn-transcript]'))) {
          historyWindow.dirty();scheduleScan();break;
        }
      }
      if(streaming && ((details && change.target.closest?.('[data-activity-text-slot]')) ||
        (change.removedNodes.length && [...change.removedNodes].some(n=>n.nodeType===1 && n.matches(removed)))))scheduleTaskScan();
      if (composer && (!composer.isConnected || (composer.contains(change.target) &&
          [...change.removedNodes].some(node=>node.nodeType===1 && (node.matches(taskControls) || node.querySelector(taskControls)))))) scheduleTaskScan();
      for (const el of change.addedNodes) {
        if (el.nodeType !== 1 || el.matches('canvas,.cp-smooth-caret,.cp-atmosphere,#codex-prism-mascot-host,.cp-token-pill,.cp-token-popover,.cp-home-heatmap,.cp-hm-tooltip') || el.closest('#codex-prism-mascot-host,.cp-token-pill,.cp-token-popover,.cp-home-heatmap,.cp-hm-tooltip')) continue;
        if (el.matches(added) || (el.firstElementChild && el.querySelector(added))) {
          if (el.matches(titlebarSel) || el.querySelector(titlebarSel)) dock?.schedulePosition();
          if(config.longChat && (el.hasAttribute('data-turn-transcript') || el.querySelector('[data-turn-transcript]')))historyWindow.dirty();
          if(el.matches('[data-user-message-bubble]') || el.querySelector('[data-user-message-bubble]')) rimDirty=true;
          if(scrolled && (composer?.contains(el) || tasks.affectsTask(change)))scheduleTaskScan();else scheduleScan();
        }
        if (moving() && !config.reduceCodexMotion && !paused() && streaming && count < 4 && el.matches(liveBlock) && pane?.contains(el) && !el.closest('[data-app-shell-active-page="false"]')) {
          animate(el,[{opacity:.35,translate:'0 3px'},{opacity:1,translate:'0 0'}],
            { duration:motion()==='ultra'?300:190, delay:count++ * 22, easing:'cubic-bezier(.22,1,.36,1)' });
          wake(480);
        }
      }
    }
  });
  const observe=()=>observer.observe(host, {childList:true,subtree:true,attributes:true,
    attributeFilter:['data-app-action-sidebar-thread-selected','data-app-shell-active-page','aria-label','data-composer-placement','data-stop-response','data-turn-status',
      'data-final-response','data-turn-error','data-response-error','data-tool-kind','data-test-status','data-changed-file-count',
      'data-approval-pending','data-approval-request','data-approval-prompt','data-above-composer-conversation-id','data-content-search-turn-key','data-turn-id']});
  observe();
  listen(doc,'pointermove',onPointer,{passive:true});
  listen(doc,'pointerdown', ev => {
    if(scrolled && (ev.target.closest?.(sidebarSurface) || composer?.contains(ev.target))){
      endScroll();resume();
    }
    if(ev.target.closest?.(menuTarget)) { hold(260);return; }
    onPointer(ev);
    const button = ev.target.closest('button');
    if (motion() === 'ultra' && button && composer?.contains(button)) {
      animate(button,[{scale:1},{scale:.93},{scale:1}],{duration:280, easing:'ease-out'});
    }
  }, {passive:true});
  for (const event of ['focusin','focusout']) listen(doc,event,ev => {
    if (event==='focusin' && ev.target.closest?.(menuSurface)) hold(180);
    if (composer?.contains(ev.target)) focused=event==='focusin';
    else if (ev.target.closest?.(composerSel)) scheduleScan();
  });
  function endTyping() {
    if (!typing) return;
    clearTimeout(typeTimer); typeTimer=0;
    composing=typing=false;
    paper.typing(false);
    if (!disposed && !sleeping && !scrolled) { glass.flush(); resume(); }
  }
  function prioritize(ev) {
    if (!composer?.contains(ev.target)) return;
    if (ev.type==='input') hold(180);
    // Delay lens regeneration and decorative work independently of video pause.
    if ((!config.inputPriority && !config.adaptiveFps) || !ev.target.closest?.(editorSel)) return;
    if (ev.type==='compositionstart') composing=true;
    if (ev.type==='compositionend') composing=false;
    if (!typing) {
      typing=true;
      paper.typing(true);
      hold(180);
    }
    clearTimeout(typeTimer);
    if (!composing) typeTimer=setTimeout(endTyping,300);
  }
  for (const name of ['beforeinput','input','compositionstart','compositionend'])
    listen(doc,name,prioritize,{capture:true,passive:true});
  listen(doc,'focusout',ev=>{ if (typing && composer?.contains(ev.target)) endTyping(); });
  listen(win,'blur',endTyping);
  for(const type of ['wheel','scroll'])listen(win,type,scroll,{capture:true,passive:true});
  listen(win,'resize',scheduleScan);
  listen(win,'blur',focusBudget);
  listen(win,'focus',()=>{focusBudget();scheduleScan();});
  function release() {
    cancelAnimationFrame(rescanId);rescanId=0;
    clearTimeout(taskTimer);taskTimer=0;
    endTyping(); clearTimeout(idleTimer);idleTimer=holdUntil=0;endScroll();
    resize.disconnect();observed.clear();observer.disconnect();
    syncThreadFade(null);
    for(const anim of active)anim.cancel();
    if(sleeping && !disposed)feedback.suspend();else feedback.clear();
    controls.destroy();tasks.destroy();glass.destroy();
    tokenStats?.apply(null);
    homeHeatmap?.apply(null,null,false);
    historyWindow.clear();releaseRim();releaseSky();
    composer=pane=null;streaming=pickerOpen=pendingScan=false;finishAt=0;
  }
  function refresh() {
    readingClock.apply();
    if (!config.enabled || (!config.inputPriority && !config.adaptiveFps)) endTyping();
    focusBudget();
    const hidden=config.enabled && config.deepSleep && doc.hidden;
    if(hidden) {
      if(!sleeping){
        sleeping=true;
        // The mascot rig reclaims its canvases while retaining the stack and habitat.
        release();caret.destroy();
      }
      return;
    }
    if(sleeping){sleeping=false;observe();caret.apply();}
    cancelAnimationFrame(rescanId);pacer.reset();rimDirty=true;skyKey='';scan();
  }
  listen(doc,'visibilitychange',()=>{
    focusBudget();
    if(sleeping || config.deepSleep)refresh();
    else if(doc.hidden){stopDrift();cancelAnimationFrame(frameId);frameId=wakeUntil=0;feedback.suspend();}
    else {syncDrift();scheduleScan();}
  });
  return {
    apply:refresh, preview:feedback.preview,
    telemetryChanged(){ feedback.refreshProgress(); },
    tintChanged() { rim?.refreshWpSpec(); sky?.invalidate(); glyphs?.invalidate(); wake(280); },
    destroy(){ readingClock.stop(); release(); },
  };
}
