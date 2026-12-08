'use strict';

const {
  Plugin,
  PluginSettingTab,
  Setting,
  Menu,
  Notice,
  requestUrl,
  MarkdownView,
  MarkdownRenderer,
  loadMathJax,
  renderMath,
  finishRenderMath
} = require('obsidian');

const OUTLINE_MATH_RE = /(?<!\\)\$\$(.+?)(?<!\\)\$\$|(?<!\\)\$([^\n$]+?)(?<!\\)\$/g;

const DEFAULT_AI_SYSTEM_PROMPT =
  '你是一位严谨、清晰、耐心的学习助教。请结合用户提供的笔记原文与上下文，用自然易懂的简体中文解答疑问；涉及数学公式请使用标准 LaTeX（行内 $...$，独立公式 $$...$$），回答结构紧凑直击要点。';

const DEFAULT_SETTINGS = {
  enableFluidChrome: true,
  enableCardRenderer: true,
  enableConversationView: true,
  enableTreeRail: true,
  enableReadingAnnotator: true,
  autoExternalizeCards: true,
  leftDrawerClosed: null,
  rightDrawerClosed: null,
  cardHeights: {},
  aiBaseUrl: 'https://api.deepseek.com/v1',
  aiApiKey: '',
  aiModel: 'deepseek-chat',
  aiCachedModels: [],
  aiSystemPrompt: DEFAULT_AI_SYSTEM_PROMPT
};

const CARD_STORE_DIR = '.chatgpt-cards';
const INLINE_EXTERNALIZE_THRESHOLD = 2048;

function computeCardHash(raw) {
  try {
    const crypto = require('crypto');
    return crypto.createHash('sha256').update(raw, 'utf8').digest('hex').slice(0, 20);
  } catch (_) {
    let h1 = 0x811c9dc5;
    let h2 = 5381;
    for (let i = 0; i < raw.length; i++) {
      const c = raw.charCodeAt(i);
      h1 ^= c;
      h1 = Math.imul(h1, 0x01000193);
      h2 = (Math.imul(h2, 33) ^ c) >>> 0;
    }
    return (h1 >>> 0).toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0') + raw.length.toString(16);
  }
}

function estimateCardHeight(payload) {
  if (!payload || typeof payload !== 'object') return 240;
  const fb = String(payload?.dil?.fallbackMarkdown || '');
  const lines = fb ? fb.split(/\r?\n/).filter((l) => l.trim().length > 0).length : 4;
  const imgCount = payload.images ? Object.keys(payload.images).length : 0;
  const rawEst = 130 + Math.min(lines, 18) * 22 + Math.min(imgCount, 3) * 90;
  return Math.max(160, Math.min(620, Math.round(rawEst)));
}

/* ==========================================================================
   Global Cached Media Query & Constructable Stylesheet Singletons
   (Zero per-frame matchMedia allocation & zero-copy Shadow DOM CSSOM sharing)
   ========================================================================== */
const REDUCED_MOTION_MQ =
  typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;
let prefersReducedMotion = Boolean(REDUCED_MOTION_MQ?.matches);
REDUCED_MOTION_MQ?.addEventListener?.('change', (e) => {
  prefersReducedMotion = e.matches;
});

let sharedDilRuntime = null;
function loadDilRuntime(plugin) {
  if (sharedDilRuntime) return sharedDilRuntime;
  if (globalThis.ChatExportDilRender) {
    sharedDilRuntime = globalThis.ChatExportDilRender;
    return sharedDilRuntime;
  }
  const basePath = plugin.app?.vault?.adapter?.basePath;
  const pluginDir = plugin.manifest?.dir || '.obsidian/plugins/pure-capsule-companion';
  if (basePath) {
    const path = require('path');
    const fullPath = path.join(basePath, pluginDir, 'dil-render.js');
    sharedDilRuntime = require(fullPath);
    return sharedDilRuntime;
  }
  throw new Error('dil-render.js runtime not loaded');
}

const SHADOW_PATCH_CSS = `
:host { display: block; width: 100%; contain: layout style; }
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

let sharedPatchSheet = null;
let sharedFullUiSheet = null;

function getSharedPatchSheet() {
  if (sharedPatchSheet) return sharedPatchSheet;
  if (typeof CSSStyleSheet !== 'undefined' && CSSStyleSheet.prototype.replaceSync) {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(SHADOW_PATCH_CSS);
    sharedPatchSheet = sheet;
  }
  return sharedPatchSheet;
}

function getSharedFullUiSheet(runtime) {
  if (sharedFullUiSheet) return sharedFullUiSheet;
  if (typeof CSSStyleSheet !== 'undefined' && CSSStyleSheet.prototype.replaceSync) {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(`${runtime.CARD_CSS}\n${runtime.LIVE_CSS}\n${SHADOW_PATCH_CSS}`);
    sharedFullUiSheet = sheet;
  }
  return sharedFullUiSheet;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const RAIL_X = 8.5;

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

/* ==========================================================================
   Helper: Proxy Click to Hidden Native Obsidian Action Buttons with Exact
   Anchor Coordinates (Prevents `display: none` menus from flying to (0, 0)!)
   ========================================================================== */
function dispatchAnchoredNativeClick(nativeEl, anchorBtnEl, event, placement = 'bottom-start') {
  if (!nativeEl) return;
  if (!anchorBtnEl?.isConnected) {
    nativeEl.click();
    return;
  }

  const r = anchorBtnEl.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) {
    nativeEl.click();
    return;
  }

  const prevMenus = new Set(document.querySelectorAll('body > .menu'));
  const proxyRect =
    placement === 'right'
      ? {
          x: r.right + 8,
          y: r.top,
          left: r.right + 8,
          top: r.top,
          right: r.right + 8,
          bottom: r.bottom,
          width: 0,
          height: r.height,
          toJSON() {
            return this;
          }
        }
      : {
          x: r.left,
          y: r.top,
          left: r.left,
          top: r.top,
          right: r.right,
          bottom: r.bottom + 4,
          width: r.width,
          height: r.height + 4,
          toJSON() {
            return this;
          }
        };

  const patchTargets = [];
  const candidates = [
    nativeEl,
    nativeEl.parentElement,
    ...Array.from(nativeEl.querySelectorAll('.clickable-icon'))
  ];
  for (const c of candidates) {
    if (c && !patchTargets.includes(c)) patchTargets.push(c);
  }

  const savedOwn = patchTargets.map((el) => ({
    el,
    hasOwn: Object.prototype.hasOwnProperty.call(el, 'getBoundingClientRect'),
    prev: el.getBoundingClientRect
  }));

  for (const { el } of savedOwn) {
    el.getBoundingClientRect = () => proxyRect;
  }

  const cx = placement === 'right' ? r.right + 8 : r.left + r.width / 2;
  const cy = placement === 'right' ? r.top + r.height / 2 : r.bottom + 6;

  try {
    nativeEl.dispatchEvent(
      new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        view: window,
        clientX: cx,
        clientY: cy
      })
    );
  } finally {
    for (const { el, hasOwn, prev } of savedOwn) {
      if (hasOwn) el.getBoundingClientRect = prev;
      else delete el.getBoundingClientRect;
    }
  }

  const snapNewMenus = () => {
    const menus = document.querySelectorAll('body > .menu');
    for (const menuEl of menus) {
      if (prevMenus.has(menuEl)) continue;
      const mw = menuEl.offsetWidth || 216;
      const mh = menuEl.offsetHeight || 240;

      if (placement === 'right') {
        const targetLeft = Math.round(r.right + 10);
        const targetTop = clamp(
          Math.round(r.top - 4),
          12,
          Math.max(12, window.innerHeight - mh - 12)
        );
        menuEl.style.left = `${targetLeft}px`;
        menuEl.style.top = `${targetTop}px`;
        menuEl.style.right = 'auto';
        menuEl.style.bottom = 'auto';
        menuEl.style.maxHeight = `${Math.max(180, window.innerHeight - targetTop - 14)}px`;
        menuEl.style.transformOrigin = 'left top';
      } else if (placement === 'bottom-end') {
        const targetLeft = clamp(
          Math.round(r.right - mw + 6),
          12,
          Math.max(12, window.innerWidth - mw - 12)
        );
        const targetTop = Math.round(r.bottom + 6);
        menuEl.style.left = `${targetLeft}px`;
        menuEl.style.top = `${targetTop}px`;
        menuEl.style.right = 'auto';
        menuEl.style.bottom = 'auto';
        menuEl.style.maxHeight = `${Math.max(180, window.innerHeight - targetTop - 14)}px`;
        menuEl.style.transformOrigin = 'top right';
      } else {
        const targetLeft = clamp(
          Math.round(r.left - 4),
          12,
          Math.max(12, window.innerWidth - mw - 12)
        );
        const targetTop = Math.round(r.bottom + 6);
        menuEl.style.left = `${targetLeft}px`;
        menuEl.style.top = `${targetTop}px`;
        menuEl.style.right = 'auto';
        menuEl.style.bottom = 'auto';
        menuEl.style.maxHeight = `${Math.max(180, window.innerHeight - targetTop - 14)}px`;
        menuEl.style.transformOrigin = 'top left';
      }
    }
  };

  snapNewMenus();
  requestAnimationFrame(snapNewMenus);
}

/* ==========================================================================
   Helper: Detect & Parse ChatGPT Exported Conversation Metadata & Smart Title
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

function getSmartLeafTitle(app, leaf, fallbackHeaderEl) {
  const file = leaf?.view?.file;
  if (file) {
    const cache = app.metadataCache.getFileCache(file);
    if (isChatGptFile(app, file) || file.basename === 'conversation') {
      const fmTitle = cache?.frontmatter?.title;
      if (typeof fmTitle === 'string' && fmTitle.trim()) {
        return { title: fmTitle.trim(), isChat: true };
      }
      const h1 = cache?.headings?.find((h) => h.level === 1);
      if (h1 && h1.heading?.trim()) {
        return { title: h1.heading.trim(), isChat: true };
      }
      if (file.parent?.name && file.basename === 'conversation') {
        const cleanParent = file.parent.name
          .replace(/\s*-\s*\d{4}-\d{2}-\d{2}\s*\([a-f0-9]+\)\s*$/i, '')
          .trim();
        if (cleanParent) return { title: cleanParent, isChat: true };
      }
    }
    return { title: file.basename, isChat: isChatGptFile(app, file) };
  }
  const headerTitle =
    fallbackHeaderEl?.querySelector('.workspace-tab-header-inner-title')?.textContent?.trim() ||
    leaf?.getDisplayText?.()?.trim() ||
    '新标签页';
  return { title: headerTitle, isChat: false };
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

function findUserTurnAtLine(userTurns, line) {
  let lo = 0;
  let hi = userTurns.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const t = userTurns[mid];
    if (line < t.headingLine) {
      hi = mid - 1;
    } else if (line > t.endLine) {
      lo = mid + 1;
    } else {
      return t;
    }
  }
  return null;
}

/* ==========================================================================
   Engine 1A: MagneticLiquidDock (Zero-Reflow Cached Geometry Edition)
   ========================================================================== */
const SIDEBAR_ICON_SVG = (isExpanded) => `
<svg viewBox="0 0 18 18" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round">
  <rect x="2.25" y="3" width="13.5" height="12" rx="2.6" />
  ${isExpanded ? '<rect x="3.4" y="4.15" width="3.8" height="9.7" rx="1.2" fill="currentColor" fill-opacity="0.24" stroke="none" />' : ''}
  <line x1="7.35" y1="3.4" x2="7.35" y2="14.6" />
</svg>`;

class MagneticLiquidDock {
  constructor(app, plugin) {
    this.app = app;
    this.plugin = plugin;
    this.dockW = 42;
    this.svgPad = 20;
    this.svgExtraRight = 10;

    this.cachedHeight = 180;
    this.cachedRectLeft = 14;
    this.cachedRectTop = 300;
    this.lastSvgW = 0;
    this.lastSvgH = 0;
    this.lastHullD = '';
    this.lastSig = '';

    this.pointerX = null;
    this.pointerY = null;
    this.bulgeAmp = 0;
    this.bulgeVAmp = 0;
    this.bulgeY = 80;
    this.bulgeVY = 0;

    this.spotY = 24;
    this.spotVY = 0;
    this.spotOpacity = 0;
    this.spotVOpacity = 0;
    this.hasSpotInit = false;

    this.tipY = 24;
    this.tipVY = 0;
    this.tipVisible = false;
    this.tipDelayTimer = null;
    this.tipHideTimer = null;
    this.hoveredItem = null;

    this.items = [];
    this.rafId = null;
    this.lastTime = 0;
    this.syncQueued = false;

    this.mount();
  }

  mount() {
    const workspaceEl = this.app.workspace.containerEl;
    if (!workspaceEl) return;

    workspaceEl.querySelectorAll('.apple-fluid-dock').forEach((n) => n.remove());
    document.body.classList.add('has-apple-fluid-dock');

    this.el = document.createElement('div');
    this.el.className = 'apple-fluid-dock';
    this.el.setAttribute('role', 'toolbar');
    this.el.setAttribute('aria-label', '快捷工具坞');

    const uid = Math.random().toString(36).slice(2, 8);
    this.svg = document.createElementNS(SVG_NS, 'svg');
    this.svg.setAttribute('class', 'apple-dock-svg');
    this.svg.setAttribute('aria-hidden', 'true');

    const defs = document.createElementNS(SVG_NS, 'defs');
    const shadowFilter = document.createElementNS(SVG_NS, 'filter');
    shadowFilter.setAttribute('id', `apple-dock-sh-${uid}`);
    shadowFilter.setAttribute('x', '-30%');
    shadowFilter.setAttribute('y', '-10%');
    shadowFilter.setAttribute('width', '165%');
    shadowFilter.setAttribute('height', '124%');
    const feDrop = document.createElementNS(SVG_NS, 'feDropShadow');
    feDrop.setAttribute('dx', '0');
    feDrop.setAttribute('dy', '5');
    feDrop.setAttribute('stdDeviation', '7');
    feDrop.setAttribute('flood-color', '#000000');
    feDrop.setAttribute('flood-opacity', '0.065');
    feDrop.setAttribute('class', 'apple-dock-fe-shadow');
    shadowFilter.appendChild(feDrop);
    defs.appendChild(shadowFilter);

    this.rimGrad = document.createElementNS(SVG_NS, 'linearGradient');
    this.rimGrad.setAttribute('id', `apple-dock-rim-${uid}`);
    this.rimGrad.setAttribute('gradientUnits', 'userSpaceOnUse');
    this.rimGrad.setAttribute('x1', '0');
    this.rimGrad.setAttribute('y1', '0');
    this.rimGrad.setAttribute('x2', '48');
    this.rimGrad.setAttribute('y2', '180');

    const s1 = document.createElementNS(SVG_NS, 'stop');
    s1.setAttribute('offset', '0%');
    s1.setAttribute('class', 'apple-rim-stop-hi');
    const s2 = document.createElementNS(SVG_NS, 'stop');
    s2.setAttribute('offset', '50%');
    s2.setAttribute('class', 'apple-rim-stop-mid');
    const s3 = document.createElementNS(SVG_NS, 'stop');
    s3.setAttribute('offset', '100%');
    s3.setAttribute('class', 'apple-rim-stop-lo');
    this.rimGrad.append(s1, s2, s3);
    defs.appendChild(this.rimGrad);
    this.svg.appendChild(defs);

    this.hullFill = document.createElementNS(SVG_NS, 'path');
    this.hullFill.setAttribute('class', 'apple-dock-hull-fill');
    this.hullFill.setAttribute('filter', `url(#apple-dock-sh-${uid})`);

    this.spotOrb = document.createElementNS(SVG_NS, 'circle');
    this.spotOrb.setAttribute('class', 'apple-dock-spotlight');
    this.spotOrb.setAttribute('cx', String(this.svgPad + this.dockW / 2));
    this.spotOrb.setAttribute('r', '15.5');
    this.spotOrb.style.opacity = '0';

    this.hullRim = document.createElementNS(SVG_NS, 'path');
    this.hullRim.setAttribute('class', 'apple-dock-hull-rim');
    this.hullRim.setAttribute('stroke', `url(#apple-dock-rim-${uid})`);

    this.svg.append(this.hullFill, this.spotOrb, this.hullRim);

    this.listEl = document.createElement('div');
    this.listEl.className = 'apple-dock-items';

    this.tooltipEl = document.createElement('div');
    this.tooltipEl.className = 'apple-dock-tooltip';
    this.tooltipTextEl = document.createElement('span');
    this.tooltipTextEl.className = 'apple-dock-tooltip-text';
    this.tooltipEl.appendChild(this.tooltipTextEl);

    this.el.append(this.svg, this.listEl, this.tooltipEl);
    workspaceEl.appendChild(this.el);

    // Measure bounding box ONLY on pointerenter & resize — zero layout queries during 1000Hz pointermove!
    this.onPointerEnter = () => {
      const r = this.el.getBoundingClientRect();
      this.cachedRectLeft = r.left;
      this.cachedRectTop = r.top;
    };

    this.onPointerMove = (e) => {
      this.pointerX = e.clientX - this.cachedRectLeft;
      this.pointerY = e.clientY - this.cachedRectTop;
      this.updateHoveredItem();
      this.ensureLoop();
    };

    this.onPointerLeave = () => {
      this.pointerX = null;
      this.pointerY = null;
      this.setHoveredItem(null);
      for (const it of this.items) it.pressed = false;
      this.ensureLoop();
    };

    this.el.addEventListener('pointerenter', this.onPointerEnter, { passive: true });
    this.el.addEventListener('pointermove', this.onPointerMove, { passive: true });
    this.el.addEventListener('pointerleave', this.onPointerLeave, { passive: true });

    this.resizeObserver = new ResizeObserver(() => {
      requestAnimationFrame(() => {
        this.measureStaticGeometry();
        this.drawHull(true);
      });
    });
    this.resizeObserver.observe(workspaceEl);
    this.resizeObserver.observe(this.el);

    this.observeNativeRibbon();
    this.syncItems(true);
  }

  observeNativeRibbon() {
    const nativeRibbon = document.querySelector('.workspace-ribbon.mod-primary');
    if (!nativeRibbon) return;
    this.ribbonObserver = new MutationObserver(() => this.scheduleSync());
    this.ribbonObserver.observe(nativeRibbon, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['style', 'class', 'aria-label']
    });
  }

  scheduleSync() {
    if (this.syncQueued) return;
    this.syncQueued = true;
    requestAnimationFrame(() => {
      this.syncQueued = false;
      this.syncItems(false);
    });
  }

  syncSidebarToggleState() {
    const toggleItem = this.items[0];
    if (!toggleItem || toggleItem.kind !== 'sidebar-toggle') return;
    const isExpanded = !this.plugin.leftDrawerClosed;
    if (toggleItem.toggled === isExpanded) return;
    toggleItem.toggled = isExpanded;
    toggleItem.iconWrap.innerHTML = SIDEBAR_ICON_SVG(isExpanded);
    toggleItem.btnEl.classList.toggle('is-toggled-on', isExpanded);
    toggleItem.label = isExpanded ? '收起文件栏' : '展开文件栏';
    if (this.hoveredItem === toggleItem && this.tipVisible) {
      this.tooltipTextEl.textContent = toggleItem.label;
    }
  }

  syncItems(force) {
    if (!this.el?.isConnected) return;
    const nativeRibbon = document.querySelector('.workspace-ribbon.mod-primary');
    const isExpanded = !this.plugin.leftDrawerClosed;

    const actionBtns = nativeRibbon
      ? Array.from(nativeRibbon.querySelectorAll('.side-dock-actions .clickable-icon')).filter(
          (b) => getComputedStyle(b).display !== 'none'
        )
      : [];
    const settingBtns = nativeRibbon
      ? Array.from(nativeRibbon.querySelectorAll('.side-dock-settings .clickable-icon')).filter(
          (b) => getComputedStyle(b).display !== 'none'
        )
      : [];

    const sig = [
      ...actionBtns.map((b) => `A:${b.getAttribute('aria-label') || ''}`),
      ...settingBtns.map((b) => `S:${b.getAttribute('aria-label') || ''}`)
    ].join('|');

    if (!force && sig === this.lastSig && this.items.length > 0) {
      this.syncSidebarToggleState();
      return;
    }
    this.lastSig = sig;

    const descriptors = [
      {
        kind: 'sidebar-toggle',
        label: isExpanded ? '收起文件栏' : '展开文件栏',
        svgHtml: SIDEBAR_ICON_SVG(isExpanded),
        toggled: isExpanded,
        onClick: () => {
          this.plugin.toggleLeftDrawer();
        }
      }
    ];

    if (actionBtns.length) {
      descriptors.push({ kind: 'divider' });
      for (const nb of actionBtns) {
        const svg = nb.querySelector('svg');
        descriptors.push({
          kind: 'action',
          label: nb.getAttribute('aria-label') || nb.getAttribute('title') || '功能操作',
          svgHtml: svg ? svg.outerHTML : nb.innerHTML,
          nativeBtn: nb
        });
      }
    }

    if (settingBtns.length) {
      descriptors.push({ kind: 'divider' });
      for (const nb of settingBtns) {
        const svg = nb.querySelector('svg');
        descriptors.push({
          kind: 'setting',
          label: nb.getAttribute('aria-label') || nb.getAttribute('title') || '设置',
          svgHtml: svg ? svg.outerHTML : nb.innerHTML,
          nativeBtn: nb
        });
      }
    }

    this.listEl.replaceChildren();
    this.items = [];

    for (const desc of descriptors) {
      if (desc.kind === 'divider') {
        const div = document.createElement('div');
        div.className = 'apple-dock-divider';
        this.listEl.appendChild(div);
        continue;
      }

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'apple-dock-btn';
      if (desc.toggled) btn.classList.add('is-toggled-on');
      btn.setAttribute('aria-label', desc.label);

      const iconWrap = document.createElement('span');
      iconWrap.className = 'apple-dock-icon';
      iconWrap.innerHTML = desc.svgHtml;
      btn.appendChild(iconWrap);

      const item = {
        kind: desc.kind,
        label: desc.label,
        toggled: Boolean(desc.toggled),
        btnEl: btn,
        iconWrap,
        nativeBtn: desc.nativeBtn || null,
        centerY: 0,
        scale: 1,
        vScale: 0,
        tx: 0,
        vTx: 0,
        ty: 0,
        vTy: 0,
        pressed: false
      };

      btn.addEventListener('pointerdown', (e) => {
        if (e.button === 0) {
          item.pressed = true;
          this.ensureLoop();
        }
      });

      const release = () => {
        if (item.pressed) {
          item.pressed = false;
          this.ensureLoop();
        }
      };
      btn.addEventListener('pointerup', release);
      btn.addEventListener('pointercancel', release);

      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (desc.onClick) desc.onClick(e);
        else if (item.nativeBtn) dispatchAnchoredNativeClick(item.nativeBtn, btn, e, 'right');
      });

      btn.addEventListener('contextmenu', (e) => {
        if (!item.nativeBtn) return;
        e.preventDefault();
        e.stopPropagation();
        item.nativeBtn.dispatchEvent(
          new MouseEvent('contextmenu', {
            bubbles: true,
            cancelable: true,
            view: window,
            clientX: e.clientX,
            clientY: e.clientY,
            button: 2
          })
        );
      });

      this.listEl.appendChild(btn);
      this.items.push(item);
    }

    requestAnimationFrame(() => {
      this.measureStaticGeometry();
      this.drawHull(true);
    });
  }

  /* Pure static offset measurement: unaffected by active `transform` and never called inside rAF loop */
  measureStaticGeometry() {
    if (!this.el?.isConnected) return;
    const r = this.el.getBoundingClientRect();
    if (r.height === 0) return;
    this.cachedRectLeft = r.left;
    this.cachedRectTop = r.top;
    this.cachedHeight = Math.max(this.dockW, this.el.offsetHeight);
    const padTop = this.listEl.offsetTop;
    for (const it of this.items) {
      it.centerY = padTop + it.btnEl.offsetTop + it.btnEl.offsetHeight / 2;
    }
  }

  updateHoveredItem() {
    if (this.pointerY === null || !this.items.length) {
      this.setHoveredItem(null);
      return;
    }
    let best = null;
    let bestDist = 24;
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i];
      const d = Math.abs(it.centerY - this.pointerY);
      if (d < bestDist) {
        bestDist = d;
        best = it;
      }
    }
    this.setHoveredItem(best);
  }

  setHoveredItem(item) {
    if (this.hoveredItem === item) return;
    this.hoveredItem = item;
    clearTimeout(this.tipDelayTimer);
    clearTimeout(this.tipHideTimer);

    if (item) {
      if (!this.hasSpotInit) {
        this.spotY = item.centerY;
        this.tipY = item.centerY;
        this.hasSpotInit = true;
      }
      if (this.tipVisible) {
        this.swapTooltipLabel(item.label);
      } else {
        this.tooltipTextEl.textContent = item.label;
        this.tipY = item.centerY;
        this.tooltipEl.style.transform = `translate3d(0, ${(this.tipY - 13).toFixed(2)}px, 0) scale(0.95)`;
        this.tipDelayTimer = setTimeout(() => {
          if (this.hoveredItem === item) {
            this.tipVisible = true;
            this.tooltipEl.classList.add('is-visible');
            this.ensureLoop();
          }
        }, 125);
      }
    } else {
      this.tipHideTimer = setTimeout(() => {
        this.tipVisible = false;
        this.hasSpotInit = false;
        this.tooltipEl.classList.remove('is-visible');
      }, 90);
    }
  }

  swapTooltipLabel(nextText) {
    if (this.tooltipTextEl.textContent === nextText) return;
    this.tooltipTextEl.classList.add('is-blurring');
    this.tooltipTextEl.textContent = nextText;
    requestAnimationFrame(() => {
      setTimeout(() => this.tooltipTextEl.classList.remove('is-blurring'), 90);
    });
  }

  buildHullPath(w, h, bulgeAmp, bulgeY) {
    const p = this.svgPad;
    const r = w / 2;
    const xL = p;
    const xC = p + r;
    const xR = p + w;
    const yT = p;
    const yArcT = p + r;
    const yArcB = p + Math.max(r, h - r);
    const yB = p + Math.max(w, h);

    if (Math.abs(bulgeAmp) < 0.06 || yArcB <= yArcT + 2) {
      return `M ${xC} ${yT} A ${r} ${r} 0 0 1 ${xR} ${yArcT} V ${yArcB} A ${r} ${r} 0 0 1 ${xC} ${yB} A ${r} ${r} 0 0 1 ${xL} ${yArcB} V ${yArcT} A ${r} ${r} 0 0 1 ${xC} ${yT} Z`;
    }

    const span = yArcB - yArcT;
    const targetY = p + bulgeY;
    const segs = [`M ${xC} ${yT}`, `A ${r} ${r} 0 0 1 ${xR} ${yArcT}`];
    const steps = Math.max(10, Math.round(span / 4));

    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const y = yArcT + span * t;
      const s = Math.sin(Math.PI * t);
      const dy = y - targetY;
      const dx = bulgeAmp * s * s * Math.exp(-(dy * dy) / 1352);
      segs.push(`L ${(xR + dx).toFixed(2)} ${y.toFixed(2)}`);
    }

    segs.push(
      `A ${r} ${r} 0 0 1 ${xC} ${yB}`,
      `A ${r} ${r} 0 0 1 ${xL} ${yArcB}`,
      `V ${yArcT}`,
      `A ${r} ${r} 0 0 1 ${xC} ${yT}`,
      'Z'
    );
    return segs.join(' ');
  }

  drawHull(forceAttr = false) {
    const h = this.cachedHeight;
    const svgW = this.dockW + this.svgPad * 2 + this.svgExtraRight;
    const svgH = h + this.svgPad * 2;

    if (forceAttr || svgW !== this.lastSvgW || svgH !== this.lastSvgH) {
      this.lastSvgW = svgW;
      this.lastSvgH = svgH;
      this.svg.setAttribute('width', String(svgW));
      this.svg.setAttribute('height', String(svgH));
      this.svg.setAttribute('viewBox', `0 0 ${svgW} ${svgH}`);
    }

    const d = this.buildHullPath(this.dockW, h, this.bulgeAmp, this.bulgeY);
    if (d !== this.lastHullD) {
      this.lastHullD = d;
      this.hullFill.setAttribute('d', d);
      this.hullRim.setAttribute('d', d);
    }

    if (this.pointerY !== null) {
      this.rimGrad.setAttribute('x1', '44');
      this.rimGrad.setAttribute('y1', String(Math.max(0, (this.pointerY - 40) | 0)));
      this.rimGrad.setAttribute('y2', String(Math.min(svgH, (this.pointerY + 95) | 0)));
    }

    this.spotOrb.setAttribute('cy', (this.svgPad + this.spotY).toFixed(2));
    this.spotOrb.style.opacity = clamp(this.spotOpacity, 0, 1).toFixed(3);
  }

  ensureLoop() {
    if (this.rafId !== null) return;
    this.lastTime = performance.now();
    const step = (now) => {
      const dt = Math.min(0.032, (now - this.lastTime) / 1000 || 0.016);
      this.lastTime = now;
      if (this.stepPhysics(dt)) {
        this.rafId = requestAnimationFrame(step);
      } else {
        this.rafId = null;
      }
    };
    this.rafId = requestAnimationFrame(step);
  }

  stepPhysics(dt) {
    let activeMotion = false;
    const kSpring = 430;
    const cDamp = 30;

    const targetBulge = this.pointerY !== null && !prefersReducedMotion ? 3.8 : 0;
    this.bulgeVAmp += (360 * (targetBulge - this.bulgeAmp) - 28 * this.bulgeVAmp) * dt;
    this.bulgeAmp += this.bulgeVAmp * dt;
    if (Math.abs(targetBulge - this.bulgeAmp) > 0.02 || Math.abs(this.bulgeVAmp) > 0.08) {
      activeMotion = true;
    } else {
      this.bulgeAmp = targetBulge;
      this.bulgeVAmp = 0;
    }

    if (this.pointerY !== null) {
      this.bulgeVY += (480 * (this.pointerY - this.bulgeY) - 34 * this.bulgeVY) * dt;
      this.bulgeY += this.bulgeVY * dt;
      if (Math.abs(this.pointerY - this.bulgeY) > 0.1) activeMotion = true;
    }

    const targetSpotOp = this.hoveredItem ? 1 : 0;
    this.spotVOpacity += (380 * (targetSpotOp - this.spotOpacity) - 32 * this.spotVOpacity) * dt;
    this.spotOpacity += this.spotVOpacity * dt;
    if (Math.abs(targetSpotOp - this.spotOpacity) > 0.008) activeMotion = true;
    else {
      this.spotOpacity = targetSpotOp;
      this.spotVOpacity = 0;
    }

    if (this.hoveredItem) {
      this.spotVY += (480 * (this.hoveredItem.centerY - this.spotY) - 34 * this.spotVY) * dt;
      this.spotY += this.spotVY * dt;
      if (Math.abs(this.hoveredItem.centerY - this.spotY) > 0.08) activeMotion = true;

      this.tipVY += (480 * (this.hoveredItem.centerY - this.tipY) - 34 * this.tipVY) * dt;
      this.tipY += this.tipVY * dt;
      if (Math.abs(this.hoveredItem.centerY - this.tipY) > 0.08) activeMotion = true;
    }

    if (this.tipVisible) {
      this.tooltipEl.style.transform = `translate3d(0, ${(this.tipY - 13).toFixed(2)}px, 0) scale(1)`;
    }

    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i];
      let targetScale = 1;
      let targetTx = 0;
      let targetTy = 0;

      if (it.pressed) {
        targetScale = 0.88;
      } else if (this.pointerY !== null && !prefersReducedMotion) {
        const dy = this.pointerY - it.centerY;
        const prox = Math.exp(-(dy * dy) / 1250);
        targetScale = 1 + 0.19 * prox;
        if (this.hoveredItem === it && this.pointerX !== null) {
          targetTx = clamp((this.pointerX - 21) * 0.16, -2.4, 2.8);
          targetTy = clamp(dy * 0.14, -2.4, 2.4);
        }
      }

      it.vScale += (kSpring * (targetScale - it.scale) - cDamp * it.vScale) * dt;
      it.scale += it.vScale * dt;
      it.vTx += (kSpring * (targetTx - it.tx) - cDamp * it.vTx) * dt;
      it.tx += it.vTx * dt;
      it.vTy += (kSpring * (targetTy - it.ty) - cDamp * it.vTy) * dt;
      it.ty += it.vTy * dt;

      const movingItem =
        Math.abs(targetScale - it.scale) > 0.002 ||
        Math.abs(it.vScale) > 0.01 ||
        Math.abs(targetTx - it.tx) > 0.04 ||
        Math.abs(targetTy - it.ty) > 0.04;

      if (movingItem) {
        activeMotion = true;
        it.btnEl.style.transform = `translate3d(${it.tx.toFixed(2)}px, ${it.ty.toFixed(2)}px, 0) scale(${it.scale.toFixed(3)})`;
      } else if (it.scale !== targetScale || it.tx !== targetTx || it.ty !== targetTy) {
        it.scale = targetScale;
        it.vScale = 0;
        it.tx = targetTx;
        it.vTx = 0;
        it.ty = targetTy;
        it.vTy = 0;
        it.btnEl.style.transform =
          targetScale === 1 && targetTx === 0 && targetTy === 0
            ? ''
            : `translate3d(${targetTx}px, ${targetTy}px, 0) scale(${targetScale})`;
      }
    }

    this.drawHull(false);
    return activeMotion;
  }

  destroy() {
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    clearTimeout(this.tipDelayTimer);
    clearTimeout(this.tipHideTimer);
    this.ribbonObserver?.disconnect();
    this.resizeObserver?.disconnect();
    this.el?.removeEventListener('pointerenter', this.onPointerEnter);
    this.el?.removeEventListener('pointermove', this.onPointerMove);
    this.el?.removeEventListener('pointerleave', this.onPointerLeave);
    this.el?.remove();
    document.body.classList.remove('has-apple-fluid-dock');
  }
}

