/**
 * doc-panel.js — "Documento editável" (estilo Docs) do Copilot de Riscos.
 *
 * Componentes (vanilla JS, mesmo padrão do restante do SPA):
 *   DocPanel           — container lateral: split view, redimensionável, recolhível, abas
 *   DocToolbar         — barra de formatação fixa no topo
 *   DocEditor          — área contenteditable (largura de leitura ~720px)
 *   DocVersionHistory  — gaveta de versões com restauração
 *   OpenAsDocButton    — botão "Abrir como documento" nas respostas do agente
 *
 * REGRA: nenhuma chamada ao modelo / tool call. A entrada é o markdown da
 * mensagem do assistente que já está no estado do chat. O documento é uma
 * CÓPIA independente (DocStore) — editar nunca altera state.messages.
 *
 * Dependências: DocMarkdown (doc-markdown.js), DocStore (doc-store.js),
 *               marked + DOMPurify (já vendorizados).
 *
 * Compartilhamento / edição conjunta (backend: odysseus_ui/shared_docs.py):
 *   - "Compartilhar" publica o documento no servidor e copia o link /odysseus/docs/{id}.
 *   - Qualquer usuário do app com o link abre o documento e pode editar.
 *   - Documento vivo: polling a cada CFG.syncIntervalMs; conflitos de revisão são
 *     resolvidos com merge 3-way por blocos (se duas pessoas editarem o MESMO bloco,
 *     prevalece a versão local e a outra vai para o histórico de versões).
 *
 * Configuração opcional (definir ANTES deste script):
 *   window.DOC_PANEL_CONFIG = {
 *     synthesisOnly: false,   // true = abre só a "Síntese Final" das respostas combinadas
 *     shareEnabled: true,     // false = esconde o compartilhamento
 *     syncIntervalMs: 2500,   // intervalo do polling de co-edição
 *   };
 */
