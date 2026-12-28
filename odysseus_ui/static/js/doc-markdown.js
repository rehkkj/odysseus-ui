/**
 * doc-markdown.js — Conversão Markdown <-> HTML do editor de documentos.
 *
 * Módulo puro e isolado (sem estado, sem acesso ao chat), testável no Node:
 *   const DocMarkdown = require('./doc-markdown.js');
 *   DocMarkdown.markdownToEditor(md, { marked, DOMPurify, document });
 *   DocMarkdown.editorToMarkdown(htmlOuElemento, { document });
 *
 * No browser fica disponível em window.DocMarkdown e usa os globais
 * `marked` e `DOMPurify` já vendorizados em /odysseus/static/vendor.
 *
 * API:
 *   markdownToEditor(md, opts)          -> { html, title }
 *   editorToMarkdown(input, opts)       -> string (markdown GFM)
 *   extractTitle(md)                    -> string (primeiro H1 ou "Documento sem título")
 *   normalizeAssistantMarkdown(md, o)   -> string (opcional: só a "Síntese Final")
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DocMarkdown = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const UNTITLED = 'Documento sem título';
  const ANALYSIS_MARKER  = '## 🤖 Análise dos Agentes Especializados';
  const SYNTHESIS_MARKER = '---\n## 📋 Síntese Final';

  const BLOCK_TAGS = new Set([
    'P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'PRE',
    'BLOCKQUOTE', 'TABLE', 'HR', 'FIGURE', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER',
  ]);

  // ── Dependências (injetáveis para testes) ────────────────────────────────
  function deps(opts) {
    opts = opts || {};
    const g = typeof window !== 'undefined' ? window : globalThis;
    return {
      marked:    opts.marked    || g.marked,
      DOMPurify: opts.DOMPurify || g.DOMPurify,
      document:  opts.document  || g.document,
    };
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // ── Pré-processamento do markdown do assistente ──────────────────────────
  function normalizeAssistantMarkdown(md, options) {
    const synthesisOnly = !!(options && options.synthesisOnly);
    let text = String(md || '').replace(/\r\n/g, '\n');
    if (synthesisOnly) {
      const a = text.indexOf(ANALYSIS_MARKER);
      const s = text.indexOf(SYNTHESIS_MARKER);
      if (a !== -1 && s > a) text = text.slice(s + SYNTHESIS_MARKER.length);
    }
    return text.trim();
  }

  function stripInlineMd(s) {
    return s
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/[*_`~]/g, '')
      .replace(/<[^>]+>/g, '')
      .trim();
  }

  /** Primeiro H1 (ATX `# Título`) fora de blocos de código. */
  function extractTitle(md) {
    let inFence = false;
    for (const line of String(md || '').split('\n')) {
      if (/^\s*(```|~~~)/.test(line)) { inFence = !inFence; continue; }
      if (inFence) continue;
      const m = /^ {0,3}#\s+(.+?)\s*#*\s*$/.exec(line);
      if (m) {
        const t = stripInlineMd(m[1]);
        if (t) return t;
      }
    }
    return UNTITLED;
  }

  // ── Markdown -> HTML do editor ───────────────────────────────────────────
  function markdownToEditor(md, opts) {
    const { marked, DOMPurify, document } = deps(opts);
    const src = String(md || '');
    let html;
    if (marked) {
      // Instância isolada: não herda renderers/extensões globais do chat (config.js).
      const parser = typeof marked.Marked === 'function' ? new marked.Marked() : marked;
      html = parser.parse(src, { gfm: true, breaks: false, async: false });
    } else {
      html = src.split(/\n{2,}/).map(p => `<p>${escapeHtml(p)}</p>`).join('');
    }

    // Normaliza ANTES de sanitizar (template é inerte: nada executa/carrega).
    if (document) html = normalizeEditorHtml(html, document);

    if (DOMPurify) {
      html = DOMPurify.sanitize(html, { ADD_ATTR: ['target'] });
    }
    return { html: html || '<p><br></p>', title: extractTitle(src) };
  }

  /** Converte task lists do marked (`<input type=checkbox>`) para o formato do editor. */
  function normalizeEditorHtml(html, document) {
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    const frag = tpl.content;

    frag.querySelectorAll('input[type="checkbox"]').forEach(input => {
      const li = input.closest('li');
      if (li) {
        li.setAttribute('data-checked', input.hasAttribute('checked') || input.checked ? 'true' : 'false');
        const list = li.parentElement;
        if (list && list.tagName === 'UL') list.setAttribute('data-type', 'taskList');
        const next = input.nextSibling;
        if (next && next.nodeType === 3) next.nodeValue = next.nodeValue.replace(/^\s+/, '');
      }
      input.remove();
    });
    frag.querySelectorAll('ul[data-type="taskList"] > li:not([data-checked])').forEach(li => {
      li.setAttribute('data-checked', 'false');
    });
    frag.querySelectorAll('a[href]').forEach(a => {
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener noreferrer');
    });
    // Remove o atributo `align` legado do marked em tabelas -> style (mantém alinhamento no editor)
    frag.querySelectorAll('th[align], td[align]').forEach(c => {
      c.style.textAlign = c.getAttribute('align');
      c.removeAttribute('align');
    });

    const wrap = document.createElement('div');
    wrap.appendChild(frag);
    return wrap.innerHTML;
  }

  // ── HTML do editor -> Markdown ───────────────────────────────────────────
  /**
   * @param {string|Element|DocumentFragment} input  HTML ou o elemento do editor
   * @param {object} [opts]
   *   opts.underline: 'html' (padrão, emite <u>…</u>) | 'plain' (descarta o sublinhado)
   *   opts.document:  document (para Node/jsdom)
   */
  function editorToMarkdown(input, opts) {
    opts = opts || {};
    const { document } = deps(opts);
    let rootEl = input;
    if (typeof input === 'string') {
      const tpl = document.createElement('template');
      tpl.innerHTML = input;
      rootEl = tpl.content;
    }
    const ctx = { underline: opts.underline === 'plain' ? 'plain' : 'html' };
    const md = blocks(rootEl.childNodes, ctx);
    return md.replace(/\n{3,}/g, '\n\n').trim() + '\n';
  }

  function isBlock(n) { return n && n.nodeType === 1 && BLOCK_TAGS.has(n.tagName); }

  function blocks(nodes, ctx) {
    const parts = [];
    let buf = '';
    const flush = () => {
      const t = buf.trim();
      if (t) parts.push(escapeLineStart(t));
      buf = '';
    };
    for (const n of Array.from(nodes)) {
      if (isBlock(n)) {
        flush();
        const b = block(n, ctx);
        if (b && b.trim()) parts.push(b);
      } else {
        buf += inline(n, ctx);
      }
    }
    flush();
    return parts.join('\n\n');
  }

  function hasBlockChild(el) {
    return Array.from(el.childNodes).some(isBlock);
  }

  function block(el, ctx) {
    const tag = el.tagName;
    switch (tag) {
      case 'H1': case 'H2': case 'H3': case 'H4': case 'H5': case 'H6': {
        const text = inlineChildren(el, ctx).replace(/ {2}\n/g, ' ').replace(/\s+/g, ' ').trim();
        return text ? `${'#'.repeat(Number(tag[1]))} ${text}` : '';
      }
      case 'HR':
        return '---';
      case 'PRE': {
        const code = el.querySelector('code') || el;
        const lang = ((code.getAttribute('class') || '').match(/language-([\w+#.-]+)/) || [])[1] || '';
        const text = code.textContent.replace(/\u200b/g, '').replace(/\n$/, '');
        const fence = text.includes('```') ? '~~~~' : '```';
        return `${fence}${lang}\n${text}\n${fence}`;
      }
      case 'BLOCKQUOTE': {
        const inner = blocks(el.childNodes, ctx);
        return inner.split('\n').map(l => (l ? `> ${l}` : '>')).join('\n');
      }
      case 'UL': case 'OL':
        return list(el, ctx);
      case 'TABLE':
        return table(el, ctx);
      default: // P, DIV, SECTION, ...
        if (hasBlockChild(el)) return blocks(el.childNodes, ctx);
        return escapeLineStart(inlineChildren(el, ctx).trim());
    }
  }

  function list(el, ctx) {
    const ordered = el.tagName === 'OL';
    const taskList = el.getAttribute('data-type') === 'taskList';
    let n = parseInt(el.getAttribute('start') || '1', 10) || 1;
    const items = [];
    for (const li of Array.from(el.children)) {
      if (li.tagName !== 'LI') continue;
      const box = li.querySelector(':scope > input[type="checkbox"], :scope > p:first-child > input[type="checkbox"]');
      let marker;
      if (taskList || box) {
        const checked = taskList ? li.getAttribute('data-checked') === 'true' : box.hasAttribute('checked');
        marker = `- [${checked ? 'x' : ' '}] `;
      } else {
        marker = ordered ? `${n++}. ` : '- ';
      }
      const content = liContent(li, ctx) || '';
      const pad = ' '.repeat(ordered && !taskList ? marker.length : 2);
      const lines = content.split('\n');
      const rest = lines.slice(1).map(l => (l ? pad + l : ''));
      items.push([marker + lines[0]].concat(rest).join('\n').replace(/\s+$/, ''));
    }
    return items.join('\n');
  }

  function liContent(li, ctx) {
    const parts = [];
    let buf = '';
    const flush = () => {
      const t = buf.trim();
      if (t) parts.push(escapeLineStart(t));
      buf = '';
    };
    for (const n of Array.from(li.childNodes)) {
      if (isBlock(n)) {
        flush();
        const b = block(n, ctx);
        if (b) parts.push(b);
      } else {
        buf += inline(n, ctx);
      }
    }
    flush();
    return parts.join('\n');
  }

  function table(el, ctx) {
    const rows = Array.from(el.querySelectorAll('tr')).filter(r => r.closest('table') === el);
    if (!rows.length) return '';
    const cells = rows.map(r => Array.from(r.children).map(c => cellText(c, ctx)));
    const width = Math.max.apply(null, cells.map(r => r.length));
    const aligns = Array.from(rows[0].children).map(c => {
      const a = (c.getAttribute('align') || (c.style && c.style.textAlign) || '').toLowerCase();
      return a === 'center' ? ':---:' : a === 'right' ? '---:' : a === 'left' ? ':---' : '---';
    });
    while (aligns.length < width) aligns.push('---');
    const line = r => {
      const row = r.slice();
      while (row.length < width) row.push('');
      return `| ${row.join(' | ')} |`;
    };
    return [line(cells[0]), `| ${aligns.join(' | ')} |`].concat(cells.slice(1).map(line)).join('\n');
  }

  function cellText(c, ctx) {
    return Array.from(c.childNodes)
      .map(n => (isBlock(n) ? inlineChildren(n, ctx) : inline(n, ctx)))
      .join(' ')
      .replace(/ {2}\n/g, '<br>')
      .replace(/\n/g, ' ')
      .replace(/\|/g, '\\|')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function inlineChildren(el, ctx) {
    return Array.from(el.childNodes).map(n => inline(n, ctx)).join('');
  }

  function wrapMark(s, mark) {
    if (!s.trim()) return s;
    const lead = s.match(/^\s*/)[0];
    const trail = s.match(/\s*$/)[0];
    return `${lead}${mark}${s.trim()}${mark}${trail}`;
  }

  function inline(n, ctx) {
    if (n.nodeType === 3) return escapeText(n.nodeValue.replace(/\u00a0/g, ' ').replace(/\s+/g, ' '));
    if (n.nodeType !== 1) return '';
    const inner = () => inlineChildren(n, ctx);
    switch (n.tagName) {
      case 'STRONG': case 'B':
        return wrapMark(inner(), '**');
      case 'EM': case 'I':
        return wrapMark(inner(), '*');
      case 'S': case 'DEL': case 'STRIKE':
        return wrapMark(inner(), '~~');
      case 'U': {
        const t = inner();
        return ctx.underline === 'plain' || !t.trim() ? t : `<u>${t}</u>`;
      }
      case 'CODE': {
        const t = n.textContent.replace(/\u200b/g, '');
        if (!t) return '';
        return t.includes('`') ? `\`\` ${t} \`\`` : `\`${t}\``;
      }
      case 'A': {
        const href = (n.getAttribute('href') || '').trim();
        const t = inner();
        if (!href) return t;
        return `[${t || href}](${href.replace(/ /g, '%20').replace(/\)/g, '%29')})`;
      }
      case 'IMG': {
        const src = n.getAttribute('src') || '';
        return src ? `![${(n.getAttribute('alt') || '').replace(/[\[\]]/g, '')}](${src})` : '';
      }
      case 'BR':
        return '  \n';
      case 'INPUT': case 'SCRIPT': case 'STYLE':
        return '';
      default:
        if (isBlock(n)) return block(n, ctx);
        return inner();
    }
  }

  function escapeText(s) {
    return s
      .replace(/\u200b/g, '')
      .replace(/([\\`*_~\[\]])/g, '\\$1')
      .replace(/<(?=[A-Za-z\/!])/g, '&lt;');
  }

  /** Evita que um parágrafo comece com algo que o markdown interpretaria como bloco. */
  function escapeLineStart(s) {
    if (/^(\d+)([.)])(\s)/.test(s)) return s.replace(/^(\d+)([.)])/, '$1\\$2');
    if (/^(#{1,6}\s|>|[-+]\s|={3,}\s*$|-{3,}\s*$)/.test(s)) return '\\' + s;
    return s;
  }

  return {
    UNTITLED,
    markdownToEditor,
    editorToMarkdown,
    extractTitle,
    normalizeAssistantMarkdown,
    _normalizeEditorHtml: normalizeEditorHtml,
  };
});