/* ==========================================================================
   Engine 1B: SidebarCapsuleBar (Shared Zero-Reflow Horizontal Capsule Dock)
   Drives BOTH Left File Explorer header and Right Outline/Backlinks header!
   ========================================================================== */
const RIGHT_DRAWER_HIDE_SVG = `
<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
  <rect x="2" y="2.5" width="12" height="11" rx="2.3" />
  <line x1="9.5" y1="2.9" x2="9.5" y2="13.1" />
  <polyline points="5.2 6.2 7.2 8 5.2 9.8" />
</svg>`;

const RIGHT_WAKE_CHEVRON_SVG = `
<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
  <polyline points="10 4.2 6.2 8 10 11.8" />
</svg>`;

const OUTLINE_TURN_CHEVRON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" class="svg-icon right-triangle"><path d="M3 8L12 17L21 8"></path></svg>`;

class SidebarCapsuleBar {
  constructor(app, plugin, splitSelector, bodyFlagClass, toolbarLabel) {
    this.app = app;
    this.plugin = plugin;
    this.splitSelector = splitSelector;
    this.bodyFlagClass = bodyFlagClass;
    this.toolbarLabel = toolbarLabel || '侧栏工具胶囊';
    this.barH = 36;
    this.svgPad = 16;
    this.svgExtraBottom = 8;

    this.cachedWidth = 220;
    this.cachedRectLeft = 72;
    this.cachedRectTop = 50;
    this.lastSvgW = 0;
    this.lastSvgH = 0;
    this.lastHullD = '';

    this.pointerX = null;
    this.pointerY = null;
    this.bulgeAmp = 0;
    this.bulgeVAmp = 0;
    this.bulgeX = 80;
    this.bulgeVX = 0;

    this.spotX = 24;
    this.spotVX = 0;
    this.spotOp = 0;
    this.spotVOp = 0;
    this.hasSpotInit = false;

    this.tipX = 24;
    this.tipVX = 0;
    this.tipVisible = false;
    this.tipDelayTimer = null;
    this.tipHideTimer = null;
    this.hoveredItem = null;

    this.items = [];
    this.rafId = null;
    this.lastTime = 0;
    this.syncQueued = false;
    this.lastSig = '';

    this.mount();
  }

  mount() {
    const splitEl = document.querySelector(this.splitSelector);
    if (!splitEl) return;
    this.hostSplit = splitEl;

    splitEl.querySelectorAll('.apple-exp-capsule-wrap').forEach((n) => n.remove());
    document.body.classList.add(this.bodyFlagClass);

    this.wrapEl = document.createElement('div');
    this.wrapEl.className = 'apple-exp-capsule-wrap';

    this.el = document.createElement('div');
    this.el.className = 'apple-exp-capsule';
    this.el.setAttribute('role', 'toolbar');
    this.el.setAttribute('aria-label', this.toolbarLabel);

    const uid = Math.random().toString(36).slice(2, 8);
    this.svg = document.createElementNS(SVG_NS, 'svg');
    this.svg.setAttribute('class', 'apple-exp-svg');
    this.svg.setAttribute('aria-hidden', 'true');

    const defs = document.createElementNS(SVG_NS, 'defs');
    const sh = document.createElementNS(SVG_NS, 'filter');
    sh.setAttribute('id', `apple-exp-sh-${uid}`);
    sh.setAttribute('x', '-10%');
    sh.setAttribute('y', '-28%');
    sh.setAttribute('width', '120%');
    sh.setAttribute('height', '170%');
    const feDrop = document.createElementNS(SVG_NS, 'feDropShadow');
    feDrop.setAttribute('dx', '0');
    feDrop.setAttribute('dy', '4');
    feDrop.setAttribute('stdDeviation', '6');
    feDrop.setAttribute('flood-color', '#000000');
    feDrop.setAttribute('flood-opacity', '0.055');
    feDrop.setAttribute('class', 'apple-dock-fe-shadow');
    sh.appendChild(feDrop);
    defs.appendChild(sh);

    this.rimGrad = document.createElementNS(SVG_NS, 'linearGradient');
    this.rimGrad.setAttribute('id', `apple-exp-rim-${uid}`);
    this.rimGrad.setAttribute('gradientUnits', 'userSpaceOnUse');
    this.rimGrad.setAttribute('x1', '0');
    this.rimGrad.setAttribute('y1', '0');
    this.rimGrad.setAttribute('x2', '180');
    this.rimGrad.setAttribute('y2', '42');

    const s1 = document.createElementNS(SVG_NS, 'stop');
    s1.setAttribute('offset', '0%');
    s1.setAttribute('class', 'apple-rim-stop-hi');
    const s2 = document.createElementNS(SVG_NS, 'stop');
    s2.setAttribute('offset', '55%');
    s2.setAttribute('class', 'apple-rim-stop-mid');
    const s3 = document.createElementNS(SVG_NS, 'stop');
    s3.setAttribute('offset', '100%');
    s3.setAttribute('class', 'apple-rim-stop-lo');
    this.rimGrad.append(s1, s2, s3);
    defs.appendChild(this.rimGrad);
    this.svg.appendChild(defs);

    this.hullFill = document.createElementNS(SVG_NS, 'path');
    this.hullFill.setAttribute('class', 'apple-dock-hull-fill');
    this.hullFill.setAttribute('filter', `url(#apple-exp-sh-${uid})`);

    this.spotOrb = document.createElementNS(SVG_NS, 'circle');
    this.spotOrb.setAttribute('class', 'apple-dock-spotlight');
    this.spotOrb.setAttribute('cy', String(this.svgPad + this.barH / 2));
    this.spotOrb.setAttribute('r', '13.5');
    this.spotOrb.style.opacity = '0';

    this.hullRim = document.createElementNS(SVG_NS, 'path');
    this.hullRim.setAttribute('class', 'apple-dock-hull-rim');
    this.hullRim.setAttribute('stroke', `url(#apple-exp-rim-${uid})`);

    this.svg.append(this.hullFill, this.spotOrb, this.hullRim);

    this.listEl = document.createElement('div');
    this.listEl.className = 'apple-exp-items';

    this.tooltipEl = document.createElement('div');
    this.tooltipEl.className = 'apple-exp-tooltip';
    this.tooltipTextEl = document.createElement('span');
    this.tooltipTextEl.className = 'apple-dock-tooltip-text';
    this.tooltipEl.appendChild(this.tooltipTextEl);

    this.el.append(this.svg, this.listEl, this.tooltipEl);
    this.wrapEl.appendChild(this.el);
    const tabsContainer = splitEl.querySelector(':scope > .workspace-tabs') || splitEl;
    tabsContainer.prepend(this.wrapEl);

    this.onPointerEnter = () => {
      const r = this.el.getBoundingClientRect();
      this.cachedRectLeft = r.left;
      this.cachedRectTop = r.top;
    };

    this.onPointerMove = (e) => {
      this.pointerX = e.clientX - this.cachedRectLeft;
      this.pointerY = e.clientY - this.cachedRectTop;
      this.updateHoveredItem();
      this.ensureLoop();
    };

    this.onPointerLeave = () => {
      this.pointerX = null;
      this.pointerY = null;
      this.setHoveredItem(null);
      for (const it of this.items) it.pressed = false;
      this.ensureLoop();
    };

    this.el.addEventListener('pointerenter', this.onPointerEnter, { passive: true });
    this.el.addEventListener('pointermove', this.onPointerMove, { passive: true });
    this.el.addEventListener('pointerleave', this.onPointerLeave, { passive: true });

    // Narrow observation scope to tab header container & nav-headers only (ignores content scrolling!)
    this.observer = new MutationObserver(() => this.scheduleSync());
    const tabHdr = splitEl.querySelector(':scope > .workspace-tabs > .workspace-tab-header-container');
    if (tabHdr) {
      this.observer.observe(tabHdr, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class', 'style']
      });
    }

    this.resizeObserver = new ResizeObserver(() => {
      requestAnimationFrame(() => {
        this.measureStaticGeometry();
        this.drawHull(true);
      });
    });
    this.resizeObserver.observe(this.el);

    this.syncItems(true);
  }

  scheduleSync() {
    if (this.syncQueued) return;
    this.syncQueued = true;
    requestAnimationFrame(() => {
      this.syncQueued = false;
      this.syncItems(false);
    });
  }

  syncItems(force) {
    if (!this.hostSplit?.isConnected) return;

    const tabHeaders = Array.from(
      this.hostSplit.querySelectorAll(
        ':scope > .workspace-tabs > .workspace-tab-header-container .workspace-tab-header'
      )
    ).filter((t) => getComputedStyle(t).display !== 'none');

    const leaves = Array.from(
      this.hostSplit.querySelectorAll(':scope > .workspace-tabs .workspace-leaf')
    );
    const visLeaf = leaves.find((l) => getComputedStyle(l).display !== 'none') || leaves[0];
    const navBtnBox = visLeaf?.querySelector('.nav-header .nav-buttons-container');

    if (navBtnBox && this.observedNavBox !== navBtnBox) {
      this.observedNavBox = navBtnBox;
      this.observer?.observe(navBtnBox, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class', 'style']
      });
    }

    const actionBtns = navBtnBox
      ? Array.from(navBtnBox.querySelectorAll('.clickable-icon')).filter(
          (b) => getComputedStyle(b).display !== 'none'
        )
      : [];

    const sigParts = [];
    for (const th of tabHeaders) {
      sigParts.push(
        `T:${th.getAttribute('aria-label') || ''}:${th.classList.contains('is-active') ? 1 : 0}`
      );
    }
    for (const ab of actionBtns) {
      sigParts.push(
        `A:${ab.getAttribute('aria-label') || ''}:${ab.classList.contains('is-active') ? 1 : 0}`
      );
    }
    const sig = sigParts.join('|');
    if (!force && sig === this.lastSig) return;
    this.lastSig = sig;

    const descriptors = [];
    for (let ti = 0; ti < tabHeaders.length; ti++) {
      const th = tabHeaders[ti];
      const svg = th.querySelector('svg');
      descriptors.push({
        kind: 'pane-tab',
        tabIndex: ti,
        label: th.getAttribute('aria-label') || th.textContent.trim() || '面板',
        svgHtml: svg ? svg.outerHTML : th.innerHTML,
        isPaneActive: th.classList.contains('is-active'),
        toggled: false,
        nativeEl: th
      });
    }

    if (tabHeaders.length && actionBtns.length) {
      descriptors.push({ kind: 'divider' });
    }

    for (const ab of actionBtns) {
      const svg = ab.querySelector('svg');
      descriptors.push({
        kind: 'nav-action',
        tabIndex: -1,
        label: ab.getAttribute('aria-label') || ab.getAttribute('title') || '操作',
        svgHtml: svg ? svg.outerHTML : ab.innerHTML,
        isPaneActive: false,
        toggled: ab.classList.contains('is-active'),
        nativeEl: ab
      });
    }

    if (this.splitSelector.includes('right')) {
      if (descriptors.length) descriptors.push({ kind: 'divider' });
      descriptors.push({
        kind: 'custom-action',
        tabIndex: -1,
        label: '收起目录栏',
        svgHtml: RIGHT_DRAWER_HIDE_SVG,
        isPaneActive: false,
        toggled: false,
        nativeEl: null,
        onClick: () => this.plugin?.setRightDrawerClosed(true)
      });
    }

    this.listEl.replaceChildren();
    this.items = [];

    for (const desc of descriptors) {
      if (desc.kind === 'divider') {
        const div = document.createElement('div');
        div.className = 'apple-exp-divider';
        this.listEl.appendChild(div);
        continue;
      }

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'apple-exp-btn';
      if (desc.isPaneActive) btn.classList.add('is-pane-active');
      if (desc.toggled) btn.classList.add('is-toggled-on');
      btn.setAttribute('aria-label', desc.label);

      const iconWrap = document.createElement('span');
      iconWrap.className = 'apple-exp-icon';
      iconWrap.innerHTML = desc.svgHtml;
      btn.appendChild(iconWrap);

      const item = {
        kind: desc.kind,
        tabIndex: desc.tabIndex,
        label: desc.label,
        btnEl: btn,
        nativeEl: desc.nativeEl,
        onClick: desc.onClick || null,
        centerX: 0,
        scale: 1,
        vScale: 0,
        tx: 0,
        vTx: 0,
        ty: 0,
        vTy: 0,
        pressed: false
      };

      btn.addEventListener('pointerdown', (e) => {
        if (e.button === 0) {
          item.pressed = true;
          this.ensureLoop();
        }
      });

      const release = () => {
        if (item.pressed) {
          item.pressed = false;
          this.ensureLoop();
        }
      };
      btn.addEventListener('pointerup', release);
      btn.addEventListener('pointercancel', release);

      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();

        if (item.onClick) {
          item.onClick(e);
          return;
        }
        if (!item.nativeEl) return;

        if (item.kind === 'pane-tab' && item.tabIndex >= 0) {
          const isRight = this.splitSelector.includes('right');
          const splitModel = isRight
            ? this.app.workspace.rightSplit
            : this.app.workspace.leftSplit;
          const tabsModel =
            splitModel?.children?.find((c) => c.type === 'tabs') || splitModel?.children?.[0];
          if (tabsModel && typeof tabsModel.selectTabIndex === 'function') {
            tabsModel.selectTabIndex(item.tabIndex);
          } else {
            item.nativeEl.dispatchEvent(
              new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window })
            );
            item.nativeEl.click();
          }
          requestAnimationFrame(() => this.syncItems(true));
          setTimeout(() => this.syncItems(true), 60);
          return;
        }

        const isRight = this.splitSelector.includes('right');
        if (
          isRight &&
          item.kind === 'nav-action' &&
          /折叠|展开|fold/i.test(item.label) &&
          this.plugin?.handleOutlineFoldAllClick?.(item.nativeEl)
        ) {
          setTimeout(() => this.syncItems(true), 60);
          return;
        }

        const align = isRight ? 'bottom-end' : 'bottom-start';
        dispatchAnchoredNativeClick(item.nativeEl, btn, e, align);
        setTimeout(() => this.syncItems(true), 50);
      });

      btn.addEventListener('contextmenu', (e) => {
        if (!item.nativeEl) return;
        e.preventDefault();
        e.stopPropagation();
        item.nativeEl.dispatchEvent(
          new MouseEvent('contextmenu', {
            bubbles: true,
            cancelable: true,
            view: window,
            clientX: e.clientX,
            clientY: e.clientY,
            button: 2
          })
        );
      });

      this.listEl.appendChild(btn);
      this.items.push(item);
    }

    requestAnimationFrame(() => {
      this.measureStaticGeometry();
      this.drawHull(true);
    });
  }

  measureStaticGeometry() {
    if (!this.el?.isConnected) return;
    const r = this.el.getBoundingClientRect();
    if (r.width === 0) return;
    this.cachedRectLeft = r.left;
    this.cachedRectTop = r.top;
    this.cachedWidth = Math.max(this.barH, this.el.offsetWidth);
    const padLeft = this.listEl.offsetLeft;
    for (const it of this.items) {
      it.centerX = padLeft + it.btnEl.offsetLeft + it.btnEl.offsetWidth / 2;
    }
  }

  updateHoveredItem() {
    if (this.pointerX === null || !this.items.length) {
      this.setHoveredItem(null);
      return;
    }
    let best = null;
    let bestDist = 20;
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i];
      const d = Math.abs(it.centerX - this.pointerX);
      if (d < bestDist) {
        bestDist = d;
        best = it;
      }
    }
    this.setHoveredItem(best);
  }

  setHoveredItem(item) {
    if (this.hoveredItem === item) return;
    this.hoveredItem = item;
    clearTimeout(this.tipDelayTimer);
    clearTimeout(this.tipHideTimer);

    if (item) {
      if (!this.hasSpotInit) {
        this.spotX = item.centerX;
        this.tipX = item.centerX;
        this.hasSpotInit = true;
      }
      if (this.tipVisible) {
        this.swapTooltipLabel(item.label);
      } else {
        this.tooltipTextEl.textContent = item.label;
        this.cachedTipHalfW = (this.tooltipEl.offsetWidth || 68) / 2;
        this.tipX = item.centerX;
        const safeX = this.clampTipCenterX(this.tipX);
        this.tooltipEl.style.transform = `translate3d(${safeX.toFixed(2)}px, 0, 0) translateX(-50%) scale(0.95)`;
        this.tipDelayTimer = setTimeout(() => {
          if (this.hoveredItem === item) {
            this.tipVisible = true;
            this.tooltipEl.classList.add('is-visible');
            this.ensureLoop();
          }
        }, 125);
      }
    } else {
      this.tipHideTimer = setTimeout(() => {
        this.tipVisible = false;
        this.hasSpotInit = false;
        this.tooltipEl.classList.remove('is-visible');
      }, 90);
    }
  }

  clampTipCenterX(rawX) {
    const halfW = this.cachedTipHalfW || 34;
    const minX = Math.max(halfW + 4, 10 - this.cachedRectLeft + halfW);
    const maxX = Math.min(
      this.cachedWidth - halfW - 4,
      window.innerWidth - 10 - this.cachedRectLeft - halfW
    );
    return maxX >= minX ? clamp(rawX, minX, maxX) : this.cachedWidth / 2;
  }

  swapTooltipLabel(nextText) {
    if (this.tooltipTextEl.textContent === nextText) return;
    this.tooltipTextEl.classList.add('is-blurring');
    this.tooltipTextEl.textContent = nextText;
    this.cachedTipHalfW = (this.tooltipEl.offsetWidth || 68) / 2;
    requestAnimationFrame(() => {
      setTimeout(() => this.tooltipTextEl.classList.remove('is-blurring'), 90);
    });
  }

  buildHullPath(w, h, bulgeAmp, bulgeX) {
    const p = this.svgPad;
    const r = h / 2;
    const yT = p;
    const yC = p + r;
    const yB = p + h;
    const xL = p;
    const xArcL = p + r;
    const xArcR = p + Math.max(r, w - r);
    const xR = p + Math.max(h, w);

    if (Math.abs(bulgeAmp) < 0.06 || xArcR <= xArcL + 2) {
      return `M ${xArcL} ${yT} H ${xArcR} A ${r} ${r} 0 0 1 ${xR} ${yC} A ${r} ${r} 0 0 1 ${xArcR} ${yB} H ${xArcL} A ${r} ${r} 0 0 1 ${xL} ${yC} A ${r} ${r} 0 0 1 ${xArcL} ${yT} Z`;
    }

    const span = xArcR - xArcL;
    const targetX = p + bulgeX;
    const segs = [
      `M ${xArcL} ${yT}`,
      `H ${xArcR}`,
      `A ${r} ${r} 0 0 1 ${xR} ${yC}`,
      `A ${r} ${r} 0 0 1 ${xArcR} ${yB}`
    ];

    const steps = Math.max(10, Math.round(span / 4));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const x = xArcR - span * t;
      const s = Math.sin(Math.PI * t);
      const dx = x - targetX;
      const dy = bulgeAmp * s * s * Math.exp(-(dx * dx) / 1152);
      segs.push(`L ${x.toFixed(2)} ${(yB + dy).toFixed(2)}`);
    }

    segs.push(`A ${r} ${r} 0 0 1 ${xL} ${yC}`, `A ${r} ${r} 0 0 1 ${xArcL} ${yT}`, 'Z');
    return segs.join(' ');
  }

  drawHull(forceAttr = false) {
    const w = this.cachedWidth;
    const h = this.barH;
    const svgW = w + this.svgPad * 2;
    const svgH = h + this.svgPad * 2 + this.svgExtraBottom;

    if (forceAttr || svgW !== this.lastSvgW || svgH !== this.lastSvgH) {
      this.lastSvgW = svgW;
      this.lastSvgH = svgH;
      this.svg.setAttribute('width', String(svgW));
      this.svg.setAttribute('height', String(svgH));
      this.svg.setAttribute('viewBox', `0 0 ${svgW} ${svgH}`);
    }

    const d = this.buildHullPath(w, h, this.bulgeAmp, this.bulgeX);
    if (d !== this.lastHullD) {
      this.lastHullD = d;
      this.hullFill.setAttribute('d', d);
      this.hullRim.setAttribute('d', d);
    }

    if (this.pointerX !== null) {
      this.rimGrad.setAttribute('x1', String(Math.max(0, (this.pointerX - 35) | 0)));
      this.rimGrad.setAttribute('x2', String(Math.min(svgW, (this.pointerX + 85) | 0)));
    }

    this.spotOrb.setAttribute('cx', (this.svgPad + this.spotX).toFixed(2));
    this.spotOrb.style.opacity = clamp(this.spotOp, 0, 1).toFixed(3);
  }

  ensureLoop() {
    if (this.rafId !== null) return;
    this.lastTime = performance.now();
    const step = (now) => {
      const dt = Math.min(0.032, (now - this.lastTime) / 1000 || 0.016);
      this.lastTime = now;
      if (this.stepPhysics(dt)) {
        this.rafId = requestAnimationFrame(step);
      } else {
        this.rafId = null;
      }
    };
    this.rafId = requestAnimationFrame(step);
  }

  stepPhysics(dt) {
    let moving = false;
    const k = 430;
    const c = 30;

    const targetBulge = this.pointerX !== null && !prefersReducedMotion ? 3.0 : 0;
    this.bulgeVAmp += (360 * (targetBulge - this.bulgeAmp) - 28 * this.bulgeVAmp) * dt;
    this.bulgeAmp += this.bulgeVAmp * dt;
    if (Math.abs(targetBulge - this.bulgeAmp) > 0.02 || Math.abs(this.bulgeVAmp) > 0.08) {
      moving = true;
    } else {
      this.bulgeAmp = targetBulge;
      this.bulgeVAmp = 0;
    }

    if (this.pointerX !== null) {
      this.bulgeVX += (480 * (this.pointerX - this.bulgeX) - 34 * this.bulgeVX) * dt;
      this.bulgeX += this.bulgeVX * dt;
      if (Math.abs(this.pointerX - this.bulgeX) > 0.1) moving = true;
    }

    const showSpot = this.hoveredItem && !this.hoveredItem.btnEl.classList.contains('is-pane-active');
    const targetOp = showSpot ? 1 : 0;
    this.spotVOp += (380 * (targetOp - this.spotOp) - 32 * this.spotVOp) * dt;
    this.spotOp += this.spotVOp * dt;
    if (Math.abs(targetOp - this.spotOp) > 0.008) moving = true;
    else {
      this.spotOp = targetOp;
      this.spotVOp = 0;
    }

    if (this.hoveredItem) {
      this.spotVX += (480 * (this.hoveredItem.centerX - this.spotX) - 34 * this.spotVX) * dt;
      this.spotX += this.spotVX * dt;
      if (Math.abs(this.hoveredItem.centerX - this.spotX) > 0.08) moving = true;

      this.tipVX += (480 * (this.hoveredItem.centerX - this.tipX) - 34 * this.tipVX) * dt;
      this.tipX += this.tipVX * dt;
      if (Math.abs(this.hoveredItem.centerX - this.tipX) > 0.08) moving = true;
    }

    if (this.tipVisible) {
      const safeX = this.clampTipCenterX(this.tipX);
      this.tooltipEl.style.transform = `translate3d(${safeX.toFixed(2)}px, 0, 0) translateX(-50%) scale(1)`;
    }

    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i];
      let targetScale = 1;
      let targetTx = 0;
      let targetTy = 0;

      if (it.pressed) {
        targetScale = 0.88;
      } else if (this.pointerX !== null && !prefersReducedMotion) {
        const dx = this.pointerX - it.centerX;
        const prox = Math.exp(-(dx * dx) / 968);
        targetScale = 1 + 0.16 * prox;
        if (this.hoveredItem === it && this.pointerY !== null) {
          targetTx = clamp(dx * 0.12, -2, 2);
          targetTy = clamp((this.pointerY - 18) * 0.14, -2, 2.2);
        }
      }

      it.vScale += (k * (targetScale - it.scale) - c * it.vScale) * dt;
      it.scale += it.vScale * dt;
      it.vTx += (k * (targetTx - it.tx) - c * it.vTx) * dt;
      it.tx += it.vTx * dt;
      it.vTy += (k * (targetTy - it.ty) - c * it.vTy) * dt;
      it.ty += it.vTy * dt;

      const movingItem =
        Math.abs(targetScale - it.scale) > 0.002 ||
        Math.abs(it.vScale) > 0.01 ||
        Math.abs(targetTx - it.tx) > 0.04 ||
        Math.abs(targetTy - it.ty) > 0.04;

      if (movingItem) {
        moving = true;
        it.btnEl.style.transform = `translate3d(${it.tx.toFixed(2)}px, ${it.ty.toFixed(2)}px, 0) scale(${it.scale.toFixed(3)})`;
      } else if (it.scale !== targetScale || it.tx !== targetTx || it.ty !== targetTy) {
        it.scale = targetScale;
        it.vScale = 0;
        it.tx = targetTx;
        it.vTx = 0;
        it.ty = targetTy;
        it.vTy = 0;
        it.btnEl.style.transform =
          targetScale === 1 && targetTx === 0 && targetTy === 0
            ? ''
            : `translate3d(${targetTx}px, ${targetTy}px, 0) scale(${targetScale})`;
      }
    }

    this.drawHull(false);
    return moving;
  }

  destroy() {
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    clearTimeout(this.tipDelayTimer);
    clearTimeout(this.tipHideTimer);
    this.observer?.disconnect();
    this.resizeObserver?.disconnect();
    this.el?.removeEventListener('pointerenter', this.onPointerEnter);
    this.el?.removeEventListener('pointermove', this.onPointerMove);
    this.el?.removeEventListener('pointerleave', this.onPointerLeave);
    this.wrapEl?.remove();
    document.body.classList.remove(this.bodyFlagClass);
  }
}

