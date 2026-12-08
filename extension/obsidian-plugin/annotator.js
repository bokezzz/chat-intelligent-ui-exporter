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
const ICON_QUESTION = `<svg viewBox="0 0 16 16" width="13.5" height="13.5" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="6.1"/><path d="M6.1 6.3a2 2 0 0 1 3.7.9c0 1.2-1.8 1.6-1.8 2.6"/><circle cx="8" cy="11.9" r="0.65" fill="currentColor" stroke="none"/></svg>`;
const ICON_SPARKLE = `<svg viewBox="0 0 16 16" width="12.5" height="12.5" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2.2 9.4 6.2 13.4 7.6 9.4 9 8 13 6.6 9 2.6 7.6 6.6 6.2 8 2.2Z"/></svg>`;
const ICON_SEND = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M8 12.5V3.5"/><path d="m4.2 7.2 3.8-3.7 3.8 3.7"/></svg>`;
const ICON_STOP = `<svg viewBox="0 0 16 16" width="11" height="11" fill="currentColor"><rect x="3.5" y="3.5" width="9" height="9" rx="2"/></svg>`;
const ICON_IMAGE = `<svg viewBox="0 0 16 16" width="13.5" height="13.5" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"><rect x="2.2" y="2.8" width="11.6" height="10.4" rx="2"/><circle cx="5.8" cy="6.2" r="1.1"/><path d="m2.5 11.2 3.2-3.1 2.4 2.3 1.9-1.8 3.5 3.2"/></svg>`;

const CARD_QA_SHADOW_CSS = `
mark.pc-card-qa {
  background: transparent;
  color: inherit;
  padding: 0 1px;
  border-radius: 3px;
  text-decoration-line: underline;
  text-decoration-style: dotted;
  text-decoration-thickness: 1.8px;
  text-underline-offset: 3.5px;
  text-decoration-color: rgba(43, 138, 156, 0.78);
  cursor: pointer;
  transition: background-color 140ms ease;
}
mark.pc-card-qa:hover {
  background-color: rgba(43, 138, 156, 0.10);
}
mark.pc-card-qa.is-solved {
  text-decoration-color: rgba(46, 160, 107, 0.78);
}
mark.pc-card-qa.is-solved:hover {
  background-color: rgba(46, 160, 107, 0.10);
}
mark.pc-card-qa::after {
  content: "?";
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 13px;
  height: 13px;
  margin-left: 3px;
  border-radius: 999px;
  font-size: 9.5px;
  font-weight: 700;
  line-height: 1;
  vertical-align: super;
  color: #ffffff;
  background-color: #2b8a9c;
  box-shadow: 0 1px 3px rgba(43, 138, 156, 0.35);
}
mark.pc-card-qa.is-solved::after {
  content: "✓";
  font-size: 8.5px;
  background-color: #2ea06b;
  box-shadow: 0 1px 3px rgba(46, 160, 107, 0.32);
}
`;

function compressImageFileToDataUrl(file, maxEdge = 1600, quality = 0.86) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.onload = () => {
      const rawUrl = String(reader.result || '');
      const img = new Image();
      img.onerror = () => resolve(rawUrl);
      img.onload = () => {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (!w || !h || (w <= maxEdge && h <= maxEdge && file.size < 650 * 1024)) {
          resolve(rawUrl);
          return;
        }
        const scale = Math.min(1, maxEdge / Math.max(w, h));
        const cw = Math.max(1, Math.round(w * scale));
        const ch = Math.max(1, Math.round(h * scale));
        const canvas = document.createElement('canvas');
        canvas.width = cw;
        canvas.height = ch;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(rawUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, cw, ch);
        try {
          resolve(canvas.toDataURL('image/jpeg', quality));
        } catch (_) {
          resolve(rawUrl);
        }
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  });
}

function buildMultimodalContent(text, images) {
  if (!Array.isArray(images) || images.length === 0) return String(text || '');
  const parts = [];
  const cleanText = String(text || '').trim();
  parts.push({ type: 'text', text: cleanText || '请结合图片内容进行解答。' });
  for (const url of images) {
    if (url) parts.push({ type: 'image_url', image_url: { url } });
  }
  return parts;
}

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

