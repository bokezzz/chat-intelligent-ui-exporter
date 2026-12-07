'use strict';

/**
 * Reading-Mode Live Annotation Engine for Pure Capsule / Apple Tree Rail
 * - Zero external dependencies, writes clean Markdown (`==...==`, `<mark class="pc-hl ...">`, `<u class="pc-u">`, `**...**`)
 * - Line-range scoped source-to-text mapping so repeated words in long notes never misfire
 * - Floating pill toolbar (Reading View ONLY), WeRead-style inline note popover, and per-note Annotation Summary drawer
 */

const HL_COLORS = [
  { id: 'yellow', label: '暖黄高亮', dot: '#f5c842' },
  { id: 'green', label: '薄荷绿高亮', dot: '#4cc38a' },
  { id: 'blue', label: '天空蓝高亮', dot: '#4da3ff' },
  { id: 'pink', label: '樱花粉高亮', dot: '#f07ba2' },
  { id: 'purple', label: '淡雅紫高亮', dot: '#a87ffb' }
];

const ICON_BOLD = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 3h4.2a2.4 2.4 0 0 1 0 4.8H4.5V3Z"/><path d="M4.5 7.8h4.8a2.6 2.6 0 0 1 0 5.2H4.5V7.8Z"/></svg>`;
const ICON_UNDERLINE = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 3v4.5a3.5 3.5 0 0 0 7 0V3"/><line x1="3.5" y1="13.5" x2="12.5" y2="13.5"/></svg>`;
const ICON_NOTE = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2.8 3.6A1.6 1.6 0 0 1 4.4 2h7.2a1.6 1.6 0 0 1 1.6 1.6v5.8A1.6 1.6 0 0 1 11.6 11H6.8L3.6 13.8V11h-.8V3.6Z"/><line x1="5.4" y1="5.4" x2="10.6" y2="5.4"/><line x1="5.4" y1="8" x2="8.8" y2="8"/></svg>`;
const ICON_COPY = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="5.5" y="5.5" width="8" height="8" rx="1.6"/><path d="M3.5 10.5H3a1.5 1.5 0 0 1-1.5-1.5V3A1.5 1.5 0 0 1 3 1.5h6A1.5 1.5 0 0 1 10.5 3v.5"/></svg>`;
const ICON_ERASER = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="m7.2 3.2 5.6 5.6a1.4 1.4 0 0 1 0 2l-1.9 1.9a1.4 1.4 0 0 1-1 .4H6.1a1.4 1.4 0 0 1-1-.4L2.7 10.3a1.4 1.4 0 0 1 0-2l4.5-5.1Z"/><line x1="5.5" y1="7.5" x2="10.2" y2="12.2"/><line x1="2.5" y1="13.5" x2="13.5" y2="13.5"/></svg>`;
const ICON_HIGHLIGHTER = `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"><path d="m9.8 2.4 3.8 3.8-6.4 6.4H3.4V8.8l6.4-6.4Z"/><path d="M8.2 4 12 7.8"/><line x1="2.5" y1="13.8" x2="13.5" y2="13.8"/></svg>`;
const ICON_CLOSE = `<svg viewBox="0 0 12 12" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><line x1="3" y1="3" x2="9" y2="9"/><line x1="9" y1="3" x2="3" y2="9"/></svg>`;
const ICON_EDIT = `<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M11.2 2.4a1.6 1.6 0 0 1 2.3 2.3L6 12.2l-3.2.8.8-3.2 7.6-7.4Z"/></svg>`;
const ICON_TRASH = `<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4.5h10"/><path d="M6 4.5V3a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.5"/><path d="M4.5 4.5 5.2 13a1 1 0 0 0 1 .9h3.6a1 1 0 0 0 1-.9l.7-8.5"/></svg>`;

function escapeHtmlAttr(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\r?\n/g, '&#10;');
}