(function (root) {
  'use strict';

  const CFG = Object.assign({
    autosaveMs: 1000,
    snapshotEveryMs: 60000,
    minWidthPx: 360,
    maxWidthRatio: 0.75,
    synthesisOnly: false,
    exportEndpoint: '/odysseus/api/export',
    sharedApi: '/odysseus/api/docs',
    shareEnabled: true,
    syncIntervalMs: 2500,
  }, root.DOC_PANEL_CONFIG || {});

  const UNTITLED = 'Documento sem título';
  const UI_KEY = 'copilot-riscos-docpanel-ui';
  const IS_MAC = /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || '');
  const MOD = IS_MAC ? '⌘' : 'Ctrl';
  const OPEN_SHORTCUT_LABEL = `${MOD}+${IS_MAC ? '⌥' : 'Alt'}+D`;

  // ── Ícones (SVG inline, stroke = currentColor) ─────────────────────────────
  const I = {
    doc: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/>',
    undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
    bold: '<path d="M6 4h8a4 4 0 0 1 0 8H6z"/><path d="M6 12h9a4 4 0 0 1 0 8H6z"/>',
    italic: '<line x1="19" y1="4" x2="10" y2="4"/><line x1="14" y1="20" x2="5" y2="20"/><line x1="15" y1="4" x2="9" y2="20"/>',
    underline: '<path d="M6 4v6a6 6 0 0 0 12 0V4"/><line x1="4" y1="20" x2="20" y2="20"/>',
    code: '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
    strike: '<path d="M16 4H9a3 3 0 0 0-2.83 4"/><path d="M14 12a4 4 0 0 1 0 8H6"/><line x1="4" y1="12" x2="20" y2="12"/>',
    alignLeft: '<line x1="21" y1="6" x2="3" y2="6"/><line x1="15" y1="12" x2="3" y2="12"/><line x1="17" y1="18" x2="3" y2="18"/>',
    alignCenter: '<line x1="21" y1="6" x2="3" y2="6"/><line x1="17" y1="12" x2="7" y2="12"/><line x1="19" y1="18" x2="5" y2="18"/>',
    alignRight: '<line x1="21" y1="6" x2="3" y2="6"/><line x1="21" y1="12" x2="9" y2="12"/><line x1="21" y1="18" x2="7" y2="18"/>',
    justify: '<line x1="21" y1="6" x2="3" y2="6"/><line x1="21" y1="12" x2="3" y2="12"/><line x1="21" y1="18" x2="3" y2="18"/>',
    ul: '<line x1="9" y1="6" x2="20" y2="6"/><line x1="9" y1="12" x2="20" y2="12"/><line x1="9" y1="18" x2="20" y2="18"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>',
    ol: '<line x1="10" y1="6" x2="21" y2="6"/><line x1="10" y1="12" x2="21" y2="12"/><line x1="10" y1="18" x2="21" y2="18"/><path d="M4 6h1v4"/><path d="M4 10h2"/><path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"/>',
    task: '<rect x="3" y="5" width="6" height="6" rx="1"/><path d="m3 17 2 2 4-4"/><line x1="13" y1="8" x2="21" y2="8"/><line x1="13" y1="17" x2="21" y2="17"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
    table: '<rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="3" y1="15" x2="21" y2="15"/><line x1="12" y1="3" x2="12" y2="21"/>',
    history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/>',
    cloud: '<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9z"/>',
    cloudCheck: '<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9z"/><path d="m9.5 14 2 2 3.5-3.5"/>',
    alert: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>',
    share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
    copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    folder: '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>',
    collapse: '<polyline points="13 17 18 12 13 7"/><polyline points="6 17 11 12 6 7"/>',
    x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
    save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/>',
    trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/>',
  };
  const svg = (name, size = 16) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[name] || ''}</svg>`;

  // ── Utilitários ────────────────────────────────────────────────────────────
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = msg => (typeof root.showToast === 'function' ? root.showToast(msg) : console.log('[DocPanel]', msg));
  const isMobile = () => root.matchMedia && root.matchMedia('(max-width: 900px)').matches;
  const fmtDate = ts => new Date(ts).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const fmtTime = ts => new Date(ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

  function slugify(s) {
    return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '_').slice(0, 80);
  }

  /** Hash estável (cyrb53) do conteúdo da resposta -> identifica a mensagem de origem. */
  function hashKey(str) {
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return 'msg-' + (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
  }

  /** `state` é um `const` global (state.js) — não é propriedade de window. */
  function chatState() {
    try { return typeof state !== 'undefined' ? state : null; } catch (_) { return null; } // eslint-disable-line no-undef
  }
  const getOwner = () => { const st = chatState(); return (st && st.userEmail) || 'local'; };

  function sanitize(html) {
    return root.DOMPurify ? root.DOMPurify.sanitize(html || '', { ADD_ATTR: ['target'] }) : (html || '');
  }

  function sanitizeUrl(raw) {
    const url = String(raw || '').trim();
    if (!url) return '';
    if (/^(javascript|data|vbscript):/i.test(url)) return '';
    if (/^(https?:|mailto:|tel:|#|\/)/i.test(url)) return url;
    if (/^[\w.-]+\.[a-z]{2,}([\/?#].*)?$/i.test(url)) return 'https://' + url;
    return '';
  }

  // ── Estado do painel (separado do estado do chat) ─────────────────────────
  const S = {
    built: false,
    open: false,
    collapsed: false,
    width: null,
    tabs: [],             // ids dos docs abertos
    activeId: null,
    docs: new Map(),      // id -> doc
    saveTimer: null,
    dirty: new Set(),     // docs com edições ainda não "snapshotadas"
    lastSnap: {},         // docId -> timestamp do último snapshot
    lastRange: null,
    versionsOpen: false,
    // co-edição
    clientId: (root.crypto && root.crypto.randomUUID) ? root.crypto.randomUUID() : `c-${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`,
    syncBusy: false,
    pushPending: false,
    needsResync: false,
    presence: [],
  };
  const sourceMap = new WeakMap(); // wrapper da mensagem -> markdown original (somente leitura)
  let els = {};

  const activeDoc = () => (S.activeId ? S.docs.get(S.activeId) || null : null);

  // ── DocToolbar ────────────────────────────────────────────────────────────
  const TOOLBAR = [
    ['undo', 'Desfazer', `${MOD}+Z`], ['redo', 'Refazer', `${MOD}+Shift+Z`], '|',
    'BLOCK', '|',
    ['bold', 'Negrito', `${MOD}+B`], ['italic', 'Itálico', `${MOD}+I`], ['underline', 'Sublinhado', `${MOD}+U`],
    ['code', 'Código inline', `${MOD}+E`], ['strike', 'Tachado', `${MOD}+Shift+X`], '|',
    ['alignLeft', 'Alinhar à esquerda'], ['alignCenter', 'Centralizar'], ['alignRight', 'Alinhar à direita'], ['justify', 'Justificar'], '|',
    ['ul', 'Lista com marcadores'], ['ol', 'Lista numerada'], ['task', 'Checklist'], '|',
    ['link', 'Link', `${MOD}+K`], 'TABLE', '|',
    ['history', 'Histórico de versões'],
  ];

  function toolbarHtml() {
    return TOOLBAR.map(item => {
      if (item === '|') return '<span class="doc-sep" aria-hidden="true"></span>';
      if (item === 'BLOCK') {
        return `<select class="doc-block-select" data-role="block" title="Estilo do parágrafo" aria-label="Estilo do parágrafo">
            <option value="p">Texto normal</option>
            <option value="h1">Título 1</option>
            <option value="h2">Título 2</option>
            <option value="h3">Título 3</option>
          </select>`;
      }
      if (item === 'TABLE') {
        return `<div class="doc-menu-wrap">
            <button type="button" class="doc-icon-btn" data-cmd="tableMenu" title="Tabela" aria-label="Tabela" aria-haspopup="menu">${svg('table')}</button>
            <div class="doc-menu hidden" data-menu="table" role="menu">
              <button type="button" role="menuitem" data-table="insert">Inserir tabela 3×3</button>
              <hr/>
              <button type="button" role="menuitem" data-table="rowAfter">Adicionar linha abaixo</button>
              <button type="button" role="menuitem" data-table="colAfter">Adicionar coluna à direita</button>
              <button type="button" role="menuitem" data-table="delRow">Remover linha</button>
              <button type="button" role="menuitem" data-table="delCol">Remover coluna</button>
              <hr/>
              <button type="button" role="menuitem" data-table="delTable">Excluir tabela</button>
            </div>
          </div>`;
      }
      const [cmd, label, kbd] = item;
      return `<button type="button" class="doc-icon-btn" data-cmd="${cmd}" title="${esc(label)}${kbd ? ` (${kbd})` : ''}" aria-label="${esc(label)}">${svg(cmd)}</button>`;
    }).join('');
  }

  // ── DocPanel (DOM) ───────────────────────────────────────────────────────
  function build() {
    if (S.built) return;
    S.built = true;

    const shareEnabled = CFG.shareEnabled !== false;
    const panel = document.createElement('aside');
    panel.id = 'doc-panel';
    panel.className = 'no-doc';
    panel.setAttribute('aria-label', 'Documento editável');
    panel.innerHTML = `
      <div class="doc-resizer" title="Arrastar para redimensionar (duplo clique = padrão)"></div>
      <button type="button" class="doc-expand" data-act="expand" title="Expandir documento">${svg('doc', 18)}</button>
      <div class="doc-shell">
        <div class="doc-tabsbar">
          <div class="doc-tabs" role="tablist" aria-label="Documentos abertos"></div>
          <button type="button" class="doc-icon-btn" data-act="library" title="Meus documentos">${svg('folder')}</button>
          <button type="button" class="doc-icon-btn doc-only-desktop" data-act="collapse" title="Recolher painel">${svg('collapse')}</button>
          <button type="button" class="doc-icon-btn" data-act="close" title="Fechar painel">${svg('x')}</button>
        </div>

        <div class="doc-header doc-needs-doc">
          <input class="doc-title" type="text" maxlength="200" aria-label="Título do documento" placeholder="${UNTITLED}" />
          <span class="doc-status" data-state="saved" role="status" aria-live="polite">${svg('cloudCheck', 15)}<span class="doc-status-text">Salvo</span></span>
          <button type="button" class="doc-icon-btn" data-act="copy-md" title="Copiar tudo como Markdown">${svg('copy')}</button>
          <span class="doc-presence" aria-label="Pessoas com o documento aberto" hidden></span>
          <div class="doc-menu-wrap doc-share-wrap" ${shareEnabled ? '' : 'hidden'}>
            <button type="button" class="doc-btn" data-act="share" aria-haspopup="menu">${svg('share', 14)}<span class="doc-btn-label">Compartilhar</span></button>
            <div class="doc-menu hidden" data-menu="share" role="menu">
              <div class="doc-menu-note">Edição conjunta ativa: qualquer usuário do app com o link pode ver e editar.</div>
              <button type="button" role="menuitem" data-act="share-copy">Copiar link</button>
              <button type="button" role="menuitem" data-act="share-stop">Parar de compartilhar</button>
            </div>
          </div>
          <div class="doc-menu-wrap">
            <button type="button" class="doc-btn" data-act="export-menu" aria-haspopup="menu">${svg('download', 14)}<span class="doc-btn-label">Exportar</span></button>
            <div class="doc-menu hidden" data-menu="export" role="menu">
              <button type="button" role="menuitem" data-export="md">Markdown (.md)</button>
              <button type="button" role="menuitem" data-export="html">HTML (.html)</button>
              <button type="button" role="menuitem" data-export="pdf">PDF (imprimir)</button>
              <hr/>
              <div class="doc-menu-note">Word (.docx) — modelo</div>
              <button type="button" role="menuitem" data-export="docx" data-modelo="auto">Word — automático</button>
              <button type="button" role="menuitem" data-export="docx" data-modelo="due_diligence">Word — Due Diligence</button>
              <button type="button" role="menuitem" data-export="docx" data-modelo="parecer">Word — Parecer</button>
              <button type="button" role="menuitem" data-export="docx" data-modelo="generico">Word — Genérico</button>
              <button type="button" role="menuitem" data-export="docx" data-modelo="sem_modelo">Word — sem modelo</button>
              <hr/>
              <button type="button" role="menuitem" data-act="copy-md">Copiar tudo como Markdown</button>
            </div>
          </div>
        </div>

        <div class="doc-toolbar doc-needs-doc" role="toolbar" aria-label="Formatação">${toolbarHtml()}</div>

        <div class="doc-body doc-needs-doc">
          <div class="doc-scroll">
            <article class="doc-page" contenteditable="true" spellcheck="true" role="textbox" aria-multiline="true" aria-label="Conteúdo do documento"></article>
          </div>
          <aside class="doc-versions hidden" aria-label="Histórico de versões">
            <div class="doc-versions-header">
              <span>${svg('history', 14)} Versões</span>
              <button type="button" class="doc-btn doc-btn-sm" data-act="save-version" title="Salvar versão agora (${MOD}+S)">${svg('save', 13)} Salvar versão</button>
              <button type="button" class="doc-icon-btn" data-act="close-versions" title="Fechar histórico">${svg('x', 14)}</button>
            </div>
            <div class="doc-versions-list"></div>
          </aside>
        </div>

        <div class="doc-empty">
          ${svg('doc', 34)}
          <p>Nenhum documento aberto.</p>
          <div class="doc-empty-actions">
            <button type="button" class="doc-btn" data-act="open-last">Abrir última resposta</button>
            <button type="button" class="doc-btn" data-act="library">Meus documentos</button>
          </div>
          <small>Atalho: ${OPEN_SHORTCUT_LABEL}</small>
        </div>

        <div class="doc-library hidden" role="dialog" aria-label="Meus documentos">
          <div class="doc-library-header">
            <span>${svg('folder', 14)} Meus documentos</span>
            <button type="button" class="doc-icon-btn" data-act="close-library" title="Fechar">${svg('x', 14)}</button>
          </div>
          <div class="doc-library-list"></div>
        </div>
      </div>`;

    const toolPanel = document.getElementById('tool-panel');
    document.body.insertBefore(panel, toolPanel || null);

    els = {
      panel,
      resizer: panel.querySelector('.doc-resizer'),
      tabs: panel.querySelector('.doc-tabs'),
      title: panel.querySelector('.doc-title'),
      status: panel.querySelector('.doc-status'),
      toolbar: panel.querySelector('.doc-toolbar'),
      block: panel.querySelector('[data-role="block"]'),
      scroll: panel.querySelector('.doc-scroll'),
      editor: panel.querySelector('.doc-page'),
      versions: panel.querySelector('.doc-versions'),
      versionsList: panel.querySelector('.doc-versions-list'),
      library: panel.querySelector('.doc-library'),
      libraryList: panel.querySelector('.doc-library-list'),
      presence: panel.querySelector('.doc-presence'),
      shareBtn: panel.querySelector('[data-act="share"]'),
      shareMenu: panel.querySelector('[data-menu="share"]'),
    };

    if (S.width) applyWidth(S.width);
    bindPanelEvents();
    bindEditorEvents();
  }

  function bindPanelEvents() {
    const { panel } = els;

    panel.addEventListener('click', e => {
      const exp = e.target.closest('[data-export]');
      if (exp) { doExport(exp.dataset.export, exp.dataset.modelo); return; }
      const act = e.target.closest('[data-act]');
      if (!act) return;
      switch (act.dataset.act) {
        case 'close': hide(); break;
        case 'collapse': setCollapsed(true); break;
        case 'expand': setCollapsed(false); break;
        case 'library': openLibrary(); break;
        case 'close-library': els.library.classList.add('hidden'); break;
        case 'open-last': openLastAssistant(); break;
        case 'copy-md': closeMenus(); copyMarkdown(); break;
        case 'share': onShareClick(); break;
        case 'share-copy': copyShareLink(); break;
        case 'share-stop': stopSharing(); break;
        case 'export-menu': toggleMenu(panel.querySelector('[data-menu="export"]')); break;
        case 'save-version': saveNow('manual'); break;
        case 'close-versions': toggleVersions(false); break;
      }
    });

    // Toolbar: mousedown preventDefault preserva a seleção do editor
    els.toolbar.addEventListener('mousedown', e => {
      if (e.target.closest('button')) e.preventDefault();
      if (e.target.closest('select')) S.lastRange = saveRange() || S.lastRange;
    });
    els.toolbar.addEventListener('click', e => {
      const t = e.target.closest('[data-table]');
      if (t) { closeMenus(); tableOp(t.dataset.table); return; }
      const b = e.target.closest('[data-cmd]');
      if (b) exec(b.dataset.cmd);
    });
    els.block.addEventListener('change', () => {
      restoreRange(S.lastRange);
      document.execCommand('formatBlock', false, `<${els.block.value}>`);
      afterMutation();
    });

    // Título
    els.title.addEventListener('input', () => {
      const doc = activeDoc();
      if (!doc) return;
      doc.title = els.title.value.trim() || UNTITLED;
      renderTabs();
      onEdited();
    });
    els.title.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); placeCaret(els.editor, true); }
    });

    // Redimensionamento (pointer events)
    els.resizer.addEventListener('pointerdown', e => {
      if (isMobile()) return;
      e.preventDefault();
      const right = panel.getBoundingClientRect().right;
      panel.classList.add('resizing');
      els.resizer.setPointerCapture(e.pointerId);
      let raf = 0, pend = null;
      const move = ev => { pend = ev.clientX; if (!raf) raf = requestAnimationFrame(() => { raf = 0; if (pend !== null) applyWidth(right - pend); }); };
      const up = () => {
        if (raf) cancelAnimationFrame(raf);
        if (pend !== null) applyWidth(right - pend);
        panel.classList.remove('resizing');
        els.resizer.removeEventListener('pointermove', move);
        els.resizer.removeEventListener('pointerup', up);
        els.resizer.removeEventListener('pointercancel', up);
        persistUi();
      };
      els.resizer.addEventListener('pointermove', move);
      els.resizer.addEventListener('pointerup', up);
      els.resizer.addEventListener('pointercancel', up);
    });
    els.resizer.addEventListener('dblclick', () => { S.width = null; panel.style.removeProperty('--doc-panel-width'); persistUi(); });

    // Fecha menus ao clicar fora
    document.addEventListener('mousedown', e => {
      if (!e.target.closest || !e.target.closest('.doc-menu-wrap')) closeMenus();
    });
  }

  function applyWidth(px) {
    const max = Math.round(root.innerWidth * CFG.maxWidthRatio);
    const w = Math.max(CFG.minWidthPx, Math.min(max, Math.round(px)));
    S.width = w;
    if (els.panel) els.panel.style.setProperty('--doc-panel-width', `${w}px`);
  }

  function show() {
    build();
    els.panel.classList.add('open');
    S.open = true;
    if (isMobile()) setCollapsed(false);
    persistUi();
  }

  async function hide() {
    if (!S.built) return;
    await flush('checkpoint');
    els.panel.classList.remove('open');
    S.open = false;
    closeMenus();
    persistUi();
  }

  function setCollapsed(v) {
    build();
    S.collapsed = !!v && !isMobile();
    els.panel.classList.toggle('collapsed', S.collapsed);
    persistUi();
  }

  function toggleMenu(menu) {
    if (!menu) return;
    const willOpen = menu.classList.contains('hidden');
    closeMenus();
    if (willOpen) menu.classList.remove('hidden');
  }
  function closeMenus() {
    if (!els.panel) return false;
    let closed = false;
    els.panel.querySelectorAll('.doc-menu:not(.hidden)').forEach(m => { m.classList.add('hidden'); closed = true; });
    return closed;
  }

  // ── Abas ─────────────────────────────────────────────────────────────────
  function renderTabs() {
    if (!els.tabs) return;
    els.tabs.innerHTML = '';
    for (const id of S.tabs) {
      const d = S.docs.get(id);
      if (!d) continue;
      const tab = document.createElement('div');
      tab.className = 'doc-tab' + (id === S.activeId ? ' active' : '');
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-selected', String(id === S.activeId));
      tab.title = d.title || UNTITLED;
      tab.innerHTML = `${svg('doc', 13)}<span class="doc-tab-label"></span>
        <button type="button" class="doc-tab-close" title="Fechar aba" aria-label="Fechar aba">${svg('x', 12)}</button>`;
      tab.querySelector('.doc-tab-label').textContent = d.title || UNTITLED;
      tab.addEventListener('click', ev => {
        if (ev.target.closest('.doc-tab-close')) closeTab(id);
        else if (id !== S.activeId) activate(id);
      });
      els.tabs.appendChild(tab);
    }
    const active = els.tabs.querySelector('.doc-tab.active');
    if (active && active.scrollIntoView) active.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  async function activate(id) {
    if (S.activeId && S.activeId !== id) await flush('checkpoint');
    let doc = S.docs.get(id);
    if (!doc) {
      doc = await DocStore.get(id);
      if (!doc) { S.tabs = S.tabs.filter(t => t !== id); renderTabs(); persistUi(); return null; }
      S.docs.set(id, doc);
    }
    if (!S.tabs.includes(id)) S.tabs.push(id);
    S.activeId = id;
    if (!S.lastSnap[id]) S.lastSnap[id] = Date.now();

    els.panel.classList.remove('no-doc');
    els.library.classList.add('hidden');
    els.editor.innerHTML = sanitize(doc.html) || '<p><br></p>';
    els.title.value = doc.title || UNTITLED;
    els.scroll.scrollTop = 0;
    setStatus('saved', doc.updatedAt);
    renderShareUi();
    renderPresence([]);
    renderTabs();
    if (doc.shared) setTimeout(syncTick, 0);
    persistUi();
    if (S.versionsOpen) renderVersions();
    if (!isMobile()) placeCaret(els.editor, false);
    return doc;
  }

  async function closeTab(id) {
    if (id === S.activeId) await flush('checkpoint');
    const i = S.tabs.indexOf(id);
    if (i < 0) return;
    S.tabs.splice(i, 1);
    if (id === S.activeId) {
      S.activeId = null;
      const next = S.tabs[i] || S.tabs[i - 1];
      if (next) await activate(next);
      else showEmpty();
    }
    renderTabs();
    persistUi();
  }

  function showEmpty() {
    S.activeId = null;
    els.panel.classList.add('no-doc');
    els.editor.innerHTML = '';
    toggleVersions(false);
  }

  // ── Abrir documento a partir de uma resposta (sem chamar o modelo) ─────────
  async function openFromMarkdown(markdown, options) {
    const t0 = performance.now();
    const md = DocMarkdown.normalizeAssistantMarkdown(markdown, { synthesisOnly: CFG.synthesisOnly });
    if (!md) { toast('Não há conteúdo para abrir como documento.'); return null; }
    const sourceKey = (options && options.sourceKey) || hashKey(md);

    show();
    setCollapsed(false);

    // 1) Já aberto numa aba? Apenas foca.
    for (const id of S.tabs) {
      const d = S.docs.get(id);
      if (d && d.sourceKey === sourceKey) return activate(id);
    }

    // 2) Já existe salvo (ex.: após recarregar a página)? Pergunta antes de duplicar.
    const owner = getOwner();
    const existing = await DocStore.findBySource(sourceKey, owner).catch(() => null);
    if (existing) {
      const reuse = root.confirm(
        `Já existe um documento criado a partir desta resposta:\n"${existing.title}" (editado em ${fmtDate(existing.updatedAt)}).\n\n` +
        'OK = abrir o documento existente\nCancelar = criar uma nova cópia a partir da resposta original');
      if (reuse) { S.docs.set(existing.id, existing); return activate(existing.id); }
    }

    // 3) Novo documento em NOVA aba (nunca sobrescreve o atual).
    const { html, title } = DocMarkdown.markdownToEditor(md);
    const doc = DocStore.newDoc({ title, html, markdown: md, sourceKey, owner });
    S.docs.set(doc.id, doc);
    await activate(doc.id);
    console.debug(`[DocPanel] documento aberto em ${(performance.now() - t0).toFixed(0)}ms (sem requisição ao modelo)`);

    // Persistência em segundo plano (não bloqueia a abertura)
    DocStore.save(doc)
      .then(() => DocStore.addVersion(doc, 'Criado a partir da resposta do agente'))
      .then(() => { S.lastSnap[doc.id] = Date.now(); if (S.versionsOpen && S.activeId === doc.id) renderVersions(); })
      .catch(err => setStatus('error', err.message));
    return doc;
  }

  function lastAssistantMarkdown() {
    const st = chatState();
    if (st && Array.isArray(st.messages)) {
      for (let i = st.messages.length - 1; i >= 0; i--) {
        const m = st.messages[i];
        if (m && m.role === 'assistant' && m.content) return m.content;
      }
    }
    return (st && st.lastAssistantContent) || '';
  }

  function openLastAssistant() {
    const md = lastAssistantMarkdown();
    if (!md) { toast('Ainda não há resposta do agente para abrir como documento.'); return null; }
    return openFromMarkdown(md);
  }

  function togglePanel() {
    build();
    if (S.open) { hide(); return; }
    show();
    if (S.activeId) setCollapsed(false);
    else if (S.tabs.length) activate(S.tabs[0]);
    else showEmpty();
  }

  // ── OpenAsDocButton ──────────────────────────────────────────────────────
  /**
   * Adiciona o botão "Abrir como documento" abaixo da bolha do assistente.
   * @param {HTMLElement} wrapper   .message-wrapper.assistant
   * @param {string}      markdown  conteúdo original da mensagem (state.messages[i].content)
   */
  function attachOpenButton(wrapper, markdown) {
    if (!wrapper || !markdown || !String(markdown).trim()) return;
    sourceMap.set(wrapper, String(markdown));
    if (wrapper.querySelector('.doc-msg-actions')) return;

    const row = document.createElement('div');
    row.className = 'doc-msg-actions';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'doc-open-btn';
    btn.title = `Abrir como documento editável (${OPEN_SHORTCUT_LABEL} abre a última resposta)`;
    btn.innerHTML = `${svg('doc', 14)}<span>Abrir como documento</span>`;
    btn.addEventListener('click', () => {
      const md = sourceMap.get(wrapper);
      if (md) openFromMarkdown(md);
    });
    row.appendChild(btn);

    const bubble = wrapper.querySelector('.message-bubble');
    if (bubble && bubble.parentElement === wrapper) bubble.insertAdjacentElement('afterend', row);
    else wrapper.appendChild(row);
  }

  // ── DocEditor ─────────────────────────────────────────────────────────────
  function bindEditorEvents() {
    const ed = els.editor;

    ed.addEventListener('focus', () => {
      try {
        document.execCommand('defaultParagraphSeparator', false, 'p');
        document.execCommand('styleWithCSS', false, false);
      } catch (_) { /* navegadores antigos */ }
    });
    ed.addEventListener('input', () => { ensureNotEmpty(); onEdited(); });
    ed.addEventListener('keydown', onEditorKeydown);

    // Checklist: clique na caixinha (pseudo-elemento ::before) alterna o estado.
    // Ctrl/Cmd+clique em link abre em nova aba.
    ed.addEventListener('click', e => {
      const li = e.target.closest && e.target.closest('ul[data-type="taskList"] > li');
      if (li && e.target === li && e.clientX - li.getBoundingClientRect().left < 24) {
        e.preventDefault();
        li.setAttribute('data-checked', li.getAttribute('data-checked') === 'true' ? 'false' : 'true');
        afterMutation();
        return;
      }
      const a = e.target.closest && e.target.closest('a[href]');
      if (a && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        root.open(a.href, '_blank', 'noopener');
      }
    });

    // Colar: HTML sanitizado; texto com cara de markdown é convertido.
    ed.addEventListener('paste', e => {
      const cd = e.clipboardData;
      if (!cd) return;
      const html = cd.getData('text/html');
      const text = cd.getData('text/plain');
      e.preventDefault();
      if (closestIn(getSel().anchorNode, 'pre')) {
        document.execCommand('insertText', false, text);
      } else if (html && root.DOMPurify) {
        const clean = root.DOMPurify.sanitize(html, {
          FORBID_TAGS: ['style', 'script', 'meta', 'link', 'iframe', 'form', 'input', 'button', 'textarea', 'select'],
          FORBID_ATTR: ['style', 'class', 'id'],
        });
        document.execCommand('insertHTML', false, clean);
      } else if (text && /\n/.test(text) && /^(#{1,6}\s|\s*[-*+]\s|\s*\d+\.\s|\|.+\||```)/m.test(text)) {
        document.execCommand('insertHTML', false, DocMarkdown.markdownToEditor(text).html);
      } else {
        document.execCommand('insertText', false, text);
      }
      afterMutation();
    });

    document.addEventListener('selectionchange', () => {
      if (!S.open || !selInEditor()) return;
      S.lastRange = saveRange();
      refreshToolbar();
    });
  }

  const getSel = () => root.getSelection();
  function selInEditor() {
    const s = getSel();
    return !!(els.editor && s && s.rangeCount && els.editor.contains(s.anchorNode));
  }
  function saveRange() {
    return selInEditor() ? getSel().getRangeAt(0).cloneRange() : null;
  }
  function restoreRange(r) {
    els.editor.focus({ preventScroll: true });
    if (!r || !els.editor.contains(r.startContainer)) return;
    const s = getSel();
    s.removeAllRanges();
    s.addRange(r);
  }
  function ensureSelection() {
    if (selInEditor()) return;
    if (S.lastRange && els.editor.contains(S.lastRange.startContainer)) restoreRange(S.lastRange);
    else placeCaret(els.editor, true);
  }
  function placeCaret(el, atEnd) {
    if (!el) return;
    el.focus({ preventScroll: true });
    const r = document.createRange();
    r.selectNodeContents(el);
    r.collapse(!atEnd);
    const s = getSel();
    s.removeAllRanges();
    s.addRange(r);
  }
  function closestIn(node, selector) {
    if (!node || !els.editor) return null;
    const el = node.nodeType === 1 ? node : node.parentElement;
    const found = el && el.closest(selector);
    return found && els.editor.contains(found) && found !== els.editor ? found : null;
  }
  function ensureNotEmpty() {
    const ed = els.editor;
    if (!ed.firstElementChild && !ed.textContent.trim()) {
      ed.innerHTML = '<p><br></p>';
      placeCaret(ed.firstElementChild, false);
    }
  }

  const EXEC_MAP = {
    undo: 'undo', redo: 'redo',
    bold: 'bold', italic: 'italic', underline: 'underline', strike: 'strikeThrough',
    alignLeft: 'justifyLeft', alignCenter: 'justifyCenter', alignRight: 'justifyRight', justify: 'justifyFull',
    ul: 'insertUnorderedList', ol: 'insertOrderedList',
  };

  function exec(cmd) {
    if (cmd === 'history') return toggleVersions();
    if (cmd === 'tableMenu') return toggleMenu(els.toolbar.querySelector('[data-menu="table"]'));
    ensureSelection();
    if (cmd === 'ul' || cmd === 'ol') {
      // Converter uma checklist em lista comum
      const list = closestIn(getSel().anchorNode, 'ul[data-type="taskList"]');
      if (list && cmd === 'ul') { unmarkTaskList(list); return afterMutation(); }
      if (list) unmarkTaskList(list);
    }
    if (EXEC_MAP[cmd]) document.execCommand(EXEC_MAP[cmd], false, null);
    else if (cmd === 'code') toggleInlineCode();
    else if (cmd === 'task') toggleTaskList();
    else if (cmd === 'link') promptLink();
    afterMutation();
  }

  function afterMutation() {
    ensureNotEmpty();
    refreshToolbar();
    onEdited();
  }

  function toggleInlineCode() {
    const s = getSel();
    const codeEl = closestIn(s.anchorNode, 'code');
    if (codeEl && !codeEl.closest('pre')) {
      const r = document.createRange();
      r.selectNode(codeEl);
      s.removeAllRanges();
      s.addRange(r);
      document.execCommand('insertText', false, codeEl.textContent.replace(/\u200b/g, ''));
      return;
    }
    const text = s.toString();
    if (!text) { toast('Selecione o texto para formatar como código.'); return; }
    document.execCommand('insertHTML', false, `<code>${esc(text)}</code>&#8203;`);
  }

  function unmarkTaskList(list) {
    list.removeAttribute('data-type');
    list.querySelectorAll(':scope > li').forEach(li => li.removeAttribute('data-checked'));
  }

  function toggleTaskList() {
    let list = closestIn(getSel().anchorNode, 'ul, ol');
    if (list && list.getAttribute('data-type') === 'taskList') { unmarkTaskList(list); return; }
    if (!list) document.execCommand('insertUnorderedList', false, null);
    else if (list.tagName === 'OL') document.execCommand('insertUnorderedList', false, null);
    list = closestIn(getSel().anchorNode, 'ul');
    if (!list) return;
    list.setAttribute('data-type', 'taskList');
    list.querySelectorAll(':scope > li').forEach(li => {
      if (!li.hasAttribute('data-checked')) li.setAttribute('data-checked', 'false');
    });
  }

  function promptLink() {
    const range = saveRange();
    const current = closestIn(getSel().anchorNode, 'a');
    const answer = root.prompt('URL do link (deixe vazio para remover):', current ? current.getAttribute('href') : 'https://');
    restoreRange(range);
    if (answer === null) return;
    const s = getSel();
    if (!answer.trim()) {
      if (current) {
        const r = document.createRange();
        r.selectNodeContents(current);
        s.removeAllRanges();
        s.addRange(r);
        document.execCommand('unlink', false, null);
      }
      return;
    }
    const url = sanitizeUrl(answer);
    if (!url) { toast('URL inválida.'); return; }
    if (current) {
      current.setAttribute('href', url);
    } else if (s.isCollapsed) {
      document.execCommand('insertHTML', false, `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(url)}</a>&#8203;`);
    } else {
      document.execCommand('createLink', false, url);
    }
    els.editor.querySelectorAll('a[href]').forEach(a => {
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener noreferrer');
    });
  }

  function insertTable(rows, cols) {
    const head = '<tr>' + Array.from({ length: cols }, (_, i) => `<th>Coluna ${i + 1}</th>`).join('') + '</tr>';
    const body = Array.from({ length: rows - 1 }, () => '<tr>' + '<td><br></td>'.repeat(cols) + '</tr>').join('');
    document.execCommand('insertHTML', false, `<table><thead>${head}</thead><tbody>${body}</tbody></table><p><br></p>`);
  }

  function newCell(tag) {
    const c = document.createElement(tag);
    c.innerHTML = '<br>';
    return c;
  }

  function tableOp(op) {
    ensureSelection();
    if (op === 'insert') { insertTable(3, 3); afterMutation(); return; }
    const cell = closestIn(getSel().anchorNode, 'td, th');
    if (!cell) { toast('Posicione o cursor dentro de uma tabela.'); return; }
    const table = cell.closest('table');
    const row = cell.parentElement;
    const idx = cell.cellIndex;

    if (op === 'rowAfter') {
      const tr = document.createElement('tr');
      for (let k = 0; k < row.cells.length; k++) tr.appendChild(newCell('td'));
      if (row.parentElement.tagName === 'THEAD') {
        const tb = table.tBodies[0] || table.appendChild(document.createElement('tbody'));
        tb.insertBefore(tr, tb.firstChild);
      } else {
        row.after(tr);
      }
      placeCaret(tr.cells[Math.min(idx, tr.cells.length - 1)], false);
    } else if (op === 'colAfter') {
      Array.from(table.rows).forEach(r => {
        const c = newCell(r.parentElement.tagName === 'THEAD' ? 'th' : 'td');
        const ref = r.cells[idx];
        if (ref) ref.after(c); else r.appendChild(c);
      });
    } else if (op === 'delRow') {
      if (table.rows.length <= 1) table.remove(); else row.remove();
    } else if (op === 'delCol') {
      Array.from(table.rows).forEach(r => { if (r.cells[idx]) r.cells[idx].remove(); });
      if (!table.rows.length || !table.rows[0].cells.length) table.remove();
    } else if (op === 'delTable') {
      if (!root.confirm('Excluir a tabela inteira?')) return;
      table.remove();
    }
    afterMutation();
  }

  /** Tab/Shift+Tab: navega entre células (cria linha no final) ou indenta listas. */
  function handleTab(e) {
    const anchor = getSel().anchorNode;
    const cell = closestIn(anchor, 'td, th');
    if (cell) {
      e.preventDefault();
      const table = cell.closest('table');
      let cells = Array.from(table.querySelectorAll('th, td'));
      const i = cells.indexOf(cell) + (e.shiftKey ? -1 : 1);
      if (i >= cells.length) {
        tableOp('rowAfter');
        return true;
      }
      if (i >= 0) placeCaret(cells[i], true);
      return true;
    }
    if (closestIn(anchor, 'li')) {
      e.preventDefault();
      document.execCommand(e.shiftKey ? 'outdent' : 'indent', false, null);
      afterMutation();
      return true;
    }
    return false;
  }

  function onEditorKeydown(e) {
    if (e.key === 'Tab' && handleTab(e)) return;
    const mod = IS_MAC ? e.metaKey : e.ctrlKey;
    if (!mod || e.altKey) return;
    const k = e.key.toLowerCase();
    const run = cmd => { e.preventDefault(); exec(cmd); };
    if (k === 'b') return run('bold');
    if (k === 'i') return run('italic');
    if (k === 'u') return run('underline');
    if (k === 'e') return run('code');
    if (k === 'k') return run('link');
    if (k === 'x' && e.shiftKey) return run('strike');
    if (k === 'z') return run(e.shiftKey ? 'redo' : 'undo');
    if (k === 'y' && !IS_MAC) return run('redo');
    if (k === 's') { e.preventDefault(); saveNow('manual'); }
  }

  function refreshToolbar() {
    if (!els.toolbar || !selInEditor()) return;
    const q = c => { try { return document.queryCommandState(c); } catch (_) { return false; } };
    const node = getSel().anchorNode;
    const li = closestIn(node, 'li');
    const list = li && li.parentElement;
    const isTask = !!(list && list.getAttribute('data-type') === 'taskList');
    const st = {
      bold: q('bold'), italic: q('italic'), underline: q('underline'), strike: q('strikeThrough'),
      alignLeft: q('justifyLeft'), alignCenter: q('justifyCenter'), alignRight: q('justifyRight'), justify: q('justifyFull'),
      code: !!closestIn(node, 'code') && !closestIn(node, 'pre'),
      ul: !!(list && list.tagName === 'UL' && !isTask),
      ol: !!(list && list.tagName === 'OL'),
      task: isTask,
      link: !!closestIn(node, 'a'),
      history: S.versionsOpen,
    };
    els.toolbar.querySelectorAll('[data-cmd]').forEach(b => {
      if (b.dataset.cmd in st) {
        b.classList.toggle('active', !!st[b.dataset.cmd]);
        b.setAttribute('aria-pressed', String(!!st[b.dataset.cmd]));
      }
    });
    const h = closestIn(node, 'h1, h2, h3');
    els.block.value = h ? h.tagName.toLowerCase() : 'p';
  }

  // ── Autosave + snapshots ─────────────────────────────────────────────────────
  function onEdited() {
    const doc = activeDoc();
    if (!doc) return;
    S.dirty.add(doc.id);
    setStatus('saving');
    clearTimeout(S.saveTimer);
    S.saveTimer = setTimeout(() => saveNow('auto'), CFG.autosaveMs);
  }

  /**
   * mode: 'auto'       — debounce; snapshot se passou CFG.snapshotEveryMs desde o último
   *       'checkpoint' — ao trocar/fechar aba: snapshot se houver edições pendentes
   *       'manual'     — Ctrl/Cmd+S ou botão: sempre cria snapshot
   */
  async function saveNow(mode) {
    mode = mode || 'auto';
    clearTimeout(S.saveTimer);
    S.saveTimer = null;
    const doc = activeDoc();
    if (!doc) return;
    doc.html = els.editor.innerHTML;
    doc.title = (els.title.value || '').trim() || UNTITLED;
    setStatus('saving');
    try {
      await DocStore.save(doc);
      const now = Date.now();
      const dirty = S.dirty.has(doc.id);
      const due = now - (S.lastSnap[doc.id] || 0) >= CFG.snapshotEveryMs;
      if (mode === 'manual' || (dirty && (mode === 'checkpoint' || due))) {
        await DocStore.addVersion(doc, mode === 'manual' ? 'Salvamento manual' : mode === 'checkpoint' ? 'Checkpoint' : 'Autosave');
        S.lastSnap[doc.id] = now;
        S.dirty.delete(doc.id);
        if (S.versionsOpen) renderVersions();
      }
      renderTabs();
      if (mode === 'manual') toast('✓ Versão salva');
      if (doc.shared) pushShared(doc);                       // documento vivo -> servidor
      else if (S.activeId === doc.id) setStatus('saved', doc.updatedAt);
    } catch (err) {
      console.error('[DocPanel] Falha ao salvar:', err);
      setStatus('error', err && err.message);
    }
  }

  async function flush(mode) {
    if (S.saveTimer || (mode === 'checkpoint' && S.activeId && S.dirty.has(S.activeId))) {
      await saveNow(mode || 'auto');
    }
  }

  function setStatus(st, info) {
    if (!els.status) return;
    els.status.dataset.state = st;
    const doc = activeDoc();
    const shared = !!(doc && doc.shared);
    const icon = st === 'saving' ? 'cloud' : (st === 'error' || st === 'offline') ? 'alert' : 'cloudCheck';
    const text = st === 'saving' ? (shared ? 'Sincronizando…' : 'Salvando…')
      : st === 'error' ? 'Erro ao salvar'
      : st === 'offline' ? 'Offline'
      : (shared ? 'Salvo na nuvem' : 'Salvo');
    els.status.innerHTML = `${svg(icon, 15)}<span class="doc-status-text">${text}</span>`;
    if (st === 'saving') {
      els.status.title = 'Salvando alterações…';
    } else if (st === 'error') {
      els.status.title = `Não foi possível salvar: ${info || 'erro desconhecido'}`;
    } else if (st === 'offline') {
      els.status.title = 'Sem conexão com o servidor: alterações salvas neste navegador; serão sincronizadas automaticamente.';
    } else if (shared) {
      els.status.title = `Documento compartilhado sincronizado com o servidor (revisão ${doc.shared.rev})${info ? ` às ${fmtTime(info)}` : ''}`;
    } else {
      els.status.title = `Salvo localmente neste navegador (${DocStore.backendName()})${info ? ` às ${fmtTime(info)}` : ''}`;
    }
  }

  // ── DocVersionHistory ────────────────────────────────────────────────────────
  function toggleVersions(force) {
    if (!els.versions) return;
    S.versionsOpen = typeof force === 'boolean' ? force : !S.versionsOpen;
    els.versions.classList.toggle('hidden', !S.versionsOpen);
    const btn = els.toolbar.querySelector('[data-cmd="history"]');
    if (btn) btn.classList.toggle('active', S.versionsOpen);
    if (S.versionsOpen) renderVersions();
  }

  function textPreview(html, max) {
    const tpl = document.createElement('template');
    tpl.innerHTML = html || '';
    const t = (tpl.content.textContent || '').replace(/\s+/g, ' ').trim();
    return t.length > max ? t.slice(0, max) + '…' : t;
  }

  async function renderVersions() {
    const doc = activeDoc();
    const list = els.versionsList;
    if (!doc) { list.innerHTML = ''; return; }
    list.innerHTML = '<div class="doc-muted">Carregando…</div>';
    const versions = await DocStore.listVersions(doc.id).catch(() => []);
    if (S.activeId !== doc.id) return;
    if (!versions.length) {
      list.innerHTML = `<div class="doc-muted">Nenhuma versão salva ainda. Use "Salvar versão" ou ${MOD}+S.</div>`;
      return;
    }
    list.innerHTML = '';
    versions.forEach((v, idx) => {
      const item = document.createElement('div');
      item.className = 'doc-version';
      item.innerHTML = `
        <div class="doc-version-meta"><strong></strong><span></span></div>
        <div class="doc-version-preview"></div>
        <button type="button" class="doc-btn doc-btn-sm">Restaurar</button>`;
      item.querySelector('strong').textContent = fmtDate(v.createdAt);
      item.querySelector('.doc-version-meta span').textContent = v.reason + (idx === 0 ? ' · mais recente' : '');
      item.querySelector('.doc-version-preview').textContent = textPreview(v.html, 140);
      item.querySelector('button').addEventListener('click', () => restoreVersion(v));
      list.appendChild(item);
    });
  }

  async function restoreVersion(v) {
    const doc = activeDoc();
    if (!doc) return;
    if (!root.confirm(`Restaurar a versão de ${fmtDate(v.createdAt)}?\nO conteúdo atual será salvo no histórico antes da restauração.`)) return;
    clearTimeout(S.saveTimer);
    S.saveTimer = null;
    doc.html = els.editor.innerHTML;
    doc.title = (els.title.value || '').trim() || UNTITLED;
    await DocStore.addVersion(doc, 'Antes de restaurar');
    doc.html = v.html;
    doc.title = v.title || doc.title;
    els.editor.innerHTML = sanitize(v.html) || '<p><br></p>';
    els.title.value = doc.title;
    await DocStore.save(doc);
    S.lastSnap[doc.id] = Date.now();
    S.dirty.delete(doc.id);
    setStatus('saved', doc.updatedAt);
    renderTabs();
    renderVersions();
    if (doc.shared) pushShared(doc);
    toast('✓ Versão restaurada');
  }

  // ── Biblioteca ("Meus documentos") ────────────────────────────────────────
  async function openLibrary() {
    show();
    setCollapsed(false);
    closeMenus();
    els.library.classList.remove('hidden');
    els.libraryList.innerHTML = '<div class="doc-muted">Carregando…</div>';
    const docs = await DocStore.list(getOwner()).catch(() => []);
    if (!docs.length) {
      els.libraryList.innerHTML = '<div class="doc-muted">Nenhum documento salvo neste navegador.</div>';
      return;
    }
    els.libraryList.innerHTML = '';
    docs.forEach(d => {
      const item = document.createElement('div');
      item.className = 'doc-library-item';
      item.innerHTML = `
        <button type="button" class="doc-library-open">${svg('doc', 14)}<span class="doc-library-title"></span><small></small></button>
        <button type="button" class="doc-icon-btn" title="Excluir documento">${svg('trash', 14)}</button>`;
      item.querySelector('.doc-library-title').textContent = d.title || UNTITLED;
      item.querySelector('small').textContent = `Editado em ${fmtDate(d.updatedAt)}`;
      item.querySelector('.doc-library-open').addEventListener('click', () => {
        if (!S.docs.has(d.id)) S.docs.set(d.id, d);
        activate(d.id);
      });
      item.querySelector('.doc-icon-btn').addEventListener('click', async () => {
        if (!root.confirm(`Excluir "${d.title}" e todo o seu histórico de versões?`)) return;
        if (S.activeId === d.id) { clearTimeout(S.saveTimer); S.saveTimer = null; }
        S.docs.delete(d.id);
        S.dirty.delete(d.id);
        await DocStore.remove(d.id);
        if (S.tabs.includes(d.id)) await closeTab(d.id);
        openLibrary();
      });
      els.libraryList.appendChild(item);
    });
  }

  // ── Exportar / copiar / compartilhar ───────────────────────────────────────
  const EXPORT_CSS = `
    @page { margin: 18mm 16mm; }
    * { box-sizing: border-box; }
    body { margin: 0; background: #fff; color: #1f2328;
           font: 15px/1.7 -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; }
    .doc { max-width: 720px; margin: 40px auto; padding: 0 24px; }
    h1 { font-size: 28px; line-height: 1.25; margin: 0 0 .6em; }
    h2 { font-size: 22px; line-height: 1.3; margin: 1.4em 0 .5em; }
    h3 { font-size: 18px; margin: 1.2em 0 .4em; }
    p { margin: .6em 0; }
    ul, ol { padding-left: 1.6em; }
    ul[data-type="taskList"] { list-style: none; padding-left: .2em; }
    ul[data-type="taskList"] input { margin-right: .45em; }
    code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: .88em;
           background: #f3f4f6; padding: .1em .35em; border-radius: 4px; }
    pre { background: #f6f8fa; border: 1px solid #d0d7de; border-radius: 6px; padding: 12px 14px;
          overflow-x: auto; white-space: pre-wrap; }
    pre code { background: none; padding: 0; }
    blockquote { border-left: 3px solid #8b5cf6; margin: .8em 0; padding: .2em 1em; color: #57606a; }
    table { border-collapse: collapse; width: 100%; margin: .8em 0; font-size: 14px; }
    th, td { border: 1px solid #d0d7de; padding: 6px 10px; text-align: left; vertical-align: top; }
    th { background: #f6f8fa; }
    a { color: #6d28d9; }
    hr { border: none; border-top: 1px solid #d0d7de; margin: 1.5em 0; }
    @media print {
      .doc { margin: 0; padding: 0; max-width: none; }
      pre, table, blockquote { break-inside: avoid; }
      h1, h2, h3 { break-after: avoid; }
    }`;

  const currentTitle = () => (els.title.value || '').trim() || UNTITLED;
  const startsWithH1 = () => {
    const first = els.editor.firstElementChild;
    return !!(first && first.tagName === 'H1');
  };

  /** Markdown do documento atual (prefixa o título como H1 se o corpo não começar com um). */
  function markdownForExport(opts) {
    let md = DocMarkdown.editorToMarkdown(els.editor, opts);
    const title = currentTitle();
    if (title !== UNTITLED && !startsWithH1()) md = `# ${title}\n\n${md}`;
    return md;
  }

  function exportableHtmlBody() {
    const clone = els.editor.cloneNode(true);
    clone.removeAttribute('contenteditable');
    clone.querySelectorAll('ul[data-type="taskList"] > li').forEach(li => {
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.disabled = true;
      if (li.getAttribute('data-checked') === 'true') box.setAttribute('checked', '');
      li.insertBefore(box, li.firstChild);
    });
    const title = currentTitle();
    const h1 = title !== UNTITLED && !startsWithH1() ? `<h1>${esc(title)}</h1>` : '';
    return h1 + clone.innerHTML;
  }

  function standaloneHtml() {
    return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(currentTitle())}</title>