/* ==========================================================================
   Engine 2: CenteredClipTabBar (DOM Diffing + Compositor Clip-Path Edition)
   ========================================================================== */
const CHAT_SPARK_SVG = `
<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
  <path d="M2.5 4.2A1.7 1.7 0 0 1 4.2 2.5h7.6a1.7 1.7 0 0 1 1.7 1.7v5.1a1.7 1.7 0 0 1-1.7 1.7H6.6l-2.9 2.3v-2.3H4.2a1.7 1.7 0 0 1-1.7-1.7V4.2Z" />
</svg>`;

const CLOSE_X_SVG = `
<svg viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round">
  <line x1="3.2" y1="3.2" x2="8.8" y2="8.8" />
  <line x1="8.8" y1="3.2" x2="3.2" y2="8.8" />
</svg>`;

const PLUS_SVG = `
<svg viewBox="0 0 14 14" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">
  <line x1="7" y1="2.8" x2="7" y2="11.2" />
  <line x1="2.8" y1="7" x2="11.2" y2="7" />
</svg>`;

const TAB_LIST_SVG = `
<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
  <polyline points="4 6 8 10 12 6" />
</svg>`;

const RIGHT_SIDEBAR_SVG = `
<svg viewBox="0 0 18 18" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round">
  <rect x="2.25" y="3" width="13.5" height="12" rx="2.6" />
  <line x1="10.65" y1="3.4" x2="10.65" y2="14.6" />
</svg>`;

const BOOK_READ_SVG = `
<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round">
  <path d="M2.2 3.4h4.4a1.8 1.8 0 0 1 1.4.65 1.8 1.8 0 0 1 1.4-.65h4.4v9.1H9.4a1.8 1.8 0 0 0-1.4.65 1.8 1.8 0 0 0-1.4-.65H2.2V3.4Z" />
  <line x1="8" y1="4.1" x2="8" y2="13.1" />
</svg>`;

const PENCIL_EDIT_SVG = `
<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round">
  <path d="M11.1 2.4a1.5 1.5 0 0 1 2.1 2.1L5.6 12.1l-3 .8.8-3 7.7-7.5Z" />
</svg>`;

const MORE_DOTS_SVG = `
<svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor">
  <circle cx="3.5" cy="8" r="1.25" />
  <circle cx="8" cy="8" r="1.25" />
  <circle cx="12.5" cy="8" r="1.25" />
</svg>`;

class CenteredClipTabBar {
  constructor(app, plugin) {
    this.app = app;
    this.plugin = plugin;
    this.activeIdx = 0;
    this.hoveredTabIdx = -1;
    this.hasInitGeometry = false;
    this.pointerTriggered = false;
    this.syncQueued = false;
    this.lastTabsSignature = '';
    this.lastCapW = 0;
    this.lastCapH = 0;
    this.tabEntries = [];
    this.observedTabInner = null;

    this.mount();
  }

  mount() {
    const workspaceEl = this.app.workspace.containerEl;
    if (!workspaceEl) return;

    workspaceEl.querySelectorAll('.apple-top-chrome').forEach((n) => n.remove());

    this.el = document.createElement('div');
    this.el.className = 'apple-top-chrome';

    this.anchorEl = document.createElement('div');
    this.anchorEl.className = 'apple-tabs-center-anchor';

    this.capsuleEl = document.createElement('div');
    this.capsuleEl.className = 'apple-tabs-capsule';

    this.hullSvg = document.createElementNS(SVG_NS, 'svg');
    this.hullSvg.setAttribute('class', 'apple-tabs-hull-svg');
    this.hullSvg.setAttribute('aria-hidden', 'true');

    const uid = Math.random().toString(36).slice(2, 8);
    const defs = document.createElementNS(SVG_NS, 'defs');
    this.hullGrad = document.createElementNS(SVG_NS, 'linearGradient');
    this.hullGrad.setAttribute('id', `apple-tabs-rim-${uid}`);
    this.hullGrad.setAttribute('x1', '0%');
    this.hullGrad.setAttribute('y1', '0%');
    this.hullGrad.setAttribute('x2', '0%');
    this.hullGrad.setAttribute('y2', '100%');
    const g1 = document.createElementNS(SVG_NS, 'stop');
    g1.setAttribute('offset', '0%');
    g1.setAttribute('class', 'apple-rim-stop-hi');
    const g2 = document.createElementNS(SVG_NS, 'stop');
    g2.setAttribute('offset', '100%');
    g2.setAttribute('class', 'apple-rim-stop-mid');
    this.hullGrad.append(g1, g2);
    defs.appendChild(this.hullGrad);
    this.hullSvg.appendChild(defs);

    this.hullRect = document.createElementNS(SVG_NS, 'rect');
    this.hullRect.setAttribute('class', 'apple-tabs-hull-rect');
    this.hullRect.setAttribute('stroke', `url(#apple-tabs-rim-${uid})`);
    this.hullSvg.appendChild(this.hullRect);

    this.ghostPillEl = document.createElement('div');
    this.ghostPillEl.className = 'apple-tabs-ghost-pill';
    this.ghostPillEl.setAttribute('aria-hidden', 'true');

    this.activePillEl = document.createElement('div');
    this.activePillEl.className = 'apple-tabs-active-pill';
    this.activePillEl.setAttribute('aria-hidden', 'true');

    this.baseTrackEl = document.createElement('div');
    this.baseTrackEl.className = 'apple-tabs-track is-base-layer';
    this.baseTrackEl.setAttribute('role', 'tablist');

    this.clippedTrackEl = document.createElement('div');
    this.clippedTrackEl.className = 'apple-tabs-track is-clipped-layer';
    this.clippedTrackEl.setAttribute('aria-hidden', 'true');

    this.capsuleEl.append(
      this.hullSvg,
      this.ghostPillEl,
      this.activePillEl,
      this.baseTrackEl,
      this.clippedTrackEl
    );

    this.newTabBtn = document.createElement('button');
    this.newTabBtn.type = 'button';
    this.newTabBtn.className = 'apple-tabs-new-btn';
    this.newTabBtn.setAttribute('aria-label', '新建标签页');
    this.newTabBtn.title = '新建标签页';
    this.newTabBtn.innerHTML = PLUS_SVG;
    this.newTabBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.newTabBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.pointerTriggered = true;
      if (this.app.commands?.executeCommandById) {
        const ok = this.app.commands.executeCommandById('workspace:new-tab');
        if (!ok) {
          const leaf = this.app.workspace.getLeaf('tab');
          if (leaf) this.app.workspace.setActiveLeaf(leaf, { focus: true });
        }
      } else {
        const leaf = this.app.workspace.getLeaf('tab');
        if (leaf) this.app.workspace.setActiveLeaf(leaf, { focus: true });
      }
    });

    this.anchorEl.append(this.capsuleEl, this.newTabBtn);

    this.rightToolsEl = document.createElement('div');
    this.rightToolsEl.className = 'apple-tabs-right-tools';
    this.currentMainLeaf = null;

    this.modeToggleBtn = document.createElement('button');
    this.modeToggleBtn.type = 'button';
    this.modeToggleBtn.className = 'apple-top-tool-btn is-mode-btn';
    this.modeToggleBtn.title = '切换阅读 / 编辑视图';
    this.modeToggleBtn.innerHTML = BOOK_READ_SVG;
    this.modeToggleBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const leaf = this.currentMainLeaf;
      const view = leaf?.view;
      if (view && typeof view.getMode === 'function' && typeof leaf.setViewState === 'function') {
        const curMode = view.getMode(); // 'preview' or 'source'
        const nextMode = curMode === 'preview' ? 'source' : 'preview';
        const vs = leaf.getViewState();
        vs.state = Object.assign({}, vs.state, { mode: nextMode });
        leaf.setViewState(vs);
        requestAnimationFrame(() => this.syncModeButtonIcon());
        return;
      }
      this.app.commands?.executeCommandById?.('markdown:toggle-preview');
      requestAnimationFrame(() => this.syncModeButtonIcon());
    });

    this.moreMenuBtn = document.createElement('button');
    this.moreMenuBtn.type = 'button';
    this.moreMenuBtn.className = 'apple-top-tool-btn';
    this.moreMenuBtn.title = '更多选项';
    this.moreMenuBtn.innerHTML = MORE_DOTS_SVG;
    this.moreMenuBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.moreMenuBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const leaf = this.currentMainLeaf || this.app.workspace.activeLeaf;
      const view = leaf?.view;
      if (view && typeof view.onPaneMenu === 'function') {
        const menu = new Menu();
        if (typeof menu.setUseNativeMenu === 'function') menu.setUseNativeMenu(false);
        view.onPaneMenu(menu, 'more-options');
        const r = this.moreMenuBtn.getBoundingClientRect();
        menu.showAtPosition({ x: Math.round(r.right), y: Math.round(r.bottom + 6) });
        requestAnimationFrame(() => {
          const menus = document.querySelectorAll('body > .menu');
          const menuEl = menus[menus.length - 1];
          if (menuEl) {
            menuEl.classList.add('pc-pane-more-menu');
            const mw = menuEl.offsetWidth || 220;
            const left = clamp(Math.round(r.right - mw), 12, Math.max(12, window.innerWidth - mw - 12));
            menuEl.style.left = `${left}px`;
            menuEl.style.top = `${Math.round(r.bottom + 6)}px`;
          }
        });
        return;
      }
      const container = view?.containerEl;
      const nativeMore =
        container?.querySelector(
          '.view-header .view-actions .view-action[aria-label*="更多"], .view-header .view-actions .view-action[aria-label*="More"]'
        ) || container?.querySelector('.view-header .view-actions .view-action:last-child');
      if (nativeMore) {
        dispatchAnchoredNativeClick(nativeMore, this.moreMenuBtn, e, 'bottom-end');
      }
    });

    const tabListBtn = document.createElement('button');
    tabListBtn.type = 'button';
    tabListBtn.className = 'apple-top-tool-btn';
    tabListBtn.title = '全部标签页';
    tabListBtn.innerHTML = TAB_LIST_SVG;
    tabListBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const nativeList =
        document.querySelector('.mod-root .workspace-tab-header-tab-list .clickable-icon') ||
        document.querySelector('.mod-root .workspace-tab-header-tab-list');
      if (nativeList) {
        dispatchAnchoredNativeClick(nativeList, tabListBtn, e, 'bottom-end');
      }
    });

    this.annotSummaryBtn = document.createElement('button');
    this.annotSummaryBtn.type = 'button';
    this.annotSummaryBtn.className = 'apple-top-tool-btn apple-top-annot-btn';
    this.annotSummaryBtn.title = '本篇高亮与批注汇总';
    this.annotSummaryBtn.innerHTML = `<svg viewBox="0 0 16 16" width="13.5" height="13.5" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"><path d="m9.8 2.4 3.8 3.8-6.4 6.4H3.4V8.8l6.4-6.4Z"/><path d="M8.2 4 12 7.8"/><line x1="2.5" y1="13.8" x2="13.5" y2="13.8"/></svg>`;
    this.annotSummaryBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.plugin.annotator?.toggleSummaryDrawer();
    });

    this.rightToggleBtn = document.createElement('button');
    this.rightToggleBtn.type = 'button';
    this.rightToggleBtn.className = 'apple-top-tool-btn';
    this.rightToggleBtn.title = '展开或收起右侧大纲栏';
    this.rightToggleBtn.innerHTML = RIGHT_SIDEBAR_SVG;
    this.rightToggleBtn.addEventListener('click', () => {
      this.plugin.toggleRightDrawer();
    });

    this.rightToolsEl.append(
      this.modeToggleBtn,
      this.annotSummaryBtn,
      this.moreMenuBtn,
      tabListBtn,
      this.rightToggleBtn
    );
    this.el.append(this.anchorEl, this.rightToolsEl);
    workspaceEl.appendChild(this.el);

    this.capsuleEl.addEventListener('pointerleave', () => {
      this.hoveredTabIdx = -1;
      this.updateGhostPill();
    });

    this.resizeObserver = new ResizeObserver(() => {
      if (this.roRaf) cancelAnimationFrame(this.roRaf);
      this.roRaf = requestAnimationFrame(() => {
        this.roRaf = null;
        this.measureStaticTabOffsets();
        this.measureAndSnap(false);
      });
    });
    this.resizeObserver.observe(workspaceEl);
    this.resizeObserver.observe(this.baseTrackEl);

    this.syncTabs(false);
  }

  getPrimaryTabsNode() {
    const rootTabGroups = document.querySelectorAll('.workspace-split.mod-root .workspace-tabs');
    if (rootTabGroups.length !== 1) return null;

    let node = this.app.workspace.rootSplit;
    while (node && Array.isArray(node.children) && node.children.length === 1) {
      node = node.children[0];
      if (node.type === 'tabs') break;
    }
    const tabsDom = rootTabGroups[0];
    return { tabsModel: node?.type === 'tabs' ? node : null, tabsDom };
  }

  observeNativeTabs(tabsDom) {
    const inner = tabsDom?.querySelector('.workspace-tab-header-container-inner');
    if (!inner || this.observedTabInner === inner) return;
    this.nativeTabsObserver?.disconnect();
    this.observedTabInner = inner;
    this.nativeTabsObserver = new MutationObserver(() => this.scheduleSync(false));
    this.nativeTabsObserver.observe(inner, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'aria-label']
    });
  }

  scheduleSync(animate = false) {
    if (animate) this.pointerTriggered = true;
    if (this.syncQueued) return;
    this.syncQueued = true;
    requestAnimationFrame(() => {
      this.syncQueued = false;
      this.syncTabs(this.pointerTriggered);
      this.pointerTriggered = false;
    });
  }

  syncTabs(animate) {
    if (!this.el?.isConnected) return;
    const primary = this.getPrimaryTabsNode();

    if (!primary) {
      document.body.classList.remove(
        'has-apple-center-tabs',
        'is-centered-prose-mode',
        'is-centered-markdown-active'
      );
      document.body.classList.add('is-fullwidth-view-mode', 'is-split-pane-mode');
      this.el.style.display = 'none';
      return;
    }

    document.body.classList.remove('is-split-pane-mode');
    document.body.classList.add('has-apple-center-tabs');
    this.el.style.display = '';
    this.observeNativeTabs(primary.tabsDom);

    const nativeHeaders = Array.from(
      primary.tabsDom.querySelectorAll('.workspace-tab-header-container-inner > .workspace-tab-header')
    );
    const leaves = primary.tabsModel?.children || [];
    const count = Math.max(nativeHeaders.length, leaves.length);
    if (count === 0) return;

    this.capsuleEl.classList.toggle('is-single-tab', count === 1);

    const focusedIdx = leaves.indexOf(this.app.workspace.activeLeaf);
    const modelCurrentIdx =
      typeof primary.tabsModel?.currentTab === 'number' ? primary.tabsModel.currentTab : -1;

    let activeIdx = focusedIdx >= 0 ? focusedIdx : modelCurrentIdx >= 0 ? modelCurrentIdx : 0;
    const descriptors = [];
    for (let i = 0; i < count; i++) {
      const leaf = leaves[i] || null;
      const nh = nativeHeaders[i] || null;
      const isDomActive = Boolean(nh?.classList.contains('is-active'));
      if (focusedIdx < 0 && modelCurrentIdx < 0 && isDomActive) activeIdx = i;

      const isPinned = Boolean(
        nh?.querySelector('.mod-pinned') || leaf?.getViewState?.()?.pinned
      );
      const { title, isChat } = getSmartLeafTitle(this.app, leaf, nh);
      descriptors.push({
        id: leaf?.id || String(i),
        leaf,
        nh,
        isActive: i === activeIdx,
        isPinned,
        title,
        isChat
      });
    }

    const signature = descriptors
      .map((d) => `${d.id}:${d.title}:${d.isChat ? 1 : 0}:${d.isPinned ? 1 : 0}`)
      .join('||');

    const structureChanged = signature !== this.lastTabsSignature;
    if (structureChanged) {
      this.lastTabsSignature = signature;
      this.baseTrackEl.replaceChildren();
      this.clippedTrackEl.replaceChildren();
      this.tabEntries = [];

      for (let i = 0; i < descriptors.length; i++) {
        const d = descriptors[i];
        const baseBtn = this.createTabDom(d.title, d.isChat, d.isPinned, true);
        const clipBtn = this.createTabDom(d.title, d.isChat, d.isPinned, false);

        baseBtn.addEventListener('pointerenter', () => {
          this.hoveredTabIdx = i;
          this.updateGhostPill();
        });

        baseBtn.addEventListener('click', (e) => {
          if (e.target.closest('.apple-tab-close')) return;
          e.preventDefault();
          const entry = this.tabEntries[i];
          if (!entry || i === this.activeIdx) return;

          this.activeIdx = i;
          for (let k = 0; k < this.tabEntries.length; k++) {
            this.tabEntries[k].baseBtn.classList.toggle('is-active', k === i);
          }
          this.hoveredTabIdx = -1;
          this.updateGhostPill();
          this.measureAndSnap(true);

          requestAnimationFrame(() => {
            if (entry.leaf) {
              this.app.workspace.setActiveLeaf(entry.leaf, { focus: true });
            } else if (entry.nh) {
              entry.nh.click();
            }
          });
        });

        baseBtn.addEventListener('auxclick', (e) => {
          if (e.button === 1) {
            e.preventDefault();
            const entry = this.tabEntries[i];
            if (entry?.leaf && !entry.isPinned) entry.leaf.detach();
          }
        });

        baseBtn.addEventListener('contextmenu', (e) => {
          const entry = this.tabEntries[i];
          if (!entry?.nh) return;
          e.preventDefault();
          const r = baseBtn.getBoundingClientRect();
          entry.nh.dispatchEvent(
            new MouseEvent('contextmenu', {
              bubbles: true,
              cancelable: true,
              view: window,
              clientX: e.clientX || r.left + r.width / 2,
              clientY: e.clientY || r.bottom + 4,
              button: 2
            })
          );
        });

        const closeEl = baseBtn.querySelector('.apple-tab-close');
        if (closeEl) {
          closeEl.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.pointerTriggered = true;
            const entry = this.tabEntries[i];
            if (entry?.leaf) entry.leaf.detach();
            else entry?.nh?.querySelector('.workspace-tab-header-inner-close-button')?.click();
          });
        }

        this.baseTrackEl.appendChild(baseBtn);
        this.clippedTrackEl.appendChild(clipBtn);
        this.tabEntries.push({
          baseBtn,
          clipBtn,
          leaf: d.leaf,
          nh: d.nh,
          isPinned: d.isPinned,
          x: 0,
          w: 110
        });
      }
    } else {
      for (let i = 0; i < descriptors.length; i++) {
        if (this.tabEntries[i]) {
          this.tabEntries[i].leaf = descriptors[i].leaf;
          this.tabEntries[i].nh = descriptors[i].nh;
          this.tabEntries[i].isPinned = descriptors[i].isPinned;
        }
      }
    }

    const prevActive = this.activeIdx;
    this.activeIdx = activeIdx;
    for (let i = 0; i < this.tabEntries.length; i++) {
      this.tabEntries[i].baseBtn.classList.toggle('is-active', i === activeIdx);
    }

    const activeMainLeaf = leaves[activeIdx] || this.app.workspace.activeLeaf;
    this.currentMainLeaf = activeMainLeaf;

    const viewType =
      activeMainLeaf?.view?.getViewType?.() ||
      activeMainLeaf?.view?.containerEl?.getAttribute?.('data-type') ||
      '';
    const readableOn = this.app.vault.getConfig('readableLineLength') !== false;
    const isCenteredMarkdown = viewType === 'markdown' && readableOn;
    const isCenteredProse = isCenteredMarkdown || viewType === 'empty';

    document.body.classList.toggle('is-centered-prose-mode', isCenteredProse);
    document.body.classList.toggle('is-fullwidth-view-mode', !isCenteredProse);
    document.body.classList.toggle('is-centered-markdown-active', isCenteredMarkdown);

    if (this.modeToggleBtn) {
      this.modeToggleBtn.style.display = viewType === 'markdown' ? '' : 'none';
      if (viewType === 'markdown') this.syncModeButtonIcon();
    }
    if (this.rightToggleBtn) {
      this.rightToggleBtn.style.display = isCenteredMarkdown ? '' : 'none';
      this.rightToggleBtn.classList.toggle('is-toggled-on', !this.plugin.rightDrawerClosed);
    }

    if (structureChanged) {
      requestAnimationFrame(() => {
        this.measureStaticTabOffsets();
        this.measureAndSnap(animate && this.hasInitGeometry);
        this.hasInitGeometry = true;
      });
    } else if (prevActive !== activeIdx || !this.hasInitGeometry) {
      requestAnimationFrame(() => {
        this.measureStaticTabOffsets();
        this.measureAndSnap(this.hasInitGeometry);
        this.hasInitGeometry = true;
      });
    }
  }

  syncModeButtonIcon() {
    if (!this.modeToggleBtn) return;
    const mode = this.currentMainLeaf?.view?.getMode?.();
    // Same convention as Obsidian native: in Edit ('source') mode show Book icon ("Switch to Reading");
    // in Reading ('preview') mode show Pencil icon ("Switch to Editing")!
    const isReading = mode === 'preview';
    if (this._lastModeReading === isReading) return;
    this._lastModeReading = isReading;
    this.modeToggleBtn.innerHTML = isReading ? PENCIL_EDIT_SVG : BOOK_READ_SVG;
    const label = isReading ? '切换至编辑视图' : '切换至阅读视图';
    this.modeToggleBtn.title = label;
    this.modeToggleBtn.setAttribute('aria-label', label);
  }

  createTabDom(title, isChat, isPinned, interactive) {
    const el = document.createElement(interactive ? 'button' : 'div');
    if (interactive) el.type = 'button';
    el.className = 'apple-tab-item';

    if (isChat) {
      const icon = document.createElement('span');
      icon.className = 'apple-tab-chat-icon';
      icon.innerHTML = CHAT_SPARK_SVG;
      el.appendChild(icon);
    }

    const label = document.createElement('span');
    label.className = 'apple-tab-label';
    label.textContent = title;
    el.appendChild(label);

    if (isPinned) {
      const pin = document.createElement('span');
      pin.className = 'apple-tab-pin-dot';
      pin.title = '已固定';
      el.appendChild(pin);
    } else if (interactive) {
      const close = document.createElement('span');
      close.className = 'apple-tab-close';
      close.title = '关闭标签页';
      close.innerHTML = CLOSE_X_SVG;
      el.appendChild(close);
    }

    return el;
  }

  /* Cache all tab offsets once on structure/resize so hover & tab clicks need ZERO layout reads! */
  measureStaticTabOffsets() {
    if (!this.capsuleEl?.isConnected || !this.tabEntries.length) return;
    this.cachedCapW = this.capsuleEl.offsetWidth;
    this.cachedCapH = this.capsuleEl.offsetHeight;
    this.cachedTrackW = this.baseTrackEl.offsetWidth || 1;
    for (let i = 0; i < this.tabEntries.length; i++) {
      const btn = this.tabEntries[i].baseBtn;
      this.tabEntries[i].x = btn.offsetLeft;
      this.tabEntries[i].w = btn.offsetWidth;
    }
  }

  measureAndSnap(animateTransition) {
    if (!this.capsuleEl?.isConnected || !this.tabEntries.length) return;
    if (!this.cachedCapW) this.measureStaticTabOffsets();
    const capW = this.cachedCapW;
    const capH = this.cachedCapH;
    if (capW === 0 || capH === 0) return;

    if (capW !== this.lastCapW || capH !== this.lastCapH) {
      this.lastCapW = capW;
      this.lastCapH = capH;
      this.hullSvg.setAttribute('width', String(capW));
      this.hullSvg.setAttribute('height', String(capH));
      this.hullSvg.setAttribute('viewBox', `0 0 ${capW} ${capH}`);
      this.hullRect.setAttribute('x', '0.5');
      this.hullRect.setAttribute('y', '0.5');
      this.hullRect.setAttribute('width', String(Math.max(1, capW - 1)));
      this.hullRect.setAttribute('height', String(Math.max(1, capH - 1)));
      const rx = (capH - 1) / 2;
      this.hullRect.setAttribute('rx', String(rx));
      this.hullRect.setAttribute('ry', String(rx));
    }

    const activeEntry = this.tabEntries[this.activeIdx] || this.tabEntries[0];
    if (!activeEntry) return;

    const trackW = this.cachedTrackW || 1;
    const x = clamp(activeEntry.x, 0, trackW);
    const w = Math.max(24, activeEntry.w);
    const rightInset = clamp(trackW - (x + w), 0, trackW);
    const clipStr = `inset(0px ${rightInset.toFixed(2)}px 0px ${x.toFixed(2)}px round 999px)`;

    const enableAnim = Boolean(animateTransition && !prefersReducedMotion);
    this.capsuleEl.classList.toggle('is-animating', enableAnim);
    this.activePillEl.style.clipPath = clipStr;
    this.clippedTrackEl.style.clipPath = clipStr;
    this.updateGhostPill();
  }

  updateGhostPill() {
    const showGhost =
      this.hoveredTabIdx >= 0 &&
      this.hoveredTabIdx !== this.activeIdx &&
      this.tabEntries[this.hoveredTabIdx];

    if (!showGhost) {
      this.ghostPillEl.style.opacity = '0';
      return;
    }

    const trackW = this.cachedTrackW || 1;
    const entry = this.tabEntries[this.hoveredTabIdx];
    const gx = clamp(entry.x, 0, trackW);
    const gw = Math.max(24, entry.w);
    const rightInset = clamp(trackW - (gx + gw), 0, trackW);

    this.ghostPillEl.style.clipPath = `inset(0px ${rightInset.toFixed(2)}px 0px ${gx.toFixed(2)}px round 999px)`;
    this.ghostPillEl.style.opacity = '1';
  }

  destroy() {
    if (this.roRaf) cancelAnimationFrame(this.roRaf);
    this.nativeTabsObserver?.disconnect();
    this.resizeObserver?.disconnect();
    this.el?.remove();
    document.body.classList.remove(
      'has-apple-center-tabs',
      'is-centered-prose-mode',
      'is-fullwidth-view-mode',
      'is-centered-markdown-active',
      'is-split-pane-mode'
    );
  }
}

/* ==========================================================================
   Engine 3: RailController (Decoupled Layout Cache + Single-Path Wave Ticks)
   Zero getBoundingClientRect() & zero DOM creation during pointer wave hover!
   ========================================================================== */
class RailController {
  constructor(app, container) {
    this.app = app;
    this.container = container;
    this.pointerY = null;
    this.isDragging = false;
    this.previewEl = null;

    this.cachedRectLeft = 0;
    this.cachedRectTop = 0;
    this.lastSvgW = 0;
    this.lastSvgH = 0;

    this.orbY = null;
    this.orbV = 0;
    this.targetOrbY = null;
    this.rafId = null;
    this.layoutQueued = false;
    this.waveQueued = false;
    this.lastFrameTime = 0;
    this.rows = [];
    this.activeRow = null;

    this.mount();
  }