function unescapeHtmlAttr(str) {
  return String(str || '')
    .replace(/&#10;|&#x0?a;/gi, '\n')
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function normalizeWs(s) {
  return String(s || '')
    .replace(/\u200B/g, '')
    .replace(/\s+/g, ' ');
}

function detectColorFromMarkEl(el) {
  if (!el) return 'yellow';
  for (const c of HL_COLORS) {
    if (el.classList.contains(`pc-hl-${c.id}`)) return c.id;
  }
  if (el.classList.contains('pc-note-only')) return 'none';
  return 'yellow';
}

function detectColorFromClassStr(cls) {
  const s = String(cls || '');
  for (const c of HL_COLORS) {
    if (s.includes(`pc-hl-${c.id}`)) return c.id;
  }
  if (s.includes('pc-note-only')) return 'none';
  return 'yellow';
}

function buildMarkTag(innerText, colorId, noteText) {
  const cleanNote = String(noteText || '').trim();
  const hasNote = cleanNote.length > 0;
  if (!hasNote && colorId === 'yellow') {
    return `==${innerText}==`;
  }
  const classes = [];
  if (colorId && colorId !== 'none') {
    classes.push('pc-hl', `pc-hl-${colorId}`);
  } else {
    classes.push('pc-note-only');
  }
  if (hasNote) classes.push('pc-has-note');
  const noteAttr = hasNote ? ` data-note="${escapeHtmlAttr(cleanNote)}"` : '';
  return `<mark class="${classes.join(' ')}"${noteAttr}>${innerText}</mark>`;
}

/**
 * Build a character-level map from visible rendered text back to raw Markdown source offsets.
 * Strips inline formatting syntax (`**`, `==`, `~~`, `<mark ...>`, `</mark>`, `<u>`, `</u>`,
 * inline link/wikilink shells) while tracking exact source character positions.
 */
function buildSourceTextMap(src) {
  const chars = [];
  const map = [];
  let i = 0;
  const len = src.length;

  while (i < len) {
    // 1. HTML tags (<mark ...>, </mark>, <u ...>, </u>, <span>, etc.)
    if (src[i] === '<') {
      const close = src.indexOf('>', i + 1);
      if (close > i && /^<\/?[a-zA-Z][\w-]*(\s[^>]*)?\/?>$/.test(src.slice(i, close + 1))) {
        i = close + 1;
        continue;
      }
    }

    // 2. Wikilinks [[target|alias]] or [[target]]
    if (src[i] === '[' && src[i + 1] === '[') {
      const end = src.indexOf(']]', i + 2);
      if (end > i + 2) {
        const inner = src.slice(i + 2, end);
        const pipe = inner.indexOf('|');
        const dispStart = pipe >= 0 ? i + 2 + pipe + 1 : i + 2;
        for (let k = dispStart; k < end; k++) {
          chars.push(src[k]);
          map.push(k);
        }
        i = end + 2;
        continue;
      }
    }

    // 3. Markdown links [label](url)
    if (src[i] === '[') {
      const rb = src.indexOf(']', i + 1);
      if (rb > i + 1 && src[rb + 1] === '(') {
        const rp = src.indexOf(')', rb + 2);
        if (rp > rb + 2) {
          for (let k = i + 1; k < rb; k++) {
            chars.push(src[k]);
            map.push(k);
          }
          i = rp + 1;
          continue;
        }
      }
    }

    // 4. Symmetric Markdown delimiters: ==, **, __, ~~
    const two = src.slice(i, i + 2);
    if (two === '==' || two === '**' || two === '__' || two === '~~') {
      i += 2;
      continue;
    }

    // 5. Backtick inline code delimiter
    if (src[i] === '`') {
      i += 1;
      continue;
    }

    // 6. Single * or _ when acting as emphasis delimiter (avoid eating math/underscores inside words)
    if (src[i] === '*') {
      i += 1;
      continue;
    }

    // 7. Leading blockquote / list / heading markers at line start
    if (i === 0 || src[i - 1] === '\n') {
      const rest = src.slice(i);
      const hm = rest.match(/^(?:#{1,6}\s+|>\s+|[-*+]\s+|\d+\.\s+)/);
      if (hm) {
        i += hm[0].length;
        continue;
      }
    }

    chars.push(src[i]);
    map.push(i);
    i += 1;
  }

  return { plain: chars.join(''), map };
}

/**
 * Extract rendered plain text inside an element while ignoring MathJax assistive hidden nodes
 * and computing exact prefix/suffix around a DOM Range.
 */
function getVisibleContextAroundRange(containerEl, range) {
  const preRange = document.createRange();
  preRange.selectNodeContents(containerEl);
  preRange.setEnd(range.startContainer, range.startOffset);

  const postRange = document.createRange();
  postRange.selectNodeContents(containerEl);
  postRange.setStart(range.endContainer, range.endOffset);

  const extractClean = (r) => {
    const frag = r.cloneContents();
    frag.querySelectorAll?.('mjx-assistive-mml, .apple-outline-math, .pc-annot-ui').forEach((n) => n.remove());
    return normalizeWs(frag.textContent || '');
  };

  return {
    selected: extractClean(range).trim(),
    prefix: extractClean(preRange).slice(-28),
    suffix: extractClean(postRange).slice(0, 28)
  };
}

/**
 * Locate selected visible text inside a scoped Markdown block using prefix/suffix scoring.
 */
function findSelectionSpanInBlock(blockSrc, selectedText, domPrefix, domSuffix) {
  const target = normalizeWs(selectedText).trim();
  if (!target) return null;

  const { plain, map } = buildSourceTextMap(blockSrc);

  // Build whitespace-normalized plain text with back-mapping to original plain indices
  const normChars = [];
  const normToPlain = [];
  let prevSpace = false;
  for (let i = 0; i < plain.length; i++) {
    const ch = plain[i];
    if (/\s/.test(ch)) {
      if (!prevSpace && normChars.length > 0) {
        normChars.push(' ');
        normToPlain.push(i);
      }
      prevSpace = true;
    } else {
      normChars.push(ch);
      normToPlain.push(i);
      prevSpace = false;
    }
  }
  const normPlain = normChars.join('');

  const candidates = [];
  let pos = 0;
  while (pos <= normPlain.length - target.length) {
    const idx = normPlain.indexOf(target, pos);
    if (idx < 0) break;
    candidates.push([idx, idx + target.length]);
    pos = idx + 1;
  }

  if (!candidates.length) return null;

  let best = candidates[0];
  if (candidates.length > 1) {
    const pre = normalizeWs(domPrefix).trim();
    const suf = normalizeWs(domSuffix).trim();
    let bestScore = -1;

    for (const cand of candidates) {
      const [s, e] = cand;
      let score = 0;
      const leftStr = normPlain.slice(Math.max(0, s - 28), s).trim();
      const rightStr = normPlain.slice(e, Math.min(normPlain.length, e + 28)).trim();

      // Match suffix of leftStr against suffix of pre
      const maxL = Math.min(leftStr.length, pre.length);
      for (let k = 1; k <= maxL; k++) {
        if (leftStr[leftStr.length - k] === pre[pre.length - k]) score += 2;
        else break;
      }
      // Match prefix of rightStr against prefix of suf
      const maxR = Math.min(rightStr.length, suf.length);
      for (let k = 0; k < maxR; k++) {
        if (rightStr[k] === suf[k]) score += 2;
        else break;
      }
      if (score > bestScore) {
        bestScore = score;
        best = cand;
      }
    }
  }

  const pStart = normToPlain[best[0]];
  const pEnd = normToPlain[best[1] - 1];
  if (pStart === undefined || pEnd === undefined) return null;

  const srcStart = map[pStart];
  const srcEnd = map[pEnd] + 1;
  if (srcStart === undefined || srcEnd === undefined || srcEnd <= srcStart) return null;

  return { srcStart, srcEnd };
}

/**
 * Enumerate all annotations (`==...==`, `<mark ...>...</mark>`, `<u class="pc-u">...</u>`) in a Markdown document.
 */
function parseAllAnnotations(content) {
  const results = [];
  const lines = content.split('\n');
  let inFence = false;
  let currentHeading = '';
  let lineOffset = 0;

  // Match HTML <mark ...>...</mark>, <u class="pc-u">...</u>, or Obsidian ==...==
  const ANNOT_RE =
    /<mark\b([^>]*)>([\s\S]*?)<\/mark>|<u\b[^>]*class="[^"]*pc-u[^"]*"[^>]*>([\s\S]*?)<\/u>|==([^\n=][\s\S]*?)==/g;

  for (let lineNo = 0; lineNo < lines.length; lineNo++) {
    const line = lines[lineNo];
    const trimmed = line.trim();

    if (/^```|^~~~/.test(trimmed)) {
      inFence = !inFence;
      lineOffset += line.length + 1;
      continue;
    }
    if (inFence) {
      lineOffset += line.length + 1;
      continue;
    }

    const hm = trimmed.match(/^#{1,6}\s+(.+)$/);
    if (hm) {
      currentHeading = hm[1].replace(/\$/g, '').replace(/[*_`~]/g, '').trim();
    }

    ANNOT_RE.lastIndex = 0;
    let m;
    while ((m = ANNOT_RE.exec(line)) !== null) {
      const full = m[0];
      const absStart = lineOffset + m.index;
      const absEnd = absStart + full.length;

      if (m[2] !== undefined) {
        // <mark attrs>inner</mark>
        const attrs = m[1] || '';
        const inner = m[2];
        const clsMatch = attrs.match(/class="([^"]*)"/);
        const noteMatch = attrs.match(/data-note="([^"]*)"/);
        const color = detectColorFromClassStr(clsMatch?.[1] || '');
        const note = noteMatch ? unescapeHtmlAttr(noteMatch[1]) : '';
        results.push({
          type: 'mark',
          color,
          note,
          text: inner,
          plainText: buildSourceTextMap(inner).plain.trim(),
          line: lineNo,
          heading: currentHeading,
          absStart,
          absEnd,
          raw: full
        });
      } else if (m[3] !== undefined) {
        // <u class="pc-u">inner</u>
        const inner = m[3];
        results.push({
          type: 'underline',
          color: 'underline',
          note: '',
          text: inner,
          plainText: buildSourceTextMap(inner).plain.trim(),
          line: lineNo,
          heading: currentHeading,
          absStart,
          absEnd,
          raw: full
        });
      } else if (m[4] !== undefined) {
        // ==inner==
        const inner = m[4];
        results.push({
          type: 'eq',
          color: 'yellow',
          note: '',
          text: inner,
          plainText: buildSourceTextMap(inner).plain.trim(),
          line: lineNo,
          heading: currentHeading,
          absStart,
          absEnd,
          raw: full
        });
      }
    }

    lineOffset += line.length + 1;
  }

  return results;
}

