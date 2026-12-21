/* Codex Prism Dock · GPL-3.0-only · 2026-12-14
 * Port of the RMvdesi/obsidian-prism drawer, adapted to Codex window controls. */
function mountPrismDock() {
  const host = el('div');
  host.id = 'codex-prism-dock-host';
  const shadow = host.attachShadow({mode:'open'});
  let open = false, activeTab = 'appearance', previous, titlebar;
  let importing = false, updateTimer, iconTimer, reminderTimer, announcedVersion, viewedVersion;
  let toastTimer, busyTimer, confirmNode, dragging, lastRender, lastWidth, positionId;
  const views = {appearance:appearanceView,wallpaper:wallpaperView,motion:motionView,mascot:mascotView,system:systemView};
  const opener = button('trigger','Prism Dock',()=>{
    if (!open && host.dataset.updateAvailable && host.dataset.updateAvailable!==viewedVersion) viewUpdate();
    else setOpen(!open);
  },mark());
  opener.setAttribute('aria-keyshortcuts','Alt+Shift+P');
  opener.setAttribute('aria-controls','prism-panel');
  const reminder = el('div','update-reminder');
  reminder.setAttribute('role','status');
  reminder.hidden=true;
  const head = el('header','dock-head');
  const rail = el('nav','dock-rail');
  const main = el('main','dock-main');
  const handle = el('div','dock-resize-handle');
  handle.tabIndex = 0;
  for (const [key,value] of Object.entries({role:'separator','aria-orientation':'vertical','aria-valuemin':380,'aria-valuemax':560})) setAttr(handle,key,value);
  const notice = el('div','notice');
  notice.setAttribute('role','status');
  notice.hidden = true;
  const panel = el('section','prism-dock',handle,head,rail,main,notice);
  panel.id='prism-panel';
  panel.setAttribute('role','dialog');
  panel.setAttribute('aria-label','Prism Dock');
  panel.tabIndex=-1;
  panel.inert = true;
  host.dataset.dockOpen='0';
  const upload = el('input');
  upload.type='file'; upload.hidden=true;
  upload.accept='image/png,image/jpeg,image/webp,image/gif,image/avif,video/mp4,video/webm';
  shadow.append(el('style','',DOCK_CSS),opener,reminder,panel,upload);
  doc.body.append(host);
  const ui = {
    filter:'all',busy:false,toast,hide,ask,refresh:()=>render(true),
    update:{phase:'idle',current:UI_VERSION,bytes:0},requestUpdate,repairIcon,
    pick:()=>upload.click(),
    loading() {
      ui.busy=true;
      clearTimeout(busyTimer);
      busyTimer=setTimeout(()=>mediaError('failed'),35000);
    },
  };
  const observer = new ResizeObserver(schedulePosition);
  const watchedBars=new Set();
  const visibility=new MutationObserver(schedulePosition);
  const visibilityAttrs=['hidden','aria-hidden','inert','class','style','data-app-shell-active-page'];
  function watchBars(bars) {
    // A hidden bar may return without a route event. Keep its size observer
    // alive and watch visibility on its ancestor path, not the chat subtree.
    for (const bar of watchedBars) if (!bars.includes(bar)) {
      observer.unobserve(bar);
      watchedBars.delete(bar);
    }
    visibility.disconnect();
    const parents=new Set();
    for (const bar of bars) {
      if (!watchedBars.has(bar)) { watchedBars.add(bar);observer.observe(bar); }
      for(let n=bar;n && n!==doc.body && !parents.has(n);n=n.parentElement){
        parents.add(n);
        visibility.observe(n,{attributes:true,attributeFilter:visibilityAttrs});
        if(n.hasAttribute('data-app-shell-workspace-row'))break;
      }
    }
  }
  listen(doc,'transitionend',event=>{
    if (event.propertyName==='opacity' && [...watchedBars].some(bar=>event.target.contains(bar))) schedulePosition();
  },{capture:true,passive:true});
  function syncPosition() {
    positionId=0;
    if (disposed) return;
    const wco=navigator.windowControlsOverlay;
    const cap=wco?.visible ? wco.getTitlebarAreaRect() : null;
    // Codex keeps inactive pages before the live header in the workspace.
    const bars=[...doc.querySelectorAll(titlebarSel)];
    watchBars(bars);
    const bar=bars.find(node=>{
      if (inactiveSurface(node) || !node.checkVisibility({visibilityProperty:true,opacityProperty:true})) return false;
      const r=node.getBoundingClientRect();
      return r.width>0 && r.height>0 && r.bottom>0 && r.top<innerHeight && r.right>0 && r.left<innerWidth;
    });
    if (bar!==titlebar) {
      titlebar?.removeAttribute('data-codex-prism-titlebar-anchor');
      titlebar?.removeAttribute('data-cp-fixed-title');
      titlebar=bar;
    }
    const r=bar?.getBoundingClientRect();
    const safe=r && r.top>=0 && r.top<16 && r.height>0 && r.height<=80;
    const overlay=cap?.width>0 && cap.height>0;
    if (bar) setAttr(bar,'data-codex-prism-titlebar-anchor',!overlay && safe ? '' : null);
    const right=overlay ? innerWidth-cap.right :
      parseFloat(getComputedStyle(bar || de).getPropertyValue('--spacing-token-safe-header-right')) || 138;
    const top=overlay ? cap.top : safe ? r.top : 0;
    const height=Math.min(48,Math.max(24,overlay ? cap.height : safe ? r.height : 36));
    host.style.right=Math.max(0,Math.round(right))+'px';
    host.style.top=Math.round(top)+'px';
    host.style.height=Math.round(height)+'px';
    host.style.setProperty('--dock-titlebar-inset',Math.round(top+height)+'px');
    syncDockSpace();
  }
  function schedulePosition() {
    if (!positionId && !disposed) positionId=requestAnimationFrame(syncPosition);
  }
  // Only the workspace row participates in a pinned split. Never apply
  // padding to the full-window menu root or cover the system caption buttons.
  function syncDockSpace() {
    const max = innerWidth - 680;
    const split = open && config.keepOpen && max >= 380 && doc.querySelector('[data-app-shell-workspace-row]');
    const space = split ? Math.min(max,lastWidth || config.dockWidth) : 0;
    setAttr(de,'data-codex-prism-docked',space ? '1' : null);
    setAttr(handle,'aria-valuemax',split ? Math.min(max,560) : 560);
    setAttr(handle,'aria-valuenow',space || lastWidth || config.dockWidth);
    styleVar('dock-space',space+'px');
    if (space) host.style.setProperty('--dock-width',space+'px');
    else host.style.removeProperty('--dock-width');
    if (titlebar) setAttr(titlebar,'data-cp-fixed-title',space && titlebar.getBoundingClientRect().top >= 20 ? '1' : null);
  }
  function width(px) {
    const limit = dragging && de.dataset.codexPrismDocked ? Math.min(560,innerWidth-680) : 560;
    lastWidth=Math.max(380,Math.min(limit,Math.round(px)));
    host.style.setProperty('--ag-dock-user-width',lastWidth+'px');
    syncDockSpace();
  }
  function requestEngineGallery() {
    if (dock?.engineSupport && activeTab === 'wallpaper' && location.pathname === '/index.html' && !win.__codexPrismEnginePanel)
      sendHost({ type: 'engineGallery' });
  }
  function setOpen(next,restore=true) {
    if (open===next) return;
    open=next;
    setAttr(host,'data-dock-open',+open);
    setAttr(opener,'aria-expanded',open);
    setAttr(de,'data-codex-prism-open',open ? 1 : null);
    panel.inert=!open;
    syncDockSpace();
    mascot.avoidDock();
    if (open) {
      schedulePosition();
      previous=doc.activeElement===host ? null : doc.activeElement;
      render(true);
      requestEngineGallery();
      panel.focus({preventScroll:true});
    } else {
      dismiss();
      notice.hidden=true;
      if (restore) (previous?.isConnected ? previous : opener).focus({preventScroll:true});
      previous=null;
      syncUpdateNotice();
    }
  }
  function viewUpdate() {
    activeTab='system';
    setOpen(true);
    main.querySelector('.update-card')?.scrollIntoView({block:'nearest',container:'nearest'});
  }
  function hideReminder() {
    clearTimeout(reminderTimer);
    reminder.hidden=true;
  }
  function syncUpdateNotice() {
    const {phase,available,automatic}=ui.update;
    const version=config.enabled && (!automatic || config.autoCheckUpdates) &&
      ['available','incompatible','releaseOnly'].includes(phase) && available;
    const message=version ? text('Prism v'+version+' 可更新','Prism v'+version+' available') : '';
    setAttr(host,'data-update-available',version || null);
    setAttr(opener,'aria-description',message || null);
    opener.title=(message || 'Prism Dock')+'   ·   Alt + Shift + P';
    const system=rail.querySelector('[data-tab="system"]');
    if(system)setAttr(system,'aria-description',message || null);
    if(open || !version || !automatic || doc.hidden)hideReminder();
    if(!version || doc.hidden || !doc.hasFocus() || (open && activeTab!=='system'))return;
    if(open)viewedVersion=version;
    if(!automatic || announcedVersion===version)return;
    // Only the foreground window announces a release. Share just its version across launches.
    announcedVersion=version;
    try {
      const key='codex-prism:update-notice';
      if(win.localStorage.getItem(key)===version)return;
      win.localStorage.setItem(key,version);
    } catch { /* Storage can be unavailable. The in-memory guard still applies. */ }
    if(open)return;
    const view=text('查看更新','View update');
    reminder.replaceChildren(button('update-preview',view,viewUpdate,mark(),el('strong','',message),
      el('span','text-button',text('查看','View')),icon('arrow',13)),
      action('close',text('关闭更新提醒','Dismiss update reminder'),hideReminder));
    reminder.hidden=false;
    clearTimeout(reminderTimer);
    reminderTimer=setTimeout(hideReminder,10000);
  }
  listen(win,'focus',syncUpdateNotice);
  listen(doc,'visibilitychange',syncUpdateNotice);
  function updateState(state,restore=false) {
    clearTimeout(updateTimer);
    clearTimeout(iconTimer);
    ui.update=state;
    if(state.iconRepair==='busy') {
      iconTimer=setTimeout(()=>iconState('failed'),25000);
    }
    if (['checking','fetching','applying'].includes(state.phase)) {
      updateTimer=setTimeout(()=>updateState({...state,phase:'offline'}),state.phase==='checking'?15000:90000);
    }
    if (restore && !open && !doc.hidden) { activeTab='system';setOpen(true); }
    else if (open && activeTab==='system') render(true);
    else syncUpdateNotice();
  }
  function systemClick(event) {
    return event instanceof MouseEvent && event.isTrusted && panel.contains(event.currentTarget) &&
      open && activeTab==='system' && !disposed;
  }
  function iconState(iconRepair) {
    clearTimeout(iconTimer);
    ui.update={...ui.update,iconRepair};
    if(activeTab==='system')render(true);
  }
  function repairIcon(event) {
    if(!systemClick(event) || !ui.update.iconRepair || ui.update.iconRepair==='busy')return;
    iconState('busy');
    iconTimer=setTimeout(()=>iconState('failed'),25000);
    if(!sendHost({type:'repairShortcutIcon',access:updateAccess}))iconState('failed');
  }
  function requestUpdate(event,action,version,current) {
    if(!systemClick(event)) return;
    const phase=action==='check'?'checking':action==='install'?'fetching':'applying';
    updateState({...ui.update,phase});
    if(!sendHost({type:'uiUpdate',action,access:updateAccess,version,current}))updateState({...ui.update,phase:'offline'});
  }
  function toast(message,actionLabel,run) {
    clearTimeout(toastTimer);
    notice.hidden=false;
    notice.replaceChildren(el('span','',message));
    if (actionLabel) notice.append(button('text-button',actionLabel,()=>{notice.hidden=true;run();}));
    toastTimer=setTimeout(()=>{notice.hidden=true;},actionLabel?5300:2750);
  }
  function dismiss() {
    confirmNode?.remove();
    confirmNode=null;
    main.inert=rail.inert=head.inert=false;
  }
  function ask(message,yes,run) {
    dismiss();
    const cancel = button('chip',text('取消','Cancel'),()=>{dismiss();panel.focus();});
    const okay = button('chip primary',yes,event=>{
      if(!(event instanceof MouseEvent) || !event.isTrusted || event.currentTarget!==okay) return;
      run(event);dismiss();
    });
    confirmNode=el('div','question',el('div','dock-group',el('strong','',message),el('div','wrap',cancel,okay)));
    confirmNode.setAttribute('role','alertdialog');
    confirmNode.setAttribute('aria-label',message);
    main.inert=rail.inert=head.inert=true;
    panel.append(confirmNode);
    cancel.focus();
  }
  function hide(id,hidden) {
    if (id==='system') return;
    const list=new Set(config.hiddenTabs);
    if (hidden) list.add(id); else list.delete(id);
    if (list.has(activeTab)) activeTab='system';
    patchConfig({hiddenTabs:[...list]});
    if (hidden) toast(tabInfo().find(t=>t[0]===id)[1]+text('页签已隐藏',' tab hidden'),text('撤销','Undo'),()=>{hide(id,false);show(id);});
  }
  function show(id) {
    if (!views[id] || config.hiddenTabs.includes(id) || confirmNode) return;
    const changed=activeTab!==id;
    activeTab=id;
    render(true);
    requestEngineGallery();
    main.scrollTop=0;
    rail.querySelector('.is-active')?.focus({preventScroll:true});
    if (changed && moving()) main.animate([{opacity:.3,translate:'0 5px'},{opacity:1,translate:'0 0'}],
      {duration:200,easing:'cubic-bezier(.2,.8,.25,1)'});
  }
  function render(force=false) {
    if (!open || disposed) return;
    if (config.hiddenTabs.includes(activeTab)) activeTab='system';
    const current=JSON.stringify([activeTab,config,mode(),de.lang,motion(),ui.busy,ui.filter]);
    if (!force && current===lastRender) return;
    lastRender=current;
    const focus=shadow.activeElement?.dataset.focus;
    const scroll=main.scrollTop;
    const tabs=tabInfo();
    panel.dataset.activeTab=activeTab;
    const keep=text('固定面板','Pin dock');
    const pin=pressed(action('pin',keep,()=>patchConfig({keepOpen:!config.keepOpen})),config.keepOpen);
    const on=text('启用 Codex Prism','Enable Codex Prism');
    const close=action('close',text('关闭','Close'),()=>setOpen(false));
    const name=tabs.find(t=>t[0]===activeTab)[1];
    head.replaceChildren(el('div','dock-head-top',el('h2','dock-title',mark(),'Prism Dock',el('small','',name)),
      el('div','dock-head-actions',pin,prismSwitch(on),close)));
    const top=el('div','rail-top-group'), bottom=el('div','rail-bottom-group');
    const visible=tabs.filter(t=>!config.hiddenTabs.includes(t[0]));
    for (const [idx,[id,label]] of tabs.entries()) {
      if (config.hiddenTabs.includes(id)) continue;
      const b=button('rail-btn'+(id===activeTab?' is-active':''),label,()=>show(id),icon(id,19),el('span','',label));
      b.title=label+'   ·   '+(idx+1)+(id==='system'?'':text('   ·   右键隐藏','   ·   Right-click to hide'));
      b.dataset.tab=id; b.dataset.focus='tab/'+id;
      setAttr(b,'aria-current',id===activeTab?'page':null);
      if (id!=='system') b.oncontextmenu=e=>{e.preventDefault();hide(id,true);};
      b.onkeydown=e=>{
        if (e.key==='ArrowUp'||e.key==='ArrowDown') {
          e.preventDefault();
          const i=visible.findIndex(t=>t[0]===id);
          show(visible[(i+visible.length+(e.key==='ArrowDown'?1:-1))%visible.length][0]);
        }
      };
      (id==='system'?bottom:top).append(b);
    }
    rail.replaceChildren(top,bottom);
    syncUpdateNotice();
    const content=views[activeTab](ui);
    if (!config.enabled && activeTab!=='system') content.unshift(button('upload',text('已暂停 · 点击恢复','Paused · Enable Prism'),()=>patchConfig({enabled:true})));
    main.replaceChildren(...content);
    main.scrollTop=scroll;
    if (focus) {
      const target=[...shadow.querySelectorAll('[data-focus]')].find(x=>x.dataset.focus===focus);
      (target || panel).focus({preventScroll:true});
    }
  }
  function apply() {
    host.dataset.theme=mode();
    host.dataset.lightPaper=config.lightPreset;
    host.dataset.darkTone=config.darkPalette;
    host.dataset.accent=config.accent;
    setAttr(host,'data-tinted',colors.colors?'1':null);
    setAttr(host,'data-glass',config.liquidGlass && config.glassStrength>0?'1':null);
    host.dataset.motion=motion();
    handle.setAttribute('aria-label',text('面板宽度','Resize dock'));
    rail.setAttribute('aria-label',text('设置分类','Settings tabs'));
    setAttr(opener,'aria-expanded',open);
    if (!dragging) width(config.dockWidth);
    if (!titlebar?.isConnected) schedulePosition();
    if(!open)syncUpdateNotice();
    render();
  }
  function mediaError(reason) {
    clearTimeout(busyTimer); importing=false; ui.busy=false;render();
    toast(reason==='full' ? text('图库已满，请先移除一项','Gallery full. Remove an item first.') :
      reason==='spectrum' ? text('极光流光视频缺失或损坏，请更新插件。','Prism Spectrum is missing or corrupt. Update Codex Prism.') :
      reason==='offline' ? text('未连接到 Prism 后台，设置仅在当前窗口生效','Prism offline. Changes are temporary.') :
      text('载入失败，请检查媒体格式和大小','Cannot load media. Check format and size.'));
  }
  upload.onchange=async()=>{
    const file=upload.files?.[0];
    upload.value='';
    if (!file || ui.busy) return;
    importing=true;ui.loading();render();
    toast(text('正在导入…','Importing…'));
    try {
      await paper.uploadMediaFile(file,sendHost);
    } catch (error) {mediaError(error.message);}
  };
  handle.onpointerdown=e=>{
    if (e.button!==0 || !open) return;
    dragging={x:e.clientX,initial:panel.offsetWidth};
    handle.setPointerCapture(e.pointerId);
    panel.classList.add('is-resizing');
  };
  handle.onpointermove=e=>{ if (dragging) width(dragging.initial+dragging.x-e.clientX); };
  handle.onlostpointercapture=()=>{
    if (!dragging) return;
    dragging=null;
    panel.classList.remove('is-resizing');
    patchConfig({dockWidth:lastWidth});
  };
  handle.ondblclick=()=>patchConfig({dockWidth:424});
  handle.onkeydown=e=>{
    if (!['ArrowLeft','ArrowRight'].includes(e.key)) return;
    e.preventDefault();width(panel.offsetWidth+(e.key==='ArrowLeft'?10:-10));patchConfig({dockWidth:lastWidth});
  };
  listen(win,'keydown',ev=>{
    const inside=ev.composedPath().includes(host);
    if (ev.altKey && ev.shiftKey && !ev.ctrlKey && !ev.metaKey && ev.code==='KeyP') {
      ev.preventDefault();ev.stopPropagation();
      if (!ev.repeat) setOpen(!open);
      return;
    }
    if (!open || !inside || ev.isComposing || ev.altKey || ev.ctrlKey || ev.metaKey) return;
    if (ev.key==='Escape') {
      ev.preventDefault();ev.stopPropagation();
      if (confirmNode) {dismiss();panel.focus();} else setOpen(false);
    } else if (!confirmNode && /^[1-5]$/.test(ev.key) && !ev.composedPath()[0]?.matches?.('input:not([type="range"]),textarea,[contenteditable]')) {
      ev.preventDefault();ev.stopPropagation();
      show(tabInfo()[Number(ev.key)-1][0]);
    }
  },{capture:true});
  listen(doc,'pointerdown',ev=>{
    if (open && !config.keepOpen && !ev.composedPath().includes(host)) setOpen(false,false);
  },{capture:true});
  listen(win,'resize',schedulePosition);
  listen(navigator.windowControlsOverlay,'geometrychange',schedulePosition);
  listen(win,bondCore.EVENT_NAME,()=>{
    if (open && activeTab==='mascot') main.querySelector('.bond')?.replaceWith(bondPanel());
  });
  syncPosition();
  return {
    apply, updateState, toast, schedulePosition, offline:()=>mediaError('offline'),mediaError,
    openTab(id) {
      if (views[id] && !config.hiddenTabs.includes(id)) activeTab = id;
      setOpen(true);
      render(true);
      requestEngineGallery();
    },
    synced(media) {
      if (media && ui.busy) {
        clearTimeout(busyTimer);ui.busy=false;
        if (importing) {
          win.__codexPrismEnginePanel?.disable();
          ui.filter='local';
          mascot.notify('files-changed');
          importing=false;
        }
        toast(text('已应用壁纸','Wallpaper applied'));
      }
      if (media || activeTab==='wallpaper') render(true);
    },
    destroy() {
      hideReminder();
      clearTimeout(updateTimer); clearTimeout(iconTimer); clearTimeout(busyTimer); clearTimeout(toastTimer); cancelAnimationFrame(positionId);
      visibility.disconnect(); watchedBars.clear();
      observer.disconnect(); titlebar?.removeAttribute('data-codex-prism-titlebar-anchor');
      titlebar?.removeAttribute('data-cp-fixed-title');
      host.remove();
    },
  };
}