  mount() {
    this.svg = document.createElementNS(SVG_NS, 'svg');
    this.svg.setAttribute('class', 'apple-rail-svg');

    this.connPath = document.createElementNS(SVG_NS, 'path');
    this.connPath.setAttribute('class', 'apple-rail-connector');

    this.connActivePath = document.createElementNS(SVG_NS, 'path');
    this.connActivePath.setAttribute('class', 'apple-rail-connector-active');

    this.spineLine = document.createElementNS(SVG_NS, 'line');
    this.spineLine.setAttribute('class', 'apple-rail-spine');
    this.spineLine.setAttribute('x1', String(RAIL_X));
    this.spineLine.setAttribute('x2', String(RAIL_X));

    // Single batched `<path>` for ALL wave ticks instead of 100+ `<line>` nodes!
    this.ticksPath = document.createElementNS(SVG_NS, 'path');
    this.ticksPath.setAttribute('class', 'apple-rail-tick');

    this.activeTickLine = document.createElementNS(SVG_NS, 'line');
    this.activeTickLine.setAttribute('class', 'apple-rail-tick is-active');
    this.activeTickLine.setAttribute('x1', String(RAIL_X));

    this.orb = document.createElementNS(SVG_NS, 'circle');
    this.orb.setAttribute('class', 'apple-rail-orb');
    this.orb.setAttribute('cx', String(RAIL_X));
    this.orb.setAttribute('r', '3.6');
    this.orb.style.display = 'none';

    this.svg.append(
      this.connPath,
      this.connActivePath,
      this.spineLine,
      this.ticksPath,
      this.activeTickLine,
      this.orb
    );

    this.hitStrip = document.createElement('div');
    this.hitStrip.className = 'apple-rail-hit';

    this.container.appendChild(this.svg);
    this.container.appendChild(this.hitStrip);

    this.onPointerEnter = () => {
      const r = this.container.getBoundingClientRect();
      this.cachedRectLeft = r.left;
      this.cachedRectTop = r.top;
    };

    this.onPointerMove = (e) => {
      const relX = e.clientX - this.cachedRectLeft;
      if (!this.isDragging && relX > 56) {
        if (this.pointerY !== null) {
          this.pointerY = null;
          this.scheduleWaveUpdate();
        }
        return;
      }
      this.pointerY = e.clientY - this.cachedRectTop + this.container.scrollTop;
      if (this.isDragging) this.updateDragTarget();
      this.scheduleWaveUpdate();
    };

    this.onPointerLeave = () => {
      if (!this.isDragging && this.pointerY !== null) {
        this.pointerY = null;
        this.scheduleWaveUpdate();
      }
    };

    this.onPointerDown = (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      this.hitStrip.setPointerCapture(e.pointerId);
      this.isDragging = true;
      this.orb.setAttribute('r', '4.5');
      const r = this.container.getBoundingClientRect();
      this.cachedRectLeft = r.left;
      this.cachedRectTop = r.top;
      this.pointerY = e.clientY - r.top + this.container.scrollTop;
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

    this.onContainerClick = (e) => {
      if (e.target instanceof Element && e.target.closest('.collapse-icon')) {
        const refresh = () => {
          if (typeof this.scheduleLayout === 'function') this.scheduleLayout();
          else if (typeof this.scheduleRender === 'function') this.scheduleRender();
        };
        refresh();
        setTimeout(refresh, 160);
      }
    };

    this.onContainerScroll = () => {
      if (this._inAutoScroll) return;
      if (this.plugin && !this.plugin._unloaded) {
        this.plugin.scheduleOutlineDecorate();
      } else if (typeof this.scheduleLayout === 'function') {
        this.scheduleLayout();
      } else if (typeof this.scheduleRender === 'function') {
        this.scheduleRender();
      }
    };

    this.container.addEventListener('pointerenter', this.onPointerEnter, { passive: true });
    this.container.addEventListener('pointermove', this.onPointerMove, { passive: true });
    this.container.addEventListener('pointerleave', this.onPointerLeave, { passive: true });
    this.container.addEventListener('click', this.onContainerClick, { passive: true });
    this.container.addEventListener('scroll', this.onContainerScroll, { passive: true });
    this.hitStrip.addEventListener('pointerdown', this.onPointerDown);
    this.hitStrip.addEventListener('pointerup', this.onPointerUp);
    this.hitStrip.addEventListener('pointercancel', this.onPointerUp);

    this.mutationObserver = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.target === this.svg || this.svg.contains(m.target) || m.target === this.hitStrip) {
          continue;
        }
        if (
          m.type === 'attributes' &&
          m.attributeName === 'class' &&
          m.target instanceof HTMLElement &&
          m.target.classList.contains('tree-item-self')
        ) {
          // Ignore transient rail-preview class toggles during drag!
          if (this.isDragging) continue;
        }
        this.scheduleRender();
        break;
      }
    });

    this.mutationObserver.observe(this.container, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class']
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
    let lo = 0;
    let hi = this.rows.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.rows[mid].centerY < y) lo = mid + 1;
      else hi = mid;
    }
    let best = this.rows[lo];
    if (lo > 0 && Math.abs(this.rows[lo - 1].centerY - y) < Math.abs(best.centerY - y)) {
      best = this.rows[lo - 1];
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

  scheduleWaveUpdate() {
    if (this.waveQueued || this.layoutQueued) return;
    this.waveQueued = true;
    requestAnimationFrame(() => {
      this.waveQueued = false;
      this.drawWaveTicks();
    });
  }

  scheduleRender() {
    if (this.layoutQueued) return;
    this.layoutQueued = true;
    requestAnimationFrame(() => {
      this.layoutQueued = false;
      this.waveQueued = false;
      this.measureAndDraw();
    });
  }

  snapHalf(v) {
    return Math.round(v) + 0.5;
  }

  /* Fast O(N) pure arithmetic path update — 0 layout reads, 0 DOM allocations! */
  drawWaveTicks() {
    const rows = this.rows;
    if (!rows.length) {
      this.ticksPath.setAttribute('d', '');
      this.activeTickLine.style.display = 'none';
      return;
    }

    const activeRow = this.activeRow;
    const py = this.pointerY;
    const parts = [];

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (row === activeRow) continue;
      let len = row.isFolder ? 5.5 : 3.5;
      if (py !== null && !prefersReducedMotion) {
        const dy = row.centerY - py;
        if (dy > -95 && dy < 95) {
          len += 7.5 * Math.exp(-(dy * dy) / 1352);
        }
      }
      parts.push(`M ${RAIL_X} ${row.centerY} H ${(RAIL_X + len).toFixed(2)}`);
    }

    this.ticksPath.setAttribute('d', parts.join(' '));

    if (activeRow) {
      let aLen = 8.5;
      if (py !== null && !prefersReducedMotion) {
        const dy = activeRow.centerY - py;
        if (dy > -95 && dy < 95) {
          aLen = Math.max(8.5, (activeRow.isFolder ? 5.5 : 3.5) + 7.5 * Math.exp(-(dy * dy) / 1352));
        }
      }
      this.activeTickLine.style.display = '';
      this.activeTickLine.setAttribute('y1', String(activeRow.centerY));
      this.activeTickLine.setAttribute('x2', (RAIL_X + aLen).toFixed(2));
      this.activeTickLine.setAttribute('y2', String(activeRow.centerY));
    } else {
      this.activeTickLine.style.display = 'none';
    }
  }

  measureAndDraw() {
    if (!this.container.isConnected) return;
    const cRect = this.container.getBoundingClientRect();
    if (cRect.width === 0 || cRect.height === 0) return;

    this.cachedRectLeft = cRect.left;
    this.cachedRectTop = cRect.top;

    const scrollTop = this.container.scrollTop;
    const scrollLeft = this.container.scrollLeft;
    let contentBottom = 0;
    for (const child of this.container.children) {
      if (
        child === this.svg ||
        child === this.hitStrip ||
        child.classList?.contains('drop-indicator')
      ) {
        continue;
      }
      const b = child.offsetTop + child.offsetHeight;
      if (b > contentBottom) contentBottom = b;
    }
    const totalH = Math.max(contentBottom + 24, cRect.height);
    const totalW = Math.max(this.container.scrollWidth, cRect.width);

    if (totalW !== this.lastSvgW || totalH !== this.lastSvgH) {
      this.lastSvgW = totalW;
      this.lastSvgH = totalH;
      this.svg.setAttribute('width', String(totalW));
      this.svg.setAttribute('height', String(totalH));
      this.hitStrip.style.height = `${totalH}px`;
    }

    const selfNodes = this.container.querySelectorAll('.tree-item-self');
    const rows = [];
    let activeRow = null;

    for (const el of selfNodes) {
      const r = el.getBoundingClientRect();
      if (r.height === 0 || r.width === 0) continue;
      const centerY = this.snapHalf((r.top + r.bottom) / 2 - cRect.top + scrollTop - 0.5);
      const isFolder = el.classList.contains('nav-folder-title');
      const isActive = el.classList.contains('is-active');
      const row = { el, centerY, isFolder, isActive };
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
    this.activeRow = activeRow;

    if (!rows.length) {
      this.spineLine.style.display = 'none';
      this.connPath.setAttribute('d', '');
      this.connActivePath.setAttribute('d', '');
      this.ticksPath.setAttribute('d', '');
      this.activeTickLine.style.display = 'none';
      this.orb.style.display = 'none';
      return;
    }

    const firstY = rows[0].centerY;
    const lastY = rows[rows.length - 1].centerY;

    if (lastY > firstY) {
      this.spineLine.style.display = '';
      this.spineLine.setAttribute('y1', String(firstY));
      this.spineLine.setAttribute('y2', String(lastY));
    } else {
      this.spineLine.style.display = 'none';
    }

    this.drawWaveTicks();

    const expandedFolders = this.container.querySelectorAll('.tree-item.nav-folder:not(.is-collapsed)');
    const dParts = [];
    const activeParts = [];

    for (const folder of expandedFolders) {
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
        kidItems.push({ kidSelf, kr });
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

    this.connPath.setAttribute('d', dParts.join(' '));
    this.connActivePath.setAttribute('d', activeParts.join(' '));

    if (!this.isDragging) {
      if (activeRow) {
        this.orb.style.display = '';
        this.targetOrbY = activeRow.centerY;
        if (this.orbY === null || prefersReducedMotion) {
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

      const force = 340 * (this.targetOrbY - this.orbY) - 32 * this.orbV;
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
    this.container.removeEventListener('pointerenter', this.onPointerEnter);
    this.container.removeEventListener('pointermove', this.onPointerMove);
    this.container.removeEventListener('pointerleave', this.onPointerLeave);
    this.container.removeEventListener('click', this.onContainerClick);
    this.container.removeEventListener('scroll', this.onContainerScroll);
    this.hitStrip?.removeEventListener('pointerdown', this.onPointerDown);
    this.hitStrip?.removeEventListener('pointerup', this.onPointerUp);
    this.hitStrip?.removeEventListener('pointercancel', this.onPointerUp);
    this.clearPreview();
    this.svg?.remove();
    this.hitStrip?.remove();
  }
}

/* ==========================================================================
   Engine 3B: OutlineRailController
   Zero-Reflow Single-Path Reading Progress Axis + O(log N) Line Scroll-Spy
   + 2nd-Order Spring Pill Cursor & Drag-to-Scrub Navigation
   ========================================================================== */
function stripHeadingMd(s) {
  return String(s || '')
    .replace(/[*_`~[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

class OutlineRailController {
  constructor(app, container, plugin = null) {
    this.app = app;
    this.container = container;
    this.plugin = plugin;
    this.pointerY = null;
    this.isPointerInside = false;
    this.isDragging = false;
    this._inAutoScroll = false;
    this.lastTrackedHDom = null;
    this.previewEl = null;

    this.cachedRectLeft = 0;
    this.cachedRectTop = 0;
    this.lastSvgW = 0;
    this.lastSvgH = 0;

    this.cursorY = null;
    this.cursorV = 0;
    this.targetCursorY = null;
    this.rafId = null;
    this.layoutQueued = false;
    this.waveQueued = false;
    this.spyQueued = false;
    this.lastFrameTime = 0;

    this.rows = [];
    this.activeRow = null;
    this.boundScroller = null;

    this.mount();
  }

  mount() {
    this.container.querySelectorAll('.apple-outline-rail-svg, .apple-outline-rail-hit').forEach((n) => n.remove());

    this.svg = document.createElementNS(SVG_NS, 'svg');
    this.svg.setAttribute('class', 'apple-outline-rail-svg');

    this.spineLine = document.createElementNS(SVG_NS, 'line');
    this.spineLine.setAttribute('class', 'apple-rail-spine');
    this.spineLine.setAttribute('x1', String(RAIL_X));
    this.spineLine.setAttribute('x2', String(RAIL_X));

    this.ticksPath = document.createElementNS(SVG_NS, 'path');
    this.ticksPath.setAttribute('class', 'apple-rail-tick');

    // Spring-driven vertical pill indicator + horizontal active tick
    this.cursorPill = document.createElementNS(SVG_NS, 'line');
    this.cursorPill.setAttribute('class', 'apple-outline-cursor-pill');
    this.cursorPill.setAttribute('x1', String(RAIL_X));
    this.cursorPill.setAttribute('x2', String(RAIL_X));
    this.cursorPill.style.display = 'none';

    this.activeTick = document.createElementNS(SVG_NS, 'line');
    this.activeTick.setAttribute('class', 'apple-rail-tick is-active');
    this.activeTick.setAttribute('x1', String(RAIL_X));
    this.activeTick.style.display = 'none';

    this.svg.append(this.spineLine, this.ticksPath, this.activeTick, this.cursorPill);

    this.hitStrip = document.createElement('div');
    this.hitStrip.className = 'apple-outline-rail-hit';

    this.container.append(this.svg, this.hitStrip);

    this.onPointerEnter = () => {
      this.isPointerInside = true;
      const r = this.container.getBoundingClientRect();
      this.cachedRectLeft = r.left;
      this.cachedRectTop = r.top;
    };

    this.onPointerMove = (e) => {
      this.isPointerInside = true;
      const relX = e.clientX - this.cachedRectLeft;
      if (!this.isDragging && relX > 48) {
        if (this.pointerY !== null) {
          this.pointerY = null;
          this.scheduleWaveUpdate();
        }
        return;
      }
      this.pointerY = e.clientY - this.cachedRectTop + this.container.scrollTop;
      if (this.isDragging) this.updateDragTarget();
      this.scheduleWaveUpdate();
    };

    this.onPointerLeave = () => {
      this.isPointerInside = false;
      if (!this.isDragging && this.pointerY !== null) {
        this.pointerY = null;
        this.scheduleWaveUpdate();
      }
    };

    this.onPointerDown = (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      this.hitStrip.setPointerCapture(e.pointerId);
      this.isDragging = true;
      const r = this.container.getBoundingClientRect();
      this.cachedRectLeft = r.left;
      this.cachedRectTop = r.top;
      this.pointerY = e.clientY - r.top + this.container.scrollTop;
      this.updateDragTarget();
      this.startSpringLoop();
    };

    this.onPointerUp = (e) => {
      if (!this.isDragging) return;
      this.isDragging = false;
      try {
        this.hitStrip.releasePointerCapture(e.pointerId);
      } catch (_) {}
      const nearest = this.findNearestRow(this.pointerY);
      this.clearPreview();
      if (nearest?.el) {
        nearest.el.click();
        this.applyOutlineJumpPadding(nearest.el);
      }
      this.scheduleScrollSpy();
    };

    this.onContainerClick = (e) => {
      if (!(e.target instanceof Element)) return;
      if (e.target.closest('.collapse-icon')) {
        const refresh = () => {
          if (typeof this.scheduleLayout === 'function') this.scheduleLayout();
          else if (typeof this.scheduleRender === 'function') this.scheduleRender();
        };
        refresh();
        setTimeout(refresh, 160);
        return;
      }
      const selfEl = e.target.closest('.tree-item-self');
      if (selfEl && this.container.contains(selfEl)) {
        this.applyOutlineJumpPadding(selfEl);
      }
    };

    this.onContainerScroll = () => {
      if (this._inAutoScroll) return;
      if (this.plugin && !this.plugin._unloaded) {
        this.plugin.scheduleOutlineDecorate();
      } else if (typeof this.scheduleLayout === 'function') {
        this.scheduleLayout();
      } else if (typeof this.scheduleRender === 'function') {
        this.scheduleRender();
      }
    };

    this.container.addEventListener('pointerenter', this.onPointerEnter, { passive: true });
    this.container.addEventListener('pointermove', this.onPointerMove, { passive: true });
    this.container.addEventListener('pointerleave', this.onPointerLeave, { passive: true });
    this.container.addEventListener('click', this.onContainerClick, { passive: true });
    this.container.addEventListener('scroll', this.onContainerScroll, { passive: true });
    this.hitStrip.addEventListener('pointerdown', this.onPointerDown);
    this.hitStrip.addEventListener('pointerup', this.onPointerUp);
    this.hitStrip.addEventListener('pointercancel', this.onPointerUp);

    this.onMainScroll = () => this.scheduleScrollSpy();

    this.resizeObserver = new ResizeObserver(() => this.scheduleLayout());
    this.resizeObserver.observe(this.container);
    const treeRoot = this.container.querySelector(':scope > div');
    if (treeRoot) this.resizeObserver.observe(treeRoot);

    this.bindActiveScroller();
    this.scheduleLayout();
  }

  bindActiveScroller() {
    const rootTabs = document.querySelector('.workspace-split.mod-root .workspace-tabs');
    const visLeaf =
      rootTabs?.querySelector('.workspace-tab-container > .workspace-leaf.mod-active') ||
      rootTabs?.querySelector('.workspace-tab-container > .workspace-leaf:not([style*="display: none"])');
    const scroller =
      visLeaf?.querySelector('.markdown-preview-view') ||
      visLeaf?.querySelector('.markdown-source-view.mod-cm6 .cm-scroller') ||
      null;

    if (this.boundScroller === scroller) return;
    this.boundScroller?.removeEventListener('scroll', this.onMainScroll);
    this.boundScroller = scroller;
    this.boundScroller?.addEventListener('scroll', this.onMainScroll, { passive: true });
  }

  getActiveMainMarkdownView() {
    const leaves = this.app.workspace.getLeavesOfType('markdown');
    for (const l of leaves) {
      if (l.containerEl?.offsetParent !== null) return l.view;
    }
    return leaves[0]?.view || null;
  }

  /* Add 38px breathing room below the top 22px fade mask when jumping via Outline TOC */
  applyOutlineJumpPadding(clickedSelfEl) {
    const padPx = 38;
    const row = this.rows.find((r) => r.el === clickedSelfEl);
    const targetLine = row?.startLine ?? -1;

    // Lock active-heading highlight during the 38px breathing-room adjustment
    // so nudging scrollTop up by 38px NEVER flashes the highlight back to the previous heading!
    if (row) {
      this._jumpLockUntil = performance.now() + 360;
      this._jumpLockRow = row;
      this.lastTrackedHDom = row.hDom || this.lastTrackedHDom;
    }

    const adjust = () => {
      const mdView = this.getActiveMainMarkdownView();
      if (!mdView || mdView.getMode?.() !== 'preview') return;
      const renderer = mdView.previewMode?.renderer;
      const previewEl = renderer?.previewEl;
      if (!previewEl) return;

      let targetEl = previewEl.querySelector('.is-flashing');
      if (!targetEl && targetLine >= 0 && Array.isArray(renderer.sections)) {
        const sec = renderer.sections.find(
          (s) => s?.el?.isConnected && (s.start?.line === targetLine || s.lineStart === targetLine)
        );
        if (sec) targetEl = sec.el;
      }
      if (!targetEl) return;

      const pRect = previewEl.getBoundingClientRect();
      const tRect = targetEl.getBoundingClientRect();
      const relTop = tRect.top - pRect.top;
      if (relTop >= -24 && relTop < padPx - 2) {
        previewEl.scrollTop = Math.max(0, previewEl.scrollTop - (padPx - relTop));
      }
    };

    requestAnimationFrame(() => {
      adjust();
      setTimeout(adjust, 90);
    });
  }

  clearPreview() {
    if (this.previewEl) {
      this.previewEl.classList.remove('is-rail-preview');
      this.previewEl = null;
    }
  }

  findNearestRow(y) {
    if (!this.rows.length || y === null) return null;
    let lo = 0;
    let hi = this.rows.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.rows[mid].centerY < y) lo = mid + 1;
      else hi = mid;
    }
    let best = this.rows[lo];
    if (lo > 0 && Math.abs(this.rows[lo - 1].centerY - y) < Math.abs(best.centerY - y)) {
      best = this.rows[lo - 1];
    }
    return best;
  }

  updateDragTarget() {
    const nearest = this.findNearestRow(this.pointerY);
    if (nearest) {
      this.targetCursorY = nearest.centerY;
      if (this.previewEl !== nearest.el) {
        this.clearPreview();
        this.previewEl = nearest.el;
        this.previewEl.classList.add('is-rail-preview');
      }
    }
  }

  scheduleLayout() {
    if (this.layoutQueued) return;
    this.layoutQueued = true;
    requestAnimationFrame(() => {
      this.layoutQueued = false;
      this.waveQueued = false;
      this.bindActiveScroller();
      this.measureLayout();
    });
  }

  scheduleWaveUpdate() {
    if (this.waveQueued || this.layoutQueued) return;
    this.waveQueued = true;
    requestAnimationFrame(() => {
      this.waveQueued = false;
      this.drawWaveTicks();
    });
  }

  scheduleScrollSpy() {
    if (this.spyQueued || this.isDragging) return;
    this.spyQueued = true;
    requestAnimationFrame(() => {
      this.spyQueued = false;
      this.updateActiveReadingRow();
    });
  }

  measureLayout() {
    if (!this.container.isConnected) return;
    const cRect = this.container.getBoundingClientRect();
    if (cRect.width === 0 || cRect.height === 0) return;

    this.cachedRectLeft = cRect.left;
    this.cachedRectTop = cRect.top;

    const scrollTop = this.container.scrollTop;
    let contentBottom = 0;
    for (const child of this.container.children) {
      if (
        child === this.svg ||
        child === this.hitStrip ||
        child.classList?.contains('drop-indicator')
      ) {
        continue;
      }
      const b = child.offsetTop + child.offsetHeight;
      if (b > contentBottom) contentBottom = b;
    }
    const totalH = Math.max(contentBottom + 28, cRect.height);
    const totalW = Math.max(this.container.scrollWidth, cRect.width);

    if (totalW !== this.lastSvgW || totalH !== this.lastSvgH) {
      this.lastSvgW = totalW;
      this.lastSvgH = totalH;
      this.svg.setAttribute('width', String(totalW));
      this.svg.setAttribute('height', String(totalH));
      this.hitStrip.style.height = `${totalH}px`;
    }

    const outlineLeaf = this.app.workspace.getLeavesOfType('outline')[0];
    const cachedList = outlineLeaf?.view?.cachedHeadingDom;
    const selfToHDom = new Map();
    if (Array.isArray(cachedList)) {
      for (let i = 0; i < cachedList.length; i++) {
        const hd = cachedList[i];
        if (hd?.selfEl) selfToHDom.set(hd.selfEl, hd);
      }
    }

    const mdView = this.getActiveMainMarkdownView();
    const file = mdView?.file;
    const allHeadings = (file && this.app.metadataCache.getFileCache(file)?.headings) || [];

    const selfNodes = this.container.querySelectorAll('.tree-item-self');
    const rows = [];
    let hCursor = 0;

    for (const el of selfNodes) {
      if (el.style.getPropertyValue('margin-inline-start')) {
        el.style.removeProperty('margin-inline-start');
        el.style.removeProperty('padding-inline-start');
      }
      const r = el.getBoundingClientRect();
      if (r.height === 0 || r.width === 0) continue;

      const centerY = Math.round((r.top + r.bottom) / 2 - cRect.top + scrollTop) + 0.5;
      const hd = selfToHDom.get(el) || null;

      let matchedLine = -1;
      let matchedLevel = 2;

      if (hd?.heading) {
        matchedLine = hd.heading.position?.start?.line ?? -1;
        matchedLevel = hd.heading.level ?? 2;
      } else {
        const inner = el.querySelector('.tree-item-inner');
        const rawTitle = el.dataset.gptOrigLabel || inner?.textContent?.trim() || '';
        const normRaw = stripHeadingMd(rawTitle);
        for (let k = hCursor; k < allHeadings.length; k++) {
          if (stripHeadingMd(allHeadings[k].heading) === normRaw) {
            matchedLine = allHeadings[k].position.start.line;
            matchedLevel = allHeadings[k].level;
            hCursor = k + 1;
            break;
          }
        }
      }

      const isQuestion = el.classList.contains('gpt-outline-user-item');
      rows.push({
        el,
        hDom: hd,
        centerY,
        startLine: matchedLine,
        level: matchedLevel,
        isMajor: isQuestion || matchedLevel <= 2
      });
    }

    this.rows = rows;
    if (!rows.length) {
      this.spineLine.style.display = 'none';
      this.ticksPath.setAttribute('d', '');
      this.cursorPill.style.display = 'none';
      this.activeTick.style.display = 'none';
      return;
    }

    const firstY = rows[0].centerY;
    const lastY = rows[rows.length - 1].centerY;
    if (lastY > firstY) {
      this.spineLine.style.display = '';
      this.spineLine.setAttribute('y1', String(firstY));
      this.spineLine.setAttribute('y2', String(lastY));
    } else {
      this.spineLine.style.display = 'none';
    }

    this.updateActiveReadingRow(true);
  }

  /* Find the true visible target virtual heading across all 100+ headings (even unmounted ones!) */
  findTargetVirtualHeading(outlineLeaf, scrollLine, atDocBottom) {
    const cachedList = outlineLeaf?.view?.cachedHeadingDom;
    if (!Array.isArray(cachedList) || !cachedList.length) return null;

    const targetFile =
      outlineLeaf?.view?.file ||
      this.plugin?.centerTabBar?.currentMainLeaf?.view?.file ||
      this.app.workspace.getActiveFile();
    const isExport = Boolean(
      this.plugin?.settings?.enableConversationView &&
        targetFile &&
        this.plugin.isPathChatGptFast(targetFile.path)
    );
    const globalIdx = this.plugin?.buildOutlineGlobalIndex?.(outlineLeaf, targetFile, isExport) || null;
    const foldedSet = isExport && targetFile ? this.plugin?.foldedTurnsByFile?.get(targetFile.path) : null;

    const isHDomVisible = (hd) => {
      if (!hd) return false;
      let p = hd.parent;
      while (p) {
        if (p.collapsed) return false;
        p = p.parent;
      }
      if (globalIdx) {
        const meta = globalIdx.hDomMetaMap.get(hd);
        if (meta) {
          if (meta.isRootH1 || meta.isAssistant) return false;
          if (!meta.isUser && meta.turnNo > 0 && foldedSet?.has(meta.turnNo)) return false;
        }
      }
      return true;
    };

    if (atDocBottom) {
      for (let i = cachedList.length - 1; i >= 0; i--) {
        if (isHDomVisible(cachedList[i])) return cachedList[i];
      }
      return null;
    }

    const probeLine = scrollLine + 3.2;
    let best = null;
    let firstVisible = null;
    for (let i = 0; i < cachedList.length; i++) {
      const hd = cachedList[i];
      if (!isHDomVisible(hd)) continue;
      if (!firstVisible) firstVisible = hd;
      const sl = hd.heading?.position?.start?.line ?? -1;
      if (sl >= 0 && sl <= probeLine) {
        best = hd;
      } else if (sl > probeLine) {
        break;
      }
    }
    return best || firstVisible;
  }

  /* Smart Virtual TOC Auto-Follow + O(N) In-Memory Scroll-Spy */
  updateActiveReadingRow(forceRedraw = false) {
    if (this._jumpLockUntil && performance.now() < this._jumpLockUntil && this._jumpLockRow?.el?.isConnected) {
      const locked = this._jumpLockRow;
      if (this.activeRow !== locked) {
        this.activeRow?.el?.classList.remove('is-active-reading');
        this.activeRow = locked;
        locked.el.classList.add('is-active-reading');
        this.targetCursorY = locked.centerY;
        this.drawWaveTicks();
        this.startSpringLoop();
      }
      return;
    }

    const mdView = this.getActiveMainMarkdownView();
    const scrollLine = mdView?.currentMode?.getScroll?.();
    const outlineLeaf = this.app.workspace.getLeavesOfType('outline')[0];
    const outlineView = outlineLeaf?.view;

    let nextActive = null;

    if (typeof scrollLine === 'number') {
      const sc = this.boundScroller;
      const atDocBottom = Boolean(
        sc && sc.scrollHeight > sc.clientHeight + 20 && sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 16
      );

      const targetHDom = this.findTargetVirtualHeading(outlineLeaf, scrollLine, atDocBottom);

      if (targetHDom) {
        const now = performance.now();
        const headingChanged = targetHDom !== this.lastTrackedHDom;
        const cooldownOk = now - (this._lastAutoScrollAt || 0) >= 220;
        const canAutoScroll =
          headingChanged &&
          cooldownOk &&
          !this.isPointerInside &&
          !this.isDragging &&
          !this._inAutoScroll &&
          !outlineView?.searchQuery &&
          this.container.clientHeight > 80;

        if (canAutoScroll) {
          const selfEl = targetHDom.selfEl;
          const isMountedAndVisible = Boolean(selfEl?.isConnected && selfEl.offsetHeight > 0);

          if (!isMountedAndVisible) {
            const inf = outlineView?.tree?.infinityScroll;
            if (inf && typeof inf.findElementTop === 'function') {
              const itemTop = inf.findElementTop(targetHDom, inf.rootEl, inf.getRootTop?.() ?? 0);
              if (typeof itemTop === 'number' && Number.isFinite(itemTop) && itemTop >= 0) {
                const cHeight = this.container.clientHeight || 400;
                const maxScroll = Math.max(0, (this.container.scrollHeight || 0) - cHeight);
                const nextScroll = clamp(itemTop - cHeight * 0.38, 0, maxScroll);
                if (Math.abs(nextScroll - this.container.scrollTop) > 28) {
                  this._inAutoScroll = true;
                  this._lastAutoScrollAt = now;
                  try {
                    this.container.scrollTop = nextScroll;
                  } finally {
                    this._inAutoScroll = false;
                  }
                }
              }
            }
          } else {
            const cRect = this.container.getBoundingClientRect();
            const iRect = selfEl.getBoundingClientRect();
            const topEdge = cRect.top + 36;
            const botEdge = cRect.bottom - 44;
            if (iRect.top < topEdge || iRect.bottom > botEdge) {
              const maxScroll = Math.max(0, this.container.scrollHeight - cRect.height);
              const nextScroll = clamp(
                this.container.scrollTop + (iRect.top - cRect.top) - cRect.height * 0.38,
                0,
                maxScroll
              );
              if (Math.abs(nextScroll - this.container.scrollTop) > 28) {
                this._inAutoScroll = true;
                this._lastAutoScrollAt = now;
                try {
                  this.container.scrollTop = nextScroll;
                } finally {
                  this._inAutoScroll = false;
                }
              }
            }
          }
          this.lastTrackedHDom = targetHDom;
        } else if (headingChanged) {
          this.lastTrackedHDom = targetHDom;
        }

        if (this.rows.length) {
          nextActive =
            this.rows.find((r) => r.hDom === targetHDom || r.el === targetHDom.selfEl) || null;
        }
      }

      if (!nextActive && this.rows.length) {
        if (atDocBottom) {
          nextActive = this.rows[this.rows.length - 1];
        } else {
          const probeLine = scrollLine + 3.2;
          for (let i = 0; i < this.rows.length; i++) {
            const sl = this.rows[i].startLine;
            if (sl >= 0 && sl <= probeLine) {
              nextActive = this.rows[i];
            } else if (sl > probeLine) {
              break;
            }
          }
          if (!nextActive) nextActive = this.rows[0];
        }
      }
    } else if (this.rows.length) {
      nextActive = this.rows.find((r) => r.el.classList.contains('is-active')) || this.rows[0];
    }

    if (!this.rows.length) return;

    const changed = nextActive !== this.activeRow;
    if (!changed && !forceRedraw) return;

    if (this.activeRow && this.activeRow !== nextActive) {
      this.activeRow.el.classList.remove('is-active-reading');
    }
    this.activeRow = nextActive;
    if (nextActive) {
      nextActive.el.classList.add('is-active-reading');
    }

    this.drawWaveTicks();

    if (nextActive && !this.isDragging) {
      this.cursorPill.style.display = '';
      this.targetCursorY = nextActive.centerY;
      if (this.cursorY === null || prefersReducedMotion) {
        this.cursorY = this.targetCursorY;
        this.applyCursorY(this.cursorY);
      } else if (Math.abs(this.targetCursorY - this.cursorY) > 0.2) {
        this.startSpringLoop();
      }
    }
  }

  applyCursorY(y) {
    this.cursorPill.setAttribute('y1', (y - 6).toFixed(2));
    this.cursorPill.setAttribute('y2', (y + 6).toFixed(2));
  }

  drawWaveTicks() {
    const rows = this.rows;
    if (!rows.length) {
      this.ticksPath.setAttribute('d', '');
      this.activeTick.style.display = 'none';
      return;
    }

    const py = this.pointerY;
    const activeRow = this.activeRow;
    const parts = [];

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (row === activeRow) continue;
      let len = row.isMajor ? 5 : 3;
      if (py !== null && !prefersReducedMotion) {
        const dy = row.centerY - py;
        if (dy > -85 && dy < 85) {
          len += 6.5 * Math.exp(-(dy * dy) / 1152);
        }
      }
      parts.push(`M ${RAIL_X} ${row.centerY} H ${(RAIL_X + len).toFixed(2)}`);
    }

    this.ticksPath.setAttribute('d', parts.join(' '));

    if (activeRow) {
      this.activeTick.style.display = '';
      this.activeTick.setAttribute('y1', String(activeRow.centerY));
      this.activeTick.setAttribute('x2', String(RAIL_X + 8.5));
      this.activeTick.setAttribute('y2', String(activeRow.centerY));
    } else {
      this.activeTick.style.display = 'none';
    }
  }

  startSpringLoop() {
    if (this.rafId !== null) return;
    this.lastFrameTime = performance.now();
    const tick = (now) => {
      const dt = Math.min(0.032, (now - this.lastFrameTime) / 1000 || 0.016);
      this.lastFrameTime = now;

      if (this.targetCursorY === null) {
        this.rafId = null;
        return;
      }
      if (this.cursorY === null) this.cursorY = this.targetCursorY;

      const force = 380 * (this.targetCursorY - this.cursorY) - 34 * this.cursorV;
      this.cursorV += force * dt;
      this.cursorY += this.cursorV * dt;
      this.applyCursorY(this.cursorY);

      if (Math.abs(this.targetCursorY - this.cursorY) < 0.12 && Math.abs(this.cursorV) < 0.4) {
        this.cursorY = this.targetCursorY;
        this.cursorV = 0;
        this.applyCursorY(this.cursorY);
        this.rafId = null;
        return;
      }
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  destroy() {
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.boundScroller?.removeEventListener('scroll', this.onMainScroll);
    this.resizeObserver?.disconnect();
    this.container.removeEventListener('pointerenter', this.onPointerEnter);
    this.container.removeEventListener('pointermove', this.onPointerMove);
    this.container.removeEventListener('pointerleave', this.onPointerLeave);
    this.container.removeEventListener('click', this.onContainerClick);
    this.container.removeEventListener('scroll', this.onContainerScroll);
    this.hitStrip?.removeEventListener('pointerdown', this.onPointerDown);
    this.hitStrip?.removeEventListener('pointerup', this.onPointerUp);
    this.hitStrip?.removeEventListener('pointercancel', this.onPointerUp);
    this.clearPreview();
    if (this.activeRow) this.activeRow.el.classList.remove('is-active-reading');
    this.svg?.remove();
    this.hitStrip?.remove();
  }
}

/* ==========================================================================
   Engine 4: FluidMenuEnhancer
   Upgrades native Obsidian `.menu` popups with:
   1. Automatic zh-CN localization for common third-party plugin menu items
   2. Top Quick-Action Capsule Row (file, folder, blank explorer, reading view)
   3. Useful extra explorer utilities on blank space right-click
   4. Collapsible "More Plugin Actions" drawer for low-frequency Git/Linter/Icon items
   5. Magnetic sliding hover highlight pill
   ========================================================================== */
const MENU_ZH_MAP = new Map([
  ['git: stage', 'Git 暂存'],
  ['git: unstage', 'Git 取消暂存'],
  ['git: add to .gitignore', '加入 .gitignore'],
  ['ignore folder in linter', 'Linter 忽略此文件夹'],
  ['ignore file in linter', 'Linter 忽略此文件'],
  ['lint folder', '格式化文件夹'],
  ['lint file', '格式化文件'],
  ['create new note from template', '从模板新建笔记'],
  ['change icon', '更换图标'],
  ['remove icon', '移除图标'],
  ['change color', '更换颜色'],
  ['remove color', '移除颜色'],
  ['copy path', '复制路径'],
  ['copy relative path', '复制相对路径'],
  ['show in system explorer', '在系统资源管理器中显示'],
  ['reveal in finder', '在访达中显示'],
  ['open in default app', '使用默认应用打开'],
  ['make a copy', '创建副本'],
  ['new note', '新建笔记'],
  ['new folder', '新建文件夹'],
  ['new canvas', '新建白板'],
  ['new base', '新建数据库']
]);

const MENU_QUICK_RULES = [
  // File / Folder context quick actions
  { key: 'rename', label: '重命名', re: /^(?:重命名|Rename)(?:$|\s|\.)/i },
  { key: 'bookmark', label: '收藏', re: /^(?:收藏|取消收藏|Bookmark|Unbookmark|Edit bookmark)/i },
  { key: 'duplicate', label: '副本', re: /^(?:创建副本|Make a copy)/i },
  { key: 'reveal', label: '定位', re: /^(?:在系统资源管理器中显示|在访达中显示|Show in system explorer|Reveal in Finder|Show in folder)/i },
  { key: 'delete', label: '删除', re: /^(?:删除|删除文件|Delete|Delete file)$/i, isWarning: true },
  // Blank explorer context quick actions
  { key: 'newNote', label: '笔记', re: /^新建笔记$/ },
  { key: 'newFolder', label: '文件夹', re: /^新建文件夹$/ },
  { key: 'newCanvas', label: '白板', re: /^新建白板$/ },
  { key: 'newTemplate', label: '模板', re: /^从模板新建笔记$/ },
  { key: 'newBase', label: '数据库', re: /^新建数据库$/ },
  // Reading view context quick actions
  { key: 'editMode', label: '编辑', re: /^切换到编辑模式$/ },
  { key: 'highlight', label: '高亮', re: /^荧光高亮$/ },
  { key: 'addNote', label: '批注', re: /^(?:写批注|编辑批注)$/ },
  { key: 'addQa', label: '疑问', re: /^(?:记下疑问 \/ 问 AI|查看 \/ 追问疑问)$/ },
  { key: 'askSelection', label: '问 AI', re: /^问 AI（针对选中内容）$/ },
  { key: 'findInPage', label: '查找', re: /^页内查找$/ },
  { key: 'annotSummary', label: '标注', re: /^本篇标注汇总$/ },
  { key: 'toggleOutline', label: '大纲', re: /^(?:展开大纲|收起大纲)$/ },
  // Editor clipboard quick actions
  { key: 'cut', label: '剪切', re: /^(?:剪切|Cut)$/i },
  { key: 'copy', label: '复制', re: /^(?:复制|复制选中内容|Copy)$/i },
  { key: 'paste', label: '粘贴', re: /^(?:粘贴|Paste)$/i },
  { key: 'pastePlain', label: '纯文本', re: /^(?:粘贴为纯文本|Paste as plain text)/i }
];

const MENU_LOW_FREQ_PLUGIN_RE =
  /^(?:Git\s|加入\s\.gitignore|Linter\s忽略|格式化文件|格式化文件夹|更换图标|移除图标|更换颜色|移除颜色|Ignore\s(?:file|folder)\sin\sLinter|Change\sicon|Remove\sicon)/i;

const MENU_PANE_LOW_FREQ_RE =
  /^(?:阅读视图|实时预览|源码模式|在标签页中显示反向链接|将该笔记合并到|增加笔记属性|替换|打开版本历史|打开当前笔记的|使用默认应用打开|在文件列表中显示当前文件|查看文件属性|Reading view|Live Preview|Source mode|Show backlinks|Merge entire file|Add file property|Replace|Open version history|Open in default app|Reveal file in navigation|File info)/i;

const MENU_EXTRA_ICONS = {
  locate: `<svg viewBox="0 0 16 16" width="14.5" height="14.5" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="3"/><path d="M8 1.8v2M8 12.2v2M1.8 8h2M12.2 8h2"/></svg>`,
  collapseAll: `<svg viewBox="0 0 16 16" width="14.5" height="14.5" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="m4.5 5.5 3.5-3 3.5 3"/><path d="m4.5 10.5 3.5 3 3.5-3"/></svg>`,
  folderOpen: `<svg viewBox="0 0 16 16" width="14.5" height="14.5" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h3l1.4 1.6h4.6A1.5 1.5 0 0 1 14 6.1v5.4A1.5 1.5 0 0 1 12.5 13h-9A1.5 1.5 0 0 1 2 11.5v-7Z"/></svg>`,
  plugins: `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="5" cy="8" r="1.1"/><circle cx="8" cy="8" r="1.1"/><circle cx="11" cy="8" r="1.1"/></svg>`,
  chevron: `<svg viewBox="0 0 12 12" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4.5 6 7.5 9 4.5"/></svg>`
};

class FluidMenuEnhancer {
  constructor(app = null) {
    this.app = app;
    this.enhanced = new WeakSet();
    this.observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        for (const node of m.addedNodes) {
          if (node instanceof HTMLElement && node.classList.contains('menu')) {
            requestAnimationFrame(() => this.enhanceMenu(node));
          }
        }
      }
    });
    this.observer.observe(document.body, { childList: true, subtree: false });
  }

  localizeMenuItems(allItems) {
    for (const el of allItems) {
      const titleEl = el.querySelector('.menu-item-title');
      if (!titleEl) continue;
      const raw = titleEl.textContent?.trim() || '';
      if (!raw) continue;
      const zh = MENU_ZH_MAP.get(raw.toLowerCase());
      if (zh) {
        titleEl.textContent = zh;
      }
    }
  }

  makeCustomMenuItem(label, svgHtml, onClick) {
    const item = document.createElement('div');
    item.className = 'menu-item tappable';
    item.innerHTML = `<div class="menu-item-icon">${svgHtml}</div><div class="menu-item-title">${label}</div>`;
    item.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      document.body.click();
      onClick();
    });
    return item;
  }

  enhanceMenu(menuEl) {
    if (!menuEl || !menuEl.isConnected || this.enhanced.has(menuEl)) return;
    if (menuEl.classList.contains('highlighterContainer')) return;
    const scrollEl = menuEl.querySelector(':scope > .menu-scroll');
    if (!scrollEl) return;
    this.enhanced.add(menuEl);

    const allItems = Array.from(scrollEl.querySelectorAll('.menu-item:not(.is-label):not(.is-disabled)'));
    if (!allItems.length) return;

    // 1. Localize common English plugin menu items to clean Simplified Chinese
    this.localizeMenuItems(allItems);

    const titlesSet = new Set(
      allItems.map((el) => el.querySelector('.menu-item-title')?.textContent?.trim() || '')
    );
    const isBlankExplorerMenu =
      titlesSet.has('新建笔记') &&
      titlesSet.has('新建文件夹') &&
      !titlesSet.has('重命名') &&
      !titlesSet.has('删除');

    // 2. Promote high-frequency actions into a compact top Quick-Action Capsule Bar
    // For blank explorer menu, prioritize the 4 creation actions cleanly
    const activeRules = isBlankExplorerMenu
      ? MENU_QUICK_RULES.filter((r) => ['newNote', 'newFolder', 'newCanvas', 'newTemplate', 'newBase'].includes(r.key))
      : MENU_QUICK_RULES.filter((r) => !['newNote', 'newFolder', 'newCanvas', 'newTemplate', 'newBase'].includes(r.key));

    const maxQuick = isBlankExplorerMenu ? 4 : 5;
    const picked = [];
    const usedKeys = new Set();
    for (const rule of activeRules) {
      if (picked.length >= maxQuick) break;
      const hit = allItems.find((el) => {
        if (usedKeys.has(rule.key)) return false;
        const title = el.querySelector('.menu-item-title')?.textContent?.trim() || '';
        return rule.re.test(title) && !el.querySelector('.menu-item-submenu-icon');
      });
      if (hit) {
        usedKeys.add(rule.key);
        picked.push({ rule, itemEl: hit });
      }
    }

    if (picked.length >= 2) {
      const quickBar = document.createElement('div');
      quickBar.className = 'pc-menu-quick-bar';

      for (const { rule, itemEl } of picked) {
        const title = itemEl.querySelector('.menu-item-title')?.textContent?.trim() || rule.label;
        const iconSvg = itemEl.querySelector('.menu-item-icon')?.innerHTML || '';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'pc-menu-quick-btn';
        if (rule.isWarning || itemEl.classList.contains('is-warning')) {
          btn.classList.add('is-warning');
        }
        btn.title = title;
        btn.innerHTML = `<span class="pc-menu-quick-icon">${iconSvg}</span><span class="pc-menu-quick-label">${rule.label}</span>`;
        btn.addEventListener('pointerdown', (e) => e.stopPropagation());
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          itemEl.click();
        });
        quickBar.appendChild(btn);
        itemEl.classList.add('pc-promoted-hidden');
      }

      menuEl.insertBefore(quickBar, scrollEl);
    }

    // 3. Add practical file-explorer actions when right-clicking blank space in File Explorer
    if (isBlankExplorerMenu && this.app) {
      const extraGroup = document.createElement('div');
      extraGroup.className = 'menu-group';

      extraGroup.appendChild(
        this.makeCustomMenuItem('定位当前文件', MENU_EXTRA_ICONS.locate, () => {
          this.app.commands?.executeCommandById?.('file-explorer:reveal-active-file');
        })
      );
      extraGroup.appendChild(
        this.makeCustomMenuItem('全部折叠 / 展开文件夹', MENU_EXTRA_ICONS.collapseAll, () => {
          const leaf = this.app.workspace.getLeavesOfType('file-explorer')[0];
          const btn = leaf?.view?.containerEl?.querySelector(
            '.nav-action-button[aria-label*="折叠"], .nav-action-button[aria-label*="展开"], .nav-action-button[aria-label*="Collapse"], .nav-action-button[aria-label*="Expand"]'
          );
          if (btn) btn.click();
        })
      );
      extraGroup.appendChild(
        this.makeCustomMenuItem('打开知识库目录', MENU_EXTRA_ICONS.folderOpen, () => {
          this.app.showInFolder?.('');
        })
      );

      const sep = document.createElement('div');
      sep.className = 'menu-separator';
      scrollEl.prepend(sep);
      scrollEl.prepend(extraGroup);
    }

    // 4. Fold low-frequency third-party plugin items (and secondary pane-more items) into an expandable drawer
    const isPaneMoreMenu =
      menuEl.classList.contains('pc-pane-more-menu') ||
      (titlesSet.has('左右分屏') && titlesSet.has('上下分屏'));
    const allCandidateItems = Array.from(scrollEl.querySelectorAll('.menu-item:not(.is-label)'));
    const lowFreqItems = allCandidateItems.filter((el) => {
      if (el.classList.contains('pc-promoted-hidden')) return false;
      const title = el.querySelector('.menu-item-title')?.textContent?.trim() || '';
      if (MENU_LOW_FREQ_PLUGIN_RE.test(title)) return true;
      if (isPaneMoreMenu && (el.classList.contains('is-disabled') || MENU_PANE_LOW_FREQ_RE.test(title))) {
        return true;
      }
      return false;
    });

    if (lowFreqItems.length >= 2) {
      const sep = document.createElement('div');
      sep.className = 'menu-separator';

      const toggleLabel = isPaneMoreMenu ? '更多选项' : '更多插件操作';
      const toggleRow = document.createElement('div');
      toggleRow.className = 'pc-menu-more-toggle';
      toggleRow.innerHTML = `<span class="pc-menu-more-left">${MENU_EXTRA_ICONS.plugins}<span>${toggleLabel}</span><span class="pc-menu-more-badge">${lowFreqItems.length}</span></span><span class="pc-menu-more-chevron">${MENU_EXTRA_ICONS.chevron}</span>`;

      const moreBox = document.createElement('div');
      moreBox.className = 'pc-menu-more-box';
      for (const itemEl of lowFreqItems) {
        moreBox.appendChild(itemEl);
      }

      toggleRow.addEventListener('pointerdown', (e) => e.stopPropagation());
      toggleRow.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const expanded = toggleRow.classList.toggle('is-expanded');
        moreBox.classList.toggle('is-expanded', expanded);
        requestAnimationFrame(() => this.clampMenuToViewport(menuEl));
      });

      scrollEl.append(sep, toggleRow, moreBox);
    }

    this.cleanupOrphanSeparators(scrollEl);

    // 5. Sliding Magnetic Hover Highlight Pill
    const pill = document.createElement('div');
    pill.className = 'pc-menu-hover-pill';
    scrollEl.prepend(pill);
    menuEl.classList.add('has-pc-hover-pill');

    const movePillTo = (itemEl) => {
      if (
        !itemEl ||
        itemEl.classList.contains('is-disabled') ||
        itemEl.classList.contains('is-label') ||
        itemEl.classList.contains('pc-promoted-hidden')
      ) {
        pill.classList.remove('is-visible');
        return;
      }
      const sr = scrollEl.getBoundingClientRect();
      const ir = itemEl.getBoundingClientRect();
      if (ir.height <= 0) return;
      const top = ir.top - sr.top + scrollEl.scrollTop;
      pill.style.transform = `translate3d(0, ${top.toFixed(1)}px, 0)`;
      pill.style.height = `${ir.height.toFixed(1)}px`;
      pill.classList.toggle('is-warning', itemEl.classList.contains('is-warning'));
      pill.classList.add('is-visible');
    };

    scrollEl.addEventListener('pointermove', (e) => {
      const item = e.target instanceof Element ? e.target.closest('.menu-item') : null;
      if (item && scrollEl.contains(item)) {
        movePillTo(item);
      } else {
        pill.classList.remove('is-visible');
      }
    });

    scrollEl.addEventListener('pointerleave', () => {
      const sel = scrollEl.querySelector('.menu-item.selected:not(.pc-promoted-hidden)');
      if (sel) movePillTo(sel);
      else pill.classList.remove('is-visible');
    });

    requestAnimationFrame(() => this.clampMenuToViewport(menuEl));
  }

  clampMenuToViewport(menuEl) {
    if (!menuEl?.isConnected) return;
    const mr = menuEl.getBoundingClientRect();
    if (mr.bottom > window.innerHeight - 10) {
      const nextTop = Math.max(10, window.innerHeight - mr.height - 10);
      menuEl.style.top = `${Math.round(nextTop)}px`;
    }
  }

  cleanupOrphanSeparators(scrollEl) {
    // Hide any `.menu-group` whose items were all promoted to the top quick bar
    for (const grp of scrollEl.querySelectorAll(':scope > .menu-group')) {
      const visibleItems = grp.querySelectorAll('.menu-item:not(.pc-promoted-hidden)');
      if (!visibleItems.length) grp.style.display = 'none';
    }

    const kids = Array.from(scrollEl.children).filter(
      (el) =>
        !el.classList.contains('pc-menu-hover-pill') &&
        !el.classList.contains('pc-promoted-hidden') &&
        el.style.display !== 'none'
    );
    let prevWasSep = true;
    for (const el of kids) {
      const isSep = el.classList.contains('menu-separator');
      if (isSep && prevWasSep) {
        el.style.display = 'none';
      } else {
        prevWasSep = isSep;
      }
    }
    for (let i = kids.length - 1; i >= 0; i--) {
      const el = kids[i];
      if (el.style.display === 'none') continue;
      if (el.classList.contains('menu-separator')) el.style.display = 'none';
      else break;
    }
  }

  destroy() {
    this.observer?.disconnect();
  }
}