const NOTE_RICH_TOKEN_RE =
  /(?<!\\)\$\$(.+?)(?<!\\)\$\$|(?<!\\)\$([^\n$]+?)(?<!\\)\$|`([^`\n]+)`|\*\*([^*\n]+)\*\*|\*([^*\n]+)\*/g;

function renderNoteRichText(containerEl, rawNote, mathApi) {
  containerEl.replaceChildren();
  const text = String(rawNote || '');
  if (!text) return false;

  const lines = text.split('\n');
  let anyMath = false;
  const canRenderMath =
    typeof mathApi?.renderMath === 'function' && typeof window !== 'undefined' && Boolean(window.MathJax);

  for (let li = 0; li < lines.length; li++) {
    if (li > 0) containerEl.appendChild(document.createElement('br'));
    const line = lines[li];
    NOTE_RICH_TOKEN_RE.lastIndex = 0;
    let lastIdx = 0;
    let m;

    while ((m = NOTE_RICH_TOKEN_RE.exec(line)) !== null) {
      if (m.index > lastIdx) {
        containerEl.appendChild(document.createTextNode(line.slice(lastIdx, m.index).replace(/\\\$/g, '$')));
      }
      if (m[1] !== undefined || m[2] !== undefined) {
        const tex = (m[1] ?? m[2] ?? '').trim();
        if (tex && canRenderMath) {
          try {
            const mathEl = mathApi.renderMath(tex, false);
            mathEl.classList.add('pc-note-math');
            containerEl.appendChild(mathEl);
            anyMath = true;
          } catch (_) {
            containerEl.appendChild(document.createTextNode(tex));
          }
        } else {
          containerEl.appendChild(document.createTextNode(tex));
        }
      } else if (m[3] !== undefined) {
        const code = document.createElement('code');
        code.className = 'pc-note-code';
        code.textContent = m[3];
        containerEl.appendChild(code);
      } else if (m[4] !== undefined) {
        const strong = document.createElement('strong');
        strong.textContent = m[4];
        containerEl.appendChild(strong);
      } else if (m[5] !== undefined) {
        const em = document.createElement('em');
        em.textContent = m[5];
        containerEl.appendChild(em);
      }
      lastIdx = NOTE_RICH_TOKEN_RE.lastIndex;
    }

    if (lastIdx < line.length) {
      containerEl.appendChild(document.createTextNode(line.slice(lastIdx).replace(/\\\$/g, '$')));
    }
  }

  if (anyMath && typeof mathApi?.finishRenderMath === 'function') {
    try {
      mathApi.finishRenderMath();
    } catch (_) {}
  }
  return anyMath;
}

class ReadingAnnotatorController {
  constructor(app, plugin, mathApi = null) {
    this.app = app;
    this.plugin = plugin;
    this.mathApi = mathApi || {};
    this.activeSelectionCtx = null; // { view, file, section, selectedText, prefix, suffix, rect, existingMarkEl }
    this.editingNoteCtx = null;
    this.editingNoteColor = 'none';
    this.hoverMarkEl = null;
    this.hoverShowTimer = null;
    this.hoverHideTimer = null;
    this.summaryOpen = false;
    this.summaryFilter = 'all'; // 'all' | 'notes' | colorId
    this.selTimer = null;
    this._badgeTimer = null;
    this._toastTimer = null;
    this._mutating = false;
    this.undoStacks = new Map(); // filePath -> Array<{ before, after, scrollTop }>
    this.redoStacks = new Map();

    this.mountUI();
    this.bindEvents();
    this.scheduleSummaryBadgeUpdate();
  }

  mountUI() {
    document
      .querySelectorAll('.pc-annot-toolbar, .pc-note-popover, .pc-note-hover-card, .pc-summary-drawer, .pc-annot-toast')
      .forEach((n) => n.remove());

    this.toastEl = document.createElement('div');
    this.toastEl.className = 'pc-annot-toast pc-annot-ui';
    document.body.appendChild(this.toastEl);

    // 1. Floating Selection Pill Toolbar
    this.toolbarEl = document.createElement('div');
    this.toolbarEl.className = 'pc-annot-toolbar pc-annot-ui';
    this.toolbarEl.setAttribute('role', 'toolbar');
    this.toolbarEl.setAttribute('aria-label', '阅读标注工具栏');

    this.colorBtns = new Map();
    const colorGroup = document.createElement('div');
    colorGroup.className = 'pc-annot-colors';
    for (const c of HL_COLORS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pc-annot-color-btn';
      btn.dataset.color = c.id;
      btn.title = c.label;
      btn.setAttribute('aria-label', c.label);
      const dot = document.createElement('span');
      dot.className = 'pc-annot-color-dot';
      dot.style.backgroundColor = c.dot;
      btn.appendChild(dot);
      btn.addEventListener('pointerdown', (e) => e.preventDefault());
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.applyHighlight(c.id);
      });
      colorGroup.appendChild(btn);
      this.colorBtns.set(c.id, btn);
    }

    const sep1 = document.createElement('span');
    sep1.className = 'pc-annot-sep';

    this.boldBtn = this.makeToolBtn(ICON_BOLD, '重点加粗', () => this.applyInlineWrap('bold'));
    this.underlineBtn = this.makeToolBtn(ICON_UNDERLINE, '下划线', () => this.applyInlineWrap('underline'));
    this.noteBtn = this.makeToolBtn(ICON_NOTE, '写批注 / 想法', () => this.openNoteEditor());

    const sep2 = document.createElement('span');
    sep2.className = 'pc-annot-sep';

    this.copyBtn = this.makeToolBtn(ICON_COPY, '复制选中文本', () => this.copySelection());
    this.clearBtn = this.makeToolBtn(ICON_ERASER, '清除高亮与批注', () => this.clearAnnotation());
    this.clearBtn.classList.add('is-clear-btn');

    this.toolbarEl.append(
      colorGroup,
      sep1,
      this.boldBtn,
      this.underlineBtn,
      this.noteBtn,
      sep2,
      this.copyBtn,
      this.clearBtn
    );
    this.toolbarEl.addEventListener('pointerdown', (e) => e.stopPropagation());
    document.body.appendChild(this.toolbarEl);

    // 2. WeRead-style Inline Note Viewer / Editor Popover
    this.notePopEl = document.createElement('div');
    this.notePopEl.className = 'pc-note-popover pc-annot-ui';
    this.notePopEl.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.notePopEl.addEventListener('click', (e) => e.stopPropagation());

    this.noteHeaderEl = document.createElement('div');
    this.noteHeaderEl.className = 'pc-note-pop-header';
    this.noteQuoteEl = document.createElement('div');
    this.noteQuoteEl.className = 'pc-note-pop-quote';
    this.noteCloseBtn = document.createElement('button');
    this.noteCloseBtn.type = 'button';
    this.noteCloseBtn.className = 'pc-icon-mini-btn';
    this.noteCloseBtn.title = '关闭';
    this.noteCloseBtn.innerHTML = ICON_CLOSE;
    this.noteCloseBtn.addEventListener('click', () => this.hideNotePopover());
    this.noteHeaderEl.append(this.noteQuoteEl, this.noteCloseBtn);

    // Highlight background color selector inside Note Editor (includes "No Fill / Pure Note"!)
    this.noteColorRowEl = document.createElement('div');
    this.noteColorRowEl.className = 'pc-note-color-row';
    const colorLabel = document.createElement('span');
    colorLabel.className = 'pc-note-color-label';
    colorLabel.textContent = '底色';
    this.noteColorBtns = new Map();
    const colorOpts = [{ id: 'none', label: '纯批注（无荧光底色）', dot: null }, ...HL_COLORS];
    this.noteColorRowEl.appendChild(colorLabel);
    for (const opt of colorOpts) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pc-note-color-chip';
      if (opt.id === 'none') b.classList.add('is-none');
      b.title = opt.label;
      b.setAttribute('aria-label', opt.label);
      const d = document.createElement('span');
      d.className = 'pc-note-color-dot';
      if (opt.dot) d.style.backgroundColor = opt.dot;
      b.appendChild(d);
      b.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.setEditingNoteColor(opt.id);
      });
      this.noteColorRowEl.appendChild(b);
      this.noteColorBtns.set(opt.id, b);
    }

    this.noteInputEl = document.createElement('textarea');
    this.noteInputEl.className = 'pc-note-pop-input';
    this.noteInputEl.rows = 3;
    this.noteInputEl.placeholder = '写下理解、疑问或公式（支持 **加粗**、`代码`、$公式$ · Ctrl+Enter 保存）';
    this.noteInputEl.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        this.saveNoteFromPopover();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.hideNotePopover();
      }
    });

    this.noteFooterEl = document.createElement('div');
    this.noteFooterEl.className = 'pc-note-pop-footer';

    this.noteDelBtn = document.createElement('button');
    this.noteDelBtn.type = 'button';
    this.noteDelBtn.className = 'pc-note-btn is-danger';
    this.noteDelBtn.textContent = '删除批注';
    this.noteDelBtn.addEventListener('click', () => this.deleteNoteOnly());

    const footerRight = document.createElement('div');
    footerRight.className = 'pc-note-pop-actions';

    this.noteCancelBtn = document.createElement('button');
    this.noteCancelBtn.type = 'button';
    this.noteCancelBtn.className = 'pc-note-btn';
    this.noteCancelBtn.textContent = '取消';
    this.noteCancelBtn.addEventListener('click', () => this.hideNotePopover());

    this.noteSaveBtn = document.createElement('button');
    this.noteSaveBtn.type = 'button';
    this.noteSaveBtn.className = 'pc-note-btn is-primary';
    this.noteSaveBtn.textContent = '保存';
    this.noteSaveBtn.addEventListener('click', () => this.saveNoteFromPopover());

    footerRight.append(this.noteCancelBtn, this.noteSaveBtn);
    this.noteFooterEl.append(this.noteDelBtn, footerRight);
    this.notePopEl.append(this.noteHeaderEl, this.noteColorRowEl, this.noteInputEl, this.noteFooterEl);
    document.body.appendChild(this.notePopEl);

    // 2B. Lightweight Hover Preview Card for existing notes (hover to read, click to edit)
    this.hoverCardEl = document.createElement('div');
    this.hoverCardEl.className = 'pc-note-hover-card pc-annot-ui';
    this.hoverCardEl.addEventListener('pointerenter', () => {
      clearTimeout(this.hoverHideTimer);
    });
    this.hoverCardEl.addEventListener('pointerleave', () => {
      this.scheduleHideHoverCard();
    });
    this.hoverCardEl.addEventListener('pointerdown', (e) => e.stopPropagation());

    const hcHead = document.createElement('div');
    hcHead.className = 'pc-hover-card-head';
    const hcLeft = document.createElement('span');
    hcLeft.className = 'pc-hover-card-label';
    this.hoverDotEl = document.createElement('span');
    this.hoverDotEl.className = 'pc-hover-card-dot';
    const hcTag = document.createElement('span');
    hcTag.textContent = '批注';
    hcLeft.append(this.hoverDotEl, hcTag);

    const hcEditBtn = document.createElement('button');
    hcEditBtn.type = 'button';
    hcEditBtn.className = 'pc-hover-edit-btn';
    hcEditBtn.innerHTML = `${ICON_EDIT}<span>编辑</span>`;
    hcEditBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const targetMark = this.hoverMarkEl;
      this.hideHoverCard();
      if (targetMark?.isConnected) {
        this.openEditorForMarkEl(targetMark);
      }
    });
    hcHead.append(hcLeft, hcEditBtn);

    this.hoverBodyEl = document.createElement('div');
    this.hoverBodyEl.className = 'pc-hover-card-body';

    this.hoverCardEl.append(hcHead, this.hoverBodyEl);
    document.body.appendChild(this.hoverCardEl);

    // 3. Per-Note Annotations Summary Drawer
    this.summaryEl = document.createElement('div');
    this.summaryEl.className = 'pc-summary-drawer pc-annot-ui';
    this.summaryEl.addEventListener('pointerdown', (e) => e.stopPropagation());

    const sumHead = document.createElement('div');
    sumHead.className = 'pc-summary-header';
    const sumTitleWrap = document.createElement('div');
    sumTitleWrap.className = 'pc-summary-title-wrap';
    this.summaryTitleEl = document.createElement('span');
    this.summaryTitleEl.className = 'pc-summary-title';
    this.summaryTitleEl.textContent = '本篇标注';
    this.summaryCountEl = document.createElement('span');
    this.summaryCountEl.className = 'pc-summary-count';
    this.summaryCountEl.textContent = '0';
    sumTitleWrap.append(this.summaryTitleEl, this.summaryCountEl);

    const sumHeadActs = document.createElement('div');
    sumHeadActs.className = 'pc-summary-head-actions';
    this.summaryExportBtn = document.createElement('button');
    this.summaryExportBtn.type = 'button';
    this.summaryExportBtn.className = 'pc-summary-export-btn';
    this.summaryExportBtn.title = '复制本篇全部高亮与批注（Markdown 格式）';
    this.summaryExportBtn.textContent = '复制摘录';
    this.summaryExportBtn.addEventListener('click', () => this.exportSummaryToClipboard());

    const sumClose = document.createElement('button');
    sumClose.type = 'button';
    sumClose.className = 'pc-icon-mini-btn';
    sumClose.title = '关闭';
    sumClose.innerHTML = ICON_CLOSE;
    sumClose.addEventListener('click', () => this.closeSummaryDrawer());
    sumHeadActs.append(this.summaryExportBtn, sumClose);
    sumHead.append(sumTitleWrap, sumHeadActs);

    this.summaryFilterEl = document.createElement('div');
    this.summaryFilterEl.className = 'pc-summary-filters';
    this.buildFilterBar();

    this.summaryListEl = document.createElement('div');
    this.summaryListEl.className = 'pc-summary-list';

    this.summaryEl.append(sumHead, this.summaryFilterEl, this.summaryListEl);
    document.body.appendChild(this.summaryEl);
  }

  makeToolBtn(svgHtml, title, onClick) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pc-annot-tool-btn';
    btn.title = title;
    btn.setAttribute('aria-label', title);
    btn.innerHTML = svgHtml;
    btn.addEventListener('pointerdown', (e) => e.preventDefault());
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      onClick();
    });
    return btn;
  }

  buildFilterBar() {
    this.summaryFilterEl.replaceChildren();
    const makeChip = (id, label, dotColor) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pc-filter-chip';
      if (this.summaryFilter === id) b.classList.add('is-active');
      if (dotColor) {
        const d = document.createElement('span');
        d.className = 'pc-filter-dot';
        d.style.backgroundColor = dotColor;
        b.appendChild(d);
        b.title = label;
        b.classList.add('is-color-chip');
      } else {
        b.textContent = label;
      }
      b.addEventListener('click', () => {
        this.summaryFilter = id;
        this.buildFilterBar();
        this.renderSummaryList();
      });
      return b;
    };

    this.summaryFilterEl.append(
      makeChip('all', '全部', null),
      makeChip('notes', '批注', null),
      ...HL_COLORS.map((c) => makeChip(c.id, c.label, c.dot))
    );
  }

  bindEvents() {
    this.onMouseUp = (e) => {
      if (e.target instanceof Element && e.target.closest('.pc-annot-ui')) return;
      clearTimeout(this.selTimer);
      this.selTimer = setTimeout(() => this.inspectSelection(e), 30);
    };

    this.onKeyUp = (e) => {
      if (e.key === 'Escape') {
        this.hideToolbar();
        this.hideNotePopover();
        if (this.summaryOpen) this.closeSummaryDrawer();
        return;
      }
      if (e.shiftKey && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
        clearTimeout(this.selTimer);
        this.selTimer = setTimeout(() => this.inspectSelection(null), 50);
      }
    };

    this.onPointerDownDoc = (e) => {
      if (e.target instanceof Element && e.target.closest('.pc-annot-ui')) return;
      if (e.target instanceof Element && e.target.closest('.apple-top-annot-btn')) return;
      this.hideToolbar();
      this.hideNotePopover();
      if (this.summaryOpen) this.closeSummaryDrawer();
    };

    this.onClickDoc = (e) => {
      if (!(e.target instanceof Element)) return;
      if (e.target.closest('.pc-annot-ui')) return;

      const sel = window.getSelection();
      if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) return;

      const markEl = e.target.closest('.markdown-preview-view mark, .markdown-preview-view u.pc-u');
      if (!markEl) return;
      if (markEl.closest('pre, code, .gpt-dil-card-host, .block-language-viz, .prism-container')) return;

      const view = this.getActiveReadingViewForNode(markEl);
      if (!view || !view.file) return;

      const section = this.findSectionForNode(view, markEl);
      if (!section) return;

      e.stopPropagation();
      const rect = markEl.getBoundingClientRect();
      this.activeSelectionCtx = {
        view,
        file: view.file,
        section,
        selectedText: normalizeWs(markEl.textContent || '').trim(),
        prefix: '',
        suffix: '',
        rect,
        existingMarkEl: markEl,
        copyOnly: false
      };

      const curColor = markEl.tagName === 'U' ? 'underline' : detectColorFromMarkEl(markEl);
      this.showToolbarAt(rect, false, curColor, true);

      const noteText = markEl.getAttribute('data-note');
      if (noteText && noteText.trim()) {
        this.openNoteEditor(unescapeHtmlAttr(noteText));
      }
    };

    this.onScrollCapture = (e) => {
      if (e.target instanceof Element && e.target.closest('.pc-annot-ui')) return;
      if (this.toolbarEl.classList.contains('is-visible')) this.hideToolbar();
      if (this.notePopEl.classList.contains('is-visible')) this.hideNotePopover();
      this.hideHoverCard();
    };

    this.onPointerOverDoc = (e) => {
      if (!(e.target instanceof Element)) return;
      const markEl = e.target.closest('.markdown-preview-view mark.pc-has-note[data-note]');
      if (!markEl) return;
      if (this.notePopEl.classList.contains('is-visible')) return;
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) return;

      clearTimeout(this.hoverHideTimer);
      if (this.hoverMarkEl === markEl && this.hoverCardEl.classList.contains('is-visible')) return;
      clearTimeout(this.hoverShowTimer);
      this.hoverShowTimer = setTimeout(() => {
        if (markEl.isConnected && !this.notePopEl.classList.contains('is-visible')) {
          this.showHoverCardForMark(markEl);
        }
      }, 150);
    };

    this.onPointerOutDoc = (e) => {
      if (!(e.target instanceof Element)) return;
      const fromMark = e.target.closest('.markdown-preview-view mark.pc-has-note[data-note]');
      if (!fromMark) return;
      const rel = e.relatedTarget instanceof Element ? e.relatedTarget : null;
      if (rel && (fromMark.contains(rel) || this.hoverCardEl.contains(rel))) return;
      clearTimeout(this.hoverShowTimer);
      this.scheduleHideHoverCard();
    };

    this.onKeyDownDoc = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      const isUndo = key === 'z' && !e.shiftKey;
      const isRedo = (key === 'z' && e.shiftKey) || (key === 'y' && !e.shiftKey);
      if (!isUndo && !isRedo) return;

      // Never intercept inside text inputs, textareas, or CodeMirror editors
      const active = document.activeElement;
      if (
        active instanceof HTMLElement &&
        (active.tagName === 'INPUT' ||
          active.tagName === 'TEXTAREA' ||
          active.isContentEditable ||
          active.closest('.cm-editor, .pc-note-popover'))
      ) {
        return;
      }

      const mdView = this.getActiveMainMarkdownView();
      if (!mdView || mdView.getMode?.() !== 'preview' || !mdView.file) return;

      const filePath = mdView.file.path;
      const stack = isUndo ? this.undoStacks.get(filePath) : this.redoStacks.get(filePath);
      if (!stack || !stack.length) return;

      e.preventDefault();
      e.stopPropagation();
      if (isUndo) this.undoLastAnnotation(mdView);
      else this.redoLastAnnotation(mdView);
    };

    document.addEventListener('mouseup', this.onMouseUp, true);
    document.addEventListener('keydown', this.onKeyDownDoc, true);
    document.addEventListener('keyup', this.onKeyUp, true);
    document.addEventListener('pointerdown', this.onPointerDownDoc, true);
    document.addEventListener('click', this.onClickDoc, true);
    document.addEventListener('scroll', this.onScrollCapture, true);
    document.addEventListener('pointerover', this.onPointerOverDoc, true);
    document.addEventListener('pointerout', this.onPointerOutDoc, true);
  }

  setEditingNoteColor(colorId) {
    this.editingNoteColor = colorId || 'none';
    for (const [id, btn] of this.noteColorBtns.entries()) {
      btn.classList.toggle('is-active', id === this.editingNoteColor);
    }
  }

  showHoverCardForMark(markEl) {
    const rawNote = unescapeHtmlAttr(markEl.getAttribute('data-note') || '').trim();
    if (!rawNote) return;

    this.hoverMarkEl = markEl;
    const color = detectColorFromMarkEl(markEl);
    const colorObj = HL_COLORS.find((c) => c.id === color);
    this.hoverDotEl.style.backgroundColor = colorObj ? colorObj.dot : 'var(--gpt-rail-dot, #d97757)';

    renderNoteRichText(this.hoverBodyEl, rawNote, this.mathApi);

    this.hoverCardEl.classList.add('is-visible');
    const rect = markEl.getBoundingClientRect();
    const cRect = this.hoverCardEl.getBoundingClientRect();
    const w = cRect.width || 270;
    const h = cRect.height || 86;

    let left = rect.left + rect.width / 2 - w / 2;
    left = Math.max(12, Math.min(window.innerWidth - w - 12, left));
    let top = rect.top - h - 10;
    if (top < 54) top = rect.bottom + 10;

    this.hoverCardEl.style.left = `${Math.round(left)}px`;
    this.hoverCardEl.style.top = `${Math.round(top)}px`;
  }

  scheduleHideHoverCard() {
    clearTimeout(this.hoverHideTimer);
    this.hoverHideTimer = setTimeout(() => this.hideHoverCard(), 180);
  }

  hideHoverCard() {
    clearTimeout(this.hoverShowTimer);
    clearTimeout(this.hoverHideTimer);
    this.hoverCardEl?.classList.remove('is-visible');
    this.hoverMarkEl = null;
  }

  openEditorForMarkEl(markEl) {
    const view = this.getActiveReadingViewForNode(markEl);
    if (!view || !view.file) return;
    const section = this.findSectionForNode(view, markEl);
    if (!section) return;

    const rect = markEl.getBoundingClientRect();
    this.activeSelectionCtx = {
      view,
      file: view.file,
      section,
      selectedText: normalizeWs(markEl.textContent || '').trim(),
      prefix: '',
      suffix: '',
      rect,
      existingMarkEl: markEl,
      copyOnly: false
    };
    const noteText = unescapeHtmlAttr(markEl.getAttribute('data-note') || '');
    this.openNoteEditor(noteText);
  }

  getActiveReadingViewForNode(node) {
    const el = node instanceof Element ? node : node?.parentElement;
    if (!el) return null;
    const previewEl = el.closest('.markdown-preview-view');
    if (!previewEl) return null;

    const leaves = this.app.workspace.getLeavesOfType('markdown');
    for (const leaf of leaves) {
      const v = leaf.view;
      if (v && v.getMode?.() === 'preview' && v.containerEl?.contains(previewEl)) {
        return v;
      }
    }
    return null;
  }

  getActiveMainMarkdownView() {
    const leaves = this.app.workspace.getLeavesOfType('markdown');
    for (const l of leaves) {
      if (l.containerEl?.offsetParent !== null) return l.view;
    }
    return leaves[0]?.view || null;
  }

  findSectionForNode(view, node) {
    const el = node instanceof Element ? node : node?.parentElement;
    if (!el) return null;
    const secs = view?.previewMode?.renderer?.sections;
    if (!Array.isArray(secs)) return null;
    for (let i = 0; i < secs.length; i++) {
      const s = secs[i];
      if (s?.el && s.el.contains(el)) return s;
    }
    return null;
  }

  inspectSelection() {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;

    const rawSel = sel.toString();
    if (!rawSel || !rawSel.trim()) return;

    const range = sel.getRangeAt(0);
    const view = this.getActiveReadingViewForNode(range.commonAncestorContainer);
    // Reading Mode ONLY (as requested by user!)
    if (!view || !view.file) return;

    const startEl = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
    const endEl = range.endContainer instanceof Element ? range.endContainer : range.endContainer.parentElement;
    if (!startEl || !endEl) return;

    const blockedSel =
      'pre, code, .metadata-container, .gpt-conv-meta-bar, .gpt-dil-card-host, .block-language-viz, .prism-container, .document-search-container, .pc-annot-ui';
    const inBlocked = Boolean(startEl.closest(blockedSel) || endEl.closest(blockedSel));
    const inMath = Boolean(startEl.closest('mjx-container') || endEl.closest('mjx-container'));

    const startSec = this.findSectionForNode(view, startEl);
    const endSec = this.findSectionForNode(view, endEl);
    const crossSection = !startSec || !endSec || startSec !== endSec;

    const rect = range.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) return;

    const existingMarkEl =
      startEl.closest('mark, u.pc-u') && startEl.closest('mark, u.pc-u') === endEl.closest('mark, u.pc-u')
        ? startEl.closest('mark, u.pc-u')
        : null;

    const copyOnly = inBlocked || inMath || crossSection;
    let ctxText = { selected: rawSel.trim(), prefix: '', suffix: '' };
    if (!copyOnly && startSec) {
      ctxText = getVisibleContextAroundRange(startSec.el, range);
    }

    this.activeSelectionCtx = {
      view,
      file: view.file,
      section: startSec,
      selectedText: ctxText.selected || rawSel.trim(),
      prefix: ctxText.prefix,
      suffix: ctxText.suffix,
      rect,
      existingMarkEl,
      copyOnly
    };

    const curColor = existingMarkEl
      ? existingMarkEl.tagName === 'U'
        ? 'underline'
        : detectColorFromMarkEl(existingMarkEl)
      : null;

    this.showToolbarAt(rect, copyOnly, curColor, Boolean(existingMarkEl));
  }

  showToolbarAt(rect, copyOnly, activeColor, hasExisting) {
    this.toolbarEl.classList.toggle('is-copy-only', Boolean(copyOnly));
    this.clearBtn.style.display = hasExisting ? '' : 'none';
    for (const [id, btn] of this.colorBtns.entries()) {
      btn.classList.toggle('is-active', id === activeColor);
    }

    this.toolbarEl.classList.add('is-visible');
    const tbRect = this.toolbarEl.getBoundingClientRect();
    const tbW = tbRect.width || 240;
    const tbH = tbRect.height || 36;

    let left = rect.left + rect.width / 2 - tbW / 2;
    left = Math.max(12, Math.min(window.innerWidth - tbW - 12, left));

    let top = rect.top - tbH - 10;
    if (top < 54) top = rect.bottom + 10;

    this.toolbarEl.style.left = `${Math.round(left)}px`;
    this.toolbarEl.style.top = `${Math.round(top)}px`;
  }

  hideToolbar() {
    this.toolbarEl.classList.remove('is-visible');
  }

  hideNotePopover() {
    this.notePopEl.classList.remove('is-visible');
    this.editingNoteCtx = null;
  }

  copySelection() {
    const text = this.activeSelectionCtx?.selectedText || window.getSelection()?.toString() || '';
    if (text && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    this.hideToolbar();
    window.getSelection()?.removeAllRanges();
  }

  /**
   * Locate an existing rendered `<mark>` or `<u class="pc-u">` inside its section's Markdown source.
   */
  findExistingMarkInBlock(blockSrc, sectionEl, markEl) {
    const allMarks = Array.from(sectionEl.querySelectorAll('mark, u.pc-u'));
    const targetText = normalizeWs(markEl.textContent || '').trim();

    let occIdx = 0;
    for (const m of allMarks) {
      if (m === markEl) break;
      if (normalizeWs(m.textContent || '').trim() === targetText) occIdx++;
    }

    const TAG_RE =
      /<mark\b([^>]*)>([\s\S]*?)<\/mark>|<u\b[^>]*class="[^"]*pc-u[^"]*"[^>]*>([\s\S]*?)<\/u>|==([^\n=][\s\S]*?)==/g;
    let match;
    let seen = 0;
    while ((match = TAG_RE.exec(blockSrc)) !== null) {
      const inner = match[2] ?? match[3] ?? match[4] ?? '';
      const plain = normalizeWs(buildSourceTextMap(inner).plain).trim();
      if (plain === targetText) {
        if (seen === occIdx) {
          const attrs = match[1] || '';
          const noteMatch = attrs.match(/data-note="([^"]*)"/);
          const clsMatch = attrs.match(/class="([^"]*)"/);
          return {
            start: match.index,
            end: match.index + match[0].length,
            inner,
            type: match[2] !== undefined ? 'mark' : match[3] !== undefined ? 'underline' : 'eq',
            color: match[2] !== undefined ? detectColorFromClassStr(clsMatch?.[1] || '') : match[3] !== undefined ? 'underline' : 'yellow',
            note: noteMatch ? unescapeHtmlAttr(noteMatch[1]) : ''
          };
        }
        seen++;
      }
    }
    return null;
  }

  showToast(msg) {
    if (!this.toastEl) return;
    clearTimeout(this._toastTimer);
    this.toastEl.textContent = msg;
    this.toastEl.classList.add('is-visible');
    this._toastTimer = setTimeout(() => {
      this.toastEl?.classList.remove('is-visible');
    }, 1250);
  }

  pushUndoEntry(filePath, before, after, scrollTop) {
    if (!filePath || before === after) return;
    let stack = this.undoStacks.get(filePath);
    if (!stack) {
      stack = [];
      this.undoStacks.set(filePath, stack);
    }
    stack.push({ before, after, scrollTop });
    if (stack.length > 50) stack.shift();
    this.redoStacks.set(filePath, []);
  }

  async undoLastAnnotation(mdView) {
    if (this._mutating || !mdView?.file) return false;
    const file = mdView.file;
    const stack = this.undoStacks.get(file.path);
    if (!stack || !stack.length) return false;

    const previewEl = mdView.previewMode?.renderer?.previewEl;
    const entry = stack.pop();
    this._mutating = true;
    let applied = false;
    try {
      await this.app.vault.process(file, (content) => {
        if (content !== entry.after) return content;
        applied = true;
        return entry.before;
      });
      if (applied) {
        let rStack = this.redoStacks.get(file.path);
        if (!rStack) {
          rStack = [];
          this.redoStacks.set(file.path, rStack);
        }
        rStack.push(entry);
        if (rStack.length > 50) rStack.shift();

        const targetScroll = previewEl ? previewEl.scrollTop : entry.scrollTop;
        if (previewEl && typeof targetScroll === 'number') {
          const restore = () => {
            if (Math.abs(previewEl.scrollTop - targetScroll) > 6) previewEl.scrollTop = targetScroll;
          };
          requestAnimationFrame(restore);
          setTimeout(restore, 90);
        }
        this.hideToolbar();
        this.hideNotePopover();
        this.hideHoverCard();
        this.showToast('已撤回标注');
      } else {
        this.showToast('文档已被手动修改，无法撤回');
      }
    } finally {
      this._mutating = false;
    }
    if (applied) {
      this.scheduleSummaryBadgeUpdate();
      if (this.summaryOpen) setTimeout(() => this.renderSummaryList(), 120);
    }
    return applied;
  }

  async redoLastAnnotation(mdView) {
    if (this._mutating || !mdView?.file) return false;
    const file = mdView.file;
    const rStack = this.redoStacks.get(file.path);
    if (!rStack || !rStack.length) return false;

    const previewEl = mdView.previewMode?.renderer?.previewEl;
    const entry = rStack.pop();
    this._mutating = true;
    let applied = false;
    try {
      await this.app.vault.process(file, (content) => {
        if (content !== entry.before) return content;
        applied = true;
        return entry.after;
      });
      if (applied) {
        let uStack = this.undoStacks.get(file.path);
        if (!uStack) {
          uStack = [];
          this.undoStacks.set(file.path, uStack);
        }
        uStack.push(entry);
        if (uStack.length > 50) uStack.shift();

        const targetScroll = previewEl ? previewEl.scrollTop : entry.scrollTop;
        if (previewEl && typeof targetScroll === 'number') {
          const restore = () => {
            if (Math.abs(previewEl.scrollTop - targetScroll) > 6) previewEl.scrollTop = targetScroll;
          };
          requestAnimationFrame(restore);
          setTimeout(restore, 90);
        }
        this.hideToolbar();
        this.hideNotePopover();
        this.hideHoverCard();
        this.showToast('已重做标注');
      }
    } finally {
      this._mutating = false;
    }
    if (applied) {
      this.scheduleSummaryBadgeUpdate();
      if (this.summaryOpen) setTimeout(() => this.renderSummaryList(), 120);
    }
    return applied;
  }

  async mutateActiveSection(transformFn) {
    const ctx = this.activeSelectionCtx;
    if (!ctx || !ctx.file || !ctx.section || ctx.copyOnly || this._mutating) return false;

    const previewEl = ctx.view?.previewMode?.renderer?.previewEl;
    const savedScroll = previewEl ? previewEl.scrollTop : null;
    const lineStart =
      typeof ctx.section.lineStart === 'number' ? ctx.section.lineStart : ctx.section.start?.line;
    const lineEnd =
      typeof ctx.section.lineEnd === 'number' ? ctx.section.lineEnd : ctx.section.end?.line;
    if (typeof lineStart !== 'number' || typeof lineEnd !== 'number') return false;

    this._mutating = true;
    let changed = false;
    let beforeFull = null;
    let afterFull = null;
    try {
      await this.app.vault.process(ctx.file, (content) => {
        const lines = content.split('\n');
        const safeStart = Math.max(0, Math.min(lines.length - 1, lineStart));
        const safeEnd = Math.max(safeStart, Math.min(lines.length - 1, lineEnd));
        const blockSrc = lines.slice(safeStart, safeEnd + 1).join('\n');

        const nextBlock = transformFn(blockSrc, ctx);
        if (typeof nextBlock !== 'string' || nextBlock === blockSrc) return content;

        changed = true;
        beforeFull = content;
        lines.splice(safeStart, safeEnd - safeStart + 1, ...nextBlock.split('\n'));
        afterFull = lines.join('\n');
        return afterFull;
      });

      if (changed && beforeFull !== null && afterFull !== null) {
        this.pushUndoEntry(ctx.file.path, beforeFull, afterFull, savedScroll);
      }

      if (changed && previewEl && savedScroll !== null) {
        const restore = () => {
          if (Math.abs(previewEl.scrollTop - savedScroll) > 6) {
            previewEl.scrollTop = savedScroll;
          }
        };
        requestAnimationFrame(restore);
        setTimeout(restore, 90);
      }
    } catch (err) {
      console.error('[pure-capsule-companion] Annotation write failed:', err);
    } finally {
      this._mutating = false;
    }

    if (changed) {
      this.scheduleSummaryBadgeUpdate();
      if (this.summaryOpen) setTimeout(() => this.renderSummaryList(), 120);
    }
    return changed;
  }

  async applyHighlight(colorId) {
    const ok = await this.mutateActiveSection((blockSrc, ctx) => {
      if (ctx.existingMarkEl) {
        const found = this.findExistingMarkInBlock(blockSrc, ctx.section.el, ctx.existingMarkEl);
        if (found) {
          const replacement = buildMarkTag(found.inner, colorId, found.note);
          return blockSrc.slice(0, found.start) + replacement + blockSrc.slice(found.end);
        }
      }

      const span = findSelectionSpanInBlock(blockSrc, ctx.selectedText, ctx.prefix, ctx.suffix);
      if (!span) return blockSrc;

      const rawInner = blockSrc.slice(span.srcStart, span.srcEnd);
      const replacement = buildMarkTag(rawInner, colorId, '');
      return blockSrc.slice(0, span.srcStart) + replacement + blockSrc.slice(span.srcEnd);
    });

    if (ok) {
      window.getSelection()?.removeAllRanges();
      this.hideToolbar();
      this.hideNotePopover();
    }
  }

  async applyInlineWrap(kind) {
    const ok = await this.mutateActiveSection((blockSrc, ctx) => {
      if (ctx.existingMarkEl && kind === 'underline' && ctx.existingMarkEl.tagName === 'U') {
        const found = this.findExistingMarkInBlock(blockSrc, ctx.section.el, ctx.existingMarkEl);
        if (found) {
          return blockSrc.slice(0, found.start) + found.inner + blockSrc.slice(found.end);
        }
      }

      const span = findSelectionSpanInBlock(blockSrc, ctx.selectedText, ctx.prefix, ctx.suffix);
      if (!span) return blockSrc;

      const rawInner = blockSrc.slice(span.srcStart, span.srcEnd);
      let replacement = rawInner;
      if (kind === 'bold') {
        if (rawInner.startsWith('**') && rawInner.endsWith('**')) {
          replacement = rawInner.slice(2, -2);
        } else {
          replacement = `**${rawInner}**`;
        }
      } else if (kind === 'underline') {
        replacement = `<u class="pc-u">${rawInner}</u>`;
      }
      return blockSrc.slice(0, span.srcStart) + replacement + blockSrc.slice(span.srcEnd);
    });

    if (ok) {
      window.getSelection()?.removeAllRanges();
      this.hideToolbar();
    }
  }

  async clearAnnotation() {
    const ok = await this.mutateActiveSection((blockSrc, ctx) => {
      if (!ctx.existingMarkEl) return blockSrc;
      const found = this.findExistingMarkInBlock(blockSrc, ctx.section.el, ctx.existingMarkEl);
      if (!found) return blockSrc;
      return blockSrc.slice(0, found.start) + found.inner + blockSrc.slice(found.end);
    });

    if (ok) {
      window.getSelection()?.removeAllRanges();
      this.hideToolbar();
      this.hideNotePopover();
    }
  }

  openNoteEditor(existingNoteText = null) {
    const ctx = this.activeSelectionCtx;
    if (!ctx || ctx.copyOnly) return;

    this.hideHoverCard();
    this.editingNoteCtx = Object.assign({}, ctx);
    const quote = ctx.selectedText.length > 42 ? ctx.selectedText.slice(0, 42) + '…' : ctx.selectedText;
    this.noteQuoteEl.textContent = `“${quote}”`;

    const initColor = ctx.existingMarkEl
      ? ctx.existingMarkEl.tagName === 'U'
        ? 'none'
        : detectColorFromMarkEl(ctx.existingMarkEl)
      : 'none';
    this.setEditingNoteColor(initColor);

    const initNote =
      existingNoteText !== null
        ? existingNoteText
        : ctx.existingMarkEl?.getAttribute('data-note')
          ? unescapeHtmlAttr(ctx.existingMarkEl.getAttribute('data-note'))
          : '';
    this.noteInputEl.value = initNote;
    this.noteDelBtn.style.display = initNote ? '' : 'none';

    this.notePopEl.classList.add('is-visible');
    const popRect = this.notePopEl.getBoundingClientRect();
    const popW = popRect.width || 306;
    const popH = popRect.height || 195;

    let left = ctx.rect.left + ctx.rect.width / 2 - popW / 2;
    left = Math.max(12, Math.min(window.innerWidth - popW - 12, left));
    let top = ctx.rect.bottom + 12;
    if (top + popH > window.innerHeight - 16) {
      top = Math.max(54, ctx.rect.top - popH - 12);
    }

    this.notePopEl.style.left = `${Math.round(left)}px`;
    this.notePopEl.style.top = `${Math.round(top)}px`;
    this.hideToolbar();
    setTimeout(() => {
      this.noteInputEl.focus();
      this.noteInputEl.setSelectionRange(this.noteInputEl.value.length, this.noteInputEl.value.length);
    }, 20);
  }

  async saveNoteFromPopover() {
    const noteText = this.noteInputEl.value.trim();
    if (!this.editingNoteCtx) return;

    const chosenColor = this.editingNoteColor || 'none';
    this.activeSelectionCtx = this.editingNoteCtx;
    const ok = await this.mutateActiveSection((blockSrc, ctx) => {
      if (ctx.existingMarkEl) {
        const found = this.findExistingMarkInBlock(blockSrc, ctx.section.el, ctx.existingMarkEl);
        if (found) {
          if (!noteText && chosenColor === 'none') {
            return blockSrc.slice(0, found.start) + found.inner + blockSrc.slice(found.end);
          }
          const replacement = buildMarkTag(found.inner, chosenColor, noteText);
          return blockSrc.slice(0, found.start) + replacement + blockSrc.slice(found.end);
        }
      }
      if (!noteText && chosenColor === 'none') return blockSrc;
      const span = findSelectionSpanInBlock(blockSrc, ctx.selectedText, ctx.prefix, ctx.suffix);
      if (!span) return blockSrc;
      const rawInner = blockSrc.slice(span.srcStart, span.srcEnd);
      const replacement = buildMarkTag(rawInner, chosenColor, noteText);
      return blockSrc.slice(0, span.srcStart) + replacement + blockSrc.slice(span.srcEnd);
    });

    if (ok) {
      window.getSelection()?.removeAllRanges();
      this.hideNotePopover();
    }
  }

  async deleteNoteOnly() {
    if (!this.editingNoteCtx?.existingMarkEl) {
      this.hideNotePopover();
      return;
    }
    this.activeSelectionCtx = this.editingNoteCtx;
    const ok = await this.mutateActiveSection((blockSrc, ctx) => {
      const found = this.findExistingMarkInBlock(blockSrc, ctx.section.el, ctx.existingMarkEl);
      if (!found) return blockSrc;
      if (found.color === 'none') {
        return blockSrc.slice(0, found.start) + found.inner + blockSrc.slice(found.end);
      }
      const replacement = buildMarkTag(found.inner, found.color, '');
      return blockSrc.slice(0, found.start) + replacement + blockSrc.slice(found.end);
    });
    if (ok) this.hideNotePopover();
  }

  /* ========================================================================
     Per-Note Annotation Summary Drawer
     ======================================================================== */
  toggleSummaryDrawer() {
    if (this.summaryOpen) this.closeSummaryDrawer();
    else this.openSummaryDrawer();
  }

  async openSummaryDrawer() {
    this.hideToolbar();
    this.hideNotePopover();
    this.summaryOpen = true;
    this.summaryEl.classList.add('is-open');
    await this.renderSummaryList();
  }

  closeSummaryDrawer() {
    this.summaryOpen = false;
    this.summaryEl.classList.remove('is-open');
  }

  scheduleSummaryBadgeUpdate() {
    clearTimeout(this._badgeTimer);
    this._badgeTimer = setTimeout(() => this.updateTopBadge(), 160);
  }

  async updateTopBadge() {
    const btn = document.querySelector('.apple-top-annot-btn');
    if (!btn) return;
    const mdView = this.getActiveMainMarkdownView();
    const file = mdView?.file;
    if (!file) {
      btn.dataset.count = '';
      btn.classList.remove('has-items');
      return;
    }
    try {
      const raw = await this.app.vault.cachedRead(file);
      const list = parseAllAnnotations(raw);
      btn.dataset.count = list.length > 0 ? String(list.length) : '';
      btn.classList.toggle('has-items', list.length > 0);
    } catch (_) {
      btn.dataset.count = '';
      btn.classList.remove('has-items');
    }
  }

  async renderSummaryList() {
    const mdView = this.getActiveMainMarkdownView();
    const file = mdView?.file;
    if (!file) {
      this.summaryCountEl.textContent = '0';
      this.summaryListEl.innerHTML = `<div class="pc-summary-empty">请先打开一篇笔记</div>`;
      return;
    }

    const raw = await this.app.vault.cachedRead(file);
    const all = parseAllAnnotations(raw);
    this.summaryCountEl.textContent = String(all.length);

    const filtered = all.filter((item) => {
      if (this.summaryFilter === 'all') return true;
      if (this.summaryFilter === 'notes') return Boolean(item.note);
      return item.color === this.summaryFilter;
    });

    this.summaryListEl.replaceChildren();
    if (!filtered.length) {
      const empty = document.createElement('div');
      empty.className = 'pc-summary-empty';
      empty.textContent =
        all.length === 0
          ? '阅读模式下划选任意文字，即可实时荧光高亮或写批注'
          : '当前筛选条件下暂无标注';
      this.summaryListEl.appendChild(empty);
      return;
    }

    for (const item of filtered) {
      const card = document.createElement('div');
      card.className = `pc-summary-item is-color-${item.color}`;

      const bar = document.createElement('span');
      bar.className = 'pc-summary-color-bar';

      const body = document.createElement('div');
      body.className = 'pc-summary-item-body';

      const quote = document.createElement('div');
      quote.className = 'pc-summary-item-text';
      quote.textContent = item.plainText || item.text;
      body.appendChild(quote);

      if (item.note) {
        const noteBox = document.createElement('div');
        noteBox.className = 'pc-summary-item-note';
        renderNoteRichText(noteBox, item.note, this.mathApi);
        body.appendChild(noteBox);
      }

      const metaRow = document.createElement('div');
      metaRow.className = 'pc-summary-item-meta';
      const loc = document.createElement('span');
      loc.className = 'pc-summary-item-loc';
      loc.textContent = item.heading ? `${item.heading} · 第 ${item.line + 1} 行` : `第 ${item.line + 1} 行`;

      const acts = document.createElement('div');
      acts.className = 'pc-summary-item-acts';

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'pc-icon-mini-btn';
      delBtn.title = '移除此条标注';
      delBtn.innerHTML = ICON_TRASH;
      delBtn.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        await this.removeAnnotationBySpan(file, item);
      });

      acts.appendChild(delBtn);
      metaRow.append(loc, acts);
      body.appendChild(metaRow);

      card.append(bar, body);
      card.addEventListener('click', () => this.jumpToAnnotation(mdView, item));
      this.summaryListEl.appendChild(card);
    }
  }

  async removeAnnotationBySpan(file, item) {
    if (!file || !item) return;
    let beforeFull = null;
    let afterFull = null;
    await this.app.vault.process(file, (content) => {
      if (content.slice(item.absStart, item.absEnd) === item.raw) {
        beforeFull = content;
        afterFull = content.slice(0, item.absStart) + item.text + content.slice(item.absEnd);
        return afterFull;
      }
      const idx = content.indexOf(item.raw);
      if (idx >= 0) {
        beforeFull = content;
        afterFull = content.slice(0, idx) + item.text + content.slice(idx + item.raw.length);
        return afterFull;
      }
      return content;
    });
    if (beforeFull !== null && afterFull !== null) {
      this.pushUndoEntry(file.path, beforeFull, afterFull, null);
    }
    this.scheduleSummaryBadgeUpdate();
    await this.renderSummaryList();
  }

  jumpToAnnotation(mdView, item) {
    if (!mdView) return;
    if (mdView.getMode?.() === 'preview') {
      mdView.previewMode?.renderer?.applyScroll?.(item.line, { highlight: true, center: true });
      setTimeout(() => {
        const marks = mdView.previewMode?.renderer?.previewEl?.querySelectorAll('mark, u.pc-u') || [];
        for (const m of marks) {
          if (normalizeWs(m.textContent || '').trim() === item.plainText) {
            m.classList.remove('pc-flash-pulse');
            void m.offsetWidth;
            m.classList.add('pc-flash-pulse');
            setTimeout(() => m.classList.remove('pc-flash-pulse'), 1100);
            break;
          }
        }
      }, 120);
    } else if (mdView.editor) {
      mdView.editor.setCursor({ line: item.line, ch: 0 });
      mdView.editor.scrollIntoView({ from: { line: item.line, ch: 0 }, to: { line: item.line, ch: 0 } }, true);
    }
  }

  async exportSummaryToClipboard() {
    const mdView = this.getActiveMainMarkdownView();
    const file = mdView?.file;
    if (!file) return;
    const raw = await this.app.vault.cachedRead(file);
    const list = parseAllAnnotations(raw);
    if (!list.length) return;

    const out = [`## ${file.basename} · 标注摘录（共 ${list.length} 条）`, ''];
    for (const item of list) {
      out.push(`> ${item.plainText}`);
      if (item.note) out.push(`- 批注：${item.note}`);
      out.push('');
    }
    try {
      await navigator.clipboard.writeText(out.join('\n').trim());
      const prev = this.summaryExportBtn.textContent;
      this.summaryExportBtn.textContent = '已复制 ✓';
      setTimeout(() => {
        this.summaryExportBtn.textContent = prev;
      }, 1400);
    } catch (_) {}
  }

  destroy() {
    clearTimeout(this.selTimer);
    clearTimeout(this._badgeTimer);
    clearTimeout(this._toastTimer);
    clearTimeout(this.hoverShowTimer);
    clearTimeout(this.hoverHideTimer);
    document.removeEventListener('mouseup', this.onMouseUp, true);
    document.removeEventListener('keydown', this.onKeyDownDoc, true);
    document.removeEventListener('keyup', this.onKeyUp, true);
    document.removeEventListener('pointerdown', this.onPointerDownDoc, true);
    document.removeEventListener('click', this.onClickDoc, true);
    document.removeEventListener('scroll', this.onScrollCapture, true);
    document.removeEventListener('pointerover', this.onPointerOverDoc, true);
    document.removeEventListener('pointerout', this.onPointerOutDoc, true);
    this.toolbarEl?.remove();
    this.notePopEl?.remove();
    this.hoverCardEl?.remove();
    this.summaryEl?.remove();
    this.toastEl?.remove();
  }
}

module.exports = {
  ReadingAnnotatorController,
  ICON_HIGHLIGHTER,
  parseAllAnnotations
};
