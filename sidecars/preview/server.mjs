import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  watchFile,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const HTML_EXTS = new Set(['.html', '.htm']);
const MAX_HTML_BYTES = 32 * 1024 * 1024; // 32 MiB
const MAX_SCAN_DEPTH = 6;
const MAX_SCAN_FILES = 300;
const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  '.venv',
  'venv',
  '__pycache__',
  '.gemini',
  '.vscode',
  '.idea',
  'dist',
  'build',
]);

const ASSET_MIME_TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.json': 'application/json; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

/**
 * Creates a minimal standalone sidecar_sdk harness for --test when running in CI without Antigravity host.
 */
function createStandaloneTestSdk() {
  class MockResponse {
    constructor(body, { contentType = 'text/plain', status = 200, headers } = {}) {
      this.body = body;
      this.contentType = contentType;
      this.status = status;
      this.headers = headers;
    }
  }

  class MockSidecarApp {
    #token;
    #port;
    #server;
    #pages = new Map();
    #apis = new Map();

    constructor() {
      const portStr = process.env.ANTIGRAVITY_SIDECAR_WEB_PORT || '0';
      this.#token = process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN || '';
      this.#port = parseInt(portStr, 10) || 0;
    }

    get config() {
      return {
        projectId: process.env.ANTIGRAVITY_PROJECT_ID,
        conversationId: process.env.ANTIGRAVITY_CONVERSATION_ID,
      };
    }

    sendMessage() {
      return {};
    }

    page(path, handler) {
      this.#pages.set(path, handler);
    }

    api(path, handler, method = 'POST') {
      if (!this.#apis.has(path)) {
        this.#apis.set(path, new Map());
      }
      this.#apis.get(path).set(method.toUpperCase(), handler);
    }

    run() {
      this.#pages.set('/preload.js', () => '// standalone test preload');
      const server = createServer(async (req, res) => {
        const url = new URL(req.url, `http://127.0.0.1:${this.#port || 80}`);

        if (req.method !== 'GET' && !this.#validateToken(req, url)) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'unauthorized' }));
          return;
        }

        if (req.method === 'GET' && this.#pages.has(url.pathname)) {
          const content = await this.#pages.get(url.pathname)();
          if (content instanceof MockResponse) {
            res.writeHead(content.status || 200, {
              'Content-Type': content.contentType,
              ...content.headers,
            });
            res.end(content.body);
            return;
          }
          const isJS = url.pathname.endsWith('.js');
          res.writeHead(200, { 'Content-Type': isJS ? 'application/javascript' : 'text/html' });
          res.end(content);
          return;
        }

        if (this.#apis.has(url.pathname)) {
          const methodMap = this.#apis.get(url.pathname);
          if (methodMap.has(req.method)) {
            const handler = methodMap.get(req.method);
            let body = '';
            req.on('data', (chunk) => {
              body += chunk;
            });
            req.on('end', async () => {
              try {
                const data = {};
                if (req.method === 'GET' || url.searchParams.size > 0) {
                  for (const [key, value] of url.searchParams.entries()) {
                    if (key.toLowerCase() !== 'token') {
                      data[key] = value;
                    }
                  }
                }
                if (body) {
                  Object.assign(data, JSON.parse(body));
                }
                const result = await handler(data);
                if (
                  result instanceof MockResponse ||
                  (result && typeof result === 'object' && result.contentType && result.body !== undefined)
                ) {
                  const status = result.status || 200;
                  const respBody =
                    typeof result.body === 'string' ? result.body : Buffer.from(result.body);
                  res.writeHead(status, {
                    'Content-Type': result.contentType,
                    ...result.headers,
                  });
                  res.end(respBody);
                  return;
                }
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify(result));
              } catch (err) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: err.message }));
              }
            });
            return;
          }
          res.writeHead(405, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Method Not Allowed' }));
          return;
        }

        res.writeHead(404);
        res.end('Not found');
      });

      return new Promise((resolveListen) => {
        this.#server = server.listen(this.#port, '127.0.0.1', () => {
          console.log(`[sidecar] listening on 127.0.0.1:${server.address().port}`);
          resolveListen(server);
        });
      });
    }

    close() {
      return new Promise((resolveClose) =>
        this.#server ? this.#server.close(() => resolveClose()) : resolveClose()
      );
    }

    #validateToken(req, url) {
      if (url.pathname === '/preload.js') return true;
      if (!this.#token) return true;
      const provided = req.headers['x-sidecar-token'] || url.searchParams.get('token');
      return provided === this.#token;
    }
  }

  return { SidecarApp: MockSidecarApp, Response: MockResponse };
}

/**
 * Loads the Antigravity host sidecar_sdk, falling back to the standard install path.
 */
async function loadSdk() {
  try {
    return await import('sidecar_sdk');
  } catch (err) {
    if (err?.code !== 'ERR_MODULE_NOT_FOUND') throw err;
    const fallbackPath = join(
      homedir(),
      '.gemini',
      'antigravity',
      'lib',
      'node_modules',
      'sidecar_sdk',
      'index.mjs'
    );
    return import(pathToFileURL(fallbackPath).href);
  }
}