/* ==========================================================================
   Engine 5: FloatingSearchEnhancer
   Drives specular Liquid Glass cursor sheen, dynamic query width state,
   match-count pulse tick, and subtle no-match shake on `.document-search-container`.
   ========================================================================== */
class FloatingSearchEnhancer {
  constructor() {
    this.boundBoxes = new WeakSet();
    this.openedAt = new WeakMap();
    this.countObservers = new Set();
    this._downPos = null;

    this.onPointerMove = (e) => {
      const box = e.target?.closest?.('.mod-root .document-search-container');
      if (!box) return;
      const r = box.getBoundingClientRect();
      if (!r.width || !r.height) return;
      box.style.setProperty('--pc-mx', `${(e.clientX - r.left).toFixed(1)}px`);
      box.style.setProperty('--pc-my', `${(e.clientY - r.top).toFixed(1)}px`);
    };

    this.onPointerDown = (e) => {
      if (e.button !== 0) {
        this._downPos = null;
        return;
      }
      this._downPos = { x: e.clientX, y: e.clientY };
    };

    this.onDocClick = (e) => {
      if (e.button !== 0) return;
      const target = e.target;
      if (!target || target.nodeType !== 1) return;

      // Ignore clicks inside the search bar itself, menus, chrome toolbars, or annotator UI
      if (
        target.closest(
          '.document-search-container, .menu, .apple-top-tools, .apple-fluid-dock, .pc-annot-bar, .pc-annot-note-pop, .pc-annot-drawer'
        )
      ) {
        return;
      }

      // Only dismiss when clicking inside the main note area
      const leafContent = target.closest('.mod-root .workspace-leaf-content');
      if (!leafContent) return;

      // Ignore drag-selections
      if (this._downPos) {
        const dx = e.clientX - this._downPos.x;
        const dy = e.clientY - this._downPos.y;
        if (dx * dx + dy * dy > 36) return;
      }
      const sel = window.getSelection?.();
      if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) return;

      const openBoxes = leafContent.querySelectorAll('.document-search-container');
      for (const box of openBoxes) {
        if (box.classList.contains('is-closing')) continue;
        if (getComputedStyle(box).display === 'none') continue;
        const opened = this.openedAt.get(box) || 0;
        if (Date.now() - opened < 180) continue;
        this.dismissBox(box);
      }
    };

    this.onInput = (e) => {
      const box = e.target?.closest?.('.mod-root .document-search-container');
      if (!box) return;
      this.bindBox(box);
      this.syncState(box, false);
    };

    document.addEventListener('pointermove', this.onPointerMove, { passive: true });
    document.addEventListener('pointerdown', this.onPointerDown, true);
    document.addEventListener('click', this.onDocClick, true);
    document.addEventListener('input', this.onInput, true);

    this.rootObserver = new MutationObserver((mutations) => {
      for (const m of mutations) {
        for (const node of m.addedNodes) {
          if (node.nodeType !== 1) continue;
          if (node.classList?.contains('document-search-container')) {
            this.bindBox(node);
          } else if (node.querySelector) {
            const found = node.querySelector('.document-search-container');
            if (found) this.bindBox(found);
          }
        }
      }
    });
    this.rootObserver.observe(document.body, { childList: true, subtree: true });

    document.querySelectorAll('.mod-root .document-search-container').forEach((box) => {
      this.bindBox(box);
    });
  }

  dismissBox(box) {
    if (!box || box.classList.contains('is-closing')) return;
    const closeBtn = box.querySelector('.document-search-close-button');
    if (!closeBtn) return;
    box.classList.add('is-closing');
    setTimeout(() => {
      box.classList.remove('is-closing');
      if (box.isConnected && getComputedStyle(box).display !== 'none') {
        closeBtn.click();
      }
    }, 145);
  }

  bindBox(box) {
    if (!box) return;
    this.openedAt.set(box, Date.now());
    box.classList.remove('is-closing');
    if (this.boundBoxes.has(box)) return;
    this.boundBoxes.add(box);
    const countEl = box.querySelector('.document-search-count');
    if (countEl) {
      let lastText = countEl.textContent || '';
      const obs = new MutationObserver(() => {
        const nextText = countEl.textContent || '';
        const changed = nextText !== lastText;
        lastText = nextText;
        this.syncState(box, changed);
      });
      obs.observe(countEl, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['style'] });
      this.countObservers.add(obs);
    }
    this.syncState(box, false);
  }

  syncState(box, countChanged) {
    const input = box.querySelector('.document-search-input input');
    const countEl = box.querySelector('.document-search-count');
    const hasQuery = !!(input && input.value.trim().length > 0);
    box.classList.toggle('has-query', hasQuery);

    const countText = (countEl?.textContent || '').trim();
    const isCountVisible = countEl && countEl.style.display !== 'none';
    const isNoMatch = hasQuery && isCountVisible && /^0\s*\/\s*0$/.test(countText);
    const wasNoMatch = box.classList.contains('is-no-match');
    box.classList.toggle('is-no-match', isNoMatch);

    if (isNoMatch && !wasNoMatch) {
      box.classList.remove('is-shaking');
      void box.offsetWidth;
      box.classList.add('is-shaking');
      setTimeout(() => box.classList.remove('is-shaking'), 340);
    }

    if (countChanged && countEl && isCountVisible && !isNoMatch) {
      countEl.classList.remove('is-tick');
      void countEl.offsetWidth;
      countEl.classList.add('is-tick');
    }
  }

  destroy() {
    document.removeEventListener('pointermove', this.onPointerMove);
    document.removeEventListener('pointerdown', this.onPointerDown, true);
    document.removeEventListener('click', this.onDocClick, true);
    document.removeEventListener('input', this.onInput, true);
    this.rootObserver?.disconnect();
    for (const obs of this.countObservers) obs.disconnect();
    this.countObservers.clear();
  }
}

/* ==========================================================================
   Main Plugin — Lazy Card Hydration + O(1) Fast-Skip PostProcessor
   ========================================================================== */