<style>${EXPORT_CSS}</style>
</head>
<body><article class="doc">${exportableHtmlBody()}</article></body>
</html>`;
  }

  function download(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function printHtml(html) {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.cssText = 'position:fixed;left:-10000px;top:0;width:800px;height:600px;border:0;';
    document.body.appendChild(iframe);
    const w = iframe.contentWindow;
    w.document.open();
    w.document.write(html);
    w.document.close();
    let removed = false;
    const cleanup = () => { if (!removed) { removed = true; setTimeout(() => iframe.remove(), 300); } };
    w.addEventListener('afterprint', cleanup);
    setTimeout(() => {
      try { w.focus(); w.print(); } catch (err) { toast('Não foi possível abrir a impressão.'); cleanup(); }
      setTimeout(cleanup, 60000);
    }, 250);
  }

  async function doExport(kind, modelo = 'auto') {
    closeMenus();
    if (!activeDoc()) return;
    await flush('auto');
    const base = slugify(currentTitle()) || 'documento';
    try {
      if (kind === 'md') {
        download(new Blob([markdownForExport()], { type: 'text/markdown;charset=utf-8' }), `${base}.md`);
      } else if (kind === 'html') {
        download(new Blob([standaloneHtml()], { type: 'text/html;charset=utf-8' }), `${base}.html`);
      } else if (kind === 'pdf') {
        printHtml(standaloneHtml());
      } else if (kind === 'docx') {
        // Reaproveita o conversor markdown->DOCX já existente no backend (back_end_ui.docx_export).
        // É uma chamada ao servidor do app, NÃO ao modelo.
        // modelo: auto | due_diligence | parecer | generico | sem_modelo (templates/ no servidor)
        toast('Gerando DOCX…');
        const userEmail = (chatState() || {}).userEmail || '';
        const mdDocx = markdownForExport({ underline: 'plain' });
        // nome por agente (cabeçalhos "### 🔹 [n] agente"), senão o título do documento
        const docxBase = (typeof window.buildDocxFilename === 'function' && window.buildDocxFilename(mdDocx)) || base;
        const resp = await fetch(CFG.exportEndpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            content: mdDocx,
            modelo: modelo || 'auto',
            nome_arquivo: `${docxBase}.docx`,
            user_email: userEmail,
            campos: { identificacao: currentTitle() !== UNTITLED ? currentTitle() : '' },
          }),
        });
        if (!resp.ok) {
          let detail = `HTTP ${resp.status}`;
          try { detail = (await resp.json()).detail || detail; } catch (_) {}
          throw new Error(detail);
        }
        const usado = resp.headers.get('X-Docx-Modelo') || modelo;
        let avisos = [];
        try { avisos = JSON.parse(decodeURIComponent(resp.headers.get('X-Docx-Avisos') || '[]')); } catch (_) {}
        download(await resp.blob(), `${docxBase}.docx`);
        if (avisos.length) console.warn('[DocPanel] Avisos do DOCX:', avisos);
        toast(avisos.length
          ? `✓ DOCX baixado (${usado}) — ${avisos.length} aviso(s): ${avisos[0]}`
          : `✓ DOCX baixado (${usado})`);
      }
    } catch (err) {
      toast(`Erro ao exportar: ${err.message}`);
    }
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
    } catch (_) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;opacity:0;left:-9999px';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
  }

  async function copyMarkdown() {
    if (!activeDoc()) return;
    await copyText(markdownForExport());
    toast('✓ Markdown copiado');
  }

  // ── Compartilhamento + edição conjunta (documento vivo no servidor) ───────
  //
  // doc.shared = { id, rev, url, owner, baseHtml, baseTitle }
  //   baseHtml/baseTitle = último estado confirmado pelo servidor (base do merge 3-way).

  const JSON_HEADERS = { 'Content-Type': 'application/json' };
  const sharedUrl = id => `${CFG.sharedApi}/shared/${encodeURIComponent(id)}`;
  const shareLink = doc => `${location.origin}${doc.shared.url || `/odysseus/docs/${doc.shared.id}`}`;
  const myEmail = () => (getOwner() === 'local' ? '' : getOwner().toLowerCase());
  const isShareOwner = doc => !!(doc && doc.shared && (!doc.shared.owner || doc.shared.owner.toLowerCase() === myEmail()));

  /** Serialização canônica (sanitizada) — usada em todas as comparações de conteúdo. */
  function normalizeHtml(html) {
    const d = document.createElement('div');
    d.innerHTML = sanitize(html) || '<p><br></p>';
    return d.innerHTML;
  }

  function renderShareUi() {
    if (!els.shareBtn) return;
    const doc = activeDoc();
    const shared = !!(doc && doc.shared);
    els.shareBtn.classList.toggle('active', shared);
    els.shareBtn.querySelector('.doc-btn-label').textContent = shared ? 'Compartilhado' : 'Compartilhar';
    els.shareBtn.title = shared
      ? 'Documento compartilhado — qualquer usuário do app com o link pode editar'
      : 'Compartilhar: gera um link para edição conjunta';
    const stop = els.shareMenu.querySelector('[data-act="share-stop"]');
    if (stop) stop.hidden = !isShareOwner(doc);
    if (!shared) renderPresence([]);
  }

  async function onShareClick() {
    const doc = activeDoc();
    if (!doc) return;
    if (doc.shared) { toggleMenu(els.shareMenu); return; }
    if (!root.confirm('Qualquer usuário do Copiloto de Riscos que tiver o link poderá VER e EDITAR este documento (edição conjunta).\n\nDeseja compartilhar?')) return;
    try {
      await flush('checkpoint');
      doc.html = els.editor.innerHTML;
      doc.title = currentTitle();
      setStatus('saving');
      const resp = await fetch(`${CFG.sharedApi}/share`, {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({ title: doc.title, html: doc.html }),
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      doc.shared = {
        id: data.share_id, rev: data.rev, url: data.url, owner: data.owner,
        baseHtml: normalizeHtml(data.html), baseTitle: data.title || UNTITLED,
      };
      await DocStore.save(doc);
      renderShareUi();
      setStatus('saved', doc.updatedAt);
      await copyText(shareLink(doc));
      toast('✓ Link de edição conjunta copiado');
      syncTick();
    } catch (err) {
      setStatus('error', err.message);
      toast(`Erro ao compartilhar: ${err.message}`);
    }
  }

  async function copyShareLink() {
    const doc = activeDoc();
    closeMenus();
    if (!doc || !doc.shared) return;
    await copyText(shareLink(doc));
    toast('✓ Link copiado');
  }

  async function stopSharing() {
    const doc = activeDoc();
    closeMenus();
    if (!doc || !doc.shared) return;
    if (!root.confirm('Parar de compartilhar?\nO link deixará de funcionar para todos. Você mantém o documento neste navegador.')) return;
    try {
      const resp = await fetch(sharedUrl(doc.shared.id), { method: 'DELETE' });
      if (resp.status === 403) throw new Error('somente quem compartilhou pode encerrar');
      if (!resp.ok && resp.status !== 404) throw new Error(`HTTP ${resp.status}`);
      doc.shared = null;
      await DocStore.save(doc);
      renderShareUi();
      setStatus('saved', doc.updatedAt);
      toast('Compartilhamento encerrado');
    } catch (err) {
      toast(`Erro ao encerrar compartilhamento: ${err.message}`);
    }
  }

  function handleUnshared(doc) {
    if (!doc || !doc.shared) return;
    doc.shared = null;
    DocStore.save(doc).catch(() => {});
    if (S.activeId === doc.id) { renderShareUi(); setStatus('saved', doc.updatedAt); }
    toast('Este documento não está mais compartilhado. Você mantém uma cópia local.');
  }

  /** Polling: busca revisões novas + heartbeat de presença. */
  async function syncTick() {
    const doc = activeDoc();
    if (!doc || !doc.shared || !S.open || document.hidden || S.syncBusy) return;
    S.syncBusy = true;
    let remote = null;
    try {
      const resp = await fetch(
        `${sharedUrl(doc.shared.id)}?since_rev=${doc.shared.rev}&client_id=${encodeURIComponent(S.clientId)}`,
        { cache: 'no-store' });
      if (resp.status === 404) { S.syncBusy = false; handleUnshared(doc); return; }
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      if (S.activeId === doc.id) renderPresence(data.presence || []);
      if (!data.unchanged && data.rev > doc.shared.rev) remote = data;
    } catch (err) {
      S.needsResync = true;
      if (S.activeId === doc.id) setStatus('offline');
      return;
    } finally {
      S.syncBusy = false;
    }
    if (remote) {
      await applyRemote(doc, remote);
    } else if (S.needsResync && !S.saveTimer && S.activeId === doc.id) {
      // Voltou a conexão: reenvia o que ficou pendente
      S.needsResync = false;
      doc.html = els.editor.innerHTML;
      doc.title = currentTitle();
      pushShared(doc);
    }
  }

  /**
   * Aplica uma revisão remota. Sem edições locais pendentes -> substitui.
   * Com edições locais -> merge 3-way (base, local, remoto) e agenda reenvio.
   * @returns {boolean} true se o resultado ainda precisa ser enviado ao servidor
   */
  async function applyRemote(doc, remote) {
    const isActive = S.activeId === doc.id;
    const remoteHtml = normalizeHtml(remote.html);
    const remoteTitle = remote.title || UNTITLED;
    const localHtml = normalizeHtml(isActive ? els.editor.innerHTML : doc.html);
    const localTitle = isActive ? currentTitle() : (doc.title || UNTITLED);

    let finalHtml = remoteHtml;
    let conflict = false;
    if (localHtml !== doc.shared.baseHtml) {
      const merged = mergeHtml(doc.shared.baseHtml, localHtml, remoteHtml);
      finalHtml = normalizeHtml(merged.html);
      conflict = merged.conflict;
    }
    const finalTitle = localTitle !== doc.shared.baseTitle ? localTitle : remoteTitle;

    doc.shared.rev = remote.rev;
    doc.shared.baseHtml = remoteHtml;
    doc.shared.baseTitle = remoteTitle;
    if (remote.owner) doc.shared.owner = remote.owner;
    doc.html = finalHtml;
    doc.title = finalTitle;

    if (isActive) {
      if (normalizeHtml(els.editor.innerHTML) !== finalHtml) replaceEditorContent(finalHtml);
      if (document.activeElement !== els.title) els.title.value = finalTitle;
      renderTabs();
    }
    if (conflict) {
      const who = remote.updated_by || 'outro usuário';
      DocStore.addVersion(Object.assign({}, doc, { html: remoteHtml, title: remoteTitle }), `Versão de ${who} (edição simultânea)`)
        .then(() => { if (S.versionsOpen && S.activeId === doc.id) renderVersions(); })
        .catch(() => {});
      toast(`${who} editou o mesmo trecho ao mesmo tempo. Mantivemos a sua versão; a dele está no histórico de versões.`);
    }
    await DocStore.save(doc);

    const needsPush = finalHtml !== remoteHtml || finalTitle !== remoteTitle;
    if (isActive) {
      if (needsPush) onEdited();
      else if (!S.saveTimer) setStatus('saved', doc.updatedAt);
    }
    return needsPush;
  }

  /** Envia a versão local (concorrência otimista via base_rev). */
  async function pushShared(doc) {
    if (!doc || !doc.shared) return;
    if (S.syncBusy) { S.pushPending = true; return; }
    const html = normalizeHtml(doc.html);
    const title = doc.title || UNTITLED;
    if (html === doc.shared.baseHtml && title === doc.shared.baseTitle) {
      if (S.activeId === doc.id) setStatus('saved', doc.updatedAt);
      return;
    }
    S.syncBusy = true;
    let conflictRemote = null;
    try {
      if (S.activeId === doc.id) setStatus('saving');
      const resp = await fetch(sharedUrl(doc.shared.id), {
        method: 'PUT',
        headers: JSON_HEADERS,
        body: JSON.stringify({ base_rev: doc.shared.rev, title, html, client_id: S.clientId }),
      });
      if (resp.status === 404) {
        S.syncBusy = false;
        handleUnshared(doc);
        return;
      }
      if (resp.status === 409) {
        conflictRemote = await resp.json();
      } else if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
      } else {
        const data = await resp.json();
        doc.shared.rev = data.rev;
        doc.shared.baseHtml = html;
        doc.shared.baseTitle = title;
        await DocStore.save(doc);
        S.needsResync = false;
        if (S.activeId === doc.id) {
          setStatus('saved', doc.updatedAt);
          renderPresence(data.presence || S.presence);
        }
      }
    } catch (err) {
      S.needsResync = true;
      if (S.activeId === doc.id) setStatus('offline', err.message);
    } finally {
      S.syncBusy = false;
    }
    if (conflictRemote) {
      // Outra pessoa salvou antes: merge e o onEdited() agenda o reenvio
      await applyRemote(doc, conflictRemote);
    } else if (S.pushPending) {
      S.pushPending = false;
      const current = activeDoc();
      if (current && current.shared) {
        current.html = els.editor.innerHTML;
        current.title = currentTitle();
        pushShared(current);
      }
    }
  }

  // Preservação aproximada do cursor ao aplicar mudanças remotas
  function caretTextOffset() {
    if (!selInEditor()) return null;
    const s = getSel();
    const r = document.createRange();
    r.selectNodeContents(els.editor);
    try { r.setEnd(s.focusNode, s.focusOffset); } catch (_) { return null; }
    return r.toString().length;
  }
  function setCaretTextOffset(offset) {
    const walker = document.createTreeWalker(els.editor, NodeFilter.SHOW_TEXT);
    let remaining = offset;
    let node;
    while ((node = walker.nextNode())) {
      const len = node.nodeValue.length;
      if (remaining <= len) {
        const r = document.createRange();
        r.setStart(node, remaining);
        r.collapse(true);
        const s = getSel();
        s.removeAllRanges();
        s.addRange(r);
        return;
      }
      remaining -= len;
    }
    placeCaret(els.editor, true);
  }
  function replaceEditorContent(html) {
    const focused = document.activeElement === els.editor;
    const offset = focused ? caretTextOffset() : null;
    const top = els.scroll.scrollTop;
    els.editor.innerHTML = html || '<p><br></p>';
    if (offset != null) setCaretTextOffset(offset);
    els.scroll.scrollTop = top;
  }

  // Merge 3-way por blocos de nível superior (parágrafo, título, lista, tabela, código…)
  function splitBlocks(html) {
    const d = document.createElement('div');
    d.innerHTML = html || '';
    const out = [];
    d.childNodes.forEach(n => {
      if (n.nodeType === 1) out.push(n.outerHTML);
      else if (n.nodeType === 3 && n.nodeValue.trim()) out.push(esc(n.nodeValue));
    });
    return out;
  }

  /** Hunks (via LCS) que transformam `a` em `b`: [{ start, end, items }] em índices de `a`. */
  function diffHunks(a, b) {
    const n = a.length, m = b.length;
    const dp = [];
    for (let i = 0; i <= n; i++) dp.push(new Int32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    const hunks = [];
    let i = 0, j = 0, cur = null;
    while (i < n || j < m) {
      if (i < n && j < m && a[i] === b[j]) {
        if (cur) { hunks.push(cur); cur = null; }
        i++; j++;
      } else if (j < m && (i >= n || dp[i][j + 1] >= dp[i + 1][j])) {
        if (!cur) cur = { start: i, end: i, items: [] };
        cur.items.push(b[j]);
        j++;
      } else {
        if (!cur) cur = { start: i, end: i, items: [] };
        i++;
        cur.end = i;
      }
    }
    if (cur) hunks.push(cur);
    return hunks;
  }

  function mergeHtml(baseHtml, localHtml, remoteHtml) {
    const base = splitBlocks(baseHtml);
    const local = splitBlocks(localHtml);
    const remote = splitBlocks(remoteHtml);
    if ((base.length + 1) * (Math.max(local.length, remote.length) + 1) > 4e6) {
      return { html: localHtml, conflict: true }; // documento enorme: não arrisca
    }
    const all = diffHunks(base, local).map(h => Object.assign(h, { side: 'L' }))
      .concat(diffHunks(base, remote).map(h => Object.assign(h, { side: 'R' })))
      .sort((x, y) => x.start - y.start || x.end - y.end);

    const out = [];
    let pos = 0;
    let conflict = false;
    const apply = h => {
      while (pos < h.start) out.push(base[pos++]);
      out.push(...h.items);
      pos = Math.max(pos, h.end);
    };
    const sig = hs => hs.map(h => `${h.start}:${h.end}:${h.items.join('\u0001')}`).join('|');

    let k = 0;
    while (k < all.length) {
      const group = [all[k]];
      let gEnd = all[k].end;
      k++;
      while (k < all.length) {
        const h = all[k];
        const touches = h.start < gEnd ||
          (h.start === h.end && group.some(g => g.start === g.end && g.start === h.start));
        if (!touches) break;
        group.push(h);
        gEnd = Math.max(gEnd, h.end);
        k++;
      }
      const L = group.filter(h => h.side === 'L');
      const R = group.filter(h => h.side === 'R');
      if (!L.length || !R.length) { group.forEach(apply); continue; }
      if (sig(L) !== sig(R)) conflict = true;   // mesmo trecho editado dos dois lados
      L.forEach(apply);                          // prevalece a versão local
    }
    while (pos < base.length) out.push(base[pos++]);
    return { html: out.join('') || '<p><br></p>', conflict };
  }

  // Presença (quem está com o documento aberto)
  function initials(s) {
    const parts = String(s || '?').split('@')[0].split(/[.\s_-]+/).filter(Boolean);
    return ((parts[0] || '?')[0] + (parts[1] ? parts[1][0] : '')).toUpperCase();
  }
  function colorFor(s) {
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
    return `hsl(${h} 55% 42%)`;
  }
  function renderPresence(list) {
    S.presence = list || [];
    if (!els.presence) return;
    const me = myEmail();
    const people = new Map();
    S.presence.forEach(p => {
      if (p.client_id === S.clientId || (me && (p.email || '').toLowerCase() === me)) return;
      if (!people.has(p.email)) people.set(p.email, p);
    });
    const arr = Array.from(people.values());
    els.presence.innerHTML = '';
    els.presence.hidden = !arr.length;
    arr.slice(0, 4).forEach(p => {
      const a = document.createElement('span');
      a.className = 'doc-avatar';
      a.textContent = initials(p.name || p.email);
      a.title = `${p.name || p.email} (${p.email}) está com o documento aberto`;
      a.style.background = colorFor(p.email || p.name || '');
      els.presence.appendChild(a);
    });
    if (arr.length > 4) {
      const more = document.createElement('span');
      more.className = 'doc-avatar doc-avatar-more';
      more.textContent = `+${arr.length - 4}`;
      more.title = arr.slice(4).map(p => p.name || p.email).join(', ');
      els.presence.appendChild(more);
    }
  }

  /** Abre um documento compartilhado a partir do link (/odysseus/docs/{id}). */
  async function openShared(shareId) {
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(shareId || '')) return null;
    show();
    setCollapsed(false);
    try {
      const resp = await fetch(`${sharedUrl(shareId)}?client_id=${encodeURIComponent(S.clientId)}`, { cache: 'no-store' });
      if (resp.status === 404) { toast('Documento compartilhado não encontrado (o link pode ter sido desativado).'); return null; }
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const remote = await resp.json();

      // Já tenho uma cópia local vinculada a este link?
      const known = Array.from(S.docs.values()).find(d => d.shared && d.shared.id === shareId) ||
        (await DocStore.list().catch(() => [])).find(d => d.shared && d.shared.id === shareId);
      if (known) {
        if (!S.docs.has(known.id)) S.docs.set(known.id, known);
        const doc = await activate(known.id);
        if (doc && doc.shared && remote.rev > doc.shared.rev) await applyRemote(doc, remote);
        renderPresence(remote.presence || []);
        return doc;
      }

      const base = normalizeHtml(remote.html);
      const doc = DocStore.newDoc({ title: remote.title, html: base, sourceKey: `shared:${shareId}`, owner: getOwner() });
      doc.shared = {
        id: shareId, rev: remote.rev, url: remote.url, owner: remote.owner,
        baseHtml: base, baseTitle: remote.title || UNTITLED,
      };
      S.docs.set(doc.id, doc);
      await DocStore.save(doc);
      await activate(doc.id);
      renderPresence(remote.presence || []);
      toast(`Documento compartilhado por ${remote.owner || 'outro usuário'} — edição conjunta ativa`);
      return doc;
    } catch (err) {
      toast(`Erro ao abrir documento compartilhado: ${err.message}`);
      return null;
    }
  }

  // ── Persistência do estado da UI (abas, largura, aberto/fechado) ───────────
  function persistUi() {
    try {
      root.localStorage.setItem(UI_KEY, JSON.stringify({
        open: S.open, collapsed: S.collapsed, width: S.width, tabs: S.tabs, activeId: S.activeId,
      }));
    } catch (_) { /* quota / modo privado */ }
  }

  async function restoreUi() {
    let ui = null;
    try { ui = JSON.parse(root.localStorage.getItem(UI_KEY) || 'null'); } catch (_) { ui = null; }
    if (!ui) return;
    if (ui.width) S.width = ui.width;
    const docs = await Promise.all((ui.tabs || []).map(id => DocStore.get(id).catch(() => null)));
    docs.filter(Boolean).forEach(d => { S.docs.set(d.id, d); S.tabs.push(d.id); });
    if (ui.open && S.tabs.length) {
      show();
      setCollapsed(!!ui.collapsed);
      await activate(S.tabs.includes(ui.activeId) ? ui.activeId : S.tabs[0]);
    } else {
      persistUi();
    }
  }

  // ── Inicialização ───────────────────────────────────────────────────────────
  let initialized = false;
  function init() {
    if (initialized) return;
    initialized = true;

    const toggleBtn = document.getElementById('doc-toggle-btn');
    if (toggleBtn) {
      toggleBtn.title = `Documentos — abrir painel de documentos editáveis (${OPEN_SHORTCUT_LABEL} abre a última resposta)`;
      toggleBtn.addEventListener('click', togglePanel);
    }

    document.addEventListener('keydown', e => {
      const mod = IS_MAC ? e.metaKey : e.ctrlKey;
      if (mod && e.altKey && e.code === 'KeyD') {
        e.preventDefault();
        openLastAssistant();
      } else if (e.key === 'Escape' && S.open) {
        if (closeMenus()) return;
        if (els.library && !els.library.classList.contains('hidden')) { els.library.classList.add('hidden'); return; }
        if (isMobile()) hide();
      }
    });

    root.addEventListener('resize', () => { if (S.width && S.built) applyWidth(S.width); });
    root.addEventListener('pagehide', () => { if (S.saveTimer || S.dirty.size) saveNow('checkpoint'); });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden' && S.saveTimer) saveNow('auto');
    });

    restoreUi()
      .catch(err => console.warn('[DocPanel] Falha ao restaurar documentos:', err))
      .then(() => {
        // Link de compartilhamento. Aceita os dois formatos:
        //   /odysseus/docs/{id}            (o proxy aiohttp segue redirects internamente,
        //                                   então o navegador permanece neste caminho)
        //   /odysseus/?shared_doc={id}
        const params = new URLSearchParams(location.search);
        const pathMatch = location.pathname.match(/\/odysseus\/docs\/([A-Za-z0-9_-]{8,64})\/?$/);
        const shareId = params.get('shared_doc') || (pathMatch && pathMatch[1]);
        if (!shareId) return null;
        params.delete('shared_doc');
        const qs = params.toString();
        history.replaceState(null, '', '/odysseus/' + (qs ? `?${qs}` : '') + location.hash);
        return openShared(shareId);
      });

    // Co-edição: polling do documento compartilhado ativo
    setInterval(syncTick, CFG.syncIntervalMs);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) syncTick(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  root.DocPanel = {
    init,
    openFromMarkdown,
    openLastAssistant,
    attachOpenButton,
    toggle: togglePanel,
    show,
    hide,
    openLibrary,
    openShared,
    config: CFG,
  };
})(window);