function jsonResponse(ResponseClass, payload, status = 200, extraHeaders = {}) {
  return new ResponseClass(JSON.stringify(payload), {
    contentType: 'application/json; charset=utf-8',
    status,
    headers: {
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

function errorResponse(ResponseClass, status, message) {
  return jsonResponse(ResponseClass, { error: message }, status);
}

/**
 * Converts a file:// URI or local filesystem path string into a normalized local path.
 */
export function uriToLocalPath(input) {
  if (typeof input !== 'string') return '';
  let raw = input.trim();
  if (!raw) return '';

  if (/^file:\/\//i.test(raw)) {
    try {
      return resolve(fileURLToPath(raw));
    } catch {
      raw = raw.replace(/^file:\/\//i, '');
      try {
        raw = decodeURIComponent(raw);
      } catch {
        // Keep partially decoded string
      }
      if (process.platform === 'win32' && /^\/[A-Za-z]:/.test(raw)) {
        raw = raw.slice(1);
      }
      return resolve(raw);
    }
  }

  if (process.platform === 'win32' && /^\/[A-Za-z]:/.test(raw)) {
    raw = raw.slice(1);
  }
  return resolve(raw);
}

function normalizeForCompare(p) {
  const resolved = resolve(p);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function isPathInsideDir(targetPath, baseDir) {
  const normBase = normalizeForCompare(baseDir);
  const normTarget = normalizeForCompare(targetPath);
  if (normTarget === normBase) return false;
  const rel = relative(normBase, normTarget);
  return Boolean(rel) && !rel.startsWith('..') && !isAbsolute(rel);
}

function isHtmlPath(filePath) {
  return HTML_EXTS.has(extname(filePath).toLowerCase());
}

function isSafeHttpOrigin(origin) {
  if (typeof origin !== 'string' || !origin.trim()) return '';
  try {
    const parsed = new URL(origin.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.origin;
  } catch {
    return '';
  }
}

function isRelativeAssetRef(ref) {
  if (typeof ref !== 'string') return false;
  const trimmed = ref.trim();
  if (!trimmed) return false;
  if (/^(?:https?:|\/\/|data:|blob:|mailto:|javascript:|tel:|file:)/i.test(trimmed)) {
    return false;
  }
  if (trimmed.startsWith('#')) return false;
  return true;
}

/**
 * Rewrites relative src/href attributes inside HTML tags to authenticated /api/asset URLs.
 */
export function rewriteHtmlRelativeAssets(html, baseDir, origin, assetKey) {
  const safeOrigin = isSafeHttpOrigin(origin);
  if (!safeOrigin || !baseDir || !assetKey) return html;

  return html.replace(/<([a-zA-Z][a-zA-Z0-9:-]*)(\s+[^>]*?)>/g, (fullTag, tagName, attrs) => {
    const updatedAttrs = attrs.replace(
      /(\b(?:src|href)\s*=\s*)(["'])([^"']+)\2/gi,
      (attrMatch, prefix, quote, rawVal) => {
        if (!isRelativeAssetRef(rawVal)) return attrMatch;
        const cleanVal = rawVal.trim().split('#')[0].split('?')[0];
        if (!cleanVal || cleanVal.startsWith('/api/')) return attrMatch;
        const isCss = extname(cleanVal).toLowerCase() === '.css';
        const assetUrl =
          `${safeOrigin}/api/asset?ak=${encodeURIComponent(assetKey)}` +
          `&base=${encodeURIComponent(baseDir)}` +
          `&rel=${encodeURIComponent(cleanVal)}` +
          (isCss ? `&o=${encodeURIComponent(safeOrigin)}` : '');
        return `${prefix}${quote}${assetUrl}${quote}`;
      }
    );
    return `<${tagName}${updatedAttrs}>`;
  });
}

/**
 * Rewrites relative url(...) and @import references inside CSS text to authenticated /api/asset URLs.
 */
export function rewriteCssRelativeUrls(cssText, cssFileDir, authorizedBase, origin, assetKey) {
  const safeOrigin = isSafeHttpOrigin(origin);
  if (!safeOrigin || !cssFileDir || !authorizedBase || !assetKey || typeof cssText !== 'string') {
    return cssText;
  }

  const resolveSafeAssetUrl = (rawRef) => {
    if (!isRelativeAssetRef(rawRef)) return '';
    const trimmed = rawRef.trim();
    const hashIdx = trimmed.indexOf('#');
    const hashPart = hashIdx >= 0 ? trimmed.slice(hashIdx) : '';
    const withoutHash = hashIdx >= 0 ? trimmed.slice(0, hashIdx) : trimmed;
    const cleanRef = withoutHash.split('?')[0].trim();
    if (!cleanRef || cleanRef.startsWith('/api/')) return '';
    const candidate = resolve(cssFileDir, cleanRef);
    if (!isPathInsideDir(candidate, authorizedBase)) return '';
    const relFromBase = relative(authorizedBase, candidate).replace(/\\/g, '/');
    const isCssTarget = extname(candidate).toLowerCase() === '.css';
    return (
      `${safeOrigin}/api/asset?ak=${encodeURIComponent(assetKey)}` +
      `&base=${encodeURIComponent(authorizedBase)}` +
      `&rel=${encodeURIComponent(relFromBase)}` +
      (isCssTarget ? `&o=${encodeURIComponent(safeOrigin)}` : '') +
      hashPart
    );
  };

  let out = cssText.replace(/url\(\s*(['"]?)([^)'"\s]+)\1\s*\)/gi, (full, quote, rawRef) => {
    const rewritten = resolveSafeAssetUrl(rawRef);
    if (!rewritten) return full;
    return `url("${rewritten}")`;
  });

  out = out.replace(/@import\s+(['"])([^'"]+)\1/gi, (full, quote, rawRef) => {
    const rewritten = resolveSafeAssetUrl(rawRef);
    if (!rewritten) return full;
    return `@import "${rewritten}"`;
  });

  return out;
}

function clampZoomValue(rawZoom) {
  const n = typeof rawZoom === 'number' ? rawZoom : parseFloat(rawZoom);
  if (!Number.isFinite(n) || n <= 0) return 1;
  const clamped = Math.min(4, Math.max(0.25, n));
  return Number(clamped.toFixed(3));
}

function clampScrollCoord(rawVal) {
  const n = typeof rawVal === 'number' ? rawVal : parseFloat(rawVal);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(1000000, Math.round(n));
}

/**
 * Injects native Chromium document CSS zoom and a postMessage bridge for crisp vector scaling,
 * scroll preservation, calibrated selection quoting, element picking, and relative fetch proxying.
 */
export function injectPreviewBridge(html, initialZoom = 1, options = {}) {
  if (typeof html !== 'string') return '';
  const z = clampZoomValue(initialZoom);
  const ix = clampScrollCoord(options?.scrollX);
  const iy = clampScrollCoord(options?.scrollY);
  const rawProxy = options?.assetProxy;
  const safeProxyOrigin = isSafeHttpOrigin(rawProxy?.origin);
  const proxyObj =
    safeProxyOrigin && rawProxy?.ak && rawProxy?.base
      ? { origin: safeProxyOrigin, ak: String(rawProxy.ak), base: String(rawProxy.base) }
      : null;
  const proxyJson = JSON.stringify(proxyObj);

  const styleTag = `<style id="__html_preview_zoom_style">html{zoom:${z};}</style>`;
  const bridgeScript =
    '<script data-html-preview-bridge="1">' +
    '(function(){' +
    `var currentZoom=${z},initScrollX=${ix},initScrollY=${iy},userScrolled=false,scrollRestored=false,scrollTimer=null,lastScrollSend=0;` +
    `var assetProxy=${proxyJson};` +
    'var pickMode=false,overlay=null,badge=null,probe=null,selTimer=null,lastHadSel=false;' +
    'if(assetProxy&&typeof window.fetch==="function"){' +
    'var origFetch=window.fetch;' +
    'window.fetch=function(input,init){' +
    'if(typeof input==="string"){' +
    'var t=input.trim();' +
    'if(t&&!/^(?:https?:|\\/\\/|data:|blob:|mailto:|javascript:|tel:|file:|#)/i.test(t)&&t.indexOf("/api/")!==0&&t.charAt(0)!=="/"&&t.charAt(0)!=="\\\\"){' +
    'var clean=t.split("#")[0].split("?")[0].trim();' +
    'if(clean){' +
    'var proxied=assetProxy.origin+"/api/asset?ak="+encodeURIComponent(assetProxy.ak)+"&base="+encodeURIComponent(assetProxy.base)+"&rel="+encodeURIComponent(clean);' +
    'return origFetch.call(this,proxied,init);' +
    '}' +
    '}' +
    '}' +
    'return origFetch.apply(this,arguments);' +
    '};' +
    '}' +
    'function setZoom(val){' +
    'var n=parseFloat(val);if(!isFinite(n)||n<=0)return;' +
    'n=Math.min(4,Math.max(0.25,Math.round(n*1000)/1000));' +
    'currentZoom=n;' +
    'var s=document.getElementById("__html_preview_zoom_style");' +
    'if(s)s.textContent="html{zoom:"+n+";}";' +
    'if(document.documentElement)document.documentElement.style.zoom=String(n);' +
    '}' +
    'function getZoomCalibration(){' +
    'var host=document.documentElement||document.body;' +
    'if(!host)return{toOverlayCss:1,toParentVisual:currentZoom||1};' +
    'if(!probe||!probe.parentNode){' +
    'probe=document.createElement("div");' +
    'probe.setAttribute("data-html-preview-probe","1");' +
    'probe.style.cssText="position:fixed;left:-9999px;top:0;width:100px;height:1px;pointer-events:none;visibility:hidden;margin:0;padding:0;border:0;";' +
    'host.appendChild(probe);' +
    '}' +
    'var pr=probe.getBoundingClientRect();' +
    'var ps=(pr&&pr.width>0)?(pr.width/100):(currentZoom||1);' +
    'if(!isFinite(ps)||ps<=0)ps=1;' +
    'return{toOverlayCss:1/ps,toParentVisual:(currentZoom||1)/ps};' +
    '}' +
    'function measureWidth(){' +
    'var root=document.documentElement,body=document.body;' +
    'if(!root)return 0;' +
    'var prevInline=root.style.zoom;' +
    'var styleEl=document.getElementById("__html_preview_zoom_style");' +
    'var prevCss=styleEl?styleEl.textContent:"";' +
    'if(styleEl)styleEl.textContent="html{zoom:1;}";' +
    'root.style.zoom="1";' +
    'var w=Math.max(root.scrollWidth||0,body?body.scrollWidth||0:0);' +
    'if(styleEl)styleEl.textContent=prevCss;' +
    'root.style.zoom=prevInline;' +
    'return Math.round(w);' +
    '}' +
    'function postToParent(payload){' +
    'if(window.parent&&window.parent!==window){' +
    'try{window.parent.postMessage(payload,"*");}catch(e){}' +
    '}' +
    '}' +
    'function notify(type){postToParent({type:type,contentWidth:measureWidth()});}' +
    'function restoreInitialScroll(markDone){' +
    'if(userScrolled||scrollRestored)return;' +
    'if(initScrollX>0||initScrollY>0){' +
    'var run=function(){if(!userScrolled)window.scrollTo(initScrollX,initScrollY);};' +
    'if(typeof requestAnimationFrame==="function")requestAnimationFrame(run);else run();' +
    '}' +
    'if(markDone)scrollRestored=true;' +
    '}' +
    'function getContextHint(node){' +
    'var el=node&&node.nodeType===1?node:(node&&node.parentElement?node.parentElement:null);' +
    'if(!el)return "";' +
    'var cur=el;' +
    'for(var i=0;i<6&&cur&&cur!==document.body&&cur!==document.documentElement;i++){' +
    'var aria=cur.getAttribute&&(cur.getAttribute("aria-label")||cur.getAttribute("title"));' +
    'if(aria&&aria.trim())return aria.trim().replace(/\\s+/g," ").slice(0,80);' +
    'if(cur.tagName==="TABLE"&&cur.querySelector){' +
    'var cap=cur.querySelector("caption");' +
    'if(cap&&cap.textContent&&cap.textContent.trim())return cap.textContent.trim().replace(/\\s+/g," ").slice(0,80);' +
    '}' +
    'if(cur.querySelector){' +
    'var hd=cur.querySelector("h1,h2,h3,h4,.card-title,.section-title");' +
    'if(hd&&hd.textContent&&hd.textContent.trim())return hd.textContent.trim().replace(/\\s+/g," ").slice(0,80);' +
    '}' +
    'cur=cur.parentElement;' +
    '}' +
    'var lbl=(el.tagName||"").toLowerCase();' +
    'if(el.id)lbl+="#"+el.id;' +
    'else if(typeof el.className==="string"&&el.className.trim())lbl+="."+el.className.trim().split(/\\s+/).slice(0,2).join(".");' +
    'return lbl.slice(0,80);' +
    '}' +
    'function extractHtmlSnippet(nodeOrRange,maxLen){' +
    'var limit=maxLen||1800;' +
    'try{' +
    'var wrap=document.createElement("div");' +
    'if(nodeOrRange&&typeof nodeOrRange.cloneContents==="function"){wrap.appendChild(nodeOrRange.cloneContents());}' +
    'else if(nodeOrRange&&typeof nodeOrRange.cloneNode==="function"){wrap.appendChild(nodeOrRange.cloneNode(true));}' +
    'else{return "";}' +
    'var bad=wrap.querySelectorAll("script,style");' +
    'for(var i=0;i<bad.length;i++){if(bad[i].parentNode)bad[i].parentNode.removeChild(bad[i]);}' +
    'var out=wrap.innerHTML.replace(/\\s+/g," ").trim();' +
    'if(out.length>limit)out=out.slice(0,limit)+"...";' +
    'return out;' +
    '}catch(e){return "";}' +
    '}' +
    'function extractReadableText(el){' +
    'if(!el)return "";' +
    'var raw="";' +
    'try{' +
    'var tag=(el.tagName||"").toLowerCase();' +
    'if(tag==="svg"||(el.namespaceURI&&el.namespaceURI.indexOf("svg")!==-1)){' +
    'var texts=el.querySelectorAll?el.querySelectorAll("text"):[];' +
    'if(texts&&texts.length){' +
    'var arr=[];for(var i=0;i<texts.length;i++){var t=(texts[i].textContent||"").trim();if(t)arr.push(t);}' +
    'raw=arr.join(" | ");' +
    '}' +
    '}' +
    'if(!raw)raw=(typeof el.innerText==="string"?el.innerText:el.textContent)||"";' +
    '}catch(e){raw=(el.textContent||"");}' +
    'raw=String(raw).replace(/\\r\\n/g,"\\n").replace(/\\n{3,}/g,"\\n\\n").trim();' +
    'if(!raw)raw="<"+(el.tagName||"element").toLowerCase()+">";' +
    'return raw.slice(0,4000);' +
    '}' +
    'function serializeRect(r){' +
    'var cal=getZoomCalibration().toParentVisual;' +
    'return {left:Math.round((r.left||0)*cal),top:Math.round((r.top||0)*cal),right:Math.round((r.right||0)*cal),bottom:Math.round((r.bottom||0)*cal),width:Math.round((r.width||0)*cal),height:Math.round((r.height||0)*cal)};' +
    '}' +
    'function emitSelection(){' +
    'if(pickMode)return;' +
    'var sel=window.getSelection?window.getSelection():null;' +
    'if(!sel||sel.isCollapsed||sel.rangeCount===0){' +
    'if(lastHadSel){lastHadSel=false;postToParent({type:"html-preview-selection",hasSelection:false});}' +
    'return;' +
    '}' +
    'var text=String(sel.toString()||"").trim();' +
    'if(!text){' +
    'if(lastHadSel){lastHadSel=false;postToParent({type:"html-preview-selection",hasSelection:false});}' +
    'return;' +
    '}' +
    'var range=sel.getRangeAt(0);' +
    'var r=range.getBoundingClientRect();' +
    'if((!r.width&&!r.height)&&range.getClientRects){var cr=range.getClientRects();if(cr&&cr.length)r=cr[0];}' +
    'lastHadSel=true;' +
    'postToParent({' +
    'type:"html-preview-selection",' +
    'hasSelection:true,' +
    'text:text.slice(0,4000),' +
    'htmlSnippet:extractHtmlSnippet(range,1800),' +
    'contextHint:getContextHint(range.commonAncestorContainer),' +
    'rect:serializeRect(r)' +
    '});' +
    '}' +
    'function scheduleSelection(ms){' +
    'if(selTimer)clearTimeout(selTimer);' +
    'selTimer=setTimeout(emitSelection,ms);' +
    '}' +
    'function ensureOverlay(){' +
    'if(overlay&&overlay.parentNode)return;' +
    'overlay=document.createElement("div");' +
    'overlay.setAttribute("data-html-preview-overlay","1");' +
    'overlay.style.cssText="pointer-events:none;position:fixed;left:0;top:0;width:0;height:0;border:2px solid #2563eb;background:rgba(37,99,235,0.10);border-radius:4px;z-index:2147483647;display:none;box-sizing:border-box;";' +
    'badge=document.createElement("span");' +
    'badge.style.cssText="position:absolute;left:0;top:-20px;background:#2563eb;color:#fff;font:600 11px/16px system-ui,sans-serif;padding:1px 6px;border-radius:3px;white-space:nowrap;max-width:260px;overflow:hidden;text-overflow:ellipsis;";' +
    'overlay.appendChild(badge);' +
    '(document.body||document.documentElement).appendChild(overlay);' +
    '}' +
    'function hideOverlay(){if(overlay)overlay.style.display="none";}' +
    'function setPickMode(enabled){' +
    'pickMode=Boolean(enabled);' +
    'if(document.documentElement)document.documentElement.style.cursor=pickMode?"crosshair":"";' +
    'if(pickMode){ensureOverlay();lastHadSel=false;}' +
    'else{hideOverlay();}' +
    '}' +
    'function isPickable(el){' +
    'if(!el||el.nodeType!==1)return false;' +
    'if(el===document.documentElement||el===document.body||el===probe)return false;' +
    'if(overlay&&(el===overlay||overlay.contains(el)))return false;' +
    'return true;' +
    '}' +
    'function markUserScrolled(){userScrolled=true;}' +
    'window.addEventListener("wheel",markUserScrolled,{capture:true,passive:true});' +
    'window.addEventListener("touchstart",markUserScrolled,{capture:true,passive:true});' +
    'window.addEventListener("pointerdown",markUserScrolled,{capture:true,passive:true});' +
    'document.addEventListener("selectionchange",function(){if(!pickMode)scheduleSelection(80);});' +
    'document.addEventListener("mouseup",function(){if(!pickMode)scheduleSelection(15);});' +
    'document.addEventListener("keyup",function(){if(!pickMode)scheduleSelection(15);});' +
    'function emitScroll(){' +
    'lastScrollSend=Date.now();' +
    'postToParent({type:"html-preview-scroll",scrollX:Math.round(window.scrollX||0),scrollY:Math.round(window.scrollY||0)});' +
    '}' +
    'window.addEventListener("scroll",function(){' +
    'if(pickMode)hideOverlay();' +
    'var now=Date.now();' +
    'if(lastHadSel||now-lastScrollSend>=120){emitScroll();}else{' +
    'if(scrollTimer)clearTimeout(scrollTimer);' +
    'scrollTimer=setTimeout(emitScroll,120);' +
    '}' +
    '},true);' +
    'document.addEventListener("mousemove",function(ev){' +
    'if(!pickMode)return;' +
    'var t=ev.target;' +
    'if(!isPickable(t)){hideOverlay();return;}' +
    'ensureOverlay();' +
    'var r=t.getBoundingClientRect();' +
    'var k=getZoomCalibration().toOverlayCss;' +
    'overlay.style.left=Math.round((r.left||0)*k)+"px";' +
    'overlay.style.top=Math.round((r.top||0)*k)+"px";' +
    'overlay.style.width=Math.max(2,Math.round((r.width||0)*k))+"px";' +
    'overlay.style.height=Math.max(2,Math.round((r.height||0)*k))+"px";' +
    'badge.textContent=getContextHint(t)||t.tagName.toLowerCase();' +
    'badge.style.top=((r.top||0)*k<24?"2px":"-20px");' +
    'overlay.style.display="block";' +
    '},true);' +
    'document.addEventListener("click",function(ev){' +
    'if(!pickMode)return;' +
    'ev.preventDefault();ev.stopPropagation();if(ev.stopImmediatePropagation)ev.stopImmediatePropagation();' +
    'var t=ev.target;' +
    'if(!isPickable(t))return;' +
    'var r=t.getBoundingClientRect();' +
    'var payload={' +
    'type:"html-preview-element-picked",' +
    'text:extractReadableText(t),' +
    'htmlSnippet:extractHtmlSnippet(t,2000),' +
    'contextHint:getContextHint(t),' +
    'rect:serializeRect(r)' +
    '};' +
    'setPickMode(false);' +
    'postToParent(payload);' +
    '},true);' +
    'document.addEventListener("keydown",function(ev){' +
    'if(pickMode&&ev.key==="Escape"){' +
    'ev.preventDefault();ev.stopPropagation();' +
    'setPickMode(false);' +
    'postToParent({type:"html-preview-pick-cancelled"});' +
    '}' +
    '},true);' +
    'window.addEventListener("message",function(ev){' +
    'var d=ev&&ev.data;if(!d||typeof d!=="object")return;' +
    'if(d.type==="html-preview-zoom"){setZoom(d.scale);}' +
    'else if(d.type==="html-preview-measure"){notify("html-preview-metrics");}' +
    'else if(d.type==="html-preview-pick-mode"){setPickMode(Boolean(d.enabled));}' +
    'else if(d.type==="html-preview-restore-scroll"){window.scrollTo(Number(d.scrollX)||0,Number(d.scrollY)||0);}' +
    '});' +
    'if(document.readyState==="loading"){' +
    'document.addEventListener("DOMContentLoaded",function(){restoreInitialScroll(false);notify("html-preview-ready");});' +
    '}else{restoreInitialScroll(false);notify("html-preview-ready");}' +
    'window.addEventListener("load",function(){restoreInitialScroll(true);notify("html-preview-metrics");});' +
    '})();' +
    '</script>';

  let out = html;
  if (/<\/head>/i.test(out)) {
    out = out.replace(/<\/head>/i, () => `${styleTag}</head>`);
  } else if (/<head\b[^>]*>/i.test(out)) {
    out = out.replace(/<head\b[^>]*>/i, (m) => `${m}${styleTag}`);
  } else {
    out = `${styleTag}${out}`;
  }

  if (/<\/body>/i.test(out)) {
    out = out.replace(/<\/body>/i, () => `${bridgeScript}</body>`);
  } else if (/<\/html>/i.test(out)) {
    out = out.replace(/<\/html>/i, () => `${bridgeScript}</html>`);
  } else {
    out = `${out}${bridgeScript}`;
  }

  return out;
}

function scanWorkspaceHtmlFiles(roots) {
  const results = [];
  const seenPaths = new Set();

  for (const rawRoot of roots) {
    const rootPath = uriToLocalPath(rawRoot);
    if (!rootPath || !existsSync(rootPath)) continue;
    let rootReal = rootPath;
    try {
      const st = statSync(rootPath);
      if (!st.isDirectory()) continue;
      rootReal = realpathSync(rootPath);
    } catch {
      continue;
    }

    const queue = [{ dir: rootReal, depth: 0 }];
    const visitedDirs = new Set([normalizeForCompare(rootReal)]);

    while (queue.length > 0 && results.length < MAX_SCAN_FILES) {
      const { dir, depth } = queue.shift();
      let entries;
      try {
        entries = readdirSync(dir, { withFileTypes: true });
      } catch {
        continue;
      }

      for (const entry of entries) {
        if (results.length >= MAX_SCAN_FILES) break;
        const fullPath = join(dir, entry.name);

        let lst;
        try {
          lst = lstatSync(fullPath);
        } catch {
          continue;
        }
        if (lst.isSymbolicLink()) continue;

        if (lst.isDirectory()) {
          if (depth < MAX_SCAN_DEPTH && !IGNORED_DIRS.has(entry.name)) {
            const key = normalizeForCompare(fullPath);
            if (!visitedDirs.has(key)) {
              visitedDirs.add(key);
              queue.push({ dir: fullPath, depth: depth + 1 });
            }
          }
          continue;
        }

        if (!lst.isFile() || !isHtmlPath(entry.name)) continue;
        const pathKey = normalizeForCompare(fullPath);
        if (seenPaths.has(pathKey)) continue;
        seenPaths.add(pathKey);

        results.push({
          path: fullPath,
          name: entry.name,
          relPath: relative(rootReal, fullPath).replace(/\\/g, '/'),
          root: rootReal,
          mtimeMs: lst.mtimeMs,
          size: lst.size,
        });
      }
    }
  }

  results.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return results;
}

const MAX_STDIO_BYTES = 8192;

const WIN_SHELL_OPEN_COMMAND = [
  "$ErrorActionPreference = 'Stop'",
  "$ProgressPreference = 'SilentlyContinue'",
  '[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)',
  '$target = $env:HTML_PREVIEW_OPEN_TARGET',
  '$workdir = $env:HTML_PREVIEW_OPEN_WORKDIR',
  '$psi = New-Object System.Diagnostics.ProcessStartInfo',
  '$psi.FileName = $target',
  '$psi.UseShellExecute = $true',
  '$psi.ErrorDialog = $false',
  'if ($workdir) { $psi.WorkingDirectory = $workdir }',
  'try { $proc = [System.Diagnostics.Process]::Start($psi); if ($proc) { $proc.Dispose() } } catch { $ex = $_.Exception; $win32 = $null; while ($ex) { if ($ex -is [System.ComponentModel.Win32Exception]) { $win32 = $ex; break }; $ex = $ex.InnerException }; if ($win32 -and $win32.NativeErrorCode -eq 1155) { $psi2 = New-Object System.Diagnostics.ProcessStartInfo; $psi2.FileName = $target; $psi2.Verb = "openas"; $psi2.UseShellExecute = $true; $psi2.ErrorDialog = $false; if ($workdir) { $psi2.WorkingDirectory = $workdir }; $proc2 = [System.Diagnostics.Process]::Start($psi2); if ($proc2) { $proc2.Dispose() } } else { $msg = if ($win32) { $win32.Message } else { $_.Exception.Message }; [Console]::Error.WriteLine($msg); exit 1 } }',
].join('; ');

/**
 * Builds the OS-specific command specification to open a local HTML file without shell interpolation.
 */
export function buildOpenExternalCommand(
  absPath,
  { platform = process.platform, env = process.env } = {}
) {
  if (platform === 'win32') {
    const sysPs = join(
      env.SystemRoot || 'C:\\Windows',
      'System32',
      'WindowsPowerShell',
      'v1.0',
      'powershell.exe'
    );
    const command =
      platform === process.platform && !existsSync(sysPs) ? 'powershell.exe' : sysPs;
    return {
      command,
      args: ['-NoProfile', '-NonInteractive', '-Command', WIN_SHELL_OPEN_COMMAND],
      env: {
        ...env,
        HTML_PREVIEW_OPEN_TARGET: absPath,
        HTML_PREVIEW_OPEN_WORKDIR: dirname(absPath),
      },
      detached: false,
      waitMode: 'exit',
    };
  }

  if (platform === 'darwin') {
    const command =
      platform === process.platform && !existsSync('/usr/bin/open') ? 'open' : '/usr/bin/open';
    return {
      command,
      args: [absPath],
      env: { ...env },
      detached: false,
      waitMode: 'exit',
    };
  }

  return {
    command: 'xdg-open',
    args: [absPath],
    env: { ...env },
    detached: true,
    waitMode: 'grace',
  };
}

function appendBounded(current, chunk) {
  if (Buffer.byteLength(current, 'utf8') >= MAX_STDIO_BYTES) return current;
  const text = typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
  const next = current + text;
  return Buffer.byteLength(next, 'utf8') > MAX_STDIO_BYTES ? next.slice(0, MAX_STDIO_BYTES) : next;
}

async function openExternalHtml(absPath) {
  const spec = buildOpenExternalCommand(absPath);
  return new Promise((resolvePromise, rejectPromise) => {
    let settled = false;
    let stdout = '';
    let stderr = '';
    let timer = null;

    const child = spawn(spec.command, spec.args, {
      env: spec.env,
      windowsHide: true,
      detached: spec.detached,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const finish = (err) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (err) rejectPromise(err);
      else resolvePromise();
    };

    child.stdout?.on('data', (chunk) => {
      stdout = appendBounded(stdout, chunk);
    });
    child.stderr?.on('data', (chunk) => {
      stderr = appendBounded(stderr, chunk);
    });
    child.on('error', (err) => {
      finish(new Error(err?.message || 'Failed to launch browser process'));
    });

    if (spec.waitMode === 'grace') {
      child.on('exit', (code) => {
        if (code === 0) finish();
        else finish(new Error((stderr || stdout || `Exited with code ${code}`).trim()));
      });
      timer = setTimeout(() => {
        try {
          child.unref();
        } catch {}
        finish();
      }, 600);
      return;
    }

    child.on('exit', (code) => {
      if (code === 0) finish();
      else finish(new Error((stderr || stdout || `Exited with code ${code}`).trim()));
    });
    timer = setTimeout(() => {
      finish(new Error('Timed out waiting for system browser launcher'));
    }, 8000);
  });
}

/**
 * Creates and wires the HTML Preview SidecarApp instance.
 */
export function createHtmlPreviewServer({
  SidecarApp,
  Response: ResponseClass,
  previewDir = __dirname,
  openExternal = openExternalHtml,
  sendAgentMessage = null,
}) {
  const app = new SidecarApp();
  const sendMessageToAgent =
    typeof sendAgentMessage === 'function'
      ? sendAgentMessage
      : (convId, message) => app.sendMessage(convId, message);
  const assetKey = randomBytes(24).toString('hex');
  const authorizedDirs = new Map(); // normalized path -> realpath

  function authorizeDir(dirPath) {
    try {
      const realDir = realpathSync(dirPath);
      if (statSync(realDir).isDirectory()) {
        authorizedDirs.set(normalizeForCompare(realDir), realDir);
        return realDir;
      }
    } catch {
      // Ignore invalid directory
    }
    return '';
  }

  function isAuthorizedBase(basePath) {
    try {
      const realBase = realpathSync(basePath);
      return authorizedDirs.get(normalizeForCompare(realBase)) || '';
    } catch {
      return '';
    }
  }

  app.page('/', () => {
    const htmlPath = join(previewDir, 'public', 'index.html');
    const html = readFileSync(htmlPath, 'utf8');
    return new ResponseClass(html, {
      contentType: 'text/html; charset=utf-8',
      headers: {
        'Cache-Control': 'no-store',
      },
    });
  });

  app.api(
    '/api/workspace/list',
    (data) => {
      const workspaceUris = Array.isArray(data?.workspaceUris) ? data.workspaceUris : [];
      for (const uri of workspaceUris) {
        const local = uriToLocalPath(uri);
        if (local) authorizeDir(local);
      }

      const files = scanWorkspaceHtmlFiles(workspaceUris);
      const extraRaw = typeof data?.extraFile === 'string' ? data.extraFile : '';
      if (extraRaw) {
        const extraPath = uriToLocalPath(extraRaw);
        if (extraPath && isHtmlPath(extraPath) && existsSync(extraPath)) {
          try {
            const realExtra = realpathSync(extraPath);
            const st = statSync(realExtra);
            if (st.isFile()) {
              authorizeDir(dirname(realExtra));
              const already = files.some(
                (item) => normalizeForCompare(item.path) === normalizeForCompare(realExtra)
              );
              if (!already) {
                files.unshift({
                  path: realExtra,
                  name: basename(realExtra),
                  relPath: basename(realExtra),
                  root: dirname(realExtra),
                  mtimeMs: st.mtimeMs,
                  size: st.size,
                });
              }
            }
          } catch {
            // Ignore unreadable extraFile
          }
        }
      }

      return jsonResponse(ResponseClass, { files });
    },
    'POST'
  );

  app.api(
    '/api/html/read',
    (data) => {
      const targetPath = uriToLocalPath(data?.path);
      if (!targetPath) {
        return errorResponse(ResponseClass, 400, 'Missing file path');
      }
      if (!isHtmlPath(targetPath)) {
        return errorResponse(ResponseClass, 400, 'Only .html and .htm files are supported');
      }
      if (!existsSync(targetPath)) {
        return errorResponse(ResponseClass, 404, 'HTML file not found');
      }

      let realFile;
      let st;
      try {
        realFile = realpathSync(targetPath);
        st = statSync(realFile);
      } catch {
        return errorResponse(ResponseClass, 404, 'Unable to access HTML file');
      }

      if (!st.isFile()) {
        return errorResponse(ResponseClass, 400, 'Target path is not a file');
      }
      if (st.size > MAX_HTML_BYTES) {
        return errorResponse(ResponseClass, 413, `HTML file exceeds ${MAX_HTML_BYTES} bytes limit`);
      }

      const dir = authorizeDir(dirname(realFile)) || dirname(realFile);
      const html = readFileSync(realFile, 'utf8');
      const safeOrigin = isSafeHttpOrigin(data?.origin);
      const rewritten = rewriteHtmlRelativeAssets(html, dir, safeOrigin, assetKey);
      const renderedHtml = injectPreviewBridge(rewritten, data?.zoom, {
        scrollX: data?.scrollX,
        scrollY: data?.scrollY,
        assetProxy: safeOrigin ? { origin: safeOrigin, ak: assetKey, base: dir } : null,
      });

      return jsonResponse(ResponseClass, {
        path: realFile,
        fileUri: pathToFileURL(realFile).href,
        name: basename(realFile),
        dir,
        mtimeMs: st.mtimeMs,
        size: st.size,
        html,
        renderedHtml,
        assetKey,
      });
    },
    'POST'
  );

  app.api(
    '/api/html/stat',
    (data) => {
      const targetPath = uriToLocalPath(data?.path);
      if (!targetPath || !isHtmlPath(targetPath)) {
        return errorResponse(ResponseClass, 400, 'Valid .html/.htm path required');
      }
      if (!existsSync(targetPath)) {
        return jsonResponse(ResponseClass, { exists: false, mtimeMs: 0, size: 0 });
      }
      try {
        const st = statSync(realpathSync(targetPath));
        return jsonResponse(ResponseClass, {
          exists: st.isFile(),
          mtimeMs: st.mtimeMs,
          size: st.size,
        });
      } catch {
        return jsonResponse(ResponseClass, { exists: false, mtimeMs: 0, size: 0 });
      }
    },
    'POST'
  );

  app.api(
    '/api/html/open-external',
    async (data) => {
      const targetPath = uriToLocalPath(data?.path);
      if (!targetPath || !isHtmlPath(targetPath)) {
        return errorResponse(ResponseClass, 400, 'Valid .html/.htm path required');
      }
      if (!existsSync(targetPath)) {
        return errorResponse(ResponseClass, 404, 'HTML file not found');
      }
      try {
        const realFile = realpathSync(targetPath);
        const st = statSync(realFile);
        if (!st.isFile()) {
          return errorResponse(ResponseClass, 400, 'Target path is not a file');
        }
        await openExternal(realFile);
        return jsonResponse(ResponseClass, { launched: true, path: realFile });
      } catch (err) {
        return errorResponse(ResponseClass, 500, err?.message || 'Failed to launch external browser');
      }
    },
    'POST'
  );

  app.api(
    '/api/agent/send',
    async (data) => {
      const msg = typeof data?.message === 'string' ? data.message.trim() : '';
      if (!msg) {
        return errorResponse(ResponseClass, 400, 'Message is required');
      }
      const convId =
        (typeof data?.conversationId === 'string' && data.conversationId.trim()) ||
        app.config?.conversationId ||
        '';
      if (!convId) {
        return errorResponse(ResponseClass, 400, 'Missing conversationId');
      }
      try {
        const result = await sendMessageToAgent(convId, msg);
        return jsonResponse(ResponseClass, { success: true, result });
      } catch (err) {
        return errorResponse(ResponseClass, 500, err?.message || 'Failed to send message to AI');
      }
    },
    'POST'
  );

  app.api(
    '/api/asset',
    (data) => {
      const ak = typeof data?.ak === 'string' ? data.ak : '';
      if (!ak || ak !== assetKey) {
        return errorResponse(ResponseClass, 403, 'Invalid asset key');
      }

      const rawBase = typeof data?.base === 'string' ? data.base : '';
      const rawRel = typeof data?.rel === 'string' ? data.rel : '';
      if (!rawBase || !rawRel) {
        return errorResponse(ResponseClass, 400, 'Missing base or rel parameter');
      }
      if (isAbsolute(rawRel) || rawRel.startsWith('/') || rawRel.startsWith('\\')) {
        return errorResponse(ResponseClass, 403, 'Absolute asset paths are forbidden');
      }

      const authorizedBase = isAuthorizedBase(rawBase);
      if (!authorizedBase) {
        return errorResponse(ResponseClass, 403, 'Base directory is not authorized');
      }

      const candidate = resolve(authorizedBase, rawRel);
      if (!isPathInsideDir(candidate, authorizedBase)) {
        return errorResponse(ResponseClass, 403, 'Path traversal blocked');
      }
      if (!existsSync(candidate)) {
        return errorResponse(ResponseClass, 404, 'Asset not found');
      }

      let realAsset;
      let st;
      try {
        realAsset = realpathSync(candidate);
        st = statSync(realAsset);
      } catch {
        return errorResponse(ResponseClass, 404, 'Unable to read asset');
      }

      if (!isPathInsideDir(realAsset, authorizedBase)) {
        return errorResponse(ResponseClass, 403, 'Symlink escape blocked');
      }
      if (!st.isFile()) {
        return errorResponse(ResponseClass, 400, 'Asset is not a file');
      }

      const ext = extname(realAsset).toLowerCase();
      const contentType = ASSET_MIME_TYPES[ext];
      if (!contentType) {
        return errorResponse(ResponseClass, 403, `Unsupported asset extension: ${ext || '(none)'}`);
      }

      const cssOrigin = ext === '.css' ? isSafeHttpOrigin(data?.o) : '';
      const body = cssOrigin
        ? rewriteCssRelativeUrls(
            readFileSync(realAsset, 'utf8'),
            dirname(realAsset),
            authorizedBase,
            cssOrigin,
            assetKey
          )
        : readFileSync(realAsset);
      return new ResponseClass(body, {
        contentType,
        status: 200,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    },
    'GET'
  );

  return {
    app,
    assetKey,
    close: () => app.close(),
  };
}

async function runSelfTests() {
  let sdk;
  let sdkSource = 'host sidecar_sdk';
  if (process.env.ANTIGRAVITY_HTML_PREVIEW_FORCE_MOCK_SDK === '1') {
    sdk = createStandaloneTestSdk();
    sdkSource = 'standalone CI harness (forced)';
  } else {
    try {
      sdk = await loadSdk();
    } catch (err) {
      if (err?.code === 'ERR_MODULE_NOT_FOUND') {
        sdk = createStandaloneTestSdk();
        sdkSource = 'standalone CI harness';
      } else {
        throw err;
      }
    }
  }
  console.log(`[antigravity-html-preview --test] Using ${sdkSource}`);
  const { SidecarApp, Response: ResponseClass } = sdk;
  assert.equal(typeof SidecarApp, 'function', 'SidecarApp must be a constructor');
  assert.equal(typeof ResponseClass, 'function', 'Response must be a constructor');

  const tmpRoot = mkdtempSync(join(tmpdir(), 'html-preview-test-'));
  const wsDir = join(tmpRoot, 'workspace');
  const stylesDir = join(wsDir, 'styles');
  const imgDir = join(wsDir, 'img');
  const ignoredDir = join(wsDir, 'node_modules');
  mkdirSync(wsDir, { recursive: true });
  mkdirSync(stylesDir, { recursive: true });
  mkdirSync(imgDir, { recursive: true });
  mkdirSync(ignoredDir, { recursive: true });

  const olderHtml = join(wsDir, 'older.html');
  const dashboardHtml = join(wsDir, 'dashboard.html');
  const styleCss = join(wsDir, 'style.css');
  const nestedThemeCss = join(stylesDir, 'theme.css');
  const logoPng = join(imgDir, 'logo.png');
  const secretTxt = join(tmpRoot, 'secret.txt');
  const ignoredHtml = join(ignoredDir, 'ignored.html');

  writeFileSync(olderHtml, '<html><body><h1>Older</h1></body></html>', 'utf8');
  await new Promise((r) => setTimeout(r, 25));
  writeFileSync(
    dashboardHtml,
    '<!DOCTYPE html><html><head><link rel="stylesheet" href="style.css"></head><body><h1>Dashboard</h1></body></html>',
    'utf8'
  );
  writeFileSync(styleCss, 'body { color: #222; }', 'utf8');
  writeFileSync(
    nestedThemeCss,
    'body { background: url(../img/logo.png); }\n.leak { background: url(../../secret.txt); }',
    'utf8'
  );
  writeFileSync(logoPng, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  writeFileSync(secretTxt, 'TOP_SECRET', 'utf8');
  writeFileSync(ignoredHtml, '<html><body>Ignored</body></html>', 'utf8');

  const testToken = 'html-preview-test-token';
  process.env.ANTIGRAVITY_LS_ADDRESS = '127.0.0.1:59999';
  process.env.ANTIGRAVITY_CSRF_TOKEN = 'test-csrf';
  process.env.ANTIGRAVITY_SIDECAR_WEB_PORT = '0';
  process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN = testToken;

  let openExternalCalls = [];
  let openExternalError = null;
  let agentSendCalls = [];

  const instance = createHtmlPreviewServer({
    SidecarApp,
    Response: ResponseClass,
    previewDir: __dirname,
    openExternal: async (targetPath) => {
      openExternalCalls.push(targetPath);
      if (openExternalError) throw openExternalError;
    },
    sendAgentMessage: async (convId, message) => {
      agentSendCalls.push({ convId, message });
      return { ok: true };
    },
  });

  const server = await instance.app.run();
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const authHeaders = {
    'Content-Type': 'application/json',
    'X-Sidecar-Token': testToken,
  };

  try {
    // 1. GET / serves index.html with /preload.js and selection/quote UI controls
    const homeRes = await fetch(`${baseUrl}/`);
    assert.equal(homeRes.status, 200, 'GET / must return 200');
    const homeHtml = await homeRes.text();
    assert.ok(homeHtml.includes('/preload.js'), 'index.html must include /preload.js');
    for (const marker of [
      'pickElementBtn',
      'quoteBar',
      'askModal',
      'stagedBtn',
      'stagedModal',
      'askStageBtn',
      'html-preview-prefs:v1',
      'addArtifactComment',
      'sendMessage',
    ]) {
      assert.ok(homeHtml.includes(marker), `index.html must include ${marker}`);
    }

    // 2. POST /api/workspace/list auth check & file discovery order
    const unauthRes = await fetch(`${baseUrl}/api/workspace/list`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspaceUris: [pathToFileURL(wsDir).href] }),
    });
    assert.equal(unauthRes.status, 401, 'POST without token must return 401');

    const listRes = await fetch(`${baseUrl}/api/workspace/list`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ workspaceUris: [pathToFileURL(wsDir).href] }),
    });
    assert.equal(listRes.status, 200, 'POST /api/workspace/list with token must return 200');
    const listData = await listRes.json();
    assert.equal(listData.files.length, 2, 'Must find 2 non-ignored HTML files');
    assert.equal(listData.files[0].name, 'dashboard.html', 'Newest HTML file must be first');
    assert.equal(listData.files[1].name, 'older.html', 'Older HTML file must be second');

    // 3. POST /api/html/read returns HTML with rewritten relative asset, zoom/scroll/fetch bridge & rejects .txt
    const readRes = await fetch(`${baseUrl}/api/html/read`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        path: dashboardHtml,
        origin: baseUrl,
        zoom: 1.5,
        scrollX: 120,
        scrollY: 480,
      }),
    });
    assert.equal(readRes.status, 200, 'POST /api/html/read must return 200');
    const readData = await readRes.json();
    assert.ok(
      readData.fileUri && readData.fileUri.startsWith('file:///'),
      'readData.fileUri must be a valid file:/// URI'
    );
    assert.ok(readData.html.includes('<h1>Dashboard</h1>'), 'Raw HTML must match');
    assert.ok(
      !readData.html.includes('__html_preview_zoom_style') &&
        !readData.html.includes('html-preview-selection'),
      'Raw HTML must remain unmodified for source view'
    );
    assert.ok(
      readData.renderedHtml.includes(`${baseUrl}/api/asset?ak=${instance.assetKey}`),
      'renderedHtml must rewrite relative style.css to authenticated /api/asset'
    );
    assert.ok(
      readData.renderedHtml.includes('html{zoom:1.5;}'),
      'renderedHtml must include injected native zoom CSS'
    );
    assert.ok(
      readData.renderedHtml.includes('data-html-preview-bridge="1"') &&
        readData.renderedHtml.includes('html-preview-selection') &&
        readData.renderedHtml.includes('html-preview-pick-mode') &&
        readData.renderedHtml.includes('html-preview-restore-scroll') &&
        readData.renderedHtml.includes('initScrollX=120,initScrollY=480') &&
        readData.renderedHtml.includes('window.fetch'),
      'renderedHtml must include zoom, selection, scroll restoration & fetch proxy bridge script'
    );
    const bridgeMatch = readData.renderedHtml.match(/<script data-html-preview-bridge="1">([\s\S]*?)<\/script>/);
    assert.ok(bridgeMatch && bridgeMatch[1], 'Bridge script body must exist');
    assert.doesNotThrow(() => new Function(bridgeMatch[1]), 'Injected bridge script must parse as valid JS');

    const rejectTxtRes = await fetch(`${baseUrl}/api/html/read`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ path: secretTxt, origin: baseUrl }),
    });
    assert.equal(rejectTxtRes.status, 400, 'Non-HTML file must be rejected with 400');

    // 4. POST /api/html/stat detects updated mtimeMs after modification
    const statBeforeRes = await fetch(`${baseUrl}/api/html/stat`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ path: dashboardHtml }),
    });
    const statBefore = await statBeforeRes.json();
    assert.equal(statBefore.exists, true);

    await new Promise((r) => setTimeout(r, 30));
    writeFileSync(
      dashboardHtml,
      '<!DOCTYPE html><html><head><link rel="stylesheet" href="style.css"></head><body><h1>Dashboard v2</h1></body></html>',
      'utf8'
    );
    const statAfterRes = await fetch(`${baseUrl}/api/html/stat`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ path: dashboardHtml }),
    });
    const statAfter = await statAfterRes.json();
    assert.ok(statAfter.mtimeMs > statBefore.mtimeMs, 'mtimeMs must increase after file update');

    // 5. GET /api/asset security checks
    const validAssetUrl =
      `${baseUrl}/api/asset?ak=${encodeURIComponent(instance.assetKey)}` +
      `&base=${encodeURIComponent(readData.dir)}&rel=style.css`;
    const assetOkRes = await fetch(validAssetUrl);
    assert.equal(assetOkRes.status, 200, 'Valid asset request must return 200');
    assert.ok((await assetOkRes.text()).includes('color: #222'), 'Asset body must match');

    const badKeyUrl =
      `${baseUrl}/api/asset?ak=wrong-key` +
      `&base=${encodeURIComponent(readData.dir)}&rel=style.css`;
    const badKeyRes = await fetch(badKeyUrl);
    assert.equal(badKeyRes.status, 403, 'Invalid asset key must return 403');

    const traversalUrl =
      `${baseUrl}/api/asset?ak=${encodeURIComponent(instance.assetKey)}` +
      `&base=${encodeURIComponent(readData.dir)}&rel=${encodeURIComponent('../secret.txt')}`;
    const traversalRes = await fetch(traversalUrl);
    assert.equal(traversalRes.status, 403, 'Path traversal must return 403');

    const nestedCssUrl =
      `${baseUrl}/api/asset?ak=${encodeURIComponent(instance.assetKey)}` +
      `&base=${encodeURIComponent(readData.dir)}&rel=${encodeURIComponent('styles/theme.css')}` +
      `&o=${encodeURIComponent(baseUrl)}`;
    const nestedCssRes = await fetch(nestedCssUrl);
    assert.equal(nestedCssRes.status, 200, 'Nested CSS asset must return 200');
    const nestedCssBody = await nestedCssRes.text();
    assert.ok(
      nestedCssBody.includes(`rel=${encodeURIComponent('img/logo.png')}`),
      'CSS url(../img/logo.png) must rewrite to scoped /api/asset'
    );
    assert.ok(
      nestedCssBody.includes('url(../../secret.txt)') && !nestedCssBody.includes('secret.txt&'),
      'Out-of-bounds CSS url(../../secret.txt) must not be rewritten'
    );

    // 6. buildOpenExternalCommand & POST /api/html/open-external checks
    const unicodeSample = 'D:\\中文路径\\test (1)&2.html';
    const winCmd = buildOpenExternalCommand(unicodeSample, { platform: 'win32' });
    assert.ok(winCmd.args.includes('-Command'), 'Windows opener must use -Command');
    assert.ok(!winCmd.args.includes('-Encoded' + 'Command'), 'Windows opener must not use encoded flag');
    assert.ok(!winCmd.args.join(' ').includes('$args[0]'), 'Windows opener must not rely on $args[0]');
    assert.equal(
      winCmd.env.HTML_PREVIEW_OPEN_TARGET,
      unicodeSample,
      'Windows opener must pass target path via HTML_PREVIEW_OPEN_TARGET'
    );

    const openOkRes = await fetch(`${baseUrl}/api/html/open-external`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ path: dashboardHtml }),
    });
    assert.equal(openOkRes.status, 200, 'Valid open-external must return 200');
    const openOkData = await openOkRes.json();
    assert.equal(openOkData.launched, true);
    assert.equal(openExternalCalls.length, 1);
    assert.equal(normalizeForCompare(openExternalCalls[0]), normalizeForCompare(realpathSync(dashboardHtml)));

    const openBadExtRes = await fetch(`${baseUrl}/api/html/open-external`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ path: secretTxt }),
    });
    assert.equal(openBadExtRes.status, 400, 'Non-HTML open-external must return 400');

    openExternalError = new Error('Simulated launch failure');
    const openFailRes = await fetch(`${baseUrl}/api/html/open-external`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ path: dashboardHtml }),
    });
    assert.equal(openFailRes.status, 500, 'Failed opener must return 500');
    const openFailData = await openFailRes.json();
    assert.ok(openFailData.error.includes('Simulated launch failure'));
    openExternalError = null;

    // 7. POST /api/agent/send checks
    const agentEmptyRes = await fetch(`${baseUrl}/api/agent/send`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ conversationId: 'conv-123', message: '   ' }),
    });
    assert.equal(agentEmptyRes.status, 400, 'Empty agent message must return 400');

    const agentSendRes = await fetch(`${baseUrl}/api/agent/send`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ conversationId: 'conv-123', message: 'Explain this HTML section' }),
    });
    assert.equal(agentSendRes.status, 200, 'Valid /api/agent/send must return 200');
    const agentSendData = await agentSendRes.json();
    assert.equal(agentSendData.success, true);
    assert.equal(agentSendCalls.length, 1);
    assert.equal(agentSendCalls[0].convId, 'conv-123');
    assert.equal(agentSendCalls[0].message, 'Explain this HTML section');

    console.log('[antigravity-html-preview --test] ALL PASSED');
  } finally {
    await instance.close();
    rmSync(tmpRoot, { recursive: true, force: true });
  }
}

const isMain =
  process.argv[1] && resolve(process.argv[1]).toLowerCase() === __filename.toLowerCase();

if (isMain) {
  if (process.argv.includes('--test')) {
    runSelfTests()
      .then(() => process.exit(0))
      .catch((err) => {
        console.error('[antigravity-html-preview --test] FAILED:', err);
        process.exit(1);
      });
  } else {
    const { SidecarApp, Response: ResponseClass } = await loadSdk();
    const instance = createHtmlPreviewServer({
      SidecarApp,
      Response: ResponseClass,
      previewDir: __dirname,
    });

    watchFile(__filename, { interval: 2000 }, () => {
      console.log('[antigravity-html-preview] server.mjs changed, exiting for host restart...');
      process.exit(0);
    });

    process.on('SIGINT', async () => {
      await instance.close();
      process.exit(0);
    });
    process.on('SIGTERM', async () => {
      await instance.close();
      process.exit(0);
    });

    await instance.app.run();
  }
}