module.exports = class AppleTreeRailPlugin extends Plugin {
  async onload() {
    this._unloaded = false;
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
    if (this._unloaded) return;

    this.controllers = new Map();
    this.questionSnippetsCache = new Map();
    this.foldedTurnsByFile = new Map();
    this.structureCache = new Map();
    this.chatFileFlagCache = new Map();
    this.shadowWrappers = new Set();
    this.observedPreviewNodes = new WeakSet();
    this.pendingReconcileViews = new Set();
    this._reconcileRaf = null;
    this.cardPayloadCache = new Map();
    this.cardHeights = Object.assign({}, this.settings.cardHeights || {});
    this._saveHeightsTimer = null;
    this.cardHydrateTasks = new WeakMap();
    this.hydrateQueue = [];
    this._hydrateRaf = null;
    this._frameSyncCount = 0;
    this._frameResetScheduled = false;
    this._externalizingPaths = new Set();
    this._extTimers = new Map();
    this._storeDirReady = false;
    this.outlineObserver = null;
    this._mutatingOutline = false;
    this._outlineWasDecorated = false;
    this.fluidDock = null;
    this.explorerCapsule = null;
    this.rightCapsule = null;
    this.outlineRail = null;
    this.centerTabBar = null;
    this.annotator = null;
    this.menuEnhancer = null;
    this.searchEnhancer = null;
    this.leftDrawerClosed = false;
    this.rightDrawerClosed = false;
    this._drawerWarmReady = false;
    this._warmingSplit = false;

    // Viewport lookahead observer (1200px) + time-sliced hydration queue for off-screen cards
    if (typeof IntersectionObserver !== 'undefined') {
      this.cardLazyObserver = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            const host = entry.target;
            this.cardLazyObserver.unobserve(host);
            const task = this.cardHydrateTasks.get(host);
            if (task) {
              this.cardHydrateTasks.delete(host);
              this.enqueueCardHydration(task);
            }
          }
        },
        { rootMargin: '1200px 0px' }
      );
    }

    // Shared ResizeObserver keeping Reading View virtual section heights & Ctrl+F highlight rects 100% synced
    if (typeof ResizeObserver !== 'undefined') {
      this.previewSizerObserver = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const target = entry.target;
          const viewContainer = target.closest?.('.workspace-leaf-content[data-type="markdown"]');
          if (!viewContainer) continue;
          const leaves = this.app.workspace.getLeavesOfType('markdown');
          for (const l of leaves) {
            if (l.view?.containerEl === viewContainer) {
              this.queuePreviewReconcile(l.view);
              break;
            }
          }
        }
      });
    }

    this.addSettingTab(new CompanionSettingTab(this.app, this));

    try {
      await this.ensureDilRuntimeLoaded();
    } catch (e) {
      console.error('[pure-capsule-companion] Failed to preload dil-render.js:', e);
    }

    this.registerMarkdownCodeBlockProcessor('chatgpt-card', (source, el, ctx) => {
      if (!this.settings.enableCardRenderer) {
        el.createEl('pre').createEl('code', { text: source });
        return;
      }
      this.scheduleCardMount(el, () => this.renderLightweightCard(source, el, ctx));
    });

    this.registerMarkdownCodeBlockProcessor('ui-card', (source, el, ctx) => {
      if (!this.settings.enableCardRenderer) {
        el.createEl('pre').createEl('code', { text: source });
        return;
      }
      this.scheduleCardMount(el, () => this.renderCustomUiCard(source, el, ctx));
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
        this.fluidDock?.drawHull(true);
        this.explorerCapsule?.drawHull(true);
        this.rightCapsule?.drawHull(true);
        this.centerTabBar?.measureAndSnap(false);
      })
    );

    this.registerMarkdownPostProcessor((el, ctx) => {
      this.processConversationBlock(el, ctx);
    });

    this.onDocClick = (e) => {
      const target = e.target;
      if (!(target instanceof HTMLImageElement)) return;
      const inExport = target.closest('.is-chatgpt-export-view .markdown-preview-sizer');
      if (!inExport) return;
      if (target.closest('.block-language-viz, .prism-container')) return;
      e.preventDefault();
      e.stopPropagation();
      this.openLightbox(target.src, target.alt || '');
    };
    document.addEventListener('click', this.onDocClick, true);

    this.onReadingContextMenu = (e) => {
      this.handleReadingContextMenu(e);
    };
    document.addEventListener('contextmenu', this.onReadingContextMenu, true);

    this.addCommand({
      id: 'toggle-annotations-panel',
      name: '打开或关闭本篇标注汇总面板',
      callback: () => {
        this.annotator?.toggleSummaryDrawer();
      }
    });

    this.app.workspace.onLayoutReady(() => {
      if (this._unloaded) return;
      this.syncFluidChrome();
      this.syncExplorers();
      this.syncConversationViews(false);
      this.observeOutlinePanel();
      this.syncAnnotator();
      if (!this.menuEnhancer) this.menuEnhancer = new FluidMenuEnhancer(this.app);
      if (!this.searchEnhancer) this.searchEnhancer = new FloatingSearchEnhancer();
      if (this.settings.autoExternalizeCards) {
        setTimeout(() => {
          if (!this._unloaded) this.externalizeBloatedVaultNotes();
        }, 500);
      }
    });

    this.registerEvent(
      this.app.vault.on('create', (file) => {
        this.scheduleAutoExternalize(file);
      })
    );

    this.registerEvent(
      this.app.vault.on('modify', (file) => {
        this.scheduleAutoExternalize(file);
        this.annotator?.scheduleSummaryBadgeUpdate();
      })
    );

    this.registerEvent(
      this.app.workspace.on('layout-change', () => {
        this.syncFluidChrome();
        this.fluidDock?.syncSidebarToggleState();
        this.centerTabBar?.scheduleSync(false);
        this.syncExplorers();
        this.scheduleConversationSync();
        this.observeOutlinePanel();
        this.annotator?.scheduleSummaryBadgeUpdate();
      })
    );

    this.registerEvent(
      this.app.workspace.on('active-leaf-change', () => {
        this.centerTabBar?.scheduleSync(false);
        this.outlineRail?.scheduleLayout();
        this.annotator?.scheduleSummaryBadgeUpdate();
        if (this.annotator?.summaryOpen) this.annotator.renderSummaryList();
      })
    );

    this.registerEvent(
      this.app.workspace.on('file-open', () => {
        // Apply `.is-chatgpt-export-view` synchronously on frame 0 so zero second-pass rerender is needed!
        for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
          const view = leaf.view;
          if (!(view instanceof MarkdownView)) continue;
          const f = view.file;
          const isExport = Boolean(
            this.settings.enableConversationView && f && this.isPathChatGptFast(f.path)
          );
          view.containerEl.classList.toggle('is-chatgpt-export-view', isExport);
        }
        for (const ctrl of this.controllers.values()) ctrl.scheduleRender();
        this.centerTabBar?.scheduleSync(false);
        this.scheduleConversationSync();
        this.outlineRail?.scheduleLayout();
        this.annotator?.scheduleSummaryBadgeUpdate();
        if (this.annotator?.summaryOpen) this.annotator.renderSummaryList();
      })
    );

    this.registerEvent(
      this.app.metadataCache.on('changed', (file) => {
        this.questionSnippetsCache.delete(file.path);
        this.structureCache.delete(file.path);
        this.chatFileFlagCache.delete(file.path);
        this.centerTabBar?.scheduleSync(false);
        this.scheduleConversationSync();
      })
    );
  }

  scheduleCardMount(_el, mountFn) {
    mountFn();
  }

  observeCardHostResize(hostEl) {
    if (this.previewSizerObserver && hostEl && !this.observedPreviewNodes.has(hostEl)) {
      this.observedPreviewNodes.add(hostEl);
      this.previewSizerObserver.observe(hostEl);
    }
  }

  enqueueCardHydration(taskFn) {
    this.hydrateQueue.push(taskFn);
    if (this._hydrateRaf !== null) return;
    const pump = () => {
      this._hydrateRaf = null;
      if (this._unloaded) {
        this.hydrateQueue.length = 0;
        return;
      }
      const start = performance.now();
      let count = 0;
      while (this.hydrateQueue.length > 0 && count < 2 && performance.now() - start < 6) {
        const fn = this.hydrateQueue.shift();
        try {
          fn();
        } catch (_) {}
        count++;
      }
      if (this.hydrateQueue.length > 0) {
        this._hydrateRaf = requestAnimationFrame(pump);
      }
    };
    this._hydrateRaf = requestAnimationFrame(pump);
  }

  recordCardHeight(key, h) {
    if (!key || !(h > 20)) return;
    const rounded = Math.round(h);
    if (this.cardHeights[key] === rounded) return;
    this.cardHeights[key] = rounded;
    this.settings.cardHeights = this.cardHeights;
    clearTimeout(this._saveHeightsTimer);
    this._saveHeightsTimer = setTimeout(() => {
      if (!this._unloaded) this.saveData(this.settings);
    }, 1500);
  }

  cacheCardPayload(refPath, payload) {
    if (this.cardPayloadCache.has(refPath)) {
      this.cardPayloadCache.delete(refPath);
    } else if (this.cardPayloadCache.size >= 80) {
      const oldest = this.cardPayloadCache.keys().next().value;
      this.cardPayloadCache.delete(oldest);
    }
    this.cardPayloadCache.set(refPath, payload);
  }

  async loadExternalCardPayload(refPath) {
    const mem = this.cardPayloadCache.get(refPath);
    if (mem) return mem;
    const raw = await this.app.vault.adapter.read(refPath);
    const parsed = JSON.parse(raw);
    this.cacheCardPayload(refPath, parsed);
    return parsed;
  }

  scheduleAutoExternalize(file) {
    if (!this.settings.autoExternalizeCards || !file || file.extension !== 'md') return;
    if ((file.stat?.size || 0) < 36 * 1024) return;
    if (this._externalizingPaths.has(file.path)) return;

    clearTimeout(this._extTimers.get(file.path));
    const timer = setTimeout(() => {
      this._extTimers.delete(file.path);
      if (!this._unloaded) this.externalizeBloatedCardsInFile(file);
    }, 1200);
    this._extTimers.set(file.path, timer);
  }

  async ensureCardStoreDir() {
    if (this._storeDirReady) return;
    const exists = await this.app.vault.adapter.exists(CARD_STORE_DIR);
    if (!exists) {
      await this.app.vault.adapter.mkdir(CARD_STORE_DIR);
    }
    this._storeDirReady = true;
  }

  async externalizeBloatedVaultNotes() {
    const mdFiles = this.app.vault.getMarkdownFiles();
    const candidates = mdFiles.filter((f) => (f.stat?.size || 0) >= 36 * 1024);
    for (const file of candidates) {
      if (this._unloaded) return;
      await this.externalizeBloatedCardsInFile(file);
    }
  }

  async externalizeBloatedCardsInFile(file) {
    if (!file || this._externalizingPaths.has(file.path)) return false;
    if ((file.stat?.size || 0) < 36 * 1024) return false;

    // Never touch a buffer while user is actively typing inside its editor!
    const activeEl = document.activeElement;
    if (activeEl && activeEl.closest?.('.cm-editor')) {
      const activeView = this.app.workspace.getActiveViewOfType(MarkdownView);
      if (activeView?.file?.path === file.path) return false;
    }

    this._externalizingPaths.add(file.path);
    try {
      const raw = await this.app.vault.cachedRead(file);
      if (!raw.includes('```chatgpt-card')) return false;

      const blockRe = /```chatgpt-card[ \t]*\r?\n([\s\S]*?)\r?\n```/g;
      const replacements = new Map();
      let match;

      while ((match = blockRe.exec(raw)) !== null) {
        const body = match[1].trim();
        if (body.length < INLINE_EXTERNALIZE_THRESHOLD) continue;
        if (body.includes('"$ref"')) continue;

        let parsed;
        try {
          parsed = JSON.parse(body);
        } catch (_) {
          continue;
        }
        if (!parsed || typeof parsed !== 'object' || !parsed.dil) continue;

        const hash = computeCardHash(body);
        const refPath = `${CARD_STORE_DIR}/${hash}.json`;
        await this.ensureCardStoreDir();
        if (!(await this.app.vault.adapter.exists(refPath))) {
          await this.app.vault.adapter.write(refPath, body);
        }
        this.cacheCardPayload(refPath, parsed);

        const estH = this.cardHeights[refPath] || estimateCardHeight(parsed);
        const slimObj = {
          $ref: refPath,
          v: parsed.v || 1,
          card: Number(parsed.card) || 0,
          title: parsed.title || '交互卡片',
          estH
        };
        replacements.set(body, JSON.stringify(slimObj));
      }

      if (replacements.size === 0) return false;

      await this.app.vault.process(file, (cur) =>
        cur.replace(/```chatgpt-card([ \t]*\r?\n)([\s\S]*?)(\r?\n```)/g, (full, pre, inner, post) => {
          const slim = replacements.get(inner.trim());
          return slim ? `\`\`\`chatgpt-card${pre}${slim}${post}` : full;
        })
      );
      return true;
    } catch (err) {
      console.warn('[pure-capsule-companion] Externalize skipped for', file.path, err);
      return false;
    } finally {
      setTimeout(() => this._externalizingPaths.delete(file.path), 800);
    }
  }

  ensurePreviewObserver(view) {
    if (!view?.previewMode?.containerEl) return;
    const sizer = view.previewMode.containerEl.querySelector('.markdown-preview-sizer');
    if (sizer && !this.observedPreviewNodes.has(sizer)) {
      this.observedPreviewNodes.add(sizer);
      this.previewSizerObserver?.observe(sizer);
    }
  }

  queuePreviewReconcile(view) {
    if (!view || this._unloaded) return;
    this.pendingReconcileViews.add(view);
    if (this._reconcileRaf !== null) return;
    this._reconcileRaf = requestAnimationFrame(() => {
      this._reconcileRaf = null;
      if (this._unloaded) return;
      const batch = [...this.pendingReconcileViews];
      this.pendingReconcileViews.clear();
      for (const v of batch) {
        this.reconcilePreviewRenderer(v);
      }
    });
  }

  reconcilePreviewRenderer(view) {
    if (this._reconcilingRenderer) return;
    const renderer = view?.previewMode?.renderer;
    if (!renderer || !Array.isArray(renderer.sections)) return;

    this._reconcilingRenderer = true;
    try {
      let heightChanged = false;
      let hasActiveHighlights = false;

      for (const sec of renderer.sections) {
        // Purge any corrupted negative or runaway cached heights
        if (typeof sec.height === 'number' && (sec.height < 0 || sec.height > 15000)) {
          if (typeof sec.resetCompute === 'function') sec.resetCompute();
          else {
            sec.computed = false;
            sec.height = 0;
          }
          heightChanged = true;
        }

        if (sec.rendered && sec.el?.isConnected && typeof renderer.measureSection === 'function') {
          const prevH = sec.height || 0;
          renderer.measureSection(sec);
          if (Math.abs((sec.height || 0) - prevH) > 0.5) {
            heightChanged = true;
          }
        }

        if (sec.rendered && sec.highlightRanges?.length) {
          hasActiveHighlights = true;
        }
      }

      if (heightChanged || hasActiveHighlights) {
        for (const sec of renderer.sections) {
          if (sec.rendered && sec.highlightRanges?.length) {
            for (const hr of sec.highlightRanges) {
              hr.rects = null;
            }
          }
        }
        renderer.updateVirtualDisplay?.();
      }
    } finally {
      this._reconcilingRenderer = false;
    }
  }

  scheduleConversationSync() {
    if (this._convSyncQueued) return;
    this._convSyncQueued = true;
    requestAnimationFrame(() => {
      this._convSyncQueued = false;
      if (!this._unloaded) this.syncConversationViews(false);
    });
  }

  toggleLeftDrawer() {
    this.setLeftDrawerClosed(!this.leftDrawerClosed);
  }

  setLeftDrawerClosed(closed) {
    this.leftDrawerClosed = Boolean(closed);
    this.settings.leftDrawerClosed = this.leftDrawerClosed;
    document.body.classList.toggle('is-apple-left-drawer-closed', this.leftDrawerClosed);
    this.fluidDock?.syncSidebarToggleState();
    this.saveData(this.settings);
  }

  toggleRightDrawer() {
    this.setRightDrawerClosed(!this.rightDrawerClosed);
  }

  setRightDrawerClosed(closed) {
    this.rightDrawerClosed = Boolean(closed);
    this.settings.rightDrawerClosed = this.rightDrawerClosed;
    document.body.classList.toggle('is-apple-right-drawer-closed', this.rightDrawerClosed);
    this.centerTabBar?.rightToggleBtn?.classList.toggle('is-toggled-on', !this.rightDrawerClosed);
    this.saveData(this.settings);
  }

  syncFluidChrome() {
    // Reset any stray programmatic `scrollIntoView` scroll offset on outer shell containers!
    for (const sel of ['.workspace', '.horizontal-main-container', '.app-container']) {
      const shell = document.querySelector(sel);
      if (shell && (shell.scrollTop !== 0 || shell.scrollLeft !== 0)) {
        shell.scrollTop = 0;
        shell.scrollLeft = 0;
      }
    }

    if (this.settings.enableFluidChrome) {
      const wsEl = this.app.workspace.containerEl;
      if (wsEl && !this._wsScrollGuardBound) {
        this._wsScrollGuardBound = true;
        this.registerDomEvent(wsEl, 'scroll', () => {
          if (wsEl.scrollTop !== 0) wsEl.scrollTop = 0;
          if (wsEl.scrollLeft !== 0) wsEl.scrollLeft = 0;
        });
      }
      if (!this._drawerWarmReady) {
        this.leftDrawerClosed =
          typeof this.settings.leftDrawerClosed === 'boolean'
            ? this.settings.leftDrawerClosed
            : Boolean(this.app.workspace.leftSplit?.collapsed);
        this.rightDrawerClosed =
          typeof this.settings.rightDrawerClosed === 'boolean'
            ? this.settings.rightDrawerClosed
            : Boolean(this.app.workspace.rightSplit?.collapsed);

        document.body.classList.toggle('is-apple-left-drawer-closed', this.leftDrawerClosed);
        document.body.classList.toggle('is-apple-right-drawer-closed', this.rightDrawerClosed);

        // Warm-mount native splits once so GPU drawer toggles never trigger layout reflows
        this._warmingSplit = true;
        if (this.app.workspace.leftSplit?.collapsed) this.app.workspace.leftSplit.expand();
        if (this.app.workspace.rightSplit?.collapsed) this.app.workspace.rightSplit.expand();
        this._warmingSplit = false;
        this._drawerWarmReady = true;
      } else if (!this._warmingSplit) {
        if (this.app.workspace.leftSplit?.collapsed) {
          this._warmingSplit = true;
          this.app.workspace.leftSplit.expand();
          this._warmingSplit = false;
          this.setLeftDrawerClosed(true);
        }
        if (this.app.workspace.rightSplit?.collapsed) {
          this._warmingSplit = true;
          this.app.workspace.rightSplit.expand();
          this._warmingSplit = false;
          this.setRightDrawerClosed(true);
        }
      }

      if (!this.fluidDock) this.fluidDock = new MagneticLiquidDock(this.app, this);
      if (!this.explorerCapsule || !this.explorerCapsule.hostSplit?.isConnected) {
        this.explorerCapsule?.destroy();
        if (document.querySelector('.workspace-split.mod-left-split')) {
          this.explorerCapsule = new SidebarCapsuleBar(
            this.app,
            this,
            '.workspace-split.mod-left-split',
            'has-apple-exp-capsule',
            '文件栏工具胶囊'
          );
        }
      } else {
        this.explorerCapsule.scheduleSync();
      }
      if (!this.rightCapsule || !this.rightCapsule.hostSplit?.isConnected) {
        this.rightCapsule?.destroy();
        if (document.querySelector('.workspace-split.mod-right-split')) {
          this.rightCapsule = new SidebarCapsuleBar(
            this.app,
            this,
            '.workspace-split.mod-right-split',
            'has-apple-right-capsule',
            '目录栏工具胶囊'
          );
        }
      } else {
        this.rightCapsule.scheduleSync();
      }
      if (!this.centerTabBar) this.centerTabBar = new CenteredClipTabBar(this.app, this);
      this.ensureRightWakePill();
    } else {
      document.body.classList.remove('is-apple-left-drawer-closed', 'is-apple-right-drawer-closed');
      this._drawerWarmReady = false;
      if (this.leftDrawerClosed) this.app.workspace.leftSplit?.collapse();
      if (this.rightDrawerClosed) this.app.workspace.rightSplit?.collapse();
      this.fluidDock?.destroy();
      this.fluidDock = null;
      this.explorerCapsule?.destroy();
      this.explorerCapsule = null;
      this.rightCapsule?.destroy();
      this.rightCapsule = null;
      this.centerTabBar?.destroy();
      this.centerTabBar = null;
      this.rightWakePill?.remove();
      this.rightWakePill = null;
    }
  }

  ensureRightWakePill() {
    const wsEl = this.app.workspace.containerEl;
    if (!wsEl) return;
    if (this.rightWakePill?.isConnected) return;
    wsEl.querySelectorAll('.apple-right-wake-pill').forEach((n) => n.remove());

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'apple-right-wake-pill';
    btn.title = '展开右侧目录栏';
    btn.setAttribute('aria-label', '展开右侧目录栏');
    btn.innerHTML = RIGHT_WAKE_CHEVRON_SVG;
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.setRightDrawerClosed(false);
    });
    wsEl.appendChild(btn);
    this.rightWakePill = btn;
  }

  async ensureDilRuntimeLoaded() {
    if (sharedDilRuntime) return sharedDilRuntime;
    try {
      return loadDilRuntime(this);
    } catch (_) {
      const pluginDir = this.manifest?.dir || '.obsidian/plugins/pure-capsule-companion';
      const src = await this.app.vault.adapter.read(`${pluginDir}/dil-render.js`);
      const scope = {};
      new Function('globalThis', src)(scope);
      sharedDilRuntime = scope.ChatExportDilRender;
      return sharedDilRuntime;
    }
  }

  pruneDetachedWrappers() {
    if (this.shadowWrappers.size < 40) return;
    for (const w of [...this.shadowWrappers]) {
      if (!w.isConnected) this.shadowWrappers.delete(w);
    }
  }

  renderLightweightCard(source, el, ctx) {
    let meta;
    try {
      meta = JSON.parse(source.trim());
    } catch (err) {
      el.createDiv({
        cls: 'gpt-dil-card-fallback',
        text: `卡片数据解析失败: ${err?.message || err}`
      });
      return;
    }

    const hostEl = el.createDiv({ cls: 'gpt-dil-card-host' });
    this.observeCardHostResize(hostEl);

    if (!this._frameResetScheduled) {
      this._frameResetScheduled = true;
      requestAnimationFrame(() => {
        this._frameSyncCount = 0;
        this._frameResetScheduled = false;
      });
    }

    // Externalized `$ref` card: 0ms intrinsic height placeholder + viewport-prioritized hydration!
    if (typeof meta.$ref === 'string' && meta.$ref) {
      const refPath = meta.$ref;
      const cachedPayload = this.cardPayloadCache.get(refPath);

      if (cachedPayload && this._frameSyncCount < 2) {
        this._frameSyncCount++;
        this.mountCardPayloadIntoHost(hostEl, cachedPayload, ctx, refPath);
        return;
      }

      const placeholderH = this.cardHeights[refPath] || meta.estH || 240;
      hostEl.style.minHeight = `${placeholderH}px`;
      hostEl.classList.add('is-deferred-card');

      const hydrateNow = async () => {
        if (this._unloaded || hostEl.dataset.gptMounted) return;
        hostEl.dataset.gptMounted = '1';
        try {
          const fullPayload = await this.loadExternalCardPayload(refPath);
          if (this._unloaded) return;
          this.mountCardPayloadIntoHost(hostEl, fullPayload, ctx, refPath);
        } catch (err) {
          hostEl.classList.remove('is-deferred-card');
          hostEl.style.minHeight = '';
          hostEl.createDiv({
            cls: 'gpt-dil-card-fallback',
            text: `卡片读取异常 (${refPath}): ${err?.message || err}`
          });
        }
      };

      if (this.cardLazyObserver) {
        this.cardHydrateTasks.set(hostEl, hydrateNow);
        this.cardLazyObserver.observe(hostEl);
      } else {
        this.enqueueCardHydration(hydrateNow);
      }
      return;
    }

    // Inline card payload: mount first 2 cards on frame 0, time-slice remaining off-screen cards!
    const inlineKey = `${ctx.sourcePath}#card-${meta.card ?? 0}`;
    if (this._frameSyncCount < 2 || !this.cardLazyObserver) {
      this._frameSyncCount++;
      this.mountCardPayloadIntoHost(hostEl, meta, ctx, inlineKey);
    } else {
      const placeholderH = this.cardHeights[inlineKey] || estimateCardHeight(meta);
      hostEl.style.minHeight = `${placeholderH}px`;
      hostEl.classList.add('is-deferred-card');
      const hydrateInline = () => {
        if (this._unloaded || hostEl.dataset.gptMounted) return;
        hostEl.dataset.gptMounted = '1';
        this.mountCardPayloadIntoHost(hostEl, meta, ctx, inlineKey);
      };
      this.cardHydrateTasks.set(hostEl, hydrateInline);
      this.cardLazyObserver.observe(hostEl);
    }

    // Trigger background externalization if this file still holds bloated inline cards
    if (source.length >= INLINE_EXTERNALIZE_THRESHOLD && ctx.sourcePath) {
      const f = this.app.vault.getAbstractFileByPath(ctx.sourcePath);
      if (f) this.scheduleAutoExternalize(f);
    }
  }

  mountCardPayloadIntoHost(hostEl, payload, ctx, heightKey) {
    hostEl.dataset.gptMounted = '1';
    try {
      const runtime = loadDilRuntime(this);
      const shadow = hostEl.shadowRoot || hostEl.attachShadow({ mode: 'open' });
      shadow.replaceChildren();

      const wrapperEl = document.createElement('div');
      wrapperEl.className = 'dil-shadow-body';
      if (document.body.classList.contains('theme-dark')) {
        wrapperEl.classList.add('is-dark');
      }

      const rootEl = document.createElement('div');
      rootEl.id = 'root';
      wrapperEl.appendChild(rootEl);
      shadow.appendChild(wrapperEl);
      this.pruneDetachedWrappers();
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

      // Zero-copy shared Constructable Stylesheet when supported
      const patchSheet = getSharedPatchSheet();
      if (patchSheet && Array.isArray(shadow.adoptedStyleSheets)) {
        shadow.adoptedStyleSheets = [...shadow.adoptedStyleSheets, patchSheet];
      } else {
        const patchStyle = document.createElement('style');
        patchStyle.textContent = SHADOW_PATCH_CSS;
        shadow.appendChild(patchStyle);
      }

      hostEl.classList.remove('is-deferred-card');
      hostEl.style.minHeight = '';

      requestAnimationFrame(() => {
        if (hostEl.isConnected && heightKey) {
          const h = hostEl.offsetHeight;
          if (h > 20) this.recordCardHeight(heightKey, h);
        }
        this.annotator?.scheduleCardQaDecorate?.();
      });
    } catch (err) {
      hostEl.classList.remove('is-deferred-card');
      hostEl.style.minHeight = '';
      const fb = payload?.dil?.fallbackMarkdown;
      if (fb) {
        const box = hostEl.createDiv({ cls: 'gpt-dil-card-fallback' });
        MarkdownRenderer.render(this.app, fb, box, ctx.sourcePath, this);
      } else {
        hostEl.createDiv({
          cls: 'gpt-dil-card-fallback',
          text: `卡片渲染异常: ${err?.message || err}`
        });
      }
    }
  }

  renderCustomUiCard(source, el, _ctx) {
    try {
      const runtime = loadDilRuntime(this);
      const hostEl = el.createDiv({ cls: 'gpt-dil-card-host' });
      const shadow = hostEl.attachShadow({ mode: 'open' });

      const fullSheet = getSharedFullUiSheet(runtime);
      if (fullSheet && Array.isArray(shadow.adoptedStyleSheets)) {
        shadow.adoptedStyleSheets = [fullSheet];
      } else {
        const baseStyle = document.createElement('style');
        baseStyle.textContent = `${runtime.CARD_CSS}\n${runtime.LIVE_CSS}\n${SHADOW_PATCH_CSS}`;
        shadow.appendChild(baseStyle);
      }

      const wrapperEl = document.createElement('div');
      wrapperEl.className = 'dil-shadow-body';
      if (document.body.classList.contains('theme-dark')) {
        wrapperEl.classList.add('is-dark');
      }

      const rootEl = document.createElement('div');
      rootEl.className = 'dil-root live';
      wrapperEl.appendChild(rootEl);
      shadow.appendChild(wrapperEl);
      this.pruneDetachedWrappers();
      this.shadowWrappers.add(wrapperEl);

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
    this.syncFluidChrome();
    this.syncExplorers();
    this.syncAnnotator();
    await this.syncConversationViews(true);
  }

  async syncAnnotator() {
    if (!this.settings.enableReadingAnnotator) {
      this.annotator?.destroy();
      this.annotator = null;
      return;
    }
    if (this.annotator) {
      this.annotator.scheduleSummaryBadgeUpdate();
      return;
    }
    try {
      let mod = null;
      const pluginDir = this.manifest?.dir;
      if (pluginDir && this.app?.vault?.adapter?.read) {
        const code = await this.app.vault.adapter.read(`${pluginDir}/annotator.js`);
        const fakeMod = { exports: {} };
        new Function('module', 'exports', code)(fakeMod, fakeMod.exports);
        mod = fakeMod.exports;
      }
      if (!this._unloaded && mod?.ReadingAnnotatorController) {
        this.annotator = new mod.ReadingAnnotatorController(this.app, this, {
          renderMath,
          finishRenderMath,
          loadMathJax,
          MarkdownRenderer
        });
      }
    } catch (err) {
      console.error('[pure-capsule-companion] Failed to load annotator.js:', err);
    }
  }

  isPathChatGptFast(sourcePath) {
    if (!sourcePath) return false;
    if (sourcePath.startsWith('ChatGPT-Raw/')) return true;
    const cached = this.chatFileFlagCache.get(sourcePath);
    if (cached !== undefined) return cached;
    const file = this.app.vault.getAbstractFileByPath(sourcePath);
    const flag = Boolean(file && isChatGptFile(this.app, file));
    this.chatFileFlagCache.set(sourcePath, flag);
    return flag;
  }

  async syncConversationViews(forceRerender) {
    const leaves = this.app.workspace.getLeavesOfType('markdown');
    for (const leaf of leaves) {
      const view = leaf.view;
      if (!(view instanceof MarkdownView)) continue;
      const file = view.file;
      const isExport = Boolean(
        this.settings.enableConversationView && file && this.isPathChatGptFast(file.path)
      );
      const wasExport = view.containerEl.classList.contains('is-chatgpt-export-view');

      if (isExport !== wasExport) {
        view.containerEl.classList.toggle('is-chatgpt-export-view', isExport);
      }

      this.ensurePreviewObserver(view);

      if (isExport && file) {
        await this.ensureQuestionSnippets(file);
        const searchOpen = Boolean(view.containerEl.querySelector('.document-search-container'));
        if (forceRerender && !searchOpen) {
          view.previewMode?.rerender(true);
        }
      }

      this.queuePreviewReconcile(view);
    }
    this.scheduleOutlineDecorate();
  }

  async ensureQuestionSnippets(file) {
    if (this.questionSnippetsCache.has(file.path)) {
      return this.questionSnippetsCache.get(file.path);
    }
    try {
      const { userTurns } = this.getCachedStructure(file);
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

  processConversationBlock(el, ctx) {
    if (!this.settings.enableConversationView) return;
    // O(1) instant exit for all regular non-ChatGPT notes!
    if (!this.isPathChatGptFast(ctx.sourcePath)) return;

    const firstChild = el.firstElementChild;
    if (!firstChild) return;
    const tag = firstChild.tagName;
    if (tag !== 'H1' && tag !== 'H2' && tag !== 'HR' && tag !== 'P') {
      return;
    }

    const file = this.app.vault.getAbstractFileByPath(ctx.sourcePath);
    if (!file) return;

    const info = ctx.getSectionInfo(el);
    if (!info) return;

    const { fm, firstH1Line, userTurns, assistantHeadings } = this.getCachedStructure(file);
    const lineStart = info.lineStart;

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

    if (assistantHeadings.has(lineStart)) {
      el.classList.add('gpt-turn-assistant-h2');
      return;
    }

    const matchedTurn = findUserTurnAtLine(userTurns, lineStart);

    if (tag === 'HR') {
      const nextIsTurn =
        matchedTurn ||
        assistantHeadings.has(lineStart + 1) ||
        assistantHeadings.has(lineStart + 2) ||
        findUserTurnAtLine(userTurns, lineStart + 1) ||
        findUserTurnAtLine(userTurns, lineStart + 2);
      if (nextIsTurn) {
        el.classList.add('gpt-turn-hr');
        return;
      }
    }

    if (!matchedTurn) {
      if (tag === 'P' && !firstChild.dataset.gptSandboxChecked) {
        firstChild.dataset.gptSandboxChecked = '1';
        const sandboxEmbeds = firstChild.querySelectorAll(
          ':scope > .internal-embed[alt="代码运行图表"], :scope > img[alt="代码运行图表"]'
        );
        if (sandboxEmbeds.length > 0) {
          const hasOtherText = [...firstChild.childNodes].some(
            (n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim().length > 0
          );
          if (!hasOtherText) {
            const saved = [...sandboxEmbeds];
            firstChild.replaceChildren();
            for (const emb of saved) {
              const pill = document.createElement('span');
              pill.className = 'gpt-sandbox-img-pill';
              pill.textContent = '🖼 查看模型读图预览';
              pill.appendChild(emb);
              pill.addEventListener('click', (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                const innerImg = emb.tagName === 'IMG' ? emb : emb.querySelector('img');
                if (innerImg?.src) this.openLightbox(innerImg.src, '模型读图预览');
              });
              firstChild.appendChild(pill);
            }
          }
        }
      }
      return;
    }

    if (lineStart === matchedTurn.headingLine && tag === 'H2') {
      el.classList.add('gpt-turn-user-h2');
      if (matchedTurn.turnIndex === 1) el.classList.add('is-first-turn');
      return;
    }

    el.classList.add('gpt-user-turn-block');
    if (matchedTurn.turnIndex === 1 && lineStart <= matchedTurn.headingLine + 3) {
      el.classList.add('is-first-user-block');
    }

    if (tag === 'P' && !firstChild.dataset.gptBubbleProcessed) {
      firstChild.dataset.gptBubbleProcessed = '1';

      const embeds = [];
      const otherNodes = [];
      for (const node of [...firstChild.childNodes]) {
        if (
          node instanceof HTMLElement &&
          (node.classList.contains('internal-embed') || node.tagName === 'IMG')
        ) {
          embeds.push(node);
        } else {
          otherNodes.push(node);
        }
      }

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

      firstChild.replaceChildren();

      if (embeds.length) {
        const gallery = document.createElement('span');
        gallery.className = 'gpt-user-attachments';
        for (const emb of embeds) gallery.appendChild(emb);
        firstChild.appendChild(gallery);
      }

      if (otherNodes.length) {
        const bubble = document.createElement('span');
        bubble.className = 'gpt-user-bubble';
        for (const n of otherNodes) bubble.appendChild(n);
        firstChild.appendChild(bubble);
      }
    } else if (tag !== 'P' && !el.classList.contains('gpt-user-bubble')) {
      if (!firstChild.classList.contains('gpt-user-bubble')) {
        firstChild.classList.add('gpt-user-bubble');
      }
    }
  }

  observeOutlinePanel() {
    const outlineLeaf = this.app.workspace.getLeavesOfType('outline')[0];
    const container = outlineLeaf?.view?.containerEl?.querySelector('.view-content');
    if (!container) {
      this.outlineRail?.destroy();
      this.outlineRail = null;
      return;
    }

    if (this.settings.enableTreeRail) {
      if (!this.outlineRail || this.outlineRail.container !== container || !container.isConnected) {
        this.outlineRail?.destroy();
        this.outlineRail = new OutlineRailController(this.app, container, this);
      } else {
        this.outlineRail.plugin = this;
      }
    } else if (this.outlineRail) {
      this.outlineRail.destroy();
      this.outlineRail = null;
    }

    if (this.observedOutlineEl === container) return;

    this.outlineObserver?.disconnect();
    this.observedOutlineEl = container;
    this.outlineObserver = new MutationObserver((mutations) => {
      if (this._mutatingOutline) return;
      for (const m of mutations) {
        if (
          this.outlineRail &&
          (m.target === this.outlineRail.svg ||
            this.outlineRail.svg?.contains(m.target) ||
            m.target === this.outlineRail.hitStrip)
        ) {
          continue;
        }
        if (
          m.type === 'attributes' &&
          m.attributeName === 'class' &&
          m.target instanceof HTMLElement &&
          m.target.classList.contains('tree-item-self')
        ) {
          continue;
        }
        this.scheduleOutlineDecorate();
        break;
      }
    });
    this.outlineObserver.observe(container, { childList: true, subtree: true });
    this.scheduleOutlineDecorate();
  }

  scheduleOutlineDecorate() {
    if (this._outlineQueued) return;
    this._outlineQueued = true;
    requestAnimationFrame(() => {
      this._outlineQueued = false;
      if (!this._unloaded) {
        this.decorateOutlineItems();
        this.outlineRail?.scheduleLayout();
      }
    });
  }

  getFoldedTurnSet(filePath) {
    if (!filePath) return null;
    let set = this.foldedTurnsByFile.get(filePath);
    if (!set) {
      set = new Set();
      this.foldedTurnsByFile.set(filePath, set);
    }
    return set;
  }

  buildOutlineGlobalIndex(outlineLeaf, targetFile, isExport) {
    const cachedList = outlineLeaf?.view?.cachedHeadingDom;
    if (!Array.isArray(cachedList) || !cachedList.length) return null;

    const h1Heading =
      isExport && targetFile
        ? this.app.metadataCache.getFileCache(targetFile)?.headings?.find((h) => h.level === 1)?.heading?.trim()
        : null;

    const selfMetaMap = new Map();
    const hDomMetaMap = new Map();
    const turnHasHeadings = new Map();
    let globalUserCount = 0;
    let currentTurnNo = 0;

    const metas = new Array(cachedList.length);
    for (let i = 0; i < cachedList.length; i++) {
      const hDom = cachedList[i];
      const hText = String(hDom?.heading?.heading ?? '').trim();
      const level = hDom?.heading?.level ?? 2;
      const startLine = hDom?.heading?.position?.start?.line ?? -1;
      const isRootH1 = Boolean(isExport && i === 0 && level === 1 && h1Heading && hText === h1Heading);
      const isUser = Boolean(isExport && !isRootH1 && (hText === '我' || hText === 'You' || hText === 'User'));
      const isAssistant = Boolean(
        isExport && !isRootH1 && (hText === 'ChatGPT' || hText === 'Assistant')
      );

      let turnNo = currentTurnNo;
      if (isUser) {
        globalUserCount++;
        currentTurnNo = globalUserCount;
        turnNo = currentTurnNo;
        turnHasHeadings.set(turnNo, false);
      } else if (isExport && !isRootH1 && !isAssistant && currentTurnNo > 0) {
        turnHasHeadings.set(currentTurnNo, true);
      }

      const meta = {
        index: i,
        hDom,
        hText,
        level,
        startLine,
        isRootH1,
        isUser,
        isAssistant,
        turnNo,
        wrapsLaterQuestion: false
      };
      metas[i] = meta;
      if (hDom) hDomMetaMap.set(hDom, meta);
      if (hDom?.selfEl) selfMetaMap.set(hDom.selfEl, meta);
    }

    if (isExport && globalUserCount > 0) {
      for (let i = 0; i < metas.length; i++) {
        const m = metas[i];
        if (m.isUser || m.isRootH1) continue;
        for (let j = i + 1; j < metas.length; j++) {
          if (metas[j].level <= m.level) break;
          if (metas[j].isUser) {
            m.wrapsLaterQuestion = true;
            break;
          }
        }
      }
    }

    return { cachedList, metas, selfMetaMap, hDomMetaMap, turnHasHeadings, h1Heading };
  }

  renderOutlineMathInto(inner, rawHeading) {
    if (!inner || !rawHeading || !rawHeading.includes('$')) {
      if (inner?.dataset?.gptRenderedMath) delete inner.dataset.gptRenderedMath;
      return false;
    }
    if (inner.dataset.gptRenderedMath === rawHeading && inner.querySelector('.apple-outline-math')) {
      return false;
    }
    if (typeof renderMath !== 'function') return false;
    if (typeof window === 'undefined' || !window.MathJax) {
      if (!this._mathJaxLoading && typeof loadMathJax === 'function') {
        this._mathJaxLoading = true;
        loadMathJax()
          .then(() => {
            this._mathJaxLoading = false;
            if (!this._unloaded) this.scheduleOutlineDecorate();
          })
          .catch(() => {
            this._mathJaxLoading = false;
          });
      }
      return false;
    }

    OUTLINE_MATH_RE.lastIndex = 0;
    const frag = document.createDocumentFragment();
    let lastIdx = 0;
    let matchedAny = false;
    let m;

    while ((m = OUTLINE_MATH_RE.exec(rawHeading)) !== null) {
      if (m.index > lastIdx) {
        const plain = rawHeading
          .slice(lastIdx, m.index)
          .replace(/\\\$/g, '$')
          .replace(/[*_`~]/g, '');
        if (plain) frag.appendChild(document.createTextNode(plain));
      }
      const tex = (m[1] ?? m[2] ?? '').trim();
      if (tex) {
        try {
          const mathEl = renderMath(tex, false);
          mathEl.classList.add('apple-outline-math');
          frag.appendChild(mathEl);
          matchedAny = true;
        } catch (_) {
          frag.appendChild(document.createTextNode(tex));
        }
      }
      lastIdx = OUTLINE_MATH_RE.lastIndex;
    }

    if (!matchedAny) return false;

    if (lastIdx < rawHeading.length) {
      const tail = rawHeading
        .slice(lastIdx)
        .replace(/\\\$/g, '$')
        .replace(/[*_`~]/g, '');
      if (tail) frag.appendChild(document.createTextNode(tail));
    }

    inner.replaceChildren(frag);
    inner.dataset.gptRenderedMath = rawHeading;
    return true;
  }

  decorateOutlineItems() {
    const outlineLeaf = this.app.workspace.getLeavesOfType('outline')[0];
    const container = outlineLeaf?.view?.containerEl?.querySelector('.view-content');
    if (!container) return;

    const targetFile =
      outlineLeaf?.view?.file ||
      this.centerTabBar?.currentMainLeaf?.view?.file ||
      this.app.workspace.getActiveFile();
    const isExport = Boolean(
      this.settings.enableConversationView && targetFile && this.isPathChatGptFast(targetFile.path)
    );
    const hasSearchQuery = Boolean(outlineLeaf?.view?.searchQuery);

    this._mutatingOutline = true;
    let anyMathRendered = false;
    try {
      const snippets = targetFile ? this.questionSnippetsCache.get(targetFile.path) || [] : [];
      const globalIdx = this.buildOutlineGlobalIndex(outlineLeaf, targetFile, isExport);
      const foldedSet = isExport && targetFile ? this.getFoldedTurnSet(targetFile.path) : null;
      const h1Heading =
        globalIdx?.h1Heading ??
        (isExport && targetFile
          ? this.app.metadataCache.getFileCache(targetFile)?.headings?.find((h) => h.level === 1)?.heading?.trim()
          : null);

      let fallbackUserIdx = 0;
      let checkedFirst = false;
      const items = container.querySelectorAll('.tree-item-self');

      for (const item of items) {
        const inner = item.querySelector('.tree-item-inner');
        if (!inner) continue;
        const treeEl = item.closest('.tree-item');
        const meta = globalIdx?.selfMetaMap.get(item) || null;

        if (!isExport) {
          if (this._outlineWasDecorated) {
            item.querySelector('.gpt-turn-collapse-btn')?.remove();
            treeEl?.classList.remove(
              'is-gpt-turn-folded',
              'is-hidden-by-turn-fold',
              'is-flattened-by-turn-fold'
            );
            item.classList.remove(
              'is-hidden-by-turn-fold',
              'gpt-outline-user-item',
              'gpt-outline-assistant-item',
              'gpt-outline-root-h1'
            );
            if (item.dataset.gptOrigLabel) {
              inner.textContent = item.dataset.gptOrigLabel;
              delete item.dataset.gptOrigLabel;
              delete inner.dataset.gptRenderedQ;
              delete item.dataset.gptTurnNo;
            }
          }
          const rawHeading = meta?.hText || '';
          if (hasSearchQuery) {
            delete inner.dataset.gptRenderedMath;
          } else if (rawHeading && this.renderOutlineMathInto(inner, rawHeading)) {
            anyMathRendered = true;
          }
          const tipText = (rawHeading || inner.textContent || '').replace(/\$/g, '').trim();
          if (tipText && item.title !== tipText) item.title = tipText;
          continue;
        }

        const rawLabel = meta?.hText || item.dataset.gptOrigLabel || inner.textContent.trim();

        const isRootH1 = meta
          ? meta.isRootH1
          : !checkedFirst && ((checkedFirst = true), Boolean(h1Heading && rawLabel === h1Heading));

        if (isRootH1) {
          item.dataset.gptOrigLabel = rawLabel;
          item.classList.add('gpt-outline-root-h1');
          continue;
        }
        checkedFirst = true;

        const isUser = meta
          ? meta.isUser
          : rawLabel === '我' || rawLabel === 'You' || rawLabel === 'User';
        const isAssistant = meta
          ? meta.isAssistant
          : rawLabel === 'ChatGPT' || rawLabel === 'Assistant';

        if (isUser) {
          item.dataset.gptOrigLabel = rawLabel;
          item.classList.add('gpt-outline-user-item');
          item.classList.remove('is-hidden-by-turn-fold');
          treeEl?.classList.remove('is-hidden-by-turn-fold', 'is-flattened-by-turn-fold');

          const turnNo = meta?.turnNo || ++fallbackUserIdx;
          item.dataset.gptTurnNo = String(turnNo);
          const qText = snippets[turnNo - 1] || `提问 ${turnNo}`;
          item.title = `Q${turnNo} · ${qText}`;

          if (inner.dataset.gptRenderedQ !== `${turnNo}:${qText}`) {
            inner.dataset.gptRenderedQ = `${turnNo}:${qText}`;
            inner.replaceChildren();
            const badge = document.createElement('span');
            badge.className = 'gpt-outline-q-badge';
            badge.textContent = `Q${turnNo}`;
            inner.appendChild(badge);
            inner.appendChild(document.createTextNode(qText));
          }

          if (globalIdx) {
            const hasSub = Boolean(globalIdx.turnHasHeadings.get(turnNo));
            let foldBtn = item.querySelector(':scope > .gpt-turn-collapse-btn');
            if (hasSub) {
              if (!foldBtn) {
                foldBtn = document.createElement('div');
                foldBtn.className = 'tree-item-icon collapse-icon gpt-turn-collapse-btn';
                foldBtn.innerHTML = OUTLINE_TURN_CHEVRON_SVG;
                foldBtn.addEventListener('click', (ev) => {
                  ev.preventDefault();
                  ev.stopPropagation();
                  const tNo = Number(item.dataset.gptTurnNo || 0);
                  this.toggleSingleOutlineTurn(container, treeEl, tNo, targetFile?.path);
                });
                item.prepend(foldBtn);
              }
              const folded = Boolean(foldedSet?.has(turnNo));
              treeEl?.classList.toggle('is-gpt-turn-folded', folded);
              foldBtn.classList.toggle('is-collapsed', folded);
              foldBtn.title = folded ? '展开本轮回答目录' : '折叠本轮回答目录';
            } else {
              foldBtn?.remove();
              treeEl?.classList.remove('is-gpt-turn-folded');
            }
          }
        } else if (isAssistant) {
          item.dataset.gptOrigLabel = rawLabel;
          item.classList.add('gpt-outline-assistant-item');
          if (meta && meta.turnNo > 0) {
            const folded = Boolean(foldedSet?.has(meta.turnNo));
            if (meta.wrapsLaterQuestion) {
              item.classList.toggle('is-hidden-by-turn-fold', folded);
              treeEl?.classList.toggle('is-flattened-by-turn-fold', folded);
              treeEl?.classList.remove('is-hidden-by-turn-fold');
            } else if (treeEl) {
              treeEl.classList.toggle('is-hidden-by-turn-fold', folded);
            }
          }
        } else {
          if (hasSearchQuery) {
            delete inner.dataset.gptRenderedMath;
          } else if (rawLabel && this.renderOutlineMathInto(inner, rawLabel)) {
            anyMathRendered = true;
          }
          item.title = rawLabel.replace(/\$/g, '');
          if (meta && meta.turnNo > 0) {
            const folded = Boolean(foldedSet?.has(meta.turnNo));
            if (meta.wrapsLaterQuestion) {
              item.classList.toggle('is-hidden-by-turn-fold', folded);
              treeEl?.classList.toggle('is-flattened-by-turn-fold', folded);
              treeEl?.classList.remove('is-hidden-by-turn-fold');
            } else if (treeEl) {
              treeEl.classList.toggle('is-hidden-by-turn-fold', folded);
              item.classList.remove('is-hidden-by-turn-fold');
            } else {
              item.classList.toggle('is-hidden-by-turn-fold', folded);
            }
          }
        }
      }

      // DOM-only fallback when `cachedHeadingDom` is unavailable
      if (isExport && !globalIdx) {
        const allSelfs = Array.from(container.querySelectorAll('.tree-item-self'));
        for (let idx = 0; idx < allSelfs.length; idx++) {
          const uSelf = allSelfs[idx];
          if (!uSelf.classList.contains('gpt-outline-user-item')) continue;
          const uTree = uSelf.closest('.tree-item');
          if (!uTree) continue;

          const { targets, hasVisibleHeadings } = this.getTurnAnswerTargets(allSelfs, idx);
          let foldBtn = uSelf.querySelector(':scope > .gpt-turn-collapse-btn');

          if (hasVisibleHeadings) {
            if (!foldBtn) {
              foldBtn = document.createElement('div');
              foldBtn.className = 'tree-item-icon collapse-icon gpt-turn-collapse-btn';
              foldBtn.innerHTML = OUTLINE_TURN_CHEVRON_SVG;
              foldBtn.addEventListener('click', (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                this.toggleSingleOutlineTurn(container, uTree, 0, targetFile?.path);
              });
              uSelf.prepend(foldBtn);
            }
            const folded = uTree.classList.contains('is-gpt-turn-folded');
            foldBtn.classList.toggle('is-collapsed', folded);
            foldBtn.title = folded ? '展开本轮回答目录' : '折叠本轮回答目录';
            this.applyTurnTargetsFolded(targets, folded);
          } else {
            foldBtn?.remove();
            uTree.classList.remove('is-gpt-turn-folded');
            this.applyTurnTargetsFolded(targets, false);
          }
        }
      }

      this._outlineWasDecorated = isExport;
    } finally {
      this._mutatingOutline = false;
    }
    if (anyMathRendered && typeof finishRenderMath === 'function') {
      try {
        finishRenderMath();
      } catch (_) {}
    }
  }

  refreshVirtualOutlineAfterFold(outlineLeafArg = null, targetFileArg = null) {
    const outlineLeaf = outlineLeafArg || this.app.workspace.getLeavesOfType('outline')[0];
    const targetFile =
      targetFileArg ||
      outlineLeaf?.view?.file ||
      this.centerTabBar?.currentMainLeaf?.view?.file ||
      this.app.workspace.getActiveFile();
    const isExport = Boolean(
      this.settings.enableConversationView && targetFile && this.isPathChatGptFast(targetFile.path)
    );
    if (isExport && outlineLeaf && targetFile) {
      const globalIdx = this.buildOutlineGlobalIndex(outlineLeaf, targetFile, true);
      const foldedSet = this.getFoldedTurnSet(targetFile.path);
      if (globalIdx) {
        for (const m of globalIdx.metas) {
          if (
            !m.isUser &&
            !m.isRootH1 &&
            !m.wrapsLaterQuestion &&
            (m.hDom?.vChildren?.children?.length || 0) > 0 &&
            typeof m.hDom.setCollapsed === 'function'
          ) {
            const want = Boolean(foldedSet?.has(m.turnNo));
            if (Boolean(m.hDom.collapsed) !== want) {
              m.hDom.setCollapsed(want, true);
            }
          }
        }
      }
    }
    const inf = outlineLeaf?.view?.tree?.infinityScroll;
    const container = outlineLeaf?.view?.containerEl?.querySelector('.view-content');
    if (inf) {
      inf.invalidateAll?.();
      inf.compute?.(true);
      if (container) {
        const maxSc = Math.max(0, container.scrollHeight - container.clientHeight);
        if (container.scrollTop > maxSc) container.scrollTop = maxSc;
      }
      inf.updateVirtualDisplay?.();
    }
    this.decorateOutlineItems();
    this.outlineRail?.scheduleLayout();
  }

  /* Collect all heading rows between Q_k and Q_{k+1} across arbitrary H1/H2 nesting! */
  getTurnAnswerTargets(allSelfs, startUserIdx) {
    const targets = [];
    let hasVisibleHeadings = false;
    for (let k = startUserIdx + 1; k < allSelfs.length; k++) {
      const s = allSelfs[k];
      if (s.classList.contains('gpt-outline-user-item')) break;
      if (s.classList.contains('gpt-outline-root-h1')) continue;
      if (!s.classList.contains('gpt-outline-assistant-item')) {
        hasVisibleHeadings = true;
      }
      const tree = s.closest('.tree-item');
      const wrapsLaterQuestion = Boolean(tree?.querySelector('.gpt-outline-user-item'));
      targets.push({ selfEl: s, treeEl: tree, wrapsLaterQuestion });
    }
    return { targets, hasVisibleHeadings };
  }

  applyTurnTargetsFolded(targets, folded) {
    for (const { selfEl, treeEl, wrapsLaterQuestion } of targets) {
      if (wrapsLaterQuestion) {
        selfEl.classList.toggle('is-hidden-by-turn-fold', folded);
        treeEl?.classList.toggle('is-flattened-by-turn-fold', folded);
      } else if (treeEl) {
        treeEl.classList.toggle('is-hidden-by-turn-fold', folded);
      } else {
        selfEl.classList.toggle('is-hidden-by-turn-fold', folded);
      }
    }
  }

  setSingleOutlineTurnFolded(container, userTree, folded) {
    if (!container || !userTree) return;
    userTree.classList.toggle('is-gpt-turn-folded', folded);
    const uSelf = userTree.querySelector(':scope > .tree-item-self');
    const btn = uSelf?.querySelector(':scope > .gpt-turn-collapse-btn');
    if (btn) {
      btn.classList.toggle('is-collapsed', folded);
      btn.title = folded ? '展开本轮回答目录' : '折叠本轮回答目录';
    }
    const allSelfs = Array.from(container.querySelectorAll('.tree-item-self'));
    const idx = allSelfs.indexOf(uSelf);
    if (idx >= 0) {
      const { targets } = this.getTurnAnswerTargets(allSelfs, idx);
      this.applyTurnTargetsFolded(targets, folded);
    }
  }

  toggleSingleOutlineTurn(container, userTree, turnNo = 0, filePath = '') {
    if (!container) return;
    if (turnNo > 0 && filePath) {
      const foldedSet = this.getFoldedTurnSet(filePath);
      if (foldedSet.has(turnNo)) foldedSet.delete(turnNo);
      else foldedSet.add(turnNo);
      this.refreshVirtualOutlineAfterFold();
      return;
    }
    if (!userTree) return;
    this._mutatingOutline = true;
    try {
      const nextFolded = !userTree.classList.contains('is-gpt-turn-folded');
      this.setSingleOutlineTurnFolded(container, userTree, nextFolded);
    } finally {
      this._mutatingOutline = false;
    }
    this.outlineRail?.scheduleLayout();
  }

  handleOutlineFoldAllClick(_nativeFoldBtn) {
    const outlineLeaf = this.app.workspace.getLeavesOfType('outline')[0];
    const container = outlineLeaf?.view?.containerEl?.querySelector('.view-content');
    if (!container || container.offsetParent === null) return false;

    const targetFile =
      outlineLeaf?.view?.file ||
      this.centerTabBar?.currentMainLeaf?.view?.file ||
      this.app.workspace.getActiveFile();
    const isExport = Boolean(
      this.settings.enableConversationView && targetFile && this.isPathChatGptFast(targetFile.path)
    );
    if (!isExport || !targetFile) return false;

    const globalIdx = this.buildOutlineGlobalIndex(outlineLeaf, targetFile, true);
    if (globalIdx) {
      const foldableTurns = [];
      for (const [tNo, hasSub] of globalIdx.turnHasHeadings.entries()) {
        if (hasSub) foldableTurns.push(tNo);
      }
      if (!foldableTurns.length) return false;
      const foldedSet = this.getFoldedTurnSet(targetFile.path);
      const shouldFoldAll = foldableTurns.some((tNo) => !foldedSet.has(tNo));
      if (shouldFoldAll) {
        for (const tNo of foldableTurns) foldedSet.add(tNo);
      } else {
        foldedSet.clear();
      }
      this.refreshVirtualOutlineAfterFold();
      return true;
    }

    const turnBtns = container.querySelectorAll('.gpt-turn-collapse-btn');
    if (!turnBtns.length) return false;

    const turnTrees = Array.from(turnBtns)
      .map((b) => b.closest('.tree-item'))
      .filter(Boolean);
    const shouldFoldAll = turnTrees.some((t) => !t.classList.contains('is-gpt-turn-folded'));

    this._mutatingOutline = true;
    try {
      for (const t of turnTrees) {
        this.setSingleOutlineTurnFolded(container, t, shouldFoldAll);
      }
    } finally {
      this._mutatingOutline = false;
    }
    this.outlineRail?.scheduleLayout();
    return true;
  }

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
    let lbRaf = null;

    const scheduleTransform = () => {
      if (lbRaf !== null) return;
      lbRaf = requestAnimationFrame(() => {
        lbRaf = null;
        img.style.transform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) scale(${scale.toFixed(3)})`;
      });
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
        scheduleTransform();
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
      scheduleTransform();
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
      if (lbRaf !== null) cancelAnimationFrame(lbRaf);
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

  syncExplorers() {
    this.observeOutlinePanel();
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

  handleReadingContextMenu(e) {
    if (e.defaultPrevented || !(e.target instanceof Element)) return;
    if (e.target.closest('.pc-annot-ui, .menu, .modal, .prompt')) return;
    // Preserve Obsidian's native context menus for links, tags, embeds, images, properties & search inputs
    if (
      e.target.closest(
        'a.internal-link, a.external-link, a.tag, .internal-embed, img, .metadata-container, .document-search-container, input, textarea'
      )
    ) {
      return;
    }

    const previewEl = e.target.closest('.markdown-preview-view');
    if (!previewEl) return;

    const leaf = this.app.workspace
      .getLeavesOfType('markdown')
      .find((l) => l.view?.getMode?.() === 'preview' && l.view?.containerEl?.contains(previewEl));
    if (!leaf?.view?.file) return;

    const view = leaf.view;
    const file = view.file;
    const annot = this.annotator;
    const sel = window.getSelection();
    let selText = sel && !sel.isCollapsed ? sel.toString().trim() : '';
    let fromCardShadow = false;

    // Also inspect Shadow DOM selections inside interactive `.gpt-dil-card-host` cards
    if (!selText) {
      const cardHost = e.target.closest('.gpt-dil-card-host');
      const candidates = cardHost ? [cardHost] : Array.from(previewEl.querySelectorAll('.gpt-dil-card-host'));
      for (const host of candidates) {
        const sSel = host.shadowRoot?.getSelection?.();
        const txt = sSel && !sSel.isCollapsed ? sSel.toString().trim() : '';
        if (txt) {
          selText = txt;
          fromCardShadow = true;
          break;
        }
      }
    }

    const clickedMark = fromCardShadow ? null : e.target.closest('mark, u.pc-u');

    e.preventDefault();
    e.stopPropagation();

    const menu = new Menu();

    if (selText || clickedMark) {
      // Ensure annotator context is synced when right-clicking a selection or existing mark
      if (annot && !fromCardShadow) {
        if (selText) {
          annot.inspectSelection();
          annot.hideToolbar();
        } else if (clickedMark) {
          const sec = annot.findSectionForNode(view, clickedMark);
          if (sec) {
            annot.activeSelectionCtx = {
              view,
              file,
              section: sec,
              selectedText: (clickedMark.textContent || '').trim(),
              prefix: '',
              suffix: '',
              rect: clickedMark.getBoundingClientRect(),
              existingMarkEl: clickedMark,
              copyOnly: false
            };
          }
        }
      }

      const copyText = selText || (clickedMark?.textContent || '').trim();
      menu.addItem((item) =>
        item
          .setTitle('复制选中内容')
          .setIcon('copy')
          .onClick(() => {
            if (copyText) navigator.clipboard?.writeText?.(copyText).catch(() => {});
          })
      );

      if (annot && !fromCardShadow && annot.activeSelectionCtx && !annot.activeSelectionCtx.copyOnly) {
        menu.addItem((item) =>
          item
            .setTitle('荧光高亮')
            .setIcon('highlighter')
            .onClick(() => annot.applyHighlight('yellow'))
        );
        menu.addItem((item) =>
          item
            .setTitle(clickedMark?.getAttribute('data-note') ? '编辑批注' : '写批注')
            .setIcon('message-square-plus')
            .onClick(() => annot.openNoteEditor())
        );
        menu.addItem((item) =>
          item
            .setTitle(clickedMark?.getAttribute('data-q') ? '查看 / 追问疑问' : '记下疑问 / 问 AI')
            .setIcon('help-circle')
            .onClick(() => annot.openQaEditor())
        );
      } else if (annot && copyText) {
        menu.addItem((item) =>
          item
            .setTitle('记下疑问 / 问 AI')
            .setIcon('help-circle')
            .onClick(() =>
              annot.openStandaloneQaEditor({
                view,
                file,
                selectedText: copyText,
                targetEl: e.target instanceof Element ? e.target : null,
                rect: {
                  left: e.clientX,
                  top: e.clientY,
                  right: e.clientX,
                  bottom: e.clientY,
                  width: 0,
                  height: 0
                }
              })
            )
        );
        menu.addItem((item) =>
          item
            .setTitle('问 AI（针对选中内容）')
            .setIcon('sparkles')
            .onClick(() =>
              annot.openAiCompanion(
                { x: e.clientX, y: e.clientY, targetEl: e.target instanceof Element ? e.target : null },
                `关于“${copyText.slice(0, 120)}”：`
              )
            )
        );
      }

      menu.addItem((item) =>
        item
          .setTitle('页内查找')
          .setIcon('search')
          .onClick(() => {
            this.app.commands?.executeCommandById?.('editor:open-search');
            setTimeout(() => {
              const inp = view.containerEl.querySelector('.document-search-container input[type="text"]');
              if (inp && copyText) {
                inp.value = copyText.slice(0, 40);
                inp.dispatchEvent(new Event('input', { bubbles: true }));
              }
            }, 60);
          })
      );

      if (clickedMark && annot) {
        menu.addSeparator();
        menu.addItem((item) =>
          item
            .setTitle('清除此条高亮与批注')
            .setIcon('eraser')
            .onClick(() => annot.clearAnnotation())
        );
      }

      menu.addSeparator();
    } else {
      // Blank / paragraph reading-mode context menu
      menu.addItem((item) =>
        item
          .setTitle('切换到编辑模式')
          .setIcon('pencil')
          .onClick(() => {
            const vs = leaf.getViewState();
            vs.state = Object.assign({}, vs.state, { mode: 'source' });
            leaf.setViewState(vs);
          })
      );
      menu.addItem((item) =>
        item
          .setTitle('页内查找')
          .setIcon('search')
          .onClick(() => {
            this.app.commands?.executeCommandById?.('editor:open-search');
          })
      );
      if (annot) {
        menu.addItem((item) =>
          item
            .setTitle('本篇标注汇总')
            .setIcon('highlighter')
            .onClick(() => annot.toggleSummaryDrawer())
        );
        menu.addItem((item) =>
          item
            .setTitle('AI 伴读问答')
            .setIcon('sparkles')
            .onClick(() =>
              annot.openAiCompanion({
                x: e.clientX,
                y: e.clientY,
                targetEl: e.target instanceof Element ? e.target : null
              })
            )
        );
      }
      menu.addItem((item) =>
        item
          .setTitle(this.rightDrawerClosed ? '展开大纲' : '收起大纲')
          .setIcon('panel-right')
          .onClick(() => this.toggleRightDrawer())
      );
      menu.addSeparator();
    }

    // Navigation & Document Utilities
    menu.addItem((item) =>
      item
        .setTitle('回到顶部')
        .setIcon('arrow-up-to-line')
        .onClick(() => {
          previewEl.scrollTo({ top: 0, behavior: 'smooth' });
        })
    );
    menu.addItem((item) =>
      item
        .setTitle('滚到底部')
        .setIcon('arrow-down-to-line')
        .onClick(() => {
          previewEl.scrollTo({ top: previewEl.scrollHeight, behavior: 'smooth' });
        })
    );
    menu.addSeparator();
    if (annot && (selText || clickedMark)) {
      menu.addItem((item) =>
        item
          .setTitle('本篇标注汇总')
          .setIcon('highlighter')
          .onClick(() => annot.toggleSummaryDrawer())
      );
    }
    menu.addItem((item) =>
      item
        .setTitle('复制当前文件路径')
        .setIcon('link')
        .onClick(() => {
          navigator.clipboard?.writeText?.(file.path).catch(() => {});
        })
    );
    menu.addItem((item) =>
      item
        .setTitle('在系统资源管理器中显示')
        .setIcon('folder-open')
        .onClick(() => {
          this.app.showInFolder?.(file.path);
        })
    );
    menu.addItem((item) =>
      item
        .setTitle('导出为 PDF')
        .setIcon('file-down')
        .onClick(() => {
          this.app.commands?.executeCommandById?.('workspace:export-pdf');
        })
    );

    if (typeof menu.setUseNativeMenu === 'function') {
      menu.setUseNativeMenu(false);
    }
    menu.showAtPosition({ x: e.clientX, y: e.clientY });
  }

  resolveAiEndpoint() {
    const raw = String(this.settings.aiBaseUrl || '').trim().replace(/\/+$/, '');
    if (!raw) return '';
    if (/\/chat\/completions$/i.test(raw)) return raw;
    return `${raw}/chat/completions`;
  }

  resolveAiModelsEndpoint() {
    const raw = String(this.settings.aiBaseUrl || '').trim().replace(/\/+$/, '');
    if (!raw) return '';
    if (/\/chat\/completions$/i.test(raw)) return raw.replace(/\/chat\/completions$/i, '/models');
    if (/\/models$/i.test(raw)) return raw;
    return `${raw}/models`;
  }

  getAiHistoryFilePath() {
    const dir = this.manifest?.dir || '.obsidian/plugins/pure-capsule-companion';
    return `${dir}/ai-history.json`;
  }

  async loadAiHistoryStore() {
    try {
      const p = this.getAiHistoryFilePath();
      if (await this.app.vault.adapter.exists(p)) {
        const raw = await this.app.vault.adapter.read(p);
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch (_) {}
    return {};
  }

  async saveAiHistoryStore(storeObj) {
    try {
      const p = this.getAiHistoryFilePath();
      await this.app.vault.adapter.write(p, JSON.stringify(storeObj || {}, null, 2));
    } catch (_) {}
  }

  getStandaloneQaFilePath() {
    const dir = this.manifest?.dir || '.obsidian/plugins/pure-capsule-companion';
    return `${dir}/qa-notes.json`;
  }

  async loadStandaloneQaStore() {
    try {
      const p = this.getStandaloneQaFilePath();
      if (await this.app.vault.adapter.exists(p)) {
        const raw = await this.app.vault.adapter.read(p);
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch (_) {}
    return {};
  }

  async saveStandaloneQaStore(storeObj) {
    try {
      const p = this.getStandaloneQaFilePath();
      await this.app.vault.adapter.write(p, JSON.stringify(storeObj || {}, null, 2));
    } catch (_) {}
  }

  async setAiModel(modelId) {
    const clean = String(modelId || '').trim();
    if (!clean) return;
    this.settings.aiModel = clean;
    await this.saveData(this.settings);
    this.annotator?.syncAiModelSelectors?.();
    if (typeof this._onModelChanged === 'function') this._onModelChanged(clean);
  }

  getAiModelMeta(modelId) {
    const id = String(modelId || this.settings.aiModel || '').trim();
    const list = this._liveAiModels || this.settings.aiCachedModels || [];
    const hit = list.find((m) => m.id === id);
    if (hit) return hit;
    const parts = id.split('/');
    const provider = parts.length > 1 ? parts[0] : '';
    const shortLabel = parts.length > 1 ? parts.slice(1).join('/') : id || '选择模型';
    return { id, label: id, shortLabel, provider };
  }

  closeModelPicker() {
    if (this._modelPickerCleanup) {
      this._modelPickerCleanup();
      this._modelPickerCleanup = null;
    }
  }

  openModelPicker(anchorEl) {
    if (!anchorEl) return;
    if (this._modelPickerAnchor === anchorEl && this._modelPickerEl?.isConnected) {
      this.closeModelPicker();
      return;
    }
    this.closeModelPicker();

    const pop = document.createElement('div');
    pop.className = 'pc-model-popover pc-annot-ui';
    pop.addEventListener('pointerdown', (e) => e.stopPropagation());
    pop.addEventListener('click', (e) => e.stopPropagation());

    // Search header
    const searchWrap = document.createElement('div');
    searchWrap.className = 'pc-model-search-wrap';
    const searchIcon = document.createElement('span');
    searchIcon.className = 'pc-model-search-icon';
    searchIcon.innerHTML = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="7" cy="7" r="4.6"/><path d="m10.5 10.5 3 3"/></svg>`;
    const searchInput = document.createElement('input');
    searchInput.type = 'text';
    searchInput.className = 'pc-model-search-input';
    searchInput.placeholder = '搜索模型名称或渠道…';
    searchWrap.append(searchIcon, searchInput);

    // Scrollable list
    const listEl = document.createElement('div');
    listEl.className = 'pc-model-list';

    // Footer bar
    const footer = document.createElement('div');
    footer.className = 'pc-model-footer';
    const countLabel = document.createElement('span');
    countLabel.className = 'pc-model-count';
    const refreshBtn = document.createElement('button');
    refreshBtn.type = 'button';
    refreshBtn.className = 'pc-model-refresh-btn';
    refreshBtn.textContent = '刷新列表';
    footer.append(countLabel, refreshBtn);

    pop.append(searchWrap, listEl, footer);
    document.body.appendChild(pop);

    this._modelPickerEl = pop;
    this._modelPickerAnchor = anchorEl;
    anchorEl.classList.add('is-open');

    let activeIdx = -1;
    let renderedItems = [];

    const positionPopover = () => {
      const aRect = anchorEl.getBoundingClientRect();
      const pRect = pop.getBoundingClientRect();
      const w = pRect.width || 286;
      const h = pRect.height || 340;
      let left = aRect.left;
      if (left + w > window.innerWidth - 12) left = window.innerWidth - w - 12;
      left = Math.max(12, left);
      let top = aRect.bottom + 6;
      if (top + h > window.innerHeight - 14) {
        top = Math.max(48, aRect.top - h - 6);
      }
      pop.style.left = `${Math.round(left)}px`;
      pop.style.top = `${Math.round(top)}px`;
    };

    const renderList = (query = '') => {
      const q = query.trim().toLowerCase();
      const allModels = this._liveAiModels || this.settings.aiCachedModels || [];
      const curId = String(this.settings.aiModel || '').trim();

      const filtered = allModels.filter((m) => {
        if (!q) return true;
        return (
          (m.id || '').toLowerCase().includes(q) ||
          (m.shortLabel || '').toLowerCase().includes(q) ||
          (m.provider || '').toLowerCase().includes(q)
        );
      });

      listEl.replaceChildren();
      renderedItems = [];
      activeIdx = -1;
      countLabel.textContent = q
        ? `匹配 ${filtered.length} / ${allModels.length} 个模型`
        : `共 ${allModels.length} 个可用模型`;

      if (!filtered.length) {
        const empty = document.createElement('div');
        empty.className = 'pc-model-empty';
        empty.textContent = allModels.length ? '未找到匹配的模型' : '暂未拉取到模型列表，点击右下角刷新';
        listEl.appendChild(empty);
        return;
      }

      const autoGroup = filtered.filter((m) => m.id.startsWith('auto/'));
      const otherGroup = filtered.filter((m) => !m.id.startsWith('auto/'));

      const appendGroup = (titleText, items) => {
        if (!items.length) return;
        const head = document.createElement('div');
        head.className = 'pc-model-group-title';
        head.textContent = titleText;
        listEl.appendChild(head);

        for (const m of items) {
          const row = document.createElement('button');
          row.type = 'button';
          row.className = 'pc-model-item';
          const isSelected = m.id === curId;
          if (isSelected) row.classList.add('is-selected');

          const left = document.createElement('div');
          left.className = 'pc-model-item-main';
          const name = document.createElement('span');
          name.className = 'pc-model-item-name';
          name.textContent = m.shortLabel || m.id;
          left.appendChild(name);

          const right = document.createElement('div');
          right.className = 'pc-model-item-right';
          const prov = m.provider || (m.id.includes('/') ? m.id.split('/')[0] : '');
          if (prov) {
            const tag = document.createElement('span');
            tag.className = `pc-model-provider-tag${prov === 'auto' ? ' is-auto' : ''}`;
            tag.textContent = prov === 'auto' ? 'AUTO' : prov;
            right.appendChild(tag);
          }
          if (isSelected) {
            const chk = document.createElement('span');
            chk.className = 'pc-model-check';
            chk.innerHTML = `<svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M2.2 6.3 4.8 8.9 9.8 3.4"/></svg>`;
            right.appendChild(chk);
          }

          row.append(left, right);
          row.title = m.id;
          row.addEventListener('click', async () => {
            await this.setAiModel(m.id);
            this.closeModelPicker();
          });
          listEl.appendChild(row);
          renderedItems.push({ row, model: m });
        }
      };

      if (autoGroup.length) appendGroup('智能路由', autoGroup);
      if (otherGroup.length) appendGroup(autoGroup.length ? '全部模型' : '可用模型', otherGroup);
    };

    const setHoverIdx = (idx) => {
      if (!renderedItems.length) return;
      activeIdx = ((idx % renderedItems.length) + renderedItems.length) % renderedItems.length;
      renderedItems.forEach((it, i) => it.row.classList.toggle('is-kbd-active', i === activeIdx));
      renderedItems[activeIdx]?.row?.scrollIntoView?.({ block: 'nearest' });
    };

    searchInput.addEventListener('input', () => renderList(searchInput.value));
    searchInput.addEventListener('keydown', async (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHoverIdx(activeIdx + 1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHoverIdx(activeIdx <= 0 ? renderedItems.length - 1 : activeIdx - 1);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const pick = renderedItems[activeIdx >= 0 ? activeIdx : 0];
        if (pick) {
          await this.setAiModel(pick.model.id);
          this.closeModelPicker();
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.closeModelPicker();
      }
    });

    refreshBtn.addEventListener('click', async () => {
      refreshBtn.disabled = true;
      refreshBtn.textContent = '拉取中…';
      try {
        await this.fetchAiModels(true);
        renderList(searchInput.value);
      } finally {
        refreshBtn.disabled = false;
        refreshBtn.textContent = '刷新列表';
      }
    });

    const onOutsideDown = (e) => {
      if (pop.contains(e.target) || anchorEl.contains(e.target)) return;
      this.closeModelPicker();
    };
    const onResize = () => positionPopover();

    document.addEventListener('pointerdown', onOutsideDown, true);
    window.addEventListener('resize', onResize);

    this._modelPickerCleanup = () => {
      document.removeEventListener('pointerdown', onOutsideDown, true);
      window.removeEventListener('resize', onResize);
      anchorEl.classList.remove('is-open');
      pop.remove();
      if (this._modelPickerEl === pop) this._modelPickerEl = null;
      if (this._modelPickerAnchor === anchorEl) this._modelPickerAnchor = null;
    };

    renderList('');
    requestAnimationFrame(() => {
      positionPopover();
      pop.classList.add('is-visible');
      searchInput.focus();
      const selEl = listEl.querySelector('.pc-model-item.is-selected');
      selEl?.scrollIntoView?.({ block: 'center' });
    });

    if (!(this._liveAiModels && this._liveAiModels.length)) {
      this.fetchAiModels(false)
        .then(() => {
          if (pop.isConnected) renderList(searchInput.value);
        })
        .catch(() => {});
    }
  }

  async fetchAiModels(force = false) {
    if (!force && Array.isArray(this._liveAiModels) && this._liveAiModels.length > 0) {
      return this._liveAiModels;
    }
    const url = this.resolveAiModelsEndpoint();
    if (!url) return Array.isArray(this.settings.aiCachedModels) ? this.settings.aiCachedModels : [];

    const apiKey = String(this.settings.aiApiKey || '').trim();
    const headers = {};
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

    let rawData = null;
    try {
      if (typeof fetch === 'function') {
        const res = await fetch(url, { method: 'GET', headers });
        if (res.ok) rawData = await res.json();
      }
    } catch (_) {}

    if (!rawData) {
      try {
        const resp = await requestUrl({ url, method: 'GET', headers, throw: false });
        if (resp.status >= 200 && resp.status < 300) rawData = resp.json;
      } catch (_) {}
    }

    const rawList = Array.isArray(rawData?.data)
      ? rawData.data
      : Array.isArray(rawData?.models)
        ? rawData.models
        : [];
    if (!rawList.length) {
      return Array.isArray(this.settings.aiCachedModels) ? this.settings.aiCachedModels : [];
    }

    const seen = new Set();
    const models = [];
    for (const item of rawList) {
      const id = String(item?.id || item?.name || '').trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const disp = String(item?.display_name || item?.name || '').trim();
      const provider = id.includes('/') ? id.split('/')[0] : '';
      const shortLabel = disp || (provider ? id.slice(provider.length + 1) : id);
      const label = disp && disp !== id ? `${disp} (${id})` : id;
      models.push({ id, label, shortLabel, provider });
    }

    // Prioritize routing groups (`auto/*`) at the top for quick access
    models.sort((a, b) => {
      const aAuto = a.id.startsWith('auto/') ? 0 : 1;
      const bAuto = b.id.startsWith('auto/') ? 0 : 1;
      if (aAuto !== bAuto) return aAuto - bAuto;
      return a.label.localeCompare(b.label);
    });

    this._liveAiModels = models;
    this.settings.aiCachedModels = models.slice(0, 120);
    await this.saveData(this.settings);
    this.annotator?.syncAiModelSelectors?.();
    return models;
  }

  isAiConfigured() {
    const endpoint = this.resolveAiEndpoint();
    const model = String(this.settings.aiModel || '').trim();
    if (!endpoint || !model) return false;
    const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::\d+)?/i.test(endpoint);
    return isLocal || String(this.settings.aiApiKey || '').trim().length > 0;
  }

  openPluginSettings() {
    try {
      this.app.setting?.open?.();
      this.app.setting?.openTabById?.(this.manifest?.id || 'pure-capsule-companion');
    } catch (_) {}
  }

  async streamAiChat(messages, { onChunk = null, signal = null, maxTokens = null, temperature = 0.4 } = {}) {
    const endpoint = this.resolveAiEndpoint();
    const model = String(this.settings.aiModel || '').trim();
    const apiKey = String(this.settings.aiApiKey || '').trim();
    if (!endpoint) throw new Error('尚未填写 API Base URL，请先在插件设置中配置。');
    if (!model) throw new Error('尚未填写模型名称，请先在插件设置中配置。');
    const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::\d+)?/i.test(endpoint);
    if (!apiKey && !isLocal) {
      throw new Error('尚未填写 API Key，请先在插件设置中配置。');
    }

    const headers = { 'Content-Type': 'application/json' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

    const bodyObj = {
      model,
      messages,
      temperature,
      stream: Boolean(onChunk)
    };
    if (typeof maxTokens === 'number' && maxTokens > 0) bodyObj.max_tokens = maxTokens;
    const bodyStr = JSON.stringify(bodyObj);

    // Prefer native fetch for SSE streaming in Obsidian Desktop (Electron)
    if (typeof fetch === 'function' && onChunk) {
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers,
          body: bodyStr,
          signal
        });
        if (!res.ok) {
          let errMsg = `HTTP ${res.status}`;
          try {
            const errText = await res.text();
            const parsed = JSON.parse(errText);
            errMsg = parsed?.error?.message || parsed?.message || errText.slice(0, 180) || errMsg;
          } catch (_) {}
          throw new Error(errMsg);
        }

        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (ct.includes('application/json') && !ct.includes('text/event-stream')) {
          const data = await res.json();
          const full = data?.choices?.[0]?.message?.content || '';
          if (full) onChunk(full, full);
          return full;
        }

        const reader = res.body?.getReader?.();
        if (!reader) {
          const text = await res.text();
          let full = '';
          try {
            const data = JSON.parse(text);
            full = data?.choices?.[0]?.message?.content || '';
          } catch (_) {}
          if (full) onChunk(full, full);
          return full;
        }

        const decoder = new TextDecoder('utf-8');
        let buf = '';
        let full = '';
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          const lines = buf.split(/\r?\n/);
          buf = lines.pop() || '';
          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line || !line.startsWith('data:')) continue;
            const payload = line.slice(5).trim();
            if (payload === '[DONE]') continue;
            try {
              const json = JSON.parse(payload);
              const delta = json?.choices?.[0]?.delta?.content;
              if (typeof delta === 'string' && delta.length > 0) {
                full += delta;
                onChunk(delta, full);
              }
            } catch (_) {}
          }
        }
        return full;
      } catch (err) {
        if (err?.name === 'AbortError') throw err;
        // Fall through to Obsidian's CORS-free requestUrl on network/CORS error
        if (!/Failed to fetch|NetworkError|CORS|TypeError/i.test(String(err?.message || err))) {
          throw err;
        }
      }
    }

    // Fallback: Obsidian built-in requestUrl (bypasses CORS, non-streaming)
    const fallbackBody = JSON.stringify(Object.assign({}, bodyObj, { stream: false }));
    const resp = await requestUrl({
      url: endpoint,
      method: 'POST',
      headers,
      body: fallbackBody,
      throw: false
    });
    if (resp.status < 200 || resp.status >= 300) {
      const msg = resp.json?.error?.message || resp.json?.message || resp.text?.slice(0, 180) || `HTTP ${resp.status}`;
      throw new Error(msg);
    }
    const content = resp.json?.choices?.[0]?.message?.content || '';
    if (onChunk && content) onChunk(content, content);
    return content;
  }

  onunload() {
    this._unloaded = true;
    if (this._reconcileRaf !== null) cancelAnimationFrame(this._reconcileRaf);
    if (this._hydrateRaf !== null) cancelAnimationFrame(this._hydrateRaf);
    clearTimeout(this._saveHeightsTimer);
    for (const t of this._extTimers.values()) clearTimeout(t);
    this._extTimers.clear();
    this.hydrateQueue.length = 0;
    document.removeEventListener('click', this.onDocClick, true);
    document.removeEventListener('contextmenu', this.onReadingContextMenu, true);
    this.outlineObserver?.disconnect();
    this.cardLazyObserver?.disconnect();
    this.previewSizerObserver?.disconnect();
    document.querySelectorAll('.gpt-image-lightbox').forEach((el) => el.remove());

    document.body.classList.remove('is-apple-left-drawer-closed', 'is-apple-right-drawer-closed');
    if (this.leftDrawerClosed) this.app.workspace.leftSplit?.collapse();
    if (this.rightDrawerClosed) this.app.workspace.rightSplit?.collapse();

    this.fluidDock?.destroy();
    this.fluidDock = null;
    this.explorerCapsule?.destroy();
    this.explorerCapsule = null;
    this.rightCapsule?.destroy();
    this.rightCapsule = null;
    this.outlineRail?.destroy();
    this.outlineRail = null;
    this.annotator?.destroy();
    this.annotator = null;
    this.closeModelPicker();
    this.menuEnhancer?.destroy();
    this.menuEnhancer = null;
    this.searchEnhancer?.destroy();
    this.searchEnhancer = null;
    this.centerTabBar?.destroy();
    this.centerTabBar = null;
    this.rightWakePill?.remove();
    this.rightWakePill = null;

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
      .setName('Fluid SVG docks & composited centered tab bar')
      .setDesc('Enable physics-driven SVG surface-tension left/explorer docks and dual-layer clip-path centered tabs.')
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.enableFluidChrome).onChange(async (value) => {
          this.plugin.settings.enableFluidChrome = value;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName('Render interactive cards (chatgpt-card / ui-card)')
      .setDesc('Render exported ChatGPT Intelligent UI cards in zero-iframe Shadow DOM with lazy hydration & shared CSSOM.')
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.enableCardRenderer).onChange(async (value) => {
          this.plugin.settings.enableCardRenderer = value;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName('Auto-externalize large card payloads (instant note opening)')
      .setDesc('Move >2KB inline chatgpt-card JSON blobs into hidden .chatgpt-cards/ store so multi-MB notes shrink to ~30KB and open in ~30ms.')
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.autoExternalizeCards).onChange(async (value) => {
          this.plugin.settings.autoExternalizeCards = value;
          await this.plugin.saveSettings();
          if (value) await this.plugin.externalizeBloatedVaultNotes();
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
      .setDesc('Draw precision single-path tree connectors, zero-reflow Gaussian wave ticks, and a spring-physics active indicator.')
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.enableTreeRail).onChange(async (value) => {
          this.plugin.settings.enableTreeRail = value;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName('Reading-mode live highlighter & inline annotations')
      .setDesc('Select text in Reading View to pop up a floating capsule toolbar for 5-color highlights, inline notes, Q&A doubts, bold/underline, and a per-note summary drawer.')
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.enableReadingAnnotator).onChange(async (value) => {
          this.plugin.settings.enableReadingAnnotator = value;
          await this.plugin.saveSettings();
        })
      );

    containerEl.createEl('h3', { text: 'AI 伴读与疑问实时问答（OpenAI 兼容接口）' });

    new Setting(containerEl)
      .setName('API Base URL')
      .setDesc('支持 DeepSeek / OpenAI / 硅基流动 / 中转站 / 本地 Ollama（如 http://localhost:11434/v1）')
      .addText((text) =>
        text
          .setPlaceholder('https://api.deepseek.com/v1')
          .setValue(this.plugin.settings.aiBaseUrl || '')
          .onChange(async (value) => {
            this.plugin.settings.aiBaseUrl = value.trim();
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName('API Key')
      .setDesc('仅保存在本机插件配置中，不会上传至任何第三方（本地 Ollama 可留空）')
      .addText((text) => {
        text.inputEl.type = 'password';
        text
          .setPlaceholder('sk-...')
          .setValue(this.plugin.settings.aiApiKey || '')
          .onChange(async (value) => {
            this.plugin.settings.aiApiKey = value.trim();
            await this.plugin.saveSettings();
          });
      });

    let modelTriggerBtn = null;
    let modelTextComp = null;

    const updateSettingModelLabel = () => {
      if (!modelTriggerBtn) return;
      const meta = this.plugin.getAiModelMeta(this.plugin.settings.aiModel);
      const labelSpan = modelTriggerBtn.querySelector('.pc-model-trigger-text');
      const provSpan = modelTriggerBtn.querySelector('.pc-model-trigger-prov');
      if (labelSpan) labelSpan.textContent = meta.shortLabel || meta.id || '选择模型';
      if (provSpan) {
        provSpan.textContent = meta.provider === 'auto' ? 'AUTO' : meta.provider || '';
        provSpan.style.display = meta.provider ? '' : 'none';
      }
      modelTriggerBtn.title = meta.id || '';
    };

    this.plugin._onModelChanged = (val) => {
      updateSettingModelLabel();
      modelTextComp?.setValue(val);
    };

    const modelSetting = new Setting(containerEl)
      .setName('选择模型（自动拉取）')
      .setDesc('自动从当前 Base URL 的 /models 接口拉取可选模型，支持搜索与分组切换');

    modelTriggerBtn = document.createElement('button');
    modelTriggerBtn.type = 'button';
    modelTriggerBtn.className = 'pc-model-trigger is-setting-trigger';
    modelTriggerBtn.innerHTML = `<span class="pc-model-trigger-prov"></span><span class="pc-model-trigger-text"></span><span class="pc-model-trigger-caret"><svg viewBox="0 0 12 12" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4.5 6 7.5 9 4.5"/></svg></span>`;
    modelTriggerBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.plugin.openModelPicker(modelTriggerBtn);
    });
    modelSetting.controlEl.appendChild(modelTriggerBtn);
    updateSettingModelLabel();

    modelSetting.addButton((btn) =>
      btn.setButtonText('刷新列表').onClick(async () => {
        btn.setDisabled(true);
        btn.setButtonText('拉取中…');
        try {
          const list = await this.plugin.fetchAiModels(true);
          updateSettingModelLabel();
          if (list.length) {
            new Notice(`已获取 ${list.length} 个可用模型`, 3000);
          } else {
            new Notice('未从接口获取到模型列表，请检查 Base URL 或手动输入模型名', 4000);
          }
        } finally {
          btn.setDisabled(false);
          btn.setButtonText('刷新列表');
        }
      })
    );

    new Setting(containerEl)
      .setName('手动指定模型 ID（可选兜底）')
      .setDesc('如果接口不支持 /models 列表，可直接在这里输入模型名，例如 deepseek-chat')
      .addText((text) => {
        modelTextComp = text;
        text
          .setPlaceholder('deepseek-chat')
          .setValue(this.plugin.settings.aiModel || '')
          .onChange(async (value) => {
            await this.plugin.setAiModel(value.trim());
          });
      });

    // Silently refresh live model list when opening settings tab
    this.plugin.fetchAiModels(false).then(() => updateSettingModelLabel()).catch(() => {});

    new Setting(containerEl)
      .setName('自定义系统提示词（System Prompt）')
      .setDesc('控制 AI 回答风格与格式，留空则使用默认学习助教提示词')
      .addTextArea((ta) => {
        ta.inputEl.rows = 3;
        ta.inputEl.style.width = '100%';
        ta.setPlaceholder(DEFAULT_AI_SYSTEM_PROMPT)
          .setValue(this.plugin.settings.aiSystemPrompt || '')
          .onChange(async (value) => {
            this.plugin.settings.aiSystemPrompt = value;
            await this.plugin.saveSettings();
          });
      });

    new Setting(containerEl)
      .setName('测试 AI 连接')
      .setDesc('发送一条极短的测试消息，验证当前 Base URL、API Key 与模型是否可用')
      .addButton((btn) =>
        btn
          .setButtonText('测试连接')
          .setCta()
          .onClick(async () => {
            btn.setDisabled(true);
            btn.setButtonText('测试中…');
            const t0 = Date.now();
            try {
              const reply = await this.plugin.streamAiChat(
                [{ role: 'user', content: '请只回复“连接正常”四个字。' }],
                { maxTokens: 16, temperature: 0 }
              );
              const ms = Date.now() - t0;
              new Notice(`AI 连接成功（${ms}ms）：${String(reply || 'OK').trim().slice(0, 40)}`, 4500);
            } catch (err) {
              new Notice(`AI 连接失败：${err?.message || err}`, 6000);
            } finally {
              btn.setDisabled(false);
              btn.setButtonText('测试连接');
            }
          })
      );
  }
}
