'use strict';

const { Plugin, PluginSettingTab, Setting, MarkdownView, MarkdownRenderer } = require('obsidian');

const DEFAULT_SETTINGS = {
  enableCardRenderer: true,
  enableConversationView: true,
  enableTreeRail: true
};

let sharedDilRuntime = null;
function loadDilRuntime(plugin) {
  if (sharedDilRuntime) return sharedDilRuntime;
  if (globalThis.ChatExportDilRender) {
    sharedDilRuntime = globalThis.ChatExportDilRender;
    return sharedDilRuntime;
  }
  const basePath = plugin.app?.vault?.adapter?.basePath;
  const pluginDir = plugin.manifest?.dir || '.obsidian/plugins/apple-tree-rail';
  if (basePath) {
    const path = require('path');
    const fullPath = path.join(basePath, pluginDir, 'dil-render.js');
    sharedDilRuntime = require(fullPath);
    return sharedDilRuntime;
  }
  throw new Error('dil-render.js runtime not loaded');
}

const SHADOW_PATCH_CSS = `
:host { display: block; width: 100%; }
.dil-shadow-body {
  position: relative;
  width: 100%;
  color: #0d0d0d;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", "PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei UI", sans-serif;
}
.dil-root.live {
  width: 100% !important;
  max-width: 100%;
  padding: 2px 0;
}
.dil-toast {
  position: absolute !important;
  bottom: 8px;
}
.dil-shadow-body.is-dark { color: #ececec; }
.dil-shadow-body.is-dark .dil-root { color: #ececec; background: transparent; }
.dil-shadow-body.is-dark .card {
  background: #212124 !important;
  border-color: rgba(255, 255, 255, 0.1) !important;
}
.dil-shadow-body.is-dark .box[style*="background:#fff"],
.dil-shadow-body.is-dark .row[style*="background:#fff"] {
  background: #26262a !important;
}
.dil-shadow-body.is-dark .box[style*="background:#f9f9f9"],
.dil-shadow-body.is-dark .box[style*="background:#f3f3f3"] {
  background: #2a2a2e !important;
}
.dil-shadow-body.is-dark .c-secondary,
.dil-shadow-body.is-dark .caption { color: #a1a1a6; }
.dil-shadow-body.is-dark .btn { background: #ececec; color: #161618; }
.dil-shadow-body.is-dark .btn-secondary { background: #2f2f34; color: #ececec; }
.dil-shadow-body.is-dark .btn-outline {
  background: transparent;
  color: #ececec;
  border-color: rgba(255, 255, 255, 0.18);
}
.dil-shadow-body.is-dark .btn-ghost { color: #ececec; }
.dil-shadow-body.is-dark .hr { border-top-color: rgba(255, 255, 255, 0.1); }
.dil-shadow-body.is-dark .tbl th,
.dil-shadow-body.is-dark .tbl td { border-bottom-color: rgba(255, 255, 255, 0.08); }
.dil-shadow-body.is-dark .codeblk,
.dil-shadow-body.is-dark code,
.dil-shadow-body.is-dark .badge:not([class*="b-"]),
.dil-shadow-body.is-dark .seg-opt.on {
  background: #2c2c30;
  color: #ececec;
}
`;

const SVG_NS = 'http://www.w3.org/2000/svg';
const RAIL_X = 8.5;

/* ==========================================================================
   Helper: Detect & Parse ChatGPT Exported Conversation Metadata & Turn Ranges
   ========================================================================== */
function isChatGptFile(app, file) {
  if (!file) return false;
  if (file.path.startsWith('ChatGPT-Raw/')) return true;
  const cache = app.metadataCache.getFileCache(file);
  const fm = cache?.frontmatter;
  if (!fm) return false;
  if (typeof fm.source === 'string' && fm.source.includes('chatgpt.com')) return true;
  if (Array.isArray(fm.tags) && fm.tags.includes('chatgpt')) return true;
  return false;
}

function getConversationStructure(app, file) {
  const cache = app.metadataCache.getFileCache(file);
  const headings = cache?.headings || [];
  const fm = cache?.frontmatter || {};

  const userTurns = [];
  const assistantHeadings = new Set();
  let firstH1Line = null;

  for (let i = 0; i < headings.length; i++) {
    const h = headings[i];
    if (h.level === 1 && firstH1Line === null) {
      firstH1Line = h.position.start.line;
    }
    if (h.level === 2) {
      const label = h.heading.trim();
      if (label === '我' || label === 'You' || label === 'User') {
        const startLine = h.position.start.line;
        let endLine = Number.MAX_SAFE_INTEGER;
        for (let j = i + 1; j < headings.length; j++) {
          if (headings[j].level <= 2) {
            endLine = headings[j].position.start.line - 1;
            break;
          }
        }
        userTurns.push({
          turnIndex: userTurns.length + 1,
          headingLine: startLine,
          endLine
        });
      } else if (label === 'ChatGPT' || label === 'Assistant') {
        assistantHeadings.add(h.position.start.line);
      }
    }
  }

  return { fm, firstH1Line, userTurns, assistantHeadings };
}

/* ==========================================================================
   Part 1: Precision SVG Tree Rail & Draggable Spring Orb Controller
   ========================================================================== */
class RailController {
  constructor(app, container) {
    this.app = app;
    this.container = container;
    this.pointerY = null;
    this.isDragging = false;
    this.previewEl = null;

    this.orbY = null;
    this.orbV = 0;
    this.targetOrbY = null;
    this.rafId = null;
    this.measureQueued = false;
    this.lastFrameTime = 0;
    this.rows = [];

    this.mount();
  }