function buildMarkTag(innerText, colorId, noteText, qaQuestion = '', qaAnswer = '') {
  const cleanNote = String(noteText || '').trim();
  const cleanQ = String(qaQuestion || '').trim();
  const cleanA = String(qaAnswer || '').trim();
  const hasNote = cleanNote.length > 0;
  const hasQa = cleanQ.length > 0 || cleanA.length > 0;
  if (!hasNote && !hasQa && colorId === 'yellow') {
    return `==${innerText}==`;
  }
  const classes = [];
  if (colorId && colorId !== 'none') {
    classes.push('pc-hl', `pc-hl-${colorId}`);
  } else {
    classes.push('pc-note-only');
  }
  if (hasNote) classes.push('pc-has-note');
  if (hasQa) {
    classes.push('pc-has-qa');
    classes.push(cleanA.length > 0 ? 'pc-qa-solved' : 'pc-qa-open');
  }
  const noteAttr = hasNote ? ` data-note="${escapeHtmlAttr(cleanNote)}"` : '';
  const qAttr = cleanQ ? ` data-q="${escapeHtmlAttr(cleanQ)}"` : '';
  const aAttr = cleanA ? ` data-a="${escapeHtmlAttr(cleanA)}"` : '';
  return `<mark class="${classes.join(' ')}"${noteAttr}${qAttr}${aAttr}>${innerText}</mark>`;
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
        const qMatch = attrs.match(/data-q="([^"]*)"/);
        const aMatch = attrs.match(/data-a="([^"]*)"/);
        const color = detectColorFromClassStr(clsMatch?.[1] || '');
        const note = noteMatch ? unescapeHtmlAttr(noteMatch[1]) : '';
        const question = qMatch ? unescapeHtmlAttr(qMatch[1]) : '';
        const answer = aMatch ? unescapeHtmlAttr(aMatch[1]) : '';
        results.push({
          type: 'mark',
          color,
          note,
          question,
          answer,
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
          question: '',
          answer: '',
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
          question: '',
          answer: '',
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

function normalizeAiMarkdown(raw) {
  let s = String(raw || '');
  // Convert LaTeX \[ ... \] display math to $$ ... $$
  s = s.replace(/\\\[([\s\S]*?)\\\]/g, (_m, inner) => `\n$$\n${inner.trim()}\n$$\n`);
  // Convert LaTeX \( ... \) inline math to $ ... $
  s = s.replace(/\\\(([\s\S]*?)\\\)/g, (_m, inner) => `$${inner.trim()}$`);
  return s;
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
    this.editingQaCtx = null;
    this.editingQaColor = 'none';
    this.qaChatHistory = []; // Array<{ role: 'user' | 'assistant', content: string }>
    this.qaAbortCtrl = null;
    this.hoverMarkEl = null;
    this.hoverShowTimer = null;
    this.hoverHideTimer = null;
    this.summaryOpen = false;
    this.summaryTab = 'list'; // 'list' | 'ai'
    this.summaryFilter = 'all'; // 'all' | 'notes' | 'qa' | colorId
    this.docChatHistories = new Map(); // filePath -> Array<{ role, content, displayText?, images?, anchor? }>
    this.standaloneQaByFile = new Map(); // filePath -> Array<{ id, quote, question, answer, line, heading }>
    this.docPendingImages = []; // Array<dataUrl>
    this.qaPendingImages = []; // Array<dataUrl>
    this.docAiCurrentAnchor = null; // { line, heading, snippet }
    this.docAiAbortCtrl = null;
    this._historyLoaded = false;
    this._standaloneQaLoaded = false;
    this.selTimer = null;
    this._badgeTimer = null;
    this._toastTimer = null;
    this._mutating = false;
    this.undoStacks = new Map(); // filePath -> Array<{ before, after, scrollTop }>
    this.redoStacks = new Map();

    this.mountUI();
    this.bindEvents();
    this.hydrateAiHistories();
    this.hydrateStandaloneQa();
    this.scheduleSummaryBadgeUpdate();
  }

  async hydrateStandaloneQa() {
    if (this._standaloneQaLoaded || !this.plugin?.loadStandaloneQaStore) return;
    this._standaloneQaLoaded = true;
    try {
      const store = await this.plugin.loadStandaloneQaStore();
      for (const [path, list] of Object.entries(store || {})) {
        if (Array.isArray(list) && list.length) {
          this.standaloneQaByFile.set(path, list);
        }
      }
      this.scheduleSummaryBadgeUpdate();
      this.scheduleCardQaDecorate();
      if (this.summaryOpen && this.summaryTab === 'list') {
        this.renderSummaryList();
      }
    } catch (_) {}
  }

  scheduleCardQaDecorate() {
    clearTimeout(this._cardQaTimer);
    this._cardQaTimer = setTimeout(() => this.decorateStandaloneQaMarkers(), 80);
  }

  decorateStandaloneQaMarkers() {
    const mdView = this.getActiveMainMarkdownView();
    const file = mdView?.file;
    const previewEl = mdView?.previewMode?.renderer?.previewEl;
    if (!file || !previewEl) return;

    const qaList = this.standaloneQaByFile.get(file.path) || [];
    const hosts = previewEl.querySelectorAll('.gpt-dil-card-host');
    if (!hosts.length) return;

    for (const host of hosts) {
      const shadow = host.shadowRoot;
      if (!shadow) continue;

      // 1. Clean up previous card Q&A wrappers cleanly
      const oldMarks = shadow.querySelectorAll('mark.pc-card-qa');
      for (const om of oldMarks) {
        const parent = om.parentNode;
        if (!parent) continue;
        parent.replaceChild(document.createTextNode(om.textContent || ''), om);
        parent.normalize();
      }

      if (!qaList.length) continue;

      // 2. Ensure card Q&A stylesheet is present inside Shadow DOM
      if (!shadow.querySelector('style.pc-card-qa-style')) {
        const st = document.createElement('style');
        st.className = 'pc-card-qa-style';
        st.textContent = CARD_QA_SHADOW_CSS;
        shadow.appendChild(st);
      }

      // 3. Wrap matching quote text nodes inside this card
      for (const item of qaList) {
        const q = String(item.quote || '').trim();
        if (!q || q.length < 1) continue;
        const walker = document.createTreeWalker(shadow, NodeFilter.SHOW_TEXT);
        let node;
        let matched = false;
        while ((node = walker.nextNode())) {
          const pEl = node.parentElement;
          if (!pEl || pEl.closest('style, script, mark.pc-card-qa, svg')) continue;
          const val = node.nodeValue || '';
          const idx = val.indexOf(q);
          if (idx < 0) continue;

          const before = val.slice(0, idx);
          const hit = val.slice(idx, idx + q.length);
          const after = val.slice(idx + q.length);

          const mark = document.createElement('mark');
          mark.className = `pc-card-qa${item.answer && item.answer.trim() ? ' is-solved' : ''}`;
          mark.dataset.sqaId = item.id;
          mark.setAttribute('data-q', item.question || '');
          mark.setAttribute('data-a', item.answer || '');
          mark.textContent = hit;

          mark.addEventListener('pointerenter', () => {
            if (this.qaPopEl?.classList.contains('is-visible')) return;
            clearTimeout(this.hoverHideTimer);
            clearTimeout(this.hoverShowTimer);
            this.hoverShowTimer = setTimeout(() => {
              if (mark.isConnected && !this.qaPopEl?.classList.contains('is-visible')) {
                this.hoverStandaloneItem = { item, view: mdView, file };
                this.showHoverCardForMark(mark);
              }
            }, 150);
          });
          mark.addEventListener('pointerleave', () => {
            clearTimeout(this.hoverShowTimer);
            this.scheduleHideHoverCard();
          });
          mark.addEventListener('click', (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            this.hideHoverCard();
            this.openStandaloneQaEditor({
              view: mdView,
              file,
              selectedText: item.quote,
              existingItem: {
                id: item.id,
                plainText: item.quote,
                question: item.question,
                answer: item.answer,
                line: item.line,
                heading: item.heading
              }
            });
          });

          const frag = document.createDocumentFragment();
          if (before) frag.appendChild(document.createTextNode(before));
          frag.appendChild(mark);
          if (after) frag.appendChild(document.createTextNode(after));
          node.parentNode.replaceChild(frag, node);
          matched = true;
          break;
        }
        if (matched) continue;
      }
    }
  }

  persistStandaloneQa() {
    if (!this.plugin?.saveStandaloneQaStore) return;
    const out = {};
    for (const [path, list] of this.standaloneQaByFile.entries()) {
      if (Array.isArray(list) && list.length) out[path] = list;
    }
    this.plugin.saveStandaloneQaStore(out);
  }

  async hydrateAiHistories() {
    if (this._historyLoaded || !this.plugin?.loadAiHistoryStore) return;
    this._historyLoaded = true;
    try {
      const store = await this.plugin.loadAiHistoryStore();
      for (const [path, list] of Object.entries(store || {})) {
        if (Array.isArray(list) && list.length) {
          this.docChatHistories.set(path, list);
        }
      }
      if (this.summaryOpen && this.summaryTab === 'ai') {
        this.renderDocAiMessages();
      }
    } catch (_) {}
  }

  persistAiHistories() {
    if (!this.plugin?.saveAiHistoryStore) return;
    const out = {};
    for (const [path, list] of this.docChatHistories.entries()) {
      if (!Array.isArray(list) || !list.length) continue;
      // Persist compact text + location anchor (skip heavy base64 images to keep file tiny)
      out[path] = list
        .filter((m) => !m.streaming)
        .slice(-40)
        .map((m) => ({
          role: m.role,
          content: typeof m.content === 'string' ? m.content : m.displayText || '（含图片提问）',
          displayText: m.displayText || (typeof m.content === 'string' ? m.content : '（含图片提问）'),
          hasImages: Array.isArray(m.images) && m.images.length > 0 ? m.images.length : undefined,
          anchor: m.anchor || undefined,
          error: m.error || undefined
        }));
    }
    this.plugin.saveAiHistoryStore(out);
  }

  captureReadingAnchor(targetEl = null) {
    const mdView = this.getActiveMainMarkdownView();
    if (!mdView?.file) return null;
    const secs = mdView.previewMode?.renderer?.sections;
    const previewEl = mdView.previewMode?.renderer?.previewEl;
    let line = 0;
    let snippet = '';

    if (targetEl && Array.isArray(secs)) {
      const sec = this.findSectionForNode(mdView, targetEl);
      if (sec) {
        line = typeof sec.lineStart === 'number' ? sec.lineStart : sec.start?.line ?? 0;
        snippet = normalizeWs(sec.el?.textContent || '').trim().slice(0, 600);
      }
    } else if (previewEl && Array.isArray(secs)) {
      const pTop = previewEl.getBoundingClientRect().top + 56;
      for (let i = 0; i < secs.length; i++) {
        const s = secs[i];
        if (!s?.el?.isConnected) continue;
        const r = s.el.getBoundingClientRect();
        if (r.bottom >= pTop) {
          line = typeof s.lineStart === 'number' ? s.lineStart : s.start?.line ?? 0;
          snippet = normalizeWs(s.el.textContent || '').trim().slice(0, 600);
          break;
        }
      }
    } else if (mdView.editor) {
      line = mdView.editor.getCursor?.()?.line ?? 0;
    }

    let heading = '';
    const headings = this.app.metadataCache.getFileCache(mdView.file)?.headings || [];
    for (const h of headings) {
      const hLine = h.position?.start?.line ?? -1;
      if (hLine <= line) {
        heading = String(h.heading || '').replace(/\$/g, '').replace(/[*_`~]/g, '').trim();
      } else {
        break;
      }
    }
    return { line, heading, snippet };
  }

  jumpToDocAnchor(anchor) {
    if (!anchor || typeof anchor.line !== 'number') return;
    const mdView = this.getActiveMainMarkdownView();
    if (!mdView) return;
    if (mdView.getMode?.() === 'preview') {
      mdView.previewMode?.renderer?.applyScroll?.(anchor.line, { highlight: true, center: true });
    } else if (mdView.editor) {
      mdView.editor.setCursor({ line: anchor.line, ch: 0 });
      mdView.editor.scrollIntoView({ from: { line: anchor.line, ch: 0 }, to: { line: anchor.line, ch: 0 } }, true);
    }
  }

  mountUI() {
    document
      .querySelectorAll('.pc-annot-toolbar, .pc-note-popover, .pc-qa-popover, .pc-note-hover-card, .pc-summary-drawer, .pc-annot-toast')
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
    this.qaBtn = this.makeToolBtn(ICON_QUESTION, '记下疑问 / 问 AI', () => this.openQaEditor());
    this.qaBtn.classList.add('is-qa-btn');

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
      this.qaBtn,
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
    this.attachDragHandle(this.notePopEl, this.noteHeaderEl);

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
    this.noteInputEl.placeholder = '输入批注…';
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

    // 2A. Q&A Doubt + Manual Answer + Live AI Dual-Pane Studio Popover
    this.qaPopEl = document.createElement('div');
    this.qaPopEl.className = 'pc-qa-popover pc-annot-ui';
    this.qaPopEl.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.qaPopEl.addEventListener('click', (e) => e.stopPropagation());

    // Top Unified Bar: Badge + Quote | Color Dots + Close
    const qaHead = document.createElement('div');
    qaHead.className = 'pc-qa-topbar';
    const qaHeadLeft = document.createElement('div');
    qaHeadLeft.className = 'pc-qa-head-left';
    const qaBadge = document.createElement('span');
    qaBadge.className = 'pc-qa-badge';
    qaBadge.innerHTML = `${ICON_QUESTION}<span>疑问</span>`;
    this.qaQuoteEl = document.createElement('div');
    this.qaQuoteEl.className = 'pc-note-pop-quote';
    qaHeadLeft.append(qaBadge, this.qaQuoteEl);

    const qaHeadRight = document.createElement('div');
    qaHeadRight.className = 'pc-qa-head-right';

    this.qaColorRowEl = document.createElement('div');
    this.qaColorRowEl.className = 'pc-qa-topbar-colors';
    this.qaColorBtns = new Map();
    for (const opt of [{ id: 'none', label: '无底色', dot: null }, ...HL_COLORS]) {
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
        this.setEditingQaColor(opt.id);
      });
      this.qaColorRowEl.appendChild(b);
      this.qaColorBtns.set(opt.id, b);
    }

    const qaCloseBtn = document.createElement('button');
    qaCloseBtn.type = 'button';
    qaCloseBtn.className = 'pc-icon-mini-btn';
    qaCloseBtn.title = '关闭';
    qaCloseBtn.innerHTML = ICON_CLOSE;
    qaCloseBtn.addEventListener('click', () => this.hideQaPopover());
    qaHeadRight.append(this.qaColorRowEl, qaCloseBtn);
    qaHead.append(qaHeadLeft, qaHeadRight);
    this.attachDragHandle(this.qaPopEl, qaHead);

    // Main Split Body: Left (Note Q&A Editor) | Right (Spacious AI Workspace)
    const qaBody = document.createElement('div');
    qaBody.className = 'pc-qa-split';

    // === Left Pane: Question + Answer (Edit/Preview) + Save Footer ===
    const leftPane = document.createElement('div');
    leftPane.className = 'pc-qa-pane-left';

    const qLabelRow = document.createElement('div');
    qLabelRow.className = 'pc-qa-field-head';
    const qLabel = document.createElement('span');
    qLabel.className = 'pc-qa-field-label';
    qLabel.textContent = '问题';
    qLabelRow.appendChild(qLabel);

    this.qaQuestionInputEl = document.createElement('textarea');
    this.qaQuestionInputEl.className = 'pc-note-pop-input pc-qa-q-input';
    this.qaQuestionInputEl.rows = 2;
    this.qaQuestionInputEl.placeholder = '输入问题…';
    this.qaQuestionInputEl.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        this.saveQaFromPopover();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.hideQaPopover();
      }
    });

    const aLabelRow = document.createElement('div');
    aLabelRow.className = 'pc-qa-field-head';
    const aLabel = document.createElement('span');
    aLabel.className = 'pc-qa-field-label';
    aLabel.textContent = '解答';

    this.qaAnswerPreviewToggleBtn = document.createElement('button');
    this.qaAnswerPreviewToggleBtn.type = 'button';
    this.qaAnswerPreviewToggleBtn.className = 'pc-qa-mini-act';
    this.qaAnswerPreviewToggleBtn.textContent = '预览';
    this.qaAnswerPreviewToggleBtn.addEventListener('click', () => this.toggleQaAnswerPreview());
    aLabelRow.append(aLabel, this.qaAnswerPreviewToggleBtn);

    const aEditorWrap = document.createElement('div');
    aEditorWrap.className = 'pc-qa-answer-wrap';

    this.qaAnswerInputEl = document.createElement('textarea');
    this.qaAnswerInputEl.className = 'pc-note-pop-input pc-qa-a-input';
    this.qaAnswerInputEl.placeholder = '输入解答，或从右侧 AI 回答中一键填入…';
    this.qaAnswerInputEl.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        this.saveQaFromPopover();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.hideQaPopover();
      }
    });

    this.qaAnswerPreviewEl = document.createElement('div');
    this.qaAnswerPreviewEl.className = 'pc-qa-a-preview';
    aEditorWrap.append(this.qaAnswerInputEl, this.qaAnswerPreviewEl);

    const qaFooter = document.createElement('div');
    qaFooter.className = 'pc-qa-left-footer';
    this.qaDelBtn = document.createElement('button');
    this.qaDelBtn.type = 'button';
    this.qaDelBtn.className = 'pc-note-btn is-danger';
    this.qaDelBtn.textContent = '删除';
    this.qaDelBtn.addEventListener('click', () => this.deleteQaOnly());

    const qaFooterRight = document.createElement('div');
    qaFooterRight.className = 'pc-note-pop-actions';
    const qaCancelBtn = document.createElement('button');
    qaCancelBtn.type = 'button';
    qaCancelBtn.className = 'pc-note-btn';
    qaCancelBtn.textContent = '取消';
    qaCancelBtn.addEventListener('click', () => this.hideQaPopover());

    this.qaSaveBtn = document.createElement('button');
    this.qaSaveBtn.type = 'button';
    this.qaSaveBtn.className = 'pc-note-btn is-primary';
    this.qaSaveBtn.textContent = '保存';
    this.qaSaveBtn.addEventListener('click', () => this.saveQaFromPopover());
    qaFooterRight.append(qaCancelBtn, this.qaSaveBtn);
    qaFooter.append(this.qaDelBtn, qaFooterRight);

    leftPane.append(qLabelRow, this.qaQuestionInputEl, aLabelRow, aEditorWrap, qaFooter);

    // === Right Pane: AI Assistant Header + Spacious Thread + Composer ===
    const rightPane = document.createElement('div');
    rightPane.className = 'pc-qa-pane-right';

    const aiHead = document.createElement('div');
    aiHead.className = 'pc-qa-ai-head';
    const aiTitle = document.createElement('span');
    aiTitle.className = 'pc-qa-ai-title';
    aiTitle.innerHTML = `${ICON_SPARKLE}<span>AI 助手</span>`;

    const aHeadRight = document.createElement('div');
    aHeadRight.className = 'pc-qa-ai-controls';

    this.qaModelTriggerBtn = document.createElement('button');
    this.qaModelTriggerBtn.type = 'button';
    this.qaModelTriggerBtn.className = 'pc-model-trigger is-compact';
    this.qaModelTriggerBtn.innerHTML = `<span class="pc-model-trigger-text"></span><span class="pc-model-trigger-caret"><svg viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4.5 6 7.5 9 4.5"/></svg></span>`;
    this.qaModelTriggerBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.plugin?.openModelPicker?.(this.qaModelTriggerBtn);
    });

    this.qaAskAiBtn = document.createElement('button');
    this.qaAskAiBtn.type = 'button';
    this.qaAskAiBtn.className = 'pc-qa-ai-btn';
    this.qaAskAiBtn.innerHTML = `${ICON_SPARKLE}<span>问 AI</span>`;
    this.qaAskAiBtn.addEventListener('click', () => this.handleQaAiTrigger());
    aHeadRight.append(this.qaModelTriggerBtn, this.qaAskAiBtn);
    aiHead.append(aiTitle, aHeadRight);

    // Config hint banner (shown when API key not set)
    this.qaConfigHintEl = document.createElement('div');
    this.qaConfigHintEl.className = 'pc-qa-config-hint';
    const hintText = document.createElement('span');
    hintText.textContent = '尚未配置 AI 接口';
    const hintBtn = document.createElement('button');
    hintBtn.type = 'button';
    hintBtn.className = 'pc-qa-config-link';
    hintBtn.textContent = '去配置';
    hintBtn.addEventListener('click', () => this.plugin?.openPluginSettings?.());
    this.qaConfigHintEl.append(hintText, hintBtn);

    this.qaThreadWrapEl = document.createElement('div');
    this.qaThreadWrapEl.className = 'pc-qa-thread-wrap is-open';
    this.qaThreadEl = document.createElement('div');
    this.qaThreadEl.className = 'pc-qa-thread';

    this.qaImgStripEl = document.createElement('div');
    this.qaImgStripEl.className = 'pc-ai-img-strip';

    const followRow = document.createElement('div');
    followRow.className = 'pc-qa-followup-row';
    followRow.addEventListener('dragover', (e) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        e.preventDefault();
        followRow.classList.add('is-drag-over');
      }
    });
    followRow.addEventListener('dragleave', () => followRow.classList.remove('is-drag-over'));
    followRow.addEventListener('drop', async (e) => {
      followRow.classList.remove('is-drag-over');
      const files = Array.from(e.dataTransfer?.files || []).filter((f) => f.type.startsWith('image/'));
      if (files.length) {
        e.preventDefault();
        await this.addPendingImages('qa', files);
      }
    });

    this.qaImgInputEl = document.createElement('input');
    this.qaImgInputEl.type = 'file';
    this.qaImgInputEl.accept = 'image/*';
    this.qaImgInputEl.multiple = true;
    this.qaImgInputEl.style.display = 'none';
    this.qaImgInputEl.addEventListener('change', async () => {
      if (this.qaImgInputEl.files?.length) {
        await this.addPendingImages('qa', Array.from(this.qaImgInputEl.files));
        this.qaImgInputEl.value = '';
      }
    });

    const qaImgBtn = document.createElement('button');
    qaImgBtn.type = 'button';
    qaImgBtn.className = 'pc-ai-attach-btn';
    qaImgBtn.title = '上传图片（或 Ctrl+V 粘贴）';
    qaImgBtn.innerHTML = ICON_IMAGE;
    qaImgBtn.addEventListener('click', () => this.qaImgInputEl.click());

    this.qaFollowInputEl = document.createElement('input');
    this.qaFollowInputEl.type = 'text';
    this.qaFollowInputEl.className = 'pc-qa-followup-input';
    this.qaFollowInputEl.placeholder = '追问…';
    this.qaFollowInputEl.addEventListener('paste', (e) => this.handleImagePaste(e, 'qa'));
    this.qaFollowInputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        this.sendQaFollowUp();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.hideQaPopover();
      }
    });
    this.qaFollowSendBtn = document.createElement('button');
    this.qaFollowSendBtn.type = 'button';
    this.qaFollowSendBtn.className = 'pc-qa-send-btn';
    this.qaFollowSendBtn.title = '发送';
    this.qaFollowSendBtn.innerHTML = ICON_SEND;
    this.qaFollowSendBtn.addEventListener('click', () => this.sendQaFollowUp());
    followRow.append(this.qaImgInputEl, qaImgBtn, this.qaFollowInputEl, this.qaFollowSendBtn);
    this.qaThreadWrapEl.append(this.qaThreadEl, this.qaImgStripEl, followRow);

    rightPane.append(aiHead, this.qaConfigHintEl, this.qaThreadWrapEl);
    qaBody.append(leftPane, rightPane);
    this.qaPopEl.append(qaHead, qaBody);
    document.body.appendChild(this.qaPopEl);

    // 2B. Lightweight Hover Preview Card for existing notes & Q&A (hover to read, click to edit)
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
    this.hoverTagEl = document.createElement('span');
    this.hoverTagEl.textContent = '批注';
    hcLeft.append(this.hoverDotEl, this.hoverTagEl);

    this.hoverEditBtn = document.createElement('button');
    this.hoverEditBtn.type = 'button';
    this.hoverEditBtn.className = 'pc-hover-edit-btn';
    this.hoverEditBtn.innerHTML = `${ICON_EDIT}<span>编辑</span>`;
    this.hoverEditBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const targetMark = this.hoverMarkEl;
      const standaloneCtx = this.hoverStandaloneItem;
      this.hideHoverCard();
      if (standaloneCtx && targetMark?.classList?.contains('pc-card-qa')) {
        const it = standaloneCtx.item;
        this.openStandaloneQaEditor({
          view: standaloneCtx.view,
          file: standaloneCtx.file,
          selectedText: it.quote,
          existingItem: {
            id: it.id,
            plainText: it.quote,
            question: it.question,
            answer: it.answer,
            line: it.line,
            heading: it.heading
          }
        });
      } else if (targetMark?.isConnected) {
        if (targetMark.hasAttribute('data-q')) {
          this.openQaEditorForMarkEl(targetMark);
        } else {
          this.openEditorForMarkEl(targetMark);
        }
      }
    });
    hcHead.append(hcLeft, this.hoverEditBtn);

    this.hoverBodyEl = document.createElement('div');
    this.hoverBodyEl.className = 'pc-hover-card-body';

    this.hoverCardEl.append(hcHead, this.hoverBodyEl);
    document.body.appendChild(this.hoverCardEl);

    // 3. Per-Note Annotations Summary + AI Companion Drawer
    this.summaryEl = document.createElement('div');
    this.summaryEl.className = 'pc-summary-drawer pc-annot-ui';
    this.summaryEl.addEventListener('pointerdown', (e) => e.stopPropagation());

    const sumHead = document.createElement('div');
    sumHead.className = 'pc-summary-header';

    // Segmented Tab Switcher: Annotations | AI Companion
    const segWrap = document.createElement('div');
    segWrap.className = 'pc-summary-tabs';
    this.tabListBtn = document.createElement('button');
    this.tabListBtn.type = 'button';
    this.tabListBtn.className = 'pc-summary-tab is-active';
    const tabListLabel = document.createElement('span');
    tabListLabel.textContent = '标注';
    this.summaryCountEl = document.createElement('span');
    this.summaryCountEl.className = 'pc-summary-count';
    this.summaryCountEl.textContent = '0';
    this.tabListBtn.append(tabListLabel, this.summaryCountEl);
    this.tabListBtn.addEventListener('click', () => this.switchSummaryTab('list'));

    this.tabAiBtn = document.createElement('button');
    this.tabAiBtn.type = 'button';
    this.tabAiBtn.className = 'pc-summary-tab';
    this.tabAiBtn.innerHTML = `${ICON_SPARKLE}<span>AI 伴读</span>`;
    this.tabAiBtn.addEventListener('click', () => this.switchSummaryTab('ai'));
    segWrap.append(this.tabListBtn, this.tabAiBtn);

    const sumHeadActs = document.createElement('div');
    sumHeadActs.className = 'pc-summary-head-actions';
    this.summaryExportBtn = document.createElement('button');
    this.summaryExportBtn.type = 'button';
    this.summaryExportBtn.className = 'pc-summary-export-btn';
    this.summaryExportBtn.title = '复制本篇全部高亮、批注与疑问（Markdown 格式）';
    this.summaryExportBtn.textContent = '复制摘录';
    this.summaryExportBtn.addEventListener('click', () => this.exportSummaryToClipboard());

    this.docAiClearBtn = document.createElement('button');
    this.docAiClearBtn.type = 'button';
    this.docAiClearBtn.className = 'pc-summary-export-btn';
    this.docAiClearBtn.title = '清空当前笔记的 AI 对话';
    this.docAiClearBtn.textContent = '清空';
    this.docAiClearBtn.style.display = 'none';
    this.docAiClearBtn.addEventListener('click', () => this.clearDocAiChat());

    const sumClose = document.createElement('button');
    sumClose.type = 'button';
    sumClose.className = 'pc-icon-mini-btn';
    sumClose.title = '关闭';
    sumClose.innerHTML = ICON_CLOSE;
    sumClose.addEventListener('click', () => this.closeSummaryDrawer());
    sumHeadActs.append(this.summaryExportBtn, this.docAiClearBtn, sumClose);
    sumHead.append(segWrap, sumHeadActs);
    this.attachDragHandle(this.summaryEl, sumHead);

    // Tab 1: Annotations & Q&A List Pane
    this.summaryListPaneEl = document.createElement('div');
    this.summaryListPaneEl.className = 'pc-summary-pane is-active';

    this.summaryFilterEl = document.createElement('div');
    this.summaryFilterEl.className = 'pc-summary-filters';
    this.buildFilterBar();

    this.summaryListEl = document.createElement('div');
    this.summaryListEl.className = 'pc-summary-list';
    this.summaryListPaneEl.append(this.summaryFilterEl, this.summaryListEl);

    // Tab 2: Whole-Note AI Companion Pane (Ultra-clean unified composer)
    this.summaryAiPaneEl = document.createElement('div');
    this.summaryAiPaneEl.className = 'pc-summary-pane pc-ai-pane';

    this.docAiMessagesEl = document.createElement('div');
    this.docAiMessagesEl.className = 'pc-ai-messages';

    const docAiComposer = document.createElement('div');
    docAiComposer.className = 'pc-ai-composer';
    docAiComposer.addEventListener('dragover', (e) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        e.preventDefault();
        docAiComposer.classList.add('is-drag-over');
      }
    });
    docAiComposer.addEventListener('dragleave', () => {
      docAiComposer.classList.remove('is-drag-over');
    });
    docAiComposer.addEventListener('drop', async (e) => {
      docAiComposer.classList.remove('is-drag-over');
      const files = Array.from(e.dataTransfer?.files || []).filter((f) => f.type.startsWith('image/'));
      if (files.length) {
        e.preventDefault();
        await this.addPendingImages('doc', files);
      }
    });

    this.docImgStripEl = document.createElement('div');
    this.docImgStripEl.className = 'pc-ai-img-strip';

    this.docAiInputEl = document.createElement('textarea');
    this.docAiInputEl.className = 'pc-ai-input';
    this.docAiInputEl.rows = 1;
    this.docAiInputEl.placeholder = '问点什么…';
    this.docAiInputEl.addEventListener('paste', (e) => this.handleImagePaste(e, 'doc'));
    this.docAiInputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        this.sendDocAiMessage();
      }
    });

    const composerBar = document.createElement('div');
    composerBar.className = 'pc-ai-composer-bar';

    const composerLeft = document.createElement('div');
    composerLeft.className = 'pc-ai-composer-left';

    this.docImgInputEl = document.createElement('input');
    this.docImgInputEl.type = 'file';
    this.docImgInputEl.accept = 'image/*';
    this.docImgInputEl.multiple = true;
    this.docImgInputEl.style.display = 'none';
    this.docImgInputEl.addEventListener('change', async () => {
      if (this.docImgInputEl.files?.length) {
        await this.addPendingImages('doc', Array.from(this.docImgInputEl.files));
        this.docImgInputEl.value = '';
      }
    });

    const docImgBtn = document.createElement('button');
    docImgBtn.type = 'button';
    docImgBtn.className = 'pc-ai-attach-btn';
    docImgBtn.title = '上传图片（也可直接 Ctrl+V 粘贴或拖入图片）';
    docImgBtn.innerHTML = ICON_IMAGE;
    docImgBtn.addEventListener('click', () => this.docImgInputEl.click());

    this.docAiModelTriggerBtn = document.createElement('button');
    this.docAiModelTriggerBtn.type = 'button';
    this.docAiModelTriggerBtn.className = 'pc-model-trigger is-composer-trigger';
    this.docAiModelTriggerBtn.innerHTML = `<span class="pc-model-trigger-prov"></span><span class="pc-model-trigger-text"></span><span class="pc-model-trigger-caret"><svg viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4.5 6 7.5 9 4.5"/></svg></span>`;
    this.docAiModelTriggerBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.plugin?.openModelPicker?.(this.docAiModelTriggerBtn);
    });

    composerLeft.append(this.docImgInputEl, docImgBtn, this.docAiModelTriggerBtn);

    this.docAiSendBtn = document.createElement('button');
    this.docAiSendBtn.type = 'button';
    this.docAiSendBtn.className = 'pc-qa-send-btn pc-ai-send-btn';
    this.docAiSendBtn.title = '发送';
    this.docAiSendBtn.innerHTML = ICON_SEND;
    this.docAiSendBtn.addEventListener('click', () => this.handleDocAiSendClick());

    composerBar.append(composerLeft, this.docAiSendBtn);
    docAiComposer.append(this.docImgStripEl, this.docAiInputEl, composerBar);
    this.summaryAiPaneEl.append(this.docAiMessagesEl, docAiComposer);

    this.summaryEl.append(sumHead, this.summaryListPaneEl, this.summaryAiPaneEl);
    document.body.appendChild(this.summaryEl);
  }

  attachDragHandle(panelEl, handleEl) {
    if (!panelEl || !handleEl) return;
    handleEl.classList.add('pc-drag-handle');
    handleEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      if (e.target instanceof Element && e.target.closest('button, select, input, textarea, a')) return;
      e.preventDefault();
      e.stopPropagation();

      const rect = panelEl.getBoundingClientRect();
      const startX = e.clientX;
      const startY = e.clientY;
      const origLeft = rect.left;
      const origTop = rect.top;

      panelEl.style.right = 'auto';
      panelEl.style.left = `${Math.round(origLeft)}px`;
      panelEl.style.top = `${Math.round(origTop)}px`;
      panelEl.classList.add('is-dragging-panel');
      handleEl.classList.add('is-dragging');

      const onMove = (ev) => {
        const w = panelEl.offsetWidth || rect.width;
        const h = panelEl.offsetHeight || rect.height;
        const nextL = Math.max(10, Math.min(window.innerWidth - Math.min(w, 160) - 10, origLeft + (ev.clientX - startX)));
        const nextT = Math.max(44, Math.min(window.innerHeight - Math.min(h, 80) - 10, origTop + (ev.clientY - startY)));
        panelEl.style.left = `${Math.round(nextL)}px`;
        panelEl.style.top = `${Math.round(nextT)}px`;
      };
      const onUp = () => {
        panelEl.classList.remove('is-dragging-panel');
        handleEl.classList.remove('is-dragging');
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });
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
      makeChip('qa', '疑问', null),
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
        this.hideQaPopover();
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
      if (!this.qaAbortCtrl) this.hideQaPopover();
      if (this.summaryOpen && !this.docAiAbortCtrl) this.closeSummaryDrawer();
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

      const qText = markEl.getAttribute('data-q');
      const noteText = markEl.getAttribute('data-note');
      if (qText && qText.trim()) {
        this.openQaEditor();
      } else if (noteText && noteText.trim()) {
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
      const markEl = e.target.closest(
        '.markdown-preview-view mark.pc-has-note[data-note], .markdown-preview-view mark.pc-has-qa[data-q]'
      );
      if (!markEl) return;
      if (this.notePopEl.classList.contains('is-visible') || this.qaPopEl.classList.contains('is-visible')) return;
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) return;

      clearTimeout(this.hoverHideTimer);
      if (this.hoverMarkEl === markEl && this.hoverCardEl.classList.contains('is-visible')) return;
      clearTimeout(this.hoverShowTimer);
      this.hoverShowTimer = setTimeout(() => {
        if (
          markEl.isConnected &&
          !this.notePopEl.classList.contains('is-visible') &&
          !this.qaPopEl.classList.contains('is-visible')
        ) {
          this.showHoverCardForMark(markEl);
        }
      }, 150);
    };

    this.onPointerOutDoc = (e) => {
      if (!(e.target instanceof Element)) return;
      const fromMark = e.target.closest(
        '.markdown-preview-view mark.pc-has-note[data-note], .markdown-preview-view mark.pc-has-qa[data-q]'
      );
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
          active.closest('.cm-editor, .pc-note-popover, .pc-qa-popover, .pc-summary-drawer'))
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

  setEditingQaColor(colorId) {
    this.editingQaColor = colorId || 'none';
    for (const [id, btn] of this.qaColorBtns.entries()) {
      btn.classList.toggle('is-active', id === this.editingQaColor);
    }
  }

  showHoverCardForMark(markEl) {
    const rawQ = unescapeHtmlAttr(markEl.getAttribute('data-q') || '').trim();
    const rawA = unescapeHtmlAttr(markEl.getAttribute('data-a') || '').trim();
    const rawNote = unescapeHtmlAttr(markEl.getAttribute('data-note') || '').trim();
    if (!rawQ && !rawA && !rawNote) return;

    this.hoverMarkEl = markEl;
    const isQa = Boolean(rawQ || rawA);

    if (isQa) {
      const solved = Boolean(rawA);
      this.hoverDotEl.style.backgroundColor = solved ? '#2ea06b' : '#2b8a9c';
      this.hoverTagEl.textContent = solved ? '疑问 · 已解答' : '疑问 · 待解答';
      this.hoverEditBtn.innerHTML = `${ICON_EDIT}<span>追问 / 编辑</span>`;

      this.hoverBodyEl.replaceChildren();
      if (rawQ) {
        const qBox = document.createElement('div');
        qBox.className = 'pc-hover-qa-q';
        const qTag = document.createElement('span');
        qTag.className = 'pc-hover-qa-tag is-q';
        qTag.textContent = 'Q';
        const qVal = document.createElement('div');
        qVal.className = 'pc-hover-qa-text';
        renderNoteRichText(qVal, rawQ, this.mathApi);
        qBox.append(qTag, qVal);
        this.hoverBodyEl.appendChild(qBox);
      }
      if (rawA) {
        const aBox = document.createElement('div');
        aBox.className = 'pc-hover-qa-a';
        const aTag = document.createElement('span');
        aTag.className = 'pc-hover-qa-tag is-a';
        aTag.textContent = 'A';
        const aVal = document.createElement('div');
        aVal.className = 'pc-hover-qa-text';
        renderNoteRichText(aVal, rawA, this.mathApi);
        aBox.append(aTag, aVal);
        this.hoverBodyEl.appendChild(aBox);
      } else {
        const emptyA = document.createElement('div');
        emptyA.className = 'pc-hover-qa-empty';
        emptyA.textContent = '暂未填写解答，点击可手写或让 AI 实时解答';
        this.hoverBodyEl.appendChild(emptyA);
      }
    } else {
      const color = detectColorFromMarkEl(markEl);
      const colorObj = HL_COLORS.find((c) => c.id === color);
      this.hoverDotEl.style.backgroundColor = colorObj ? colorObj.dot : 'var(--gpt-rail-dot, #d97757)';
      this.hoverTagEl.textContent = '批注';
      this.hoverEditBtn.innerHTML = `${ICON_EDIT}<span>编辑</span>`;
      renderNoteRichText(this.hoverBodyEl, rawNote, this.mathApi);
    }

    this.hoverCardEl.classList.add('is-visible');
    const rect = markEl.getBoundingClientRect();
    const cRect = this.hoverCardEl.getBoundingClientRect();
    const w = cRect.width || 290;
    const h = cRect.height || 96;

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
          const qMatch = attrs.match(/data-q="([^"]*)"/);
          const aMatch = attrs.match(/data-a="([^"]*)"/);
          const clsMatch = attrs.match(/class="([^"]*)"/);
          return {
            start: match.index,
            end: match.index + match[0].length,
            inner,
            type: match[2] !== undefined ? 'mark' : match[3] !== undefined ? 'underline' : 'eq',
            color: match[2] !== undefined ? detectColorFromClassStr(clsMatch?.[1] || '') : match[3] !== undefined ? 'underline' : 'yellow',
            note: noteMatch ? unescapeHtmlAttr(noteMatch[1]) : '',
            question: qMatch ? unescapeHtmlAttr(qMatch[1]) : '',
            answer: aMatch ? unescapeHtmlAttr(aMatch[1]) : ''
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
          const replacement = buildMarkTag(found.inner, colorId, found.note, found.question, found.answer);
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
      this.hideQaPopover();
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
          if (!noteText && !found.question && !found.answer && chosenColor === 'none') {
            return blockSrc.slice(0, found.start) + found.inner + blockSrc.slice(found.end);
          }
          const replacement = buildMarkTag(found.inner, chosenColor, noteText, found.question, found.answer);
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
      if (found.color === 'none' && !found.question && !found.answer) {
        return blockSrc.slice(0, found.start) + found.inner + blockSrc.slice(found.end);
      }
      const replacement = buildMarkTag(found.inner, found.color, '', found.question, found.answer);
      return blockSrc.slice(0, found.start) + replacement + blockSrc.slice(found.end);
    });
    if (ok) this.hideNotePopover();
  }

  /* ========================================================================
     Q&A Doubt + Manual Answer + Live AI Multi-Turn Popover
     ======================================================================== */
  openQaEditorForMarkEl(markEl) {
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
    this.openQaEditor();
  }

  openStandaloneQaEditor({ view, file, selectedText, targetEl = null, rect = null, existingItem = null }) {
    if (!file) return;
    const anchor = existingItem
      ? { line: existingItem.line ?? 0, heading: existingItem.heading || '', snippet: '' }
      : this.captureReadingAnchor(targetEl) || { line: 0, heading: '', snippet: '' };
    this.activeSelectionCtx = {
      view,
      file,
      section: targetEl ? this.findSectionForNode(view, targetEl) : null,
      selectedText: normalizeWs(selectedText || existingItem?.plainText || '').trim(),
      prefix: '',
      suffix: '',
      rect: rect || { left: window.innerWidth / 2, top: window.innerHeight / 2, width: 0, height: 0 },
      existingMarkEl: null,
      copyOnly: false,
      standalone: true,
      standaloneId: existingItem?.id || null,
      standaloneAnchor: anchor,
      initQ: existingItem?.question || '',
      initA: existingItem?.answer || ''
    };
    this.openQaEditor();
  }

  openQaEditor() {
    const ctx = this.activeSelectionCtx;
    if (!ctx || (ctx.copyOnly && !ctx.standalone)) return;

    this.hideHoverCard();
    this.hideNotePopover();
    this.abortQaStream();

    this.editingQaCtx = Object.assign({}, ctx);
    this.qaChatHistory = [];
    this.qaPendingImages = [];
    this.qaAnswerPreviewMode = false;
    this.syncQaAnswerPreviewUI();
    this.renderPendingImageStrip('qa');
    this.qaThreadEl.replaceChildren();
    this.qaFollowInputEl.value = '';

    const quote = ctx.selectedText.length > 48 ? ctx.selectedText.slice(0, 48) + '…' : ctx.selectedText;
    this.qaQuoteEl.textContent = `“${quote}”`;

    if (this.qaColorRowEl) {
      this.qaColorRowEl.style.display = ctx.standalone ? 'none' : '';
    }

    const initColor = ctx.existingMarkEl
      ? ctx.existingMarkEl.tagName === 'U'
        ? 'none'
        : detectColorFromMarkEl(ctx.existingMarkEl)
      : 'none';
    this.setEditingQaColor(initColor);

    const initQ = ctx.standalone
      ? ctx.initQ || ''
      : ctx.existingMarkEl?.getAttribute('data-q')
        ? unescapeHtmlAttr(ctx.existingMarkEl.getAttribute('data-q'))
        : '';
    const initA = ctx.standalone
      ? ctx.initA || ''
      : ctx.existingMarkEl?.getAttribute('data-a')
        ? unescapeHtmlAttr(ctx.existingMarkEl.getAttribute('data-a'))
        : '';

    this.qaQuestionInputEl.value = initQ;
    this.qaAnswerInputEl.value = initA;
    this.qaDelBtn.style.display = initQ || initA ? '' : 'none';
    this.qaConfigHintEl.classList.toggle('is-visible', !this.plugin?.isAiConfigured?.());
    this.updateQaAiButtonState(false);
    this.syncAiModelSelectors();
    this.plugin?.fetchAiModels?.(false)?.then(() => this.syncAiModelSelectors())?.catch(() => {});

    this.qaPopEl.classList.add('is-visible');
    this.positionQaPopover(ctx.rect);
    this.hideToolbar();

    setTimeout(() => {
      const targetInput = initQ ? this.qaAnswerInputEl : this.qaQuestionInputEl;
      targetInput.focus();
      targetInput.setSelectionRange(targetInput.value.length, targetInput.value.length);
    }, 20);
  }

  toggleQaAnswerPreview(force = null) {
    this.qaAnswerPreviewMode = typeof force === 'boolean' ? force : !this.qaAnswerPreviewMode;
    this.syncQaAnswerPreviewUI();
  }

  syncQaAnswerPreviewUI() {
    const isPrev = Boolean(this.qaAnswerPreviewMode);
    if (this.qaAnswerPreviewToggleBtn) {
      this.qaAnswerPreviewToggleBtn.textContent = isPrev ? '编辑' : '预览';
    }
    if (this.qaAnswerInputEl) this.qaAnswerInputEl.style.display = isPrev ? 'none' : '';
    if (this.qaAnswerPreviewEl) {
      this.qaAnswerPreviewEl.style.display = isPrev ? 'block' : 'none';
      if (isPrev) {
        const val = this.qaAnswerInputEl?.value?.trim() || '';
        if (val) {
          this.renderAiMarkdownInto(this.qaAnswerPreviewEl, val);
        } else {
          this.qaAnswerPreviewEl.innerHTML = `<span class="pc-hover-qa-empty">暂无解答内容</span>`;
        }
      }
    }
  }

  positionQaPopover() {
    if (!this.qaPopEl) return;
    const popRect = this.qaPopEl.getBoundingClientRect();
    const popW = popRect.width || 820;
    const popH = popRect.height || 540;
    const left = Math.max(16, Math.round((window.innerWidth - popW) / 2));
    const top = Math.max(52, Math.round((window.innerHeight - popH) / 2));
    this.qaPopEl.style.left = `${left}px`;
    this.qaPopEl.style.top = `${top}px`;
  }

  hideQaPopover() {
    this.abortQaStream();
    this.qaPopEl?.classList.remove('is-visible');
    this.editingQaCtx = null;
  }

  abortQaStream() {
    if (this.qaAbortCtrl) {
      try {
        this.qaAbortCtrl.abort();
      } catch (_) {}
      this.qaAbortCtrl = null;
      this.updateQaAiButtonState(false);
    }
  }

  updateQaAiButtonState(isStreaming) {
    if (!this.qaAskAiBtn) return;
    this.qaAskAiBtn.classList.toggle('is-streaming', Boolean(isStreaming));
    this.qaAskAiBtn.innerHTML = isStreaming
      ? `${ICON_STOP}<span>停止</span>`
      : `${ICON_SPARKLE}<span>问 AI</span>`;
    if (this.qaFollowSendBtn) {
      this.qaFollowSendBtn.disabled = Boolean(isStreaming);
    }
  }

  async extractSectionContext(ctx) {
    const selected = ctx?.selectedText || '';
    let para = '';
    try {
      if (ctx?.section?.el) {
        para = normalizeWs(ctx.section.el.textContent || '').trim();
      }
      if (!para && ctx?.file) {
        const raw = await this.app.vault.cachedRead(ctx.file);
        const lines = raw.split('\n');
        const ls = typeof ctx.section?.lineStart === 'number' ? ctx.section.lineStart : ctx.section?.start?.line ?? 0;
        const le = typeof ctx.section?.lineEnd === 'number' ? ctx.section.lineEnd : ctx.section?.end?.line ?? ls;
        para = lines.slice(Math.max(0, ls - 2), Math.min(lines.length, le + 3)).join('\n');
      }
    } catch (_) {}
    if (para.length > 1400) para = para.slice(0, 1400) + '…';
    return { selected, para, title: ctx?.file?.basename || '' };
  }

  async handleQaAiTrigger() {
    if (this.qaAbortCtrl) {
      this.abortQaStream();
      return;
    }
    if (!this.plugin?.isAiConfigured?.()) {
      this.qaConfigHintEl.classList.add('is-visible');
      this.showToast('请先在插件设置中填写 AI 接口配置');
      return;
    }
    this.qaConfigHintEl.classList.remove('is-visible');

    const ctx = this.editingQaCtx;
    if (!ctx) return;

    let qText = this.qaQuestionInputEl.value.trim();
    if (!qText) {
      qText = `请结合上下文，通俗清晰地解释这段内容的核心含义与关键点。`;
      this.qaQuestionInputEl.value = '这段内容应该如何理解？';
    }

    const { selected, para, title } = await this.extractSectionContext(ctx);
    const sysPrompt =
      String(this.plugin.settings?.aiSystemPrompt || '').trim() ||
      '你是一位严谨、清晰、耐心的学习助教。请结合用户提供的笔记原文与上下文，用自然易懂的简体中文解答疑问；涉及数学公式请使用标准 LaTeX（行内 $...$，独立公式 $$...$$）。';

    const userPrompt = [
      title ? `【笔记标题】${title}` : '',
      `【选中原文】${selected}`,
      para && para !== selected ? `【所在段落上下文】${para}` : '',
      `【我的疑问】${qText}`
    ]
      .filter(Boolean)
      .join('\n\n');

    this.qaChatHistory = [
      { role: 'system', content: sysPrompt },
      { role: 'user', content: userPrompt, displayText: qText }
    ];

    await this.runQaAiStream(true);
  }

  async handleImagePaste(e, scope) {
    const items = Array.from(e.clipboardData?.items || []);
    const imgFiles = [];
    for (const it of items) {
      if (it.type && it.type.startsWith('image/')) {
        const f = it.getAsFile?.();
        if (f) imgFiles.push(f);
      }
    }
    if (!imgFiles.length) return;
    e.preventDefault();
    await this.addPendingImages(scope, imgFiles);
  }

  async addPendingImages(scope, files) {
    const arr = scope === 'qa' ? this.qaPendingImages : this.docPendingImages;
    const remain = Math.max(0, 6 - arr.length);
    if (!remain) {
      this.showToast('单次最多附带 6 张图片');
      return;
    }
    for (const f of files.slice(0, remain)) {
      if (!f.type.startsWith('image/')) continue;
      try {
        const dataUrl = await compressImageFileToDataUrl(f);
        if (dataUrl) arr.push(dataUrl);
      } catch (_) {}
    }
    this.renderPendingImageStrip(scope);
  }

  renderPendingImageStrip(scope) {
    const arr = scope === 'qa' ? this.qaPendingImages : this.docPendingImages;
    const strip = scope === 'qa' ? this.qaImgStripEl : this.docImgStripEl;
    if (!strip) return;
    strip.replaceChildren();
    strip.classList.toggle('has-images', arr.length > 0);
    arr.forEach((url, idx) => {
      const thumb = document.createElement('div');
      thumb.className = 'pc-ai-img-thumb';
      const img = document.createElement('img');
      img.src = url;
      img.alt = `image-${idx + 1}`;
      const rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'pc-ai-img-rm';
      rm.innerHTML = ICON_CLOSE;
      rm.title = '移除图片';
      rm.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        arr.splice(idx, 1);
        this.renderPendingImageStrip(scope);
      });
      thumb.append(img, rm);
      strip.appendChild(thumb);
    });
  }

  async sendQaFollowUp() {
    if (this.qaAbortCtrl) return;
    const text = this.qaFollowInputEl.value.trim();
    const images = this.qaPendingImages.slice();
    if (!text && !images.length) return;
    if (!this.plugin?.isAiConfigured?.()) {
      this.qaConfigHintEl.classList.add('is-visible');
      return;
    }
    this.qaFollowInputEl.value = '';
    this.qaPendingImages = [];
    this.renderPendingImageStrip('qa');

    if (!this.qaChatHistory.length) {
      this.qaQuestionInputEl.value = this.qaQuestionInputEl.value.trim() || text || '请看图片并解答';
      await this.handleQaAiTrigger();
      return;
    }

    this.qaChatHistory.push({
      role: 'user',
      content: buildMultimodalContent(text, images),
      displayText: text,
      images
    });
    await this.runQaAiStream(false);
  }

  async runQaAiStream(autoFillAnswer) {
    this.qaThreadWrapEl.classList.add('is-open');
    const assistantMsg = { role: 'assistant', content: '', streaming: true };
    this.qaChatHistory.push(assistantMsg);
    this.renderQaThread();
    if (this.editingQaCtx?.rect) {
      requestAnimationFrame(() => this.positionQaPopover(this.editingQaCtx.rect));
    }

    const apiMessages = this.qaChatHistory
      .filter((m) => m !== assistantMsg)
      .map((m) => ({ role: m.role, content: m.content }));

    const ctrl = new AbortController();
    this.qaAbortCtrl = ctrl;
    this.updateQaAiButtonState(true);

    try {
      let lastRenderAt = 0;
      let pendingTimer = null;
      const flushStreamRender = () => {
        pendingTimer = null;
        lastRenderAt = Date.now();
        this.renderQaThread();
      };
      const full = await this.plugin.streamAiChat(apiMessages, {
        signal: ctrl.signal,
        onChunk: (_delta, acc) => {
          assistantMsg.content = acc;
          const elapsed = Date.now() - lastRenderAt;
          if (elapsed >= 180) {
            clearTimeout(pendingTimer);
            flushStreamRender();
          } else if (!pendingTimer) {
            pendingTimer = setTimeout(flushStreamRender, 180 - elapsed);
          }
        }
      });
      clearTimeout(pendingTimer);
      assistantMsg.content = full || assistantMsg.content || '（未返回内容）';
    } catch (err) {
      if (err?.name === 'AbortError') {
        assistantMsg.content = (assistantMsg.content || '') + '\n（已停止生成）';
      } else {
        assistantMsg.error = true;
        assistantMsg.content = `请求失败：${err?.message || err}`;
      }
    } finally {
      assistantMsg.streaming = false;
      if (this.qaAbortCtrl === ctrl) {
        this.qaAbortCtrl = null;
        this.updateQaAiButtonState(false);
      }
      this.renderQaThread();
      if (this.editingQaCtx?.rect) {
        requestAnimationFrame(() => this.positionQaPopover(this.editingQaCtx.rect));
      }
    }
  }

  renderAiMarkdownInto(containerEl, rawMarkdown) {
    containerEl.replaceChildren();
    const md = normalizeAiMarkdown(rawMarkdown);
    const mdRenderer = this.mathApi?.MarkdownRenderer;
    const sourcePath = this.getActiveMainMarkdownView()?.file?.path || '';
    if (mdRenderer && typeof mdRenderer.render === 'function' && this.plugin) {
      containerEl.classList.add('pc-ai-md', 'markdown-rendered');
      Promise.resolve(mdRenderer.render(this.app, md, containerEl, sourcePath, this.plugin))
        .then(() => {
          if (typeof this.mathApi?.finishRenderMath === 'function') {
            try {
              this.mathApi.finishRenderMath();
            } catch (_) {}
          }
        })
        .catch(() => {
          renderNoteRichText(containerEl, md, this.mathApi);
        });
    } else {
      renderNoteRichText(containerEl, md, this.mathApi);
    }
  }

  renderQaThread() {
    if (!this.qaThreadEl) return;
    this.qaThreadEl.replaceChildren();
    const visible = this.qaChatHistory.filter((m) => m.role !== 'system');
    for (const msg of visible) {
      const item = document.createElement('div');
      item.className = `pc-qa-msg is-${msg.role}`;
      if (msg.error) item.classList.add('is-error');

      const body = document.createElement('div');
      body.className = 'pc-qa-msg-body';
      if (msg.role === 'user') {
        if (Array.isArray(msg.images) && msg.images.length) {
          const grid = document.createElement('div');
          grid.className = 'pc-ai-msg-imgs';
          for (const url of msg.images) {
            const im = document.createElement('img');
            im.src = url;
            im.className = 'pc-ai-msg-img';
            im.addEventListener('click', () => this.plugin?.openImageLightbox?.(url, '附件图片'));
            grid.appendChild(im);
          }
          body.appendChild(grid);
        }
        const txt = msg.displayText ?? (typeof msg.content === 'string' ? msg.content : '');
        if (txt) {
          const span = document.createElement('div');
          span.textContent = txt;
          body.appendChild(span);
        }
      } else if (msg.streaming && !msg.content) {
        body.textContent = '思考中…';
        body.classList.add('is-thinking');
      } else {
        this.renderAiMarkdownInto(body, msg.content);
      }
      item.appendChild(body);

      if (msg.role === 'assistant' && !msg.streaming && !msg.error && msg.content) {
        const acts = document.createElement('div');
        acts.className = 'pc-qa-msg-acts';

        const useBtn = document.createElement('button');
        useBtn.type = 'button';
        useBtn.className = 'pc-qa-mini-act';
        useBtn.textContent = '← 填入解答';
        useBtn.addEventListener('click', () => {
          this.qaAnswerInputEl.value = msg.content.trim();
          if (this.qaAnswerPreviewMode) this.syncQaAnswerPreviewUI();
          this.showToast('已填入左侧解答区');
        });

        const appendBtn = document.createElement('button');
        appendBtn.type = 'button';
        appendBtn.className = 'pc-qa-mini-act';
        appendBtn.textContent = '← 追加';
        appendBtn.addEventListener('click', () => {
          const cur = this.qaAnswerInputEl.value.trim();
          this.qaAnswerInputEl.value = cur ? `${cur}\n\n${msg.content.trim()}` : msg.content.trim();
          if (this.qaAnswerPreviewMode) this.syncQaAnswerPreviewUI();
          this.showToast('已追加到左侧解答区');
        });

        const copyBtn = document.createElement('button');
        copyBtn.type = 'button';
        copyBtn.className = 'pc-qa-mini-act';
        copyBtn.textContent = '复制';
        copyBtn.addEventListener('click', () => {
          navigator.clipboard?.writeText?.(msg.content).catch(() => {});
          this.showToast('已复制回答');
        });

        acts.append(useBtn, appendBtn, copyBtn);
        item.appendChild(acts);
      }
      this.qaThreadEl.appendChild(item);
    }
    this.qaThreadEl.scrollTop = this.qaThreadEl.scrollHeight;
  }

  async saveQaFromPopover() {
    const qText = this.qaQuestionInputEl.value.trim();
    const aText = this.qaAnswerInputEl.value.trim();
    if (!this.editingQaCtx) return;

    // Standalone Q&A (from interactive Shadow DOM cards, formulas, or non-inline selections)
    if (this.editingQaCtx.standalone && this.editingQaCtx.file) {
      if (!qText && !aText) {
        this.hideQaPopover();
        return;
      }
      const filePath = this.editingQaCtx.file.path;
      let list = this.standaloneQaByFile.get(filePath);
      if (!list) {
        list = [];
        this.standaloneQaByFile.set(filePath, list);
      }
      const anchor = this.editingQaCtx.standaloneAnchor || { line: 0, heading: '' };
      if (this.editingQaCtx.standaloneId) {
        const existing = list.find((it) => it.id === this.editingQaCtx.standaloneId);
        if (existing) {
          existing.question = qText;
          existing.answer = aText;
        }
      } else {
        list.push({
          id: `sqa_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          quote: this.editingQaCtx.selectedText || '',
          question: qText,
          answer: aText,
          line: typeof anchor.line === 'number' ? anchor.line : 0,
          heading: anchor.heading || ''
        });
      }
      this.persistStandaloneQa();
      this.scheduleSummaryBadgeUpdate();
      this.scheduleCardQaDecorate();
      if (this.summaryOpen && this.summaryTab === 'list') this.renderSummaryList();
      this.hideQaPopover();
      this.showToast(aText ? '已保存疑问与解答' : '已记下疑问');
      return;
    }

    const chosenColor = this.editingQaColor || 'none';
    this.activeSelectionCtx = this.editingQaCtx;
    const ok = await this.mutateActiveSection((blockSrc, ctx) => {
      if (ctx.existingMarkEl) {
        const found = this.findExistingMarkInBlock(blockSrc, ctx.section.el, ctx.existingMarkEl);
        if (found) {
          if (!qText && !aText && !found.note && chosenColor === 'none') {
            return blockSrc.slice(0, found.start) + found.inner + blockSrc.slice(found.end);
          }
          const replacement = buildMarkTag(found.inner, chosenColor, found.note, qText, aText);
          return blockSrc.slice(0, found.start) + replacement + blockSrc.slice(found.end);
        }
      }
      if (!qText && !aText && chosenColor === 'none') return blockSrc;
      const span = findSelectionSpanInBlock(blockSrc, ctx.selectedText, ctx.prefix, ctx.suffix);
      if (!span) return blockSrc;
      const rawInner = blockSrc.slice(span.srcStart, span.srcEnd);
      const replacement = buildMarkTag(rawInner, chosenColor, '', qText, aText);
      return blockSrc.slice(0, span.srcStart) + replacement + blockSrc.slice(span.srcEnd);
    });

    if (ok) {
      window.getSelection()?.removeAllRanges();
      this.hideQaPopover();
      this.showToast(aText ? '已保存疑问与解答' : '已记下疑问');
    }
  }

  async deleteQaOnly() {
    if (this.editingQaCtx?.standalone && this.editingQaCtx.file && this.editingQaCtx.standaloneId) {
      const fp = this.editingQaCtx.file.path;
      const list = this.standaloneQaByFile.get(fp) || [];
      this.standaloneQaByFile.set(
        fp,
        list.filter((it) => it.id !== this.editingQaCtx.standaloneId)
      );
      this.persistStandaloneQa();
      this.scheduleSummaryBadgeUpdate();
      this.scheduleCardQaDecorate();
      if (this.summaryOpen && this.summaryTab === 'list') this.renderSummaryList();
      this.hideQaPopover();
      this.showToast('已删除疑问');
      return;
    }
    if (!this.editingQaCtx?.existingMarkEl) {
      this.hideQaPopover();
      return;
    }
    this.activeSelectionCtx = this.editingQaCtx;
    const ok = await this.mutateActiveSection((blockSrc, ctx) => {
      const found = this.findExistingMarkInBlock(blockSrc, ctx.section.el, ctx.existingMarkEl);
      if (!found) return blockSrc;
      if (found.color === 'none' && !found.note) {
        return blockSrc.slice(0, found.start) + found.inner + blockSrc.slice(found.end);
      }
      const replacement = buildMarkTag(found.inner, found.color, found.note, '', '');
      return blockSrc.slice(0, found.start) + replacement + blockSrc.slice(found.end);
    });
    if (ok) {
      this.hideQaPopover();
      this.showToast('已删除疑问');
    }
  }

  /* ========================================================================
     Per-Note Annotation Summary + Whole-Note AI Companion Drawer
     ======================================================================== */
  toggleSummaryDrawer() {
    if (this.summaryOpen) this.closeSummaryDrawer();
    else this.openSummaryDrawer();
  }

  positionSummaryDrawer(anchorPoint = null) {
    if (!this.summaryEl) return;
    if (!anchorPoint || typeof anchorPoint.x !== 'number' || typeof anchorPoint.y !== 'number') {
      // Reset to default top-right dock position
      this.summaryEl.style.left = '';
      this.summaryEl.style.top = '';
      this.summaryEl.style.right = '';
      return;
    }
    const isAi = this.summaryTab === 'ai';
    const isEmptyAi = isAi && this.summaryAiPaneEl?.classList.contains('is-empty');
    const estW = isAi ? Math.min(468, window.innerWidth - 36) : 348;
    const realH = this.summaryEl.getBoundingClientRect().height;
    const estH =
      realH > 60
        ? Math.min(realH, window.innerHeight - 72)
        : isEmptyAi
          ? 156
          : isAi
            ? Math.min(580, window.innerHeight - 96)
            : Math.min(520, window.innerHeight - 96);

    // Horizontally place near cursor (prefer slightly right, flip left if needed)
    let left = anchorPoint.x - estW * 0.25;
    left = Math.max(16, Math.min(window.innerWidth - estW - 16, left));

    // Vertically align the bottom composer (input box) right near the cursor!
    let top = isAi ? anchorPoint.y - estH + 46 : anchorPoint.y - 36;
    if (top < 50) top = 50;
    if (top + estH > window.innerHeight - 16) {
      top = Math.max(50, window.innerHeight - estH - 16);
    }

    this.summaryEl.style.right = 'auto';
    this.summaryEl.style.left = `${Math.round(left)}px`;
    this.summaryEl.style.top = `${Math.round(top)}px`;
  }

  keepSummaryDrawerInViewport() {
    if (!this.summaryEl || !this.summaryOpen || this.summaryEl.style.right !== 'auto') return;
    requestAnimationFrame(() => {
      const r = this.summaryEl.getBoundingClientRect();
      if (!r.height) return;
      let nextTop = r.top;
      if (r.bottom > window.innerHeight - 16) {
        nextTop = Math.max(50, window.innerHeight - r.height - 16);
      }
      if (nextTop < 50) nextTop = 50;
      if (Math.abs(nextTop - r.top) > 2) {
        this.summaryEl.style.top = `${Math.round(nextTop)}px`;
      }
    });
  }

  async openSummaryDrawer(tab = null, anchorPoint = null) {
    this.hideToolbar();
    this.hideNotePopover();
    this.hideQaPopover();
    this.summaryOpen = true;
    if (tab === 'ai' || tab === 'list') {
      this.summaryTab = tab;
    }
    this.docAiCurrentAnchor = this.captureReadingAnchor(anchorPoint?.targetEl || null);
    this.syncSummaryTabUI();

    if (this.summaryTab === 'ai') {
      await this.hydrateAiHistories();
      this.renderDocAiMessages();
      this.positionSummaryDrawer(anchorPoint);
      this.summaryEl.classList.add('is-open');
      this.keepSummaryDrawerInViewport();
      setTimeout(() => this.docAiInputEl?.focus(), 40);
      // Update badge count silently without blocking or flickering AI pane
      this.updateTopBadge();
    } else {
      this.positionSummaryDrawer(anchorPoint);
      this.summaryEl.classList.add('is-open');
      await this.renderSummaryList();
    }
  }

  async openAiCompanion(anchorPoint = null, prefillText = '') {
    await this.openSummaryDrawer('ai', anchorPoint);
    if (prefillText && this.docAiInputEl) {
      this.docAiInputEl.value = prefillText;
      this.docAiInputEl.focus();
      this.docAiInputEl.setSelectionRange(prefillText.length, prefillText.length);
    }
  }

  switchSummaryTab(tab) {
    this.summaryTab = tab === 'ai' ? 'ai' : 'list';
    this.syncSummaryTabUI();
    if (this.summaryTab === 'ai') {
      this.renderDocAiMessages();
      setTimeout(() => this.docAiInputEl?.focus(), 30);
    } else {
      this.renderSummaryList();
    }
  }

  syncAiModelSelectors() {
    const meta = this.plugin?.getAiModelMeta?.(this.plugin?.settings?.aiModel) || {
      id: this.plugin?.settings?.aiModel || '',
      shortLabel: this.plugin?.settings?.aiModel || '选择模型',
      provider: ''
    };
    const updateBtn = (btn) => {
      if (!btn) return;
      const textEl = btn.querySelector('.pc-model-trigger-text');
      const provEl = btn.querySelector('.pc-model-trigger-prov');
      if (textEl) textEl.textContent = meta.shortLabel || meta.id || '选择模型';
      if (provEl) {
        provEl.textContent = meta.provider === 'auto' ? 'AUTO' : meta.provider || '';
        provEl.classList.toggle('is-auto', meta.provider === 'auto');
        provEl.style.display = meta.provider ? '' : 'none';
      }
      btn.title = meta.id || '切换模型';
    };
    updateBtn(this.qaModelTriggerBtn);
    updateBtn(this.docAiModelTriggerBtn);
  }

  syncSummaryTabUI() {
    const isAi = this.summaryTab === 'ai';
    this.summaryEl?.classList.toggle('is-ai-wide', isAi);
    this.tabListBtn?.classList.toggle('is-active', !isAi);
    this.tabAiBtn?.classList.toggle('is-active', isAi);
    this.summaryListPaneEl?.classList.toggle('is-active', !isAi);
    this.summaryAiPaneEl?.classList.toggle('is-active', isAi);
    if (this.summaryExportBtn) this.summaryExportBtn.style.display = isAi ? 'none' : '';
    if (this.docAiClearBtn) this.docAiClearBtn.style.display = isAi ? '' : 'none';
    if (isAi) {
      this.syncAiModelSelectors();
      this.plugin?.fetchAiModels?.(false)?.then(() => this.syncAiModelSelectors())?.catch(() => {});
    }
  }

  closeSummaryDrawer() {
    this.summaryOpen = false;
    this.summaryEl.classList.remove('is-open');
  }

  getDocChatHistoryForActiveFile() {
    const file = this.getActiveMainMarkdownView()?.file;
    if (!file) return { file: null, history: [] };
    let hist = this.docChatHistories.get(file.path);
    if (!hist) {
      hist = [];
      this.docChatHistories.set(file.path, hist);
    }
    return { file, history: hist };
  }

  clearDocAiChat() {
    this.abortDocAiStream();
    const { file } = this.getDocChatHistoryForActiveFile();
    if (file) {
      this.docChatHistories.set(file.path, []);
      this.persistAiHistories();
    }
    this.renderDocAiMessages();
  }

  abortDocAiStream() {
    if (this.docAiAbortCtrl) {
      try {
        this.docAiAbortCtrl.abort();
      } catch (_) {}
      this.docAiAbortCtrl = null;
      this.updateDocAiSendBtnState(false);
    }
  }

  updateDocAiSendBtnState(isStreaming) {
    if (!this.docAiSendBtn) return;
    this.docAiSendBtn.classList.toggle('is-streaming', Boolean(isStreaming));
    this.docAiSendBtn.title = isStreaming ? '停止生成' : '发送';
    this.docAiSendBtn.innerHTML = isStreaming ? ICON_STOP : ICON_SEND;
  }

  handleDocAiSendClick() {
    if (this.docAiAbortCtrl) {
      this.abortDocAiStream();
      return;
    }
    this.sendDocAiMessage();
  }

  renderDocAiMessages() {
    if (!this.docAiMessagesEl) return;
    this.docAiMessagesEl.replaceChildren();
    const { file, history } = this.getDocChatHistoryForActiveFile();

    if (!file) {
      const empty = document.createElement('div');
      empty.className = 'pc-summary-empty';
      empty.textContent = '请先打开一篇笔记，即可基于整篇内容实时问答';
      this.docAiMessagesEl.appendChild(empty);
      return;
    }

    if (!this.plugin?.isAiConfigured?.()) {
      const cfgBox = document.createElement('div');
      cfgBox.className = 'pc-ai-setup-card';
      cfgBox.innerHTML = `<div class="pc-ai-setup-title">尚未配置 AI 接口</div><div class="pc-ai-setup-desc">支持 DeepSeek、OpenAI、硅基流动、中转站或本地 Ollama，配置一次即可在划词疑问与整篇伴读中使用。</div>`;
      const cfgBtn = document.createElement('button');
      cfgBtn.type = 'button';
      cfgBtn.className = 'pc-note-btn is-primary';
      cfgBtn.textContent = '打开插件设置去配置';
      cfgBtn.addEventListener('click', () => this.plugin?.openPluginSettings?.());
      cfgBox.appendChild(cfgBtn);
      this.docAiMessagesEl.appendChild(cfgBox);
      return;
    }

    if (this.docAiClearBtn) {
      this.docAiClearBtn.style.display = this.summaryTab === 'ai' && history.length > 0 ? '' : 'none';
    }
    this.summaryAiPaneEl?.classList.toggle('is-empty', history.length === 0);

    if (!history.length) {
      return;
    }
    this.keepSummaryDrawerInViewport();

    for (const msg of history) {
      if (msg.role === 'user' && msg.anchor && (msg.anchor.heading || typeof msg.anchor.line === 'number')) {
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = 'pc-ai-anchor-pill';
        const locLabel = msg.anchor.heading
          ? `${msg.anchor.heading} · L${msg.anchor.line + 1}`
          : `第 ${msg.anchor.line + 1} 行`;
        pill.textContent = `⌖ ${locLabel}`;
        pill.title = '点击跳回提问时的原文位置';
        pill.addEventListener('click', () => this.jumpToDocAnchor(msg.anchor));
        this.docAiMessagesEl.appendChild(pill);
      }

      const item = document.createElement('div');
      item.className = `pc-qa-msg is-${msg.role}`;
      if (msg.error) item.classList.add('is-error');

      const body = document.createElement('div');
      body.className = 'pc-qa-msg-body';
      if (msg.role === 'user') {
        if (Array.isArray(msg.images) && msg.images.length) {
          const grid = document.createElement('div');
          grid.className = 'pc-ai-msg-imgs';
          for (const url of msg.images) {
            const im = document.createElement('img');
            im.src = url;
            im.className = 'pc-ai-msg-img';
            im.addEventListener('click', () => this.plugin?.openImageLightbox?.(url, '附件图片'));
            grid.appendChild(im);
          }
          body.appendChild(grid);
        } else if (msg.hasImages) {
          const tag = document.createElement('div');
          tag.className = 'pc-ai-img-saved-tag';
          tag.textContent = `[附图 ×${msg.hasImages}]`;
          body.appendChild(tag);
        }
        const txt = msg.displayText ?? (typeof msg.content === 'string' ? msg.content : '');
        if (txt) {
          const span = document.createElement('div');
          span.textContent = txt;
          body.appendChild(span);
        }
      } else if (msg.streaming && !msg.content) {
        body.textContent = '思考中…';
        body.classList.add('is-thinking');
      } else {
        this.renderAiMarkdownInto(body, msg.content);
      }
      item.appendChild(body);

      if (msg.role === 'assistant' && !msg.streaming && !msg.error && msg.content) {
        const acts = document.createElement('div');
        acts.className = 'pc-qa-msg-acts';
        const copyBtn = document.createElement('button');
        copyBtn.type = 'button';
        copyBtn.className = 'pc-qa-mini-act';
        copyBtn.textContent = '复制回答';
        copyBtn.addEventListener('click', () => {
          navigator.clipboard?.writeText?.(msg.content).catch(() => {});
          this.showToast('已复制回答');
        });
        acts.appendChild(copyBtn);
        item.appendChild(acts);
      }
      this.docAiMessagesEl.appendChild(item);
    }
    this.docAiMessagesEl.scrollTop = this.docAiMessagesEl.scrollHeight;
  }

  async sendDocAiMessage(presetText = null) {
    if (this.docAiAbortCtrl) return;
    const text = (presetText !== null ? presetText : this.docAiInputEl.value).trim();
    const images = presetText !== null ? [] : this.docPendingImages.slice();
    if (!text && !images.length) return;
    if (!this.plugin?.isAiConfigured?.()) {
      this.renderDocAiMessages();
      this.showToast('请先配置 AI 接口');
      return;
    }

    const { file, history } = this.getDocChatHistoryForActiveFile();
    if (!file) return;
    if (presetText === null) {
      this.docAiInputEl.value = '';
      this.docPendingImages = [];
      this.renderPendingImageStrip('doc');
    }

    // Build compact note context (strip huge inline chatgpt-card JSON blocks)
    let rawNote = '';
    try {
      rawNote = await this.app.vault.cachedRead(file);
    } catch (_) {}
    const cleaned = rawNote
      .replace(/```chatgpt-card[\s\S]*?```/g, '[交互卡片]')
      .replace(/```ui-card[\s\S]*?```/g, '[交互卡片]')
      .trim();
    const truncated = cleaned.length > 12000 ? cleaned.slice(0, 12000) + '\n…（后文已截断）' : cleaned;

    // Capture current reading location so long notes always include the exact section being read
    const anchor = this.captureReadingAnchor(null) || this.docAiCurrentAnchor || null;
    let localCtx = '';
    if (anchor && typeof anchor.line === 'number') {
      const lines = rawNote.split('\n');
      const s = Math.max(0, anchor.line - 12);
      const e = Math.min(lines.length, anchor.line + 28);
      localCtx = lines
        .slice(s, e)
        .join('\n')
        .replace(/```chatgpt-card[\s\S]*?```/g, '[交互卡片]')
        .replace(/```ui-card[\s\S]*?```/g, '[交互卡片]')
        .trim();
      if (localCtx.length > 2600) localCtx = localCtx.slice(0, 2600) + '…';
    }

    const sysBase =
      String(this.plugin.settings?.aiSystemPrompt || '').trim() ||
      '你是一位严谨、清晰、耐心的学习助教。请结合用户提供的笔记原文与上下文，用自然易懂的简体中文解答疑问；涉及数学公式请使用标准 LaTeX（行内 $...$，独立公式 $$...$$）。';
    const anchorPart = localCtx
      ? `\n\n用户当前正在阅读的位置${anchor?.heading ? `（章节：${anchor.heading}）` : ''}附近原文：\n---\n${localCtx}\n---`
      : '';
    const systemMsg = `${sysBase}${anchorPart}\n\n以下是用户当前正在阅读的笔记《${file.basename}》全文参考：\n---\n${truncated}\n---`;

    history.push({
      role: 'user',
      content: buildMultimodalContent(text, images),
      displayText: text,
      images,
      anchor: anchor ? { line: anchor.line, heading: anchor.heading } : undefined
    });
    const assistantMsg = { role: 'assistant', content: '', streaming: true };
    history.push(assistantMsg);
    this.renderDocAiMessages();

    const apiMessages = [
      { role: 'system', content: systemMsg },
      ...history.filter((m) => m !== assistantMsg && !m.error).slice(-10).map((m) => ({ role: m.role, content: m.content }))
    ];

    const ctrl = new AbortController();
    this.docAiAbortCtrl = ctrl;
    this.updateDocAiSendBtnState(true);

    try {
      let lastRenderAt = 0;
      let pendingTimer = null;
      const flushStreamRender = () => {
        pendingTimer = null;
        lastRenderAt = Date.now();
        this.renderDocAiMessages();
      };
      const full = await this.plugin.streamAiChat(apiMessages, {
        signal: ctrl.signal,
        onChunk: (_delta, acc) => {
          assistantMsg.content = acc;
          const elapsed = Date.now() - lastRenderAt;
          if (elapsed >= 180) {
            clearTimeout(pendingTimer);
            flushStreamRender();
          } else if (!pendingTimer) {
            pendingTimer = setTimeout(flushStreamRender, 180 - elapsed);
          }
        }
      });
      clearTimeout(pendingTimer);
      assistantMsg.content = full || assistantMsg.content || '（未返回内容）';
    } catch (err) {
      if (err?.name === 'AbortError') {
        assistantMsg.content = (assistantMsg.content || '') + '\n（已停止生成）';
      } else {
        assistantMsg.error = true;
        assistantMsg.content = `请求失败：${err?.message || err}`;
      }
    } finally {
      assistantMsg.streaming = false;
      if (this.docAiAbortCtrl === ctrl) {
        this.docAiAbortCtrl = null;
        this.updateDocAiSendBtnState(false);
      }
      this.persistAiHistories();
      this.renderDocAiMessages();
    }
  }

  scheduleSummaryBadgeUpdate() {
    clearTimeout(this._badgeTimer);
    this._badgeTimer = setTimeout(() => this.updateTopBadge(), 160);
  }

  async getAllAnnotationsForFile(file) {
    if (!file) return [];
    await this.hydrateStandaloneQa();
    const raw = await this.app.vault.cachedRead(file);
    const inlineList = parseAllAnnotations(raw);
    const standaloneRaw = this.standaloneQaByFile.get(file.path) || [];
    const standaloneList = standaloneRaw.map((s) => ({
      type: 'standalone-qa',
      standalone: true,
      id: s.id,
      color: 'none',
      note: '',
      question: s.question || '',
      answer: s.answer || '',
      text: s.quote || '',
      plainText: s.quote || '',
      line: typeof s.line === 'number' ? s.line : 0,
      heading: s.heading || '',
      absStart: 0,
      absEnd: 0,
      raw: ''
    }));
    return [...inlineList, ...standaloneList].sort((a, b) => (a.line || 0) - (b.line || 0));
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
      const list = await this.getAllAnnotationsForFile(file);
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

    const all = await this.getAllAnnotationsForFile(file);
    this.summaryCountEl.textContent = String(all.length);

    const filtered = all.filter((item) => {
      if (this.summaryFilter === 'all') return true;
      if (this.summaryFilter === 'notes') return Boolean(item.note);
      if (this.summaryFilter === 'qa') return Boolean(item.question || item.answer);
      return item.color === this.summaryFilter;
    });

    this.summaryListEl.replaceChildren();
    if (!filtered.length) {
      const empty = document.createElement('div');
      empty.className = 'pc-summary-empty';
      empty.textContent =
        all.length === 0
          ? '阅读模式下划选任意文字，即可荧光高亮、写批注或记下疑问向 AI 提问'
          : '当前筛选条件下暂无标注';
      this.summaryListEl.appendChild(empty);
      return;
    }

    for (const item of filtered) {
      const hasQa = Boolean(item.question || item.answer);
      const card = document.createElement('div');
      card.className = `pc-summary-item is-color-${hasQa && item.color === 'none' ? 'qa' : item.color}`;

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

      if (hasQa) {
        const qaBox = document.createElement('div');
        qaBox.className = 'pc-summary-item-qa';
        if (item.question) {
          const qLine = document.createElement('div');
          qLine.className = 'pc-summary-qa-line';
          const qTag = document.createElement('span');
          qTag.className = 'pc-hover-qa-tag is-q';
          qTag.textContent = 'Q';
          const qVal = document.createElement('span');
          qVal.className = 'pc-summary-qa-val';
          renderNoteRichText(qVal, item.question, this.mathApi);
          qLine.append(qTag, qVal);
          qaBox.appendChild(qLine);
        }
        if (item.answer) {
          const aLine = document.createElement('div');
          aLine.className = 'pc-summary-qa-line';
          const aTag = document.createElement('span');
          aTag.className = 'pc-hover-qa-tag is-a';
          aTag.textContent = 'A';
          const aVal = document.createElement('span');
          aVal.className = 'pc-summary-qa-val';
          renderNoteRichText(aVal, item.answer, this.mathApi);
          aLine.append(aTag, aVal);
          qaBox.appendChild(aLine);
        } else {
          const badge = document.createElement('span');
          badge.className = 'pc-summary-qa-open-tag';
          badge.textContent = '待解答';
          qaBox.appendChild(badge);
        }
        body.appendChild(qaBox);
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
      card.addEventListener('click', () => {
        this.jumpToAnnotation(mdView, item);
        if (item.standalone) {
          this.openStandaloneQaEditor({
            view: mdView,
            file,
            selectedText: item.plainText,
            existingItem: item
          });
        }
      });
      this.summaryListEl.appendChild(card);
    }
  }

  async removeAnnotationBySpan(file, item) {
    if (!file || !item) return;
    if (item.standalone && item.id) {
      const list = this.standaloneQaByFile.get(file.path) || [];
      this.standaloneQaByFile.set(
        file.path,
        list.filter((it) => it.id !== item.id)
      );
      this.persistStandaloneQa();
      this.scheduleSummaryBadgeUpdate();
      this.scheduleCardQaDecorate();
      await this.renderSummaryList();
      return;
    }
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
    const list = await this.getAllAnnotationsForFile(file);
    if (!list.length) return;

    const out = [`## ${file.basename} · 标注与疑问摘录（共 ${list.length} 条）`, ''];
    for (const item of list) {
      out.push(`> ${item.plainText}`);
      if (item.note) out.push(`- 批注：${item.note}`);
      if (item.question) out.push(`- 疑问：${item.question}`);
      if (item.answer) out.push(`- 解答：${item.answer}`);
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
    this.abortQaStream();
    this.abortDocAiStream();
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
    this.qaPopEl?.remove();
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
