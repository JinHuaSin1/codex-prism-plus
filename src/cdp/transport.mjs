/* Codex Prism · GPL-3.0-only · Modified 2026-12-21 by XiGuaOhh for Wallpaper Engine support. */
/**
 * Codex Prism — Lightweight Loopback CDP WebSocket Session (Zero External Dependencies)
 * General Page/Runtime allowlist plus a private local wallpaper file bridge.
 * Licensed under GPL-3.0-only
 */
import { checkedMovie } from '../daemon/wallpaper-engine/library.mjs';
import { isEligibleCodexTarget } from './target-filter.mjs';

const ALLOWED_CDP_METHODS = new Set([
  'Page.enable',
  'Page.addScriptToEvaluateOnNewDocument',
  'Page.removeScriptToEvaluateOnNewDocument',
  'Runtime.enable',
  'Runtime.addBinding',
  'Runtime.evaluate',
]);

export const HOST_BINDING_NAME = '__codexPrismHostCall';

export async function listEligiblePages(port) {
  const res = await fetch(`http://127.0.0.1:${port}/json/list`, {
    redirect:'error', signal: AbortSignal.timeout(2500),
  });
  if (!res.ok) return [];
  const targets = await res.json();
  if (!Array.isArray(targets)) return [];
  return targets.filter(isEligibleCodexTarget);
}

export class CdpSession {
  constructor(wsUrl, port) {
    const uri = new URL(String(wsUrl || ''));
    if (uri.protocol !== 'ws:' || uri.hostname !== '127.0.0.1' || Number(uri.port) !== Number(port) ||
        uri.username || uri.password || !/^\/devtools\/page\/[a-zA-Z0-9_-]+$/.test(uri.pathname)) {
      throw new Error('Unexpected non-loopback CDP WebSocket URL');
    }
    this.wsUrl = uri.toString();
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.bindingHandlers = new Set();
    this.closed = false;
    this.installedScriptId = null;
  }

  async connect(timeoutMs = 5000) {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        try { this.ws?.close(); } catch {}
        reject(new Error('CDP WebSocket connect timeout'));
      }, timeoutMs);
      this.ws.addEventListener('open', () => {
        clearTimeout(timer);
        resolve();
      }, { once: true });
      this.ws.addEventListener('error', () => {
        clearTimeout(timer);
        reject(new Error('CDP WebSocket connect error'));
      }, { once: true });
    });

    this.ws.addEventListener('message', (ev) => {
      let msg;
      try {
        msg = JSON.parse(String(ev.data || ''));
      } catch {
        return;
      }
      if (msg && typeof msg.id === 'number') {
        const call = this.pending.get(msg.id);
        if (call) {
          this.pending.delete(msg.id);
          clearTimeout(call.timer);
          if (msg.error) {
            call.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
          } else {
            call.resolve(msg.result || {});
          }
        }
        return;
      }
      if (msg?.method === 'Runtime.bindingCalled' && msg.params?.name === HOST_BINDING_NAME) {
        const payloadStr = String(msg.params.payload || '');
        for (const fn of this.bindingHandlers) {
          try {
            fn(payloadStr);
          } catch {}
        }
      }
    });

    this.ws.addEventListener('close', () => {
      this.closed = true;
      for (const [id, call] of this.pending.entries()) {
        clearTimeout(call.timer);
        call.reject(new Error('CDP socket closed'));
        this.pending.delete(id);
      }
    });
  }

  onBinding(handler) {
    this.bindingHandlers.add(handler);
    return () => this.bindingHandlers.delete(handler);
  }

  send(method, params = {}, timeoutMs = 8000) {
    if (!ALLOWED_CDP_METHODS.has(method)) {
      throw new Error(`Disallowed CDP method: ${method}`);
    }
    return this.#request(method, params, timeoutMs);
  }

  #request(method, params = {}, timeoutMs = 8000) {
    if (this.closed || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error('CDP socket is not open'));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout: ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression, { awaitPromise = false, returnByValue = true, timeoutMs = 8000 } = {}) {
    const res = await this.send(
      'Runtime.evaluate',
      { expression, awaitPromise, returnByValue, silent: true },
      timeoutMs
    );
    if (res?.exceptionDetails) {
      const detail = res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Runtime evaluation error';
      throw new Error(detail);
    }
    return res?.result?.value;
  }

  // Only a detached input in a separate JS world may receive a catalog video.
  // Return an anonymous Blob URL, never the File, filename or path.
  async wallpaperURL(item) {
    const {
      frameTree: { frame },
    } = await this.#request('Page.getFrameTree');
    if (
      !isEligibleCodexTarget({ type: 'page', url: frame.url, webSocketDebuggerUrl: this.wsUrl }) ||
      new URL(frame.url).pathname !== '/index.html'
    )
      throw Error('Not a Prism main window');
    const { executionContextId: contextId } = await this.#request('Page.createIsolatedWorld', {
      frameId: frame.id,
      worldName: 'CodexPrismWallpaper',
    });
    if (!contextId) throw Error('Missing wallpaper context');
    const { result } = await this.send('Runtime.evaluate', {
      contextId,
      expression: 'Object.assign(document.createElement("input"),{type:"file"})',
      silent: true,
    });
    const objectId = result?.objectId;
    if (!objectId) throw Error('Missing wallpaper input');
    try {
      const { file, size, mime } = await checkedMovie(item);
      await this.#request('DOM.setFileInputFiles', { objectId, files: [file] });
      const reply = await this.#request('Runtime.callFunctionOn', {
        objectId,
        arguments: [{ value: size }, { value: mime }],
        returnByValue: true,
        silent: true,
        functionDeclaration:
          'function(size,type){const f=this.files[0];if(!this.isConnected && f && f.size===size)return URL.createObjectURL(f.slice(0,size,type))}',
      });
      const url = reply.result?.value;
      if (typeof url !== 'string' || !url.startsWith('blob:')) throw Error('Missing video URL');
      return url;
    } finally {
      await this.#request('Runtime.releaseObject', { objectId }).catch(() => {});
    }
  }

  async ensureBinding() {
    await this.send('Runtime.enable', {}).catch(() => {});
    await this.send('Runtime.addBinding', { name: HOST_BINDING_NAME }).catch(() => {});
  }

  async installOnNewDocument(script) {
    await this.send('Page.enable', {}).catch(() => {});
    await this.ensureBinding();
    if (this.installedScriptId) {
      await this.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: this.installedScriptId }).catch(() => {});
      this.installedScriptId = null;
    }
    const res = await this.send('Page.addScriptToEvaluateOnNewDocument', { source: script });
    if (res?.identifier) this.installedScriptId = String(res.identifier);
  }

  async removeOnNewDocument() {
    if (!this.installedScriptId) return;
    await this.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: this.installedScriptId }).catch(() => {});
    this.installedScriptId = null;
  }

  close() {
    this.closed = true;
    try {
      this.ws?.close();
    } catch {}
  }
}