  mount() {
    this.svg = document.createElementNS(SVG_NS, 'svg');
    this.svg.setAttribute('class', 'apple-rail-svg');

    this.gConnectors = document.createElementNS(SVG_NS, 'g');
    this.gSpine = document.createElementNS(SVG_NS, 'g');
    this.gTicks = document.createElementNS(SVG_NS, 'g');
    this.orb = document.createElementNS(SVG_NS, 'circle');
    this.orb.setAttribute('class', 'apple-rail-orb');
    this.orb.setAttribute('cx', String(RAIL_X));
    this.orb.setAttribute('r', '3.6');
    this.orb.style.display = 'none';

    this.svg.appendChild(this.gConnectors);
    this.svg.appendChild(this.gSpine);
    this.svg.appendChild(this.gTicks);
    this.svg.appendChild(this.orb);

    this.hitStrip = document.createElement('div');
    this.hitStrip.className = 'apple-rail-hit';

    this.container.appendChild(this.svg);
    this.container.appendChild(this.hitStrip);

    this.onPointerMove = (e) => {
      const rect = this.container.getBoundingClientRect();
      const relX = e.clientX - rect.left;
      if (!this.isDragging && relX > 56) {
        if (this.pointerY !== null) {
          this.pointerY = null;
          this.scheduleRender();
        }
        return;
      }
      this.pointerY = e.clientY - rect.top + this.container.scrollTop;
      if (this.isDragging) this.updateDragTarget();
      this.scheduleRender();
    };

    this.onPointerLeave = () => {
      if (!this.isDragging && this.pointerY !== null) {
        this.pointerY = null;
        this.scheduleRender();
      }
    };

    this.onPointerDown = (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      this.hitStrip.setPointerCapture(e.pointerId);
      this.isDragging = true;
      this.orb.setAttribute('r', '4.5');
      const rect = this.container.getBoundingClientRect();
      this.pointerY = e.clientY - rect.top + this.container.scrollTop;
      this.updateDragTarget();
      this.startSpringLoop();
    };

    this.onPointerUp = (e) => {
      if (!this.isDragging) return;
      this.isDragging = false;
      this.orb.setAttribute('r', '3.6');
      try {
        this.hitStrip.releasePointerCapture(e.pointerId);
      } catch (_) {}

      const nearest = this.findNearestRow(this.pointerY);
      this.clearPreview();
      if (nearest && nearest.el) nearest.el.click();
      this.scheduleRender();
    };

    this.container.addEventListener('pointermove', this.onPointerMove, { passive: true });
    this.container.addEventListener('pointerleave', this.onPointerLeave, { passive: true });
    this.hitStrip.addEventListener('pointerdown', this.onPointerDown);
    this.hitStrip.addEventListener('pointerup', this.onPointerUp);
    this.hitStrip.addEventListener('pointercancel', this.onPointerUp);

    this.mutationObserver = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.target === this.svg || this.svg.contains(m.target) || m.target === this.hitStrip) {
          continue;
        }
        this.scheduleRender();
        break;
      }
    });

    this.mutationObserver.observe(this.container, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style']
    });

    this.resizeObserver = new ResizeObserver(() => this.scheduleRender());
    this.resizeObserver.observe(this.container);
    const treeRoot = this.container.querySelector(':scope > div');
    if (treeRoot) this.resizeObserver.observe(treeRoot);

    this.scheduleRender();
  }

  clearPreview() {
    if (this.previewEl) {
      this.previewEl.classList.remove('is-rail-preview');
      this.previewEl = null;
    }
  }

  findNearestRow(y) {
    if (!this.rows.length || y === null) return null;
    let best = this.rows[0];
    let bestDist = Math.abs(best.centerY - y);
    for (let i = 1; i < this.rows.length; i++) {
      const d = Math.abs(this.rows[i].centerY - y);
      if (d < bestDist) {
        best = this.rows[i];
        bestDist = d;
      }
    }
    return best;
  }

  updateDragTarget() {
    const nearest = this.findNearestRow(this.pointerY);
    if (nearest) {
      this.targetOrbY = nearest.centerY;
      if (this.previewEl !== nearest.el) {
        this.clearPreview();
        this.previewEl = nearest.el;
        this.previewEl.classList.add('is-rail-preview');
      }
    }
  }

  scheduleRender() {
    if (this.measureQueued) return;
    this.measureQueued = true;
    requestAnimationFrame(() => {
      this.measureQueued = false;
      this.measureAndDraw();
    });
  }

  snapHalf(v) {
    return Math.round(v) + 0.5;
  }

  measureAndDraw() {
    if (!this.container.isConnected) return;
    const cRect = this.container.getBoundingClientRect();
    if (cRect.width === 0 || cRect.height === 0) return;

    const scrollTop = this.container.scrollTop;
    const scrollLeft = this.container.scrollLeft;
    const totalH = Math.max(this.container.scrollHeight, cRect.height);
    const totalW = Math.max(this.container.scrollWidth, cRect.width);

    this.svg.setAttribute('width', String(totalW));
    this.svg.setAttribute('height', String(totalH));
    this.hitStrip.style.height = `${totalH}px`;

    const selfNodes = this.container.querySelectorAll('.tree-item-self');
    const rows = [];
    let activeRow = null;

    for (const el of selfNodes) {
      const r = el.getBoundingClientRect();
      if (r.height === 0 || r.width === 0) continue;
      const centerY = this.snapHalf((r.top + r.bottom) / 2 - cRect.top + scrollTop - 0.5);
      const isFolder = el.classList.contains('nav-folder-title');
      const isActive = el.classList.contains('is-active');
      const row = { el, r, centerY, isFolder, isActive };
      rows.push(row);
      if (isActive) activeRow = row;
    }

    if (!activeRow) {
      const activeFile = this.app.workspace.getActiveFile();
      if (activeFile && activeFile.path) {
        const targetPath = activeFile.path;
        let bestDepth = -1;
        for (const row of rows) {
          const p = row.el.getAttribute('data-path');
          if (!p) continue;
          if (p === targetPath || targetPath.startsWith(p + '/')) {
            if (p.length > bestDepth) {
              bestDepth = p.length;
              activeRow = row;
            }
          }
        }
      }
    }

    this.rows = rows;
    this.gSpine.replaceChildren();
    this.gTicks.replaceChildren();
    this.gConnectors.replaceChildren();

    if (!rows.length) {
      this.orb.style.display = 'none';
      return;
    }

    const firstY = rows[0].centerY;
    const lastY = rows[rows.length - 1].centerY;

    if (lastY > firstY) {
      const spine = document.createElementNS(SVG_NS, 'line');
      spine.setAttribute('class', 'apple-rail-spine');
      spine.setAttribute('x1', String(RAIL_X));
      spine.setAttribute('y1', String(firstY));
      spine.setAttribute('x2', String(RAIL_X));
      spine.setAttribute('y2', String(lastY));
      this.gSpine.appendChild(spine);
    }

    for (const row of rows) {
      let len = row.isFolder ? 5.5 : 3.5;
      if (this.pointerY !== null) {
        const dy = row.centerY - this.pointerY;
        len += 7.5 * Math.exp(-(dy * dy) / (2 * 26 * 26));
      }
      if (activeRow === row) len = Math.max(len, 8.5);

      const tick = document.createElementNS(SVG_NS, 'line');
      tick.setAttribute('class', activeRow === row ? 'apple-rail-tick is-active' : 'apple-rail-tick');
      tick.setAttribute('x1', String(RAIL_X));
      tick.setAttribute('y1', String(row.centerY));
      tick.setAttribute('x2', String((RAIL_X + len).toFixed(2)));
      tick.setAttribute('y2', String(row.centerY));
      this.gTicks.appendChild(tick);
    }

    const expandedFolders = this.container.querySelectorAll('.tree-item.nav-folder:not(.is-collapsed)');
    const dParts = [];
    const activeParts = [];

    for (const folder of expandedFolders) {
      const fRect = folder.getBoundingClientRect();
      if (fRect.height === 0) continue;

      const folderSelf = folder.querySelector(':scope > .nav-folder-title');
      const chevron =
        folderSelf?.querySelector('.collapse-icon svg') ||
        folderSelf?.querySelector('.collapse-icon');
      const childrenBox = folder.querySelector(':scope > .tree-item-children');
      if (!folderSelf || !chevron || !childrenBox) continue;

      const chevRect = chevron.getBoundingClientRect();
      if (chevRect.width === 0) continue;

      const trunkX = this.snapHalf((chevRect.left + chevRect.right) / 2 - cRect.left + scrollLeft - 0.5);
      const trunkStartY = Math.round(chevRect.bottom - cRect.top + scrollTop + 4);

      const kidItems = [];
      for (const kid of childrenBox.children) {
        if (!kid.classList || !kid.classList.contains('tree-item')) continue;
        const kidSelf = kid.querySelector(':scope > .tree-item-self');
        if (!kidSelf) continue;
        const kr = kidSelf.getBoundingClientRect();
        if (kr.height === 0) continue;
        kidItems.push({ kid, kidSelf, kr });
      }

      if (!kidItems.length) continue;

      for (let i = 0; i < kidItems.length; i++) {
        const { kidSelf, kr } = kidItems[i];
        const kidY = this.snapHalf((kr.top + kr.bottom) / 2 - cRect.top + scrollTop - 0.5);

        const kidChev =
          kidSelf.querySelector('.collapse-icon svg') ||
          kidSelf.querySelector('.collapse-icon');
        const kidText = kidSelf.querySelector('.tree-item-inner');

        let targetLeftX;
        if (kidChev) {
          const kcr = kidChev.getBoundingClientRect();
          targetLeftX = kcr.left - cRect.left + scrollLeft - 4.5;
        } else if (kidText) {
          const ktr = kidText.getBoundingClientRect();
          targetLeftX = ktr.left - cRect.left + scrollLeft - 6;
        } else {
          targetLeftX = trunkX + 10;
        }

        const endX = Math.max(trunkX + 5.5, Math.round(targetLeftX * 2) / 2);
        const isLast = i === kidItems.length - 1;
        const isKidActive = kidSelf.classList.contains('is-active');

        if (isLast) {
          const r = Math.min(4.5, Math.max(0, kidY - trunkStartY), Math.max(0, endX - trunkX));
          if (r >= 2) {
            dParts.push(
              `M ${trunkX} ${trunkStartY} V ${(kidY - r).toFixed(1)} Q ${trunkX} ${kidY} ${(trunkX + r).toFixed(1)} ${kidY} H ${endX}`
            );
          } else if (kidY > trunkStartY) {
            dParts.push(`M ${trunkX} ${trunkStartY} V ${kidY} H ${endX}`);
          }
        } else {
          dParts.push(`M ${trunkX} ${kidY} H ${endX}`);
        }

        if (isKidActive) {
          activeParts.push(`M ${(trunkX + 1.5).toFixed(1)} ${kidY} H ${endX}`);
        }
      }
    }

    if (dParts.length) {
      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('class', 'apple-rail-connector');
      path.setAttribute('d', dParts.join(' '));
      this.gConnectors.appendChild(path);
    }

    if (activeParts.length) {
      const activePath = document.createElementNS(SVG_NS, 'path');
      activePath.setAttribute('class', 'apple-rail-connector-active');
      activePath.setAttribute('d', activeParts.join(' '));
      this.gConnectors.appendChild(activePath);
    }

    if (!this.isDragging) {
      if (activeRow) {
        this.orb.style.display = '';
        this.targetOrbY = activeRow.centerY;
        if (this.orbY === null) {
          this.orbY = this.targetOrbY;
          this.orb.setAttribute('cy', String(this.orbY));
        } else if (Math.abs(this.targetOrbY - this.orbY) > 0.2) {
          this.startSpringLoop();
        }
      } else {
        this.orb.style.display = 'none';
      }
    }
  }

  startSpringLoop() {
    if (this.rafId !== null) return;
    this.lastFrameTime = performance.now();
    const tick = (now) => {
      const dt = Math.min(0.032, (now - this.lastFrameTime) / 1000 || 0.016);
      this.lastFrameTime = now;

      if (this.targetOrbY === null) {
        this.rafId = null;
        return;
      }
      if (this.orbY === null) this.orbY = this.targetOrbY;

      const stiffness = 340;
      const damping = 32;
      const force = stiffness * (this.targetOrbY - this.orbY) - damping * this.orbV;
      this.orbV += force * dt;
      this.orbY += this.orbV * dt;

      this.orb.setAttribute('cy', this.orbY.toFixed(2));

      if (Math.abs(this.targetOrbY - this.orbY) < 0.12 && Math.abs(this.orbV) < 0.4) {
        this.orbY = this.targetOrbY;
        this.orbV = 0;
        this.orb.setAttribute('cy', String(this.orbY));
        this.rafId = null;
        return;
      }
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  destroy() {
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.mutationObserver?.disconnect();
    this.resizeObserver?.disconnect();
    this.container.removeEventListener('pointermove', this.onPointerMove);
    this.container.removeEventListener('pointerleave', this.onPointerLeave);
    this.hitStrip?.removeEventListener('pointerdown', this.onPointerDown);
    this.hitStrip?.removeEventListener('pointerup', this.onPointerUp);
    this.hitStrip?.removeEventListener('pointercancel', this.onPointerUp);
    this.clearPreview();
    this.svg?.remove();
    this.hitStrip?.remove();
  }
}

/* ==========================================================================
   Part 2: Main Plugin — Tree Rail + ChatGPT Export Conversation Beautifier
   ========================================================================== */
module.exports = class AppleTreeRailPlugin extends Plugin {
  async onload() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
    this.controllers = new Map();
    this.questionSnippetsCache = new Map();
    this.structureCache = new Map();
    this.shadowWrappers = new Set();
    this.outlineObserver = null;

    this.addSettingTab(new CompanionSettingTab(this.app, this));

    // Preload shared ~184KB DIL card runtime ONCE in memory
    try {
      await this.ensureDilRuntimeLoaded();
    } catch (e) {
      console.error('[apple-tree-rail] Failed to preload dil-render.js:', e);
    }

    // 0. Register lightweight `chatgpt-card` & `ui-card` codeblock renderers (0 iframes, instant Shadow DOM)
    this.registerMarkdownCodeBlockProcessor('chatgpt-card', (source, el, ctx) => {
      if (!this.settings.enableCardRenderer) {
        el.createEl('pre').createEl('code', { text: source });
        return;
      }
      this.renderLightweightCard(source, el, ctx);
    });

    this.registerMarkdownCodeBlockProcessor('ui-card', (source, el, ctx) => {
      if (!this.settings.enableCardRenderer) {
        el.createEl('pre').createEl('code', { text: source });
        return;
      }
      this.renderCustomUiCard(source, el, ctx);
    });

    this.registerEvent(
      this.app.workspace.on('css-change', () => {
        const isDark = document.body.classList.contains('theme-dark');
        for (const wrap of [...this.shadowWrappers]) {
          if (!wrap.isConnected) {
            this.shadowWrappers.delete(wrap);
            continue;
          }
          wrap.classList.toggle('is-dark', isDark);
        }
      })
    );

    // 1. Register Markdown PostProcessor for exported ChatGPT conversations
    this.registerMarkdownPostProcessor((el, ctx) => {
      this.processConversationBlock(el, ctx);
    });

    // 2. Global click listener for image Lightbox inspection in exported conversations
    this.onDocClick = (e) => {
      const target = e.target;
      if (!(target instanceof HTMLImageElement)) return;
      const inExport = target.closest('.is-chatgpt-export-view .markdown-preview-sizer');
      if (!inExport) return;
      // Ignore tiny icons inside interactive Prism iframes/cards
      if (target.closest('.block-language-viz, .prism-container')) return;
      e.preventDefault();
      e.stopPropagation();
      this.openLightbox(target.src, target.alt || '');
    };
    document.addEventListener('click', this.onDocClick, true);

    this.app.workspace.onLayoutReady(() => {
      this.syncExplorers();
      this.syncConversationViews(true);
      this.observeOutlinePanel();
    });

    this.registerEvent(
      this.app.workspace.on('layout-change', () => {
        this.syncExplorers();
        this.syncConversationViews(false);
        this.observeOutlinePanel();
      })
    );

    this.registerEvent(
      this.app.workspace.on('file-open', () => {
        for (const ctrl of this.controllers.values()) ctrl.scheduleRender();
        this.syncConversationViews(false);
        setTimeout(() => this.decorateOutlineItems(), 120);
      })
    );

    this.registerEvent(
      this.app.metadataCache.on('changed', (file) => {
        this.questionSnippetsCache.delete(file.path);
        this.structureCache.delete(file.path);
        this.syncConversationViews(false);
        setTimeout(() => this.decorateOutlineItems(), 120);
      })
    );
  }

  async ensureDilRuntimeLoaded() {
    if (sharedDilRuntime) return sharedDilRuntime;
    try {
      return loadDilRuntime(this);
    } catch (_) {
      // Mobile / non-Node fallback: read via Vault adapter once
      const pluginDir = this.manifest?.dir || '.obsidian/plugins/apple-tree-rail';
      const src = await this.app.vault.adapter.read(`${pluginDir}/dil-render.js`);
      const scope = {};
      new Function('globalThis', src)(scope);
      sharedDilRuntime = scope.ChatExportDilRender;
      return sharedDilRuntime;
    }
  }

  /* ------------------------------------------------------------------------
     Shared-Runtime Lightweight `chatgpt-card` Renderer (Shadow DOM, < 2ms)
     ------------------------------------------------------------------------ */
  renderLightweightCard(source, el, ctx) {
    let payload;
    try {
      payload = JSON.parse(source.trim());
    } catch (err) {
      el.createDiv({
        cls: 'gpt-dil-card-fallback',
        text: `卡片数据解析失败: ${err?.message || err}`
      });
      return;
    }

    try {
      const runtime = loadDilRuntime(this);
      const hostEl = el.createDiv({ cls: 'gpt-dil-card-host' });
      const shadow = hostEl.attachShadow({ mode: 'open' });

      const wrapperEl = document.createElement('div');
      wrapperEl.className = 'dil-shadow-body';
      if (document.body.classList.contains('theme-dark')) {
        wrapperEl.classList.add('is-dark');
      }

      const rootEl = document.createElement('div');
      rootEl.id = 'root';
      wrapperEl.appendChild(rootEl);
      shadow.appendChild(wrapperEl);
      this.shadowWrappers.add(wrapperEl);

      const docProxy = {
        defaultView: window,
        createElement: (tag) => document.createElement(tag),
        getElementById: (id) => (id === 'root' ? rootEl : shadow.getElementById(id)),
        querySelectorAll: (sel) => shadow.querySelectorAll(sel),
        head: shadow,
        body: wrapperEl,
        execCommand: (cmd) => document.execCommand(cmd)
      };

      runtime.mountLive(
        {
          frame: 0,
          card: Number(payload.card) || 0,
          dil: payload.dil,
          images: payload.images || {},
          blocks: payload.blocks || {},
          text: payload.text || null
        },
        docProxy,
        { postMessage: () => {} }
      );

      const patchStyle = document.createElement('style');
      patchStyle.textContent = SHADOW_PATCH_CSS;
      shadow.appendChild(patchStyle);
    } catch (err) {
      const fb = payload?.dil?.fallbackMarkdown;
      if (fb) {
        const box = el.createDiv({ cls: 'gpt-dil-card-fallback' });
        MarkdownRenderer.render(this.app, fb, box, ctx.sourcePath, this);
      } else {
        el.createDiv({
          cls: 'gpt-dil-card-fallback',
          text: `卡片渲染异常: ${err?.message || err}`
        });
      }
    }
  }

  /* ------------------------------------------------------------------------
     Custom Freeform HTML/SVG/Canvas `ui-card` Shadow DOM Renderer (< 1ms)
     For `obsidian-note` custom algorithm steppers, simulations & anatomy views
     ------------------------------------------------------------------------ */
  renderCustomUiCard(source, el, _ctx) {
    try {
      const runtime = loadDilRuntime(this);
      const hostEl = el.createDiv({ cls: 'gpt-dil-card-host' });
      const shadow = hostEl.attachShadow({ mode: 'open' });

      const baseStyle = document.createElement('style');
      baseStyle.textContent = `${runtime.CARD_CSS}\n${runtime.LIVE_CSS}\n${SHADOW_PATCH_CSS}`;
      shadow.appendChild(baseStyle);

      const wrapperEl = document.createElement('div');
      wrapperEl.className = 'dil-shadow-body';
      if (document.body.classList.contains('theme-dark')) {
        wrapperEl.classList.add('is-dark');
      }

      const rootEl = document.createElement('div');
      rootEl.className = 'dil-root live';
      wrapperEl.appendChild(rootEl);
      shadow.appendChild(wrapperEl);
      this.shadowWrappers.add(wrapperEl);

      // Extract `<script>` tags so HTML/SVG/CSS mounts cleanly first, then execute script with `(root, shadow, isDark)`
      const scripts = [];
      const htmlWithoutScripts = source.replace(
        /<script\b[^>]*>([\s\S]*?)<\/script>/gi,
        (_m, code) => {
          scripts.push(code);
          return '';
        }
      );

      rootEl.innerHTML = htmlWithoutScripts.trim();

      for (const code of scripts) {
        const fn = new Function('root', 'shadow', 'isDark', code);
        fn(rootEl, shadow, wrapperEl.classList.contains('is-dark'));
      }
    } catch (err) {
      el.createDiv({
        cls: 'gpt-dil-card-fallback',
        text: `交互组件渲染异常: ${err?.message || err}`
      });
    }
  }

  async saveSettings() {
    await this.saveData(this.settings);
    this.syncExplorers();
    await this.syncConversationViews(true);
  }

  /* ------------------------------------------------------------------------
     Sync `.is-chatgpt-export-view` class on Markdown leaves & extract snippets
     ------------------------------------------------------------------------ */
  async syncConversationViews(forceRerender) {
    const leaves = this.app.workspace.getLeavesOfType('markdown');
    for (const leaf of leaves) {
      const view = leaf.view;
      if (!(view instanceof MarkdownView)) continue;
      const file = view.file;
      const isExport = Boolean(this.settings.enableConversationView && isChatGptFile(this.app, file));
      const wasExport = view.containerEl.classList.contains('is-chatgpt-export-view');

      view.containerEl.classList.toggle('is-chatgpt-export-view', isExport);

      if (isExport && file) {
        await this.ensureQuestionSnippets(file);
        if (forceRerender || !wasExport) {
          view.previewMode?.rerender(true);
        }
      }
    }
    this.decorateOutlineItems();
  }

  async ensureQuestionSnippets(file) {
    if (this.questionSnippetsCache.has(file.path)) {
      return this.questionSnippetsCache.get(file.path);
    }
    try {
      const { userTurns } = getConversationStructure(this.app, file);
      if (!userTurns.length) return [];
      const raw = await this.app.vault.cachedRead(file);
      const lines = raw.split(/\r?\n/);
      const snippets = userTurns.map((turn, idx) => {
        const parts = [];
        let imgCount = 0;
        const limit = Math.min(lines.length - 1, turn.endLine, turn.headingLine + 25);
        for (let ln = turn.headingLine + 1; ln <= limit; ln++) {
          const line = lines[ln].trim();
          if (!line || line === '---') continue;
          if (/^!\[.*?\]\(.*?\)$/.test(line) || /^!\[\[.*?\]\]$/.test(line)) {
            imgCount++;
            continue;
          }
          const clean = line
            .replace(/!\[.*?\]\(.*?\)/g, '')
            .replace(/[*_`>#~]/g, '')
            .trim();
          if (clean) parts.push(clean);
          if (parts.join(' ').length >= 26) break;
        }
        let summary = parts.join(' ').trim();
        if (!summary && imgCount > 0) summary = `[图片 ×${imgCount}]`;
        if (!summary) summary = `第 ${idx + 1} 轮提问`;
        if (summary.length > 22) summary = summary.slice(0, 22) + '…';
        return summary;
      });
      this.questionSnippetsCache.set(file.path, snippets);
      return snippets;
    } catch (_) {
      return [];
    }
  }

  getCachedStructure(file) {
    const mtime = file.stat?.mtime || 0;
    const hit = this.structureCache.get(file.path);
    if (hit && hit.mtime === mtime) return hit.data;
    const data = getConversationStructure(this.app, file);
    this.structureCache.set(file.path, { mtime, data });
    return data;
  }

  /* ------------------------------------------------------------------------
     PostProcessor: Transform `## 我` into ChatGPT Bubbles + Thumbnail Gallery
     ------------------------------------------------------------------------ */
  processConversationBlock(el, ctx) {
    if (!this.settings.enableConversationView) return;
    // Fast-skip heavy codeblocks (`viz`), tables, and h3-h6 headings without calling getSectionInfo!
    const firstChild = el.firstElementChild;
    if (!firstChild) return;
    const tag = firstChild.tagName;
    if (tag !== 'H1' && tag !== 'H2' && tag !== 'HR' && tag !== 'P') {
      return;
    }

    const file = this.app.vault.getAbstractFileByPath(ctx.sourcePath);
    if (!file || !isChatGptFile(this.app, file)) return;

    const info = ctx.getSectionInfo(el);
    if (!info) return;

    const { fm, firstH1Line, userTurns, assistantHeadings } = this.getCachedStructure(file);
    const lineStart = info.lineStart;

    // 1. Top `# Title` -> Inject clean single-line metadata pill bar underneath
    if (firstH1Line !== null && lineStart === firstH1Line) {
      const h1 = el.querySelector('h1');
      if (h1 && !el.querySelector('.gpt-conv-meta-bar')) {
        const bar = document.createElement('div');
        bar.className = 'gpt-conv-meta-bar';

        if (fm.model) {
          const badge = document.createElement('span');
          badge.className = 'gpt-meta-badge';
          badge.textContent = String(fm.model);
          bar.appendChild(badge);
        }

        if (fm.created) {
          const dateStr = String(fm.created).slice(0, 16).replace('T', ' ');
          if (bar.childNodes.length) {
            const dot = document.createElement('span');
            dot.className = 'gpt-meta-dot';
            dot.textContent = '·';
            bar.appendChild(dot);
          }
          const timeEl = document.createElement('span');
          timeEl.textContent = dateStr;
          bar.appendChild(timeEl);
        }

        if (typeof fm.source === 'string' && fm.source.startsWith('http')) {
          const dot = document.createElement('span');
          dot.className = 'gpt-meta-dot';
          dot.textContent = '·';
          bar.appendChild(dot);

          const link = document.createElement('a');
          link.className = 'gpt-meta-link external-link';
          link.href = fm.source;
          link.target = '_blank';
          link.rel = 'noopener';
          link.textContent = '原对话链接 ↗';
          bar.appendChild(link);
        }

        const dot2 = document.createElement('span');
        dot2.className = 'gpt-meta-dot';
        dot2.textContent = '·';
        bar.appendChild(dot2);

        const toggleBtn = document.createElement('span');
        toggleBtn.className = 'gpt-meta-toggle';
        toggleBtn.textContent = '属性';
        toggleBtn.title = '展开或收起原始 YAML 属性面板';
        toggleBtn.addEventListener('click', () => {
          const viewEl = el.closest('.is-chatgpt-export-view');
          if (viewEl) viewEl.classList.toggle('show-raw-props');
        });
        bar.appendChild(toggleBtn);

        el.appendChild(bar);
      }
      return;
    }

    // 2. `## ChatGPT` heading -> Quietly collapse visual heading text
    if (assistantHeadings.has(lineStart)) {
      el.classList.add('gpt-turn-assistant-h2');
      return;
    }

    // 3. Check if this block belongs to any `## 我` user turn range
    const matchedTurn = userTurns.find(
      (t) => lineStart >= t.headingLine && lineStart <= t.endLine
    );

    // Also hide `<hr>` right before `## 我` or `## ChatGPT`
    if (el.querySelector(':scope > hr')) {
      const nextIsTurn =
        assistantHeadings.has(lineStart + 1) ||
        assistantHeadings.has(lineStart + 2) ||
        userTurns.some((t) => t.headingLine === lineStart + 1 || t.headingLine === lineStart + 2);
      if (matchedTurn || nextIsTurn) {
        el.classList.add('gpt-turn-hr');
        return;
      }
    }

    // Assistant block: collapse internal vision-thinking crop images (`alt="代码运行图表"`) into a neat clickable pill
    if (!matchedTurn) {
      const p = el.querySelector(':scope > p');
      if (p && !p.dataset.gptSandboxChecked) {
        p.dataset.gptSandboxChecked = '1';
        const sandboxEmbeds = [
          ...p.querySelectorAll(':scope > .internal-embed[alt="代码运行图表"], :scope > img[alt="代码运行图表"]')
        ];
        const hasOtherText = [...p.childNodes].some(
          (n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim().length > 0
        );
        if (sandboxEmbeds.length > 0 && !hasOtherText) {
          p.replaceChildren();
          for (const emb of sandboxEmbeds) {
            const pill = document.createElement('span');
            pill.className = 'gpt-sandbox-img-pill';
            pill.textContent = '🖼 查看模型读图预览';
            pill.appendChild(emb); // Keep hidden embed inside so Obsidian resolves its img.src
            pill.addEventListener('click', (ev) => {
              ev.preventDefault();
              ev.stopPropagation();
              const innerImg = emb.tagName === 'IMG' ? emb : emb.querySelector('img');
              if (innerImg?.src) this.openLightbox(innerImg.src, '模型读图预览');
            });
            p.appendChild(pill);
          }
        }
      }
      return;
    }

    // `## 我` heading itself
    if (lineStart === matchedTurn.headingLine && el.querySelector('h2')) {
      el.classList.add('gpt-turn-user-h2');
      if (matchedTurn.turnIndex === 1) el.classList.add('is-first-turn');
      return;
    }

    // User turn content block (`<p>`, `<ul>`, `<pre>`, etc.)
    el.classList.add('gpt-user-turn-block');
    if (matchedTurn.turnIndex === 1 && lineStart <= matchedTurn.headingLine + 3) {
      el.classList.add('is-first-user-block');
    }

    const p = el.querySelector(':scope > p');
    if (p && !p.dataset.gptBubbleProcessed) {
      p.dataset.gptBubbleProcessed = '1';

      const embeds = [...p.querySelectorAll(':scope > .internal-embed, :scope > img')];
      const otherNodes = [];

      for (const node of [...p.childNodes]) {
        if (
          node instanceof HTMLElement &&
          (node.classList.contains('internal-embed') || node.tagName === 'IMG')
        ) {
          continue;
        }
        otherNodes.push(node);
      }

      // Trim leading/trailing `<br>` and empty whitespace around text
      while (
        otherNodes.length &&
        ((otherNodes[0].nodeType === Node.TEXT_NODE && !otherNodes[0].textContent.trim()) ||
          otherNodes[0].nodeName === 'BR')
      ) {
        otherNodes.shift();
      }
      while (
        otherNodes.length &&
        ((otherNodes[otherNodes.length - 1].nodeType === Node.TEXT_NODE &&
          !otherNodes[otherNodes.length - 1].textContent.trim()) ||
          otherNodes[otherNodes.length - 1].nodeName === 'BR')
      ) {
        otherNodes.pop();
      }

      p.replaceChildren();

      if (embeds.length) {
        const gallery = document.createElement('span');
        gallery.className = 'gpt-user-attachments';
        for (const emb of embeds) {
          gallery.appendChild(emb);
        }
        p.appendChild(gallery);
      }

      if (otherNodes.length) {
        const bubble = document.createElement('span');
        bubble.className = 'gpt-user-bubble';
        for (const n of otherNodes) bubble.appendChild(n);
        p.appendChild(bubble);
      }
    } else if (!p && !el.classList.contains('gpt-user-bubble')) {
      // Lists / codeblocks sent by user
      const inner = el.firstElementChild;
      if (inner && !inner.classList.contains('gpt-user-bubble')) {
        inner.classList.add('gpt-user-bubble');
      }
    }
  }

  /* ------------------------------------------------------------------------
     Outline Panel Purification: Replace bare `我` with actual question summary!
     ------------------------------------------------------------------------ */
  observeOutlinePanel() {
    const outlineLeaf = this.app.workspace.getLeavesOfType('outline')[0];
    const container = outlineLeaf?.view?.containerEl?.querySelector('.view-content');
    if (!container || this.observedOutlineEl === container) return;

    this.outlineObserver?.disconnect();
    this.observedOutlineEl = container;
    this.outlineObserver = new MutationObserver(() => {
      this.decorateOutlineItems();
    });
    this.outlineObserver.observe(container, { childList: true, subtree: true });
    this.decorateOutlineItems();
  }

  decorateOutlineItems() {
    const activeFile = this.app.workspace.getActiveFile();
    const outlineLeaf = this.app.workspace.getLeavesOfType('outline')[0];
    const container = outlineLeaf?.view?.containerEl?.querySelector('.view-content');
    if (!container) return;

    const isExport = Boolean(this.settings.enableConversationView && isChatGptFile(this.app, activeFile));
    const snippets = activeFile ? this.questionSnippetsCache.get(activeFile.path) || [] : [];

    let userIdx = 0;
    const items = container.querySelectorAll('.tree-item-self');
    for (const item of items) {
      const inner = item.querySelector('.tree-item-inner');
      if (!inner) continue;

      const rawLabel = item.dataset.gptOrigLabel || inner.textContent.trim();

      if (!isExport) {
        if (item.dataset.gptOrigLabel) {
          inner.textContent = item.dataset.gptOrigLabel;
          delete item.dataset.gptOrigLabel;
          item.classList.remove('gpt-outline-user-item', 'gpt-outline-assistant-item');
        }
        continue;
      }

      if (rawLabel === '我' || rawLabel === 'You' || rawLabel === 'User') {
        item.dataset.gptOrigLabel = rawLabel;
        item.classList.add('gpt-outline-user-item');
        const qText = snippets[userIdx] || `提问 ${userIdx + 1}`;
        const turnNo = userIdx + 1;
        userIdx++;

        if (inner.dataset.gptRenderedQ !== `${turnNo}:${qText}`) {
          inner.dataset.gptRenderedQ = `${turnNo}:${qText}`;
          inner.replaceChildren();
          const badge = document.createElement('span');
          badge.className = 'gpt-outline-q-badge';
          badge.textContent = `Q${turnNo}`;
          inner.appendChild(badge);
          inner.appendChild(document.createTextNode(qText));
        }
      } else if (rawLabel === 'ChatGPT' || rawLabel === 'Assistant') {
        item.dataset.gptOrigLabel = rawLabel;
        item.classList.add('gpt-outline-assistant-item');
      }
    }
  }

  /* ------------------------------------------------------------------------
     High-Res Zoomable Lightbox for Textbook Photos & Diagrams
     ------------------------------------------------------------------------ */
  openLightbox(src, alt) {
    if (!src) return;
    const overlay = document.createElement('div');
    overlay.className = 'gpt-image-lightbox';

    const img = document.createElement('img');
    img.src = src;
    img.alt = alt;

    let scale = 1;
    let tx = 0;
    let ty = 0;

    const applyTransform = () => {
      img.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
    };

    overlay.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
        scale = Math.min(5, Math.max(0.6, scale * factor));
        if (scale <= 1.02) {
          tx = 0;
          ty = 0;
        }
        applyTransform();
      },
      { passive: false }
    );

    let dragging = false;
    let startX = 0;
    let startY = 0;

    img.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      dragging = true;
      startX = e.clientX - tx;
      startY = e.clientY - ty;
      img.setPointerCapture(e.pointerId);
    });

    img.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      tx = e.clientX - startX;
      ty = e.clientY - startY;
      applyTransform();
    });

    img.addEventListener('pointerup', (e) => {
      if (!dragging) return;
      dragging = false;
      try {
        img.releasePointerCapture(e.pointerId);
      } catch (_) {}
    });

    img.addEventListener('click', (e) => e.stopPropagation());

    const hint = document.createElement('div');
    hint.className = 'gpt-lightbox-hint';
    hint.textContent = '滚轮缩放 · 拖拽平移 · 点击空白处或按 Esc 关闭';

    const close = () => {
      overlay.remove();
      document.removeEventListener('keydown', onKey);
    };

    const onKey = (e) => {
      if (e.key === 'Escape') close();
    };

    overlay.addEventListener('click', close);
    document.addEventListener('keydown', onKey);

    overlay.appendChild(img);
    overlay.appendChild(hint);
    document.body.appendChild(overlay);
  }

  /* ------------------------------------------------------------------------
     Sync Left Tree Rail Controllers
     ------------------------------------------------------------------------ */
  syncExplorers() {
    if (!this.settings.enableTreeRail) {
      for (const ctrl of this.controllers.values()) ctrl.destroy();
      this.controllers.clear();
      return;
    }
    const seen = new Set();
    const leaves = this.app.workspace.getLeavesOfType('file-explorer');

    for (const leaf of leaves) {
      const container = leaf.view?.containerEl?.querySelector('.nav-files-container');
      if (!container) continue;
      seen.add(container);
      if (!this.controllers.has(container)) {
        this.controllers.set(container, new RailController(this.app, container));
      } else {
        this.controllers.get(container).scheduleRender();
      }
    }

    for (const [container, ctrl] of this.controllers.entries()) {
      if (!seen.has(container) || !container.isConnected) {
        ctrl.destroy();
        this.controllers.delete(container);
      }
    }
  }

  onunload() {
    document.removeEventListener('click', this.onDocClick, true);
    this.outlineObserver?.disconnect();
    document.querySelectorAll('.gpt-image-lightbox').forEach((el) => el.remove());

    // Clean up view classes
    for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
      leaf.view?.containerEl?.classList.remove('is-chatgpt-export-view', 'show-raw-props');
      leaf.view?.previewMode?.rerender(true);
    }

    for (const ctrl of this.controllers.values()) ctrl.destroy();
    this.controllers.clear();
  }
};

class CompanionSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl)
      .setName('Render interactive cards (chatgpt-card / ui-card)')
      .setDesc('Render exported ChatGPT Intelligent UI cards in zero-iframe Shadow DOM with shared runtime.')
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.enableCardRenderer).onChange(async (value) => {
          this.plugin.settings.enableCardRenderer = value;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName('Beautify exported ChatGPT conversations')
      .setDesc('Show right-aligned user chat bubbles, side-by-side photo thumbnails with zoom lightbox, and Q1/Q2 outline summaries.')
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.enableConversationView).onChange(async (value) => {
          this.plugin.settings.enableConversationView = value;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName('File Explorer SVG tree rail & spring orb')
      .setDesc('Draw precision CAD-aligned tree connectors, Gaussian wave ticks, and a draggable spring-physics active indicator.')
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.enableTreeRail).onChange(async (value) => {
          this.plugin.settings.enableTreeRail = value;
          await this.plugin.saveSettings();
        })
      );
  }
}

