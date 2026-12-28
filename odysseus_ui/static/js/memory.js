/**
 * memory.js — Painel de Memórias do Agente
 * Visualiza e edita as memórias persistentes registradas pelo agente por usuário.
 * Categorias: fact, identity, preference, contact, project, goal, task
 * API: GET / POST / PUT/{id} / DELETE/{id}  → /odysseus/api/memory
 */
'use strict';

(function (global) {

  // ── State ──────────────────────────────────────────────────────────────────
  let _open           = false;
  let _loading        = false;
  let _memories       = [];
  let _editingId      = null;
  let _searchQuery    = '';
  let _viewMode       = 'list'; // 'list' | 'grid'
  let _filterCat      = '';
  let _keydownHandler = null;

  const VIEW_KEY   = 'copilot-memory-view';
  const MEMORY_API = '/odysseus/api/memory';

  // ── Categories ─────────────────────────────────────────────────────────────
  const CATEGORIES = [
    { name: 'fact',       bg: '#0d2038', label: 'Fato',        emoji: '📌' },
    { name: 'identity',   bg: '#0e2e15', label: 'Identidade',  emoji: '👤' },
    { name: 'preference', bg: '#3d2210', label: 'Preferência', emoji: '⚙️'  },
    { name: 'contact',    bg: '#1c1b2e', label: 'Contato',     emoji: '📞' },
    { name: 'project',    bg: '#220e38', label: 'Projeto',     emoji: '🚀' },
    { name: 'goal',       bg: '#1a2e10', label: 'Meta',        emoji: '🎯' },
    { name: 'task',       bg: '#3d1515', label: 'Tarefa',      emoji: '✅' },
  ];

  const SOURCE_META = {
    user:     { label: 'você',   cls: 'mem-src-user'   },
    agent:    { label: 'agente', cls: 'mem-src-agent'  },
    imported: { label: 'import', cls: 'mem-src-import' },
  };

  // ── API ────────────────────────────────────────────────────────────────────
  async function _load() {
    try {
      const resp = await fetch(MEMORY_API, {
        method: 'GET',
        headers: { 'Accept': 'application/json' },
        cache: 'no-store',
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      return Array.isArray(data.memories) ? data.memories : [];
    } catch (err) {
      console.warn('Erro ao carregar memórias:', err);
      _toast('Não foi possível carregar as memórias.');
      return [];
    }
  }

  async function _apiPost(payload) {
    const resp = await fetch(MEMORY_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    return resp.json();
  }

  async function _apiPut(id, patch) {
    const resp = await fetch(`${MEMORY_API}/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    return resp.json();
  }

  async function _apiDelete(id) {
    const resp = await fetch(`${MEMORY_API}/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    return resp.json();
  }

  async function _refresh() {
    _setLoading(true);
    _render();
    const mems = await _load();
    if (!_open) return;
    _memories = Array.isArray(mems) ? mems : [];
    _setLoading(false);
    _render();
  }

  // ── Utils ──────────────────────────────────────────────────────────────────
  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function _catMeta(name) {
    return CATEGORIES.find(c => c.name === name)
      || { bg: '', label: name || 'Geral', emoji: '📝' };
  }
  function _toast(msg) {
    if (typeof global.showToast === 'function') global.showToast(msg);
  }
  function _setLoading(v) {
    _loading = !!v;
    ['memory-search', 'memory-cat-filter', 'memory-view-toggle', 'memory-new-btn']
      .forEach(id => {
        const el = document.getElementById(id);
        if (el) el.disabled = _loading;
      });
  }

  // ── CRUD ───────────────────────────────────────────────────────────────────
  async function _addMemory(text, category) {
    try {
      const data = await _apiPost({ text, category, source: 'user' });
      if (data.memory) { _memories.unshift(data.memory); _render(); }
    } catch (err) {
      console.warn('Erro ao adicionar memória:', err);
      _toast('Não foi possível salvar a memória.');
    }
  }

  async function _updateMemory(id, patch) {
    try {
      const data = await _apiPut(id, patch);
      const idx  = _memories.findIndex(m => m.id === id);
      if (idx >= 0) {
        _memories[idx] = data.memory ?? Object.assign({}, _memories[idx], patch);
      }
      _render();
    } catch (err) {
      console.warn('Erro ao atualizar memória:', err);
      _toast('Não foi possível atualizar a memória.');
    }
  }

  async function _deleteMemory(id) {
    try {
      await _apiDelete(id);
      _memories = _memories.filter(m => m.id !== id);
      _render();
    } catch (err) {
      console.warn('Erro ao excluir memória:', err);
      _toast('Não foi possível excluir a memória.');
    }
  }

  // ── Filter / Sort ──────────────────────────────────────────────────────────
  function _filtered() {
    let list = _memories.slice();
    if (_filterCat) list = list.filter(m => m.category === _filterCat);
    if (_searchQuery) {
      const q = _searchQuery;
      list = list.filter(m =>
        (m.text || '').toLowerCase().includes(q) ||
        (_catMeta(m.category).label || '').toLowerCase().includes(q)
      );
    }
    return list.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
  }

  // ── Render cards ──────────────────────────────────────────────────────────
  function _cardHtml(mem) {
    const cat = _catMeta(mem.category);
    const bg  = cat.bg;
    const styleAttr = bg
      ? ` style="background:${bg};border-color:color-mix(in srgb,${bg} 80%,var(--border))"`
      : '';

    const src = SOURCE_META[mem.source] || { label: mem.source || '', cls: 'mem-src-user' };

    const preview = (mem.text || '').length > 300
      ? mem.text.slice(0, 300) + '…'
      : (mem.text || '');

    const catDots = CATEGORIES.map(c =>
      `<button class="note-color-dot${mem.category === c.name ? ' active' : ''}" ` +
      `data-cat="${_esc(c.name)}" title="${_esc(c.label)}" ` +
      `style="${c.bg ? `background:${c.bg}` : 'background:var(--bg-elevated)'}"></button>`
    ).join('');

    const usesHtml = (mem.uses > 0)
      ? `<span class="mem-uses" title="${mem.uses} recall(s)">×${mem.uses}</span>`
      : '';

    return `
      <div class="note-card" data-mem-id="${_esc(mem.id)}"${styleAttr}>
        <div class="note-card-header" style="margin-bottom:3px">
          <span class="mem-cat-badge">${cat.emoji} ${_esc(cat.label)}</span>
          <span class="mem-src-badge ${_esc(src.cls)}">${_esc(src.label)}</span>
          ${usesHtml}
        </div>
        <p class="note-content-preview">${_esc(preview)}</p>
        <div class="note-card-actions">
          <div class="note-color-picker">${catDots}</div>
          <div class="note-card-btns">
            <button class="note-card-edit" title="Editar">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
            </button>
            <button class="note-card-trash" title="Excluir">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/></svg>
            </button>
          </div>
        </div>
      </div>`;
  }

  function _render() {
    const body = document.getElementById('memory-pane-body');
    if (!body) return;
    body.className = `notes-pane-body notes-pane-body--${_viewMode}`;

    if (_loading) {
      body.innerHTML = `
        <div class="notes-empty">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" style="opacity:.32;margin-bottom:8px"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>
          <span>Carregando memórias…</span>
        </div>`;
      return;
    }

    const list = _filtered();
    if (list.length === 0) {
      body.innerHTML = `
        <div class="notes-empty">
          <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" style="opacity:.22;margin-bottom:8px"><circle cx="12" cy="12" r="9"/><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M12 8v4l3 3"/></svg>
          <span>${_searchQuery || _filterCat ? 'Nenhuma memória encontrada.' : 'Sem memórias ainda.'}</span>
        </div>`;
      return;
    }

    body.innerHTML = list.map(_cardHtml).join('');

    body.querySelectorAll('.note-card').forEach(card => {
      const id = card.dataset.memId;

      card.querySelector('.note-card-trash').addEventListener('click', e => {
        e.stopPropagation();
        if (!confirm('Excluir esta memória?')) return;
        _deleteMemory(id);
      });
      card.querySelector('.note-card-edit').addEventListener('click', e => {
        e.stopPropagation(); _openEditForm(id);
      });
      card.querySelectorAll('.note-color-dot').forEach(dot => {
        dot.addEventListener('click', e => {
          e.stopPropagation();
          _updateMemory(id, { category: dot.dataset.cat });
        });
      });
    });
  }

  // ── Form (new / edit) ─────────────────────────────────────────────────────
  function _openNewForm() {
    if (_loading) return;
    _editingId = null;
    _showForm({ category: _filterCat || 'fact', text: '' }, false);
  }

  function _openEditForm(id) {
    if (_loading) return;
    const mem = _memories.find(m => m.id === id);
    if (!mem) return;
    _editingId = id;
    _showForm(mem, true);
  }

  function _showForm(data, isEdit) {
    document.getElementById('memory-form-modal')?.remove();

    const modal = document.createElement('div');
    modal.id        = 'memory-form-modal';
    modal.className = 'notes-form-modal';

    const cat = _catMeta(data.category || 'fact');
    const catSelect = CATEGORIES.map(c =>
      `<option value="${_esc(c.name)}" ${(data.category || 'fact') === c.name ? 'selected' : ''}>${c.emoji} ${_esc(c.label)}</option>`
    ).join('');

    modal.innerHTML = `
      <div class="notes-form-backdrop" id="mf-backdrop"></div>
      <div class="notes-form-card" id="mf-card"${cat.bg ? ` style="background:${cat.bg};border-color:color-mix(in srgb,${cat.bg} 80%,var(--border))"` : ''}>
        <div style="display:flex;align-items:center;gap:8px;padding-bottom:10px;border-bottom:1px solid var(--border)">
          <label for="mf-category" style="font-size:11px;color:var(--text-muted);white-space:nowrap">Categoria</label>
          <select id="mf-category" class="nf-category-select">${catSelect}</select>
        </div>
        <textarea id="mf-content" class="nf-content-input" placeholder="Descreva a memória…" rows="7" style="min-height:120px;resize:vertical">${_esc(data.text || '')}</textarea>
        <div class="nf-footer">
          <div style="flex:1"></div>
          <button type="button" id="mf-cancel" class="nf-btn">Cancelar</button>
          <button type="button" id="mf-save"   class="nf-btn nf-btn-primary">${isEdit ? 'Salvar' : 'Criar'}</button>
        </div>
      </div>`;

    document.body.appendChild(modal);

    // Update card bg when category changes
    document.getElementById('mf-category').addEventListener('change', e => {
      const c = _catMeta(e.target.value);
      const card = document.getElementById('mf-card');
      card.style.background  = c.bg || '';
      card.style.borderColor = c.bg
        ? `color-mix(in srgb,${c.bg} 80%,var(--border))`
        : '';
    });

    document.getElementById('mf-save').addEventListener('click', () => {
      const text     = (document.getElementById('mf-content')?.value || '').trim();
      const category = document.getElementById('mf-category')?.value || 'fact';
      if (!text) { document.getElementById('mf-content').focus(); return; }
      if (isEdit && _editingId) {
        _updateMemory(_editingId, { text, category });
      } else {
        _addMemory(text, category);
      }
      modal.remove();
      _editingId = null;
    });

    const _close = () => { modal.remove(); _editingId = null; };
    document.getElementById('mf-cancel').addEventListener('click', _close);
    document.getElementById('mf-backdrop').addEventListener('click', _close);

    setTimeout(() => document.getElementById('mf-content')?.focus(), 40);
  }

  // ── Drag (window move) ────────────────────────────────────────────────────
  function _makeDraggable(win, handle) {
    if (!handle) return;
    handle.style.touchAction = 'none';
    let drag = null, raf = 0, pending = null;
    const apply = () => {
      raf = 0;
      if (!drag || !pending) return;
      const w = win.offsetWidth;
      const x = Math.min(Math.max(pending.x - drag.gx, -w + 80), window.innerWidth - 80);
      const y = Math.min(Math.max(pending.y - drag.gy, 0), window.innerHeight - 48);
      win.style.left = x + 'px';
      win.style.top = y + 'px';
    };
    const onDown = e => {
      if (e.button !== undefined && e.button !== 0) return;
      if (e.target.closest('button, input, select, textarea, a')) return;
      const rect = win.getBoundingClientRect();
      win.style.animation = 'none';
      win.style.transition = 'none';
      win.style.transform = 'none';
      if (win.classList.contains('notes-pane-docked')) {
        win.classList.remove('notes-pane-docked');
        win.style.right = ''; win.style.bottom = '';
        win.style.width = rect.width + 'px';
        win.style.height = rect.height + 'px';
        win.style.borderRadius = '10px';
        win.style.boxShadow = '0 8px 32px rgba(0,0,0,.55)';
      }
      win.style.left = rect.left + 'px';
      win.style.top = rect.top + 'px';
      drag = { id: e.pointerId, gx: e.clientX - rect.left, gy: e.clientY - rect.top };
      pending = { x: e.clientX, y: e.clientY };
      handle.style.cursor = 'grabbing';
      document.body.style.userSelect = 'none';
      try { handle.setPointerCapture(e.pointerId); } catch (_) {}
      e.preventDefault();
    };
    const onMove = e => {
      if (!drag || e.pointerId !== drag.id) return;
      pending = { x: e.clientX, y: e.clientY };
      if (!raf) raf = requestAnimationFrame(apply);
    };
    const onUp = e => {
      if (!drag || (e && e.pointerId !== undefined && e.pointerId !== drag.id)) return;
      if (raf) cancelAnimationFrame(raf);
      apply();
      drag = null; pending = null;
      handle.style.cursor = 'grab';
      document.body.style.userSelect = '';
    };
    handle.addEventListener('pointerdown', onDown);
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onUp);
    win._removeDrag = () => {
      handle.removeEventListener('pointerdown', onDown);
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onUp);
    };
  }

  // ── Resize (window resize) ────────────────────────────────────────────────
  function _makeResizable(win) {
    const MIN_W = 280, MIN_H = 300, EDGE = 6, CORNER = 10;

    // Handles: 4 edges + 4 corners
    const handles = [
      { dir: 'n',  cursor: 'ns-resize',   style: `top:0;left:${CORNER}px;right:${CORNER}px;height:${EDGE}px` },
      { dir: 's',  cursor: 'ns-resize',   style: `bottom:0;left:${CORNER}px;right:${CORNER}px;height:${EDGE}px` },
      { dir: 'e',  cursor: 'ew-resize',   style: `right:0;top:${CORNER}px;bottom:${CORNER}px;width:${EDGE}px` },
      { dir: 'w',  cursor: 'ew-resize',   style: `left:0;top:${CORNER}px;bottom:${CORNER}px;width:${EDGE}px` },
      { dir: 'nw', cursor: 'nwse-resize', style: `top:0;left:0;width:${CORNER}px;height:${CORNER}px` },
      { dir: 'ne', cursor: 'nesw-resize', style: `top:0;right:0;width:${CORNER}px;height:${CORNER}px` },
      { dir: 'sw', cursor: 'nesw-resize', style: `bottom:0;left:0;width:${CORNER}px;height:${CORNER}px` },
      { dir: 'se', cursor: 'nwse-resize', style: `bottom:0;right:0;width:${CORNER}px;height:${CORNER}px` },
    ];

    const els = handles.map(h => {
      const el = document.createElement('div');
      el.className = 'pane-resize-handle';
      el.dataset.dir = h.dir;
      el.style.cssText = `position:absolute;${h.style};cursor:${h.cursor};z-index:10;touch-action:none;`;
      win.appendChild(el);
      return el;
    });

    let resizing = false, dir = '', startX = 0, startY = 0;
    let startRect = { left: 0, top: 0, width: 0, height: 0 };

    function _undock() {
      const rect = win.getBoundingClientRect();
      win.classList.remove('notes-pane-docked');
      win.style.right        = '';
      win.style.bottom       = '';
      win.style.width        = `${rect.width}px`;
      win.style.height       = `${rect.height}px`;
      win.style.top          = `${rect.top}px`;
      win.style.left         = `${rect.left}px`;
      win.style.borderRadius = '10px';
      win.style.boxShadow    = '0 8px 32px rgba(0,0,0,.55)';
    }

    function onMouseDown(e) {
      if (e.button !== undefined && e.button !== 0) return;
      e.preventDefault();
      win.style.animation = 'none'; win.style.transition = 'none'; win.style.transform = 'none';
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch (_) {}
      e.stopPropagation();
      dir = e.currentTarget.dataset.dir;

      // If docked and resizing left edge only → adjust width in-place
      if (win.classList.contains('notes-pane-docked') && dir !== 'w') {
        _undock();
      } else if (win.classList.contains('notes-pane-docked') && dir === 'w') {
        // Stay docked, just resize width
      }

      const rect = win.getBoundingClientRect();
      startRect = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
      startX = e.clientX;
      startY = e.clientY;
      resizing = true;
      document.body.style.cursor     = e.currentTarget.style.cursor;
      document.body.style.userSelect = 'none';
    }

    let _raf = 0, _pend = null;
    function onMouseMove(e) {
      if (!resizing) return;
      _pend = { x: e.clientX, y: e.clientY };
      if (_raf) return;
      _raf = requestAnimationFrame(() => { _raf = 0; if (!resizing || !_pend) return; _applyResize(_pend.x, _pend.y); });
    }
    function _applyResize(cx, cy) {
      const dx = cx - startX;
      const dy = cy - startY;

      let newLeft   = startRect.left;
      let newTop    = startRect.top;
      let newWidth  = startRect.width;
      let newHeight = startRect.height;

      if (dir.includes('e')) newWidth  = Math.max(MIN_W, startRect.width + dx);
      if (dir.includes('w')) {
        const w = Math.max(MIN_W, startRect.width - dx);
        newLeft = startRect.left + (startRect.width - w);
        newWidth = w;
      }
      if (dir.includes('s')) newHeight = Math.max(MIN_H, startRect.height + dy);
      if (dir.includes('n')) {
        const h = Math.max(MIN_H, startRect.height - dy);
        newTop = startRect.top + (startRect.height - h);
        newHeight = h;
      }

      win.style.width  = `${newWidth}px`;
      win.style.height = `${newHeight}px`;
      if (!win.classList.contains('notes-pane-docked')) {
        win.style.left = `${newLeft}px`;
        win.style.top  = `${Math.min(Math.max(0, newTop), Math.max(0, window.innerHeight - 48))}px`;
      }
    }

    function onMouseUp() {
      if (!resizing) return;
      resizing = false;
      document.body.style.cursor     = '';
      document.body.style.userSelect = '';
    }

    els.forEach(el => { el.addEventListener('pointerdown', onMouseDown); el.addEventListener('pointermove', onMouseMove); el.addEventListener('pointerup', onMouseUp); el.addEventListener('pointercancel', onMouseUp); });

    win._removeResize = () => {
      els.forEach(el => { try { el.remove(); } catch (_) {} });
      els.forEach(el => { el.removeEventListener('pointermove', onMouseMove); el.removeEventListener('pointerup', onMouseUp); el.removeEventListener('pointercancel', onMouseUp); });
    };
  }

  // ── Open / Close ──────────────────────────────────────────────────────────
  async function openPanel() {
    if (_open) return;
    _open      = true;
    _memories  = [];
    _viewMode  = (typeof localStorage !== 'undefined' && localStorage.getItem(VIEW_KEY)) || 'list';
    _filterCat = '';

    const btn = document.getElementById('memory-toggle-btn');
    if (btn) btn.classList.add('active');

    const pane = document.createElement('div');
    pane.id        = 'memory-pane';
    pane.className = 'notes-pane notes-pane-docked';

    // "Todas" pill + one per category
    const catPills = [{ name: '', emoji: '🗂️', label: 'Todas' }, ...CATEGORIES]
      .map(c =>
        `<button class="mem-cat-pill${_filterCat === c.name ? ' active' : ''}" ` +
        `data-cat="${_esc(c.name)}">${c.emoji} ${_esc(c.label)}</button>`
      ).join('');

    pane.innerHTML = `
      <div class="notes-pane-header" id="memory-pane-header">
        <h4 class="notes-pane-title">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2.5px;margin-right:6px;flex-shrink:0"><circle cx="12" cy="12" r="9"/><path d="M12 8v4l3 3"/></svg>
          Memórias
        </h4>
        <span style="flex:1"></span>
        <button id="memory-view-toggle" class="notes-header-btn" title="Alternar lista / grade">
          <svg id="memory-view-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/>
            <rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/>
          </svg>
        </button>
        <button id="memory-minimize-btn" class="notes-header-btn" title="Fechar" style="padding:3px 7px">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round"><line x1="6" y1="18" x2="18" y2="18"/></svg>
        </button>
      </div>
      <div class="notes-search-bar">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;opacity:.45"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        <input type="text" id="memory-search" class="notes-search-input" placeholder="Buscar memórias…" autocomplete="off" />
      </div>
      <div class="mem-cat-pills" id="memory-cat-filter">${catPills}</div>
      <div class="notes-pane-body notes-pane-body--${_viewMode}" id="memory-pane-body"></div>
      <div class="notes-pane-footer">
        <button id="memory-new-btn" class="notes-new-btn" title="Nova memória">
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
          Nova memória
        </button>
      </div>`;

    document.body.appendChild(pane);
    _wireEvents(pane);
    _makeDraggable(pane, document.getElementById('memory-pane-header'));
    _makeResizable(pane);
    _setLoading(true);
    _render();

    _keydownHandler = e => {
      if (e.key === 'Escape' && _open && !document.getElementById('memory-form-modal')) {
        e.stopPropagation(); closePanel();
      }
    };
    document.addEventListener('keydown', _keydownHandler);

    await _refresh();
  }

  function _wireEvents(pane) {
    document.getElementById('memory-minimize-btn').addEventListener('click', closePanel);

    document.getElementById('memory-search').addEventListener('input', e => {
      _searchQuery = e.target.value.trim().toLowerCase();
      _render();
    });

    document.getElementById('memory-view-toggle').addEventListener('click', () => {
      if (_loading) return;
      _viewMode = _viewMode === 'list' ? 'grid' : 'list';
      try { localStorage.setItem(VIEW_KEY, _viewMode); } catch (_) {}
      _render();
      const icon = document.getElementById('memory-view-icon');
      if (icon) {
        icon.innerHTML = _viewMode === 'grid'
          ? '<line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/>'
          : '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/>';
      }
    });

    // Category filter pills
    document.getElementById('memory-cat-filter').addEventListener('click', e => {
      const pill = e.target.closest('.mem-cat-pill');
      if (!pill || _loading) return;
      _filterCat = pill.dataset.cat;
      document.querySelectorAll('.mem-cat-pill').forEach(p =>
        p.classList.toggle('active', p.dataset.cat === _filterCat));
      _render();
    });

    document.getElementById('memory-new-btn').addEventListener('click', _openNewForm);
  }

  function closePanel() {
    if (!_open) return;
    _open        = false;
    _loading     = false;
    _searchQuery = '';
    _filterCat   = '';
    _editingId   = null;

    if (_keydownHandler) {
      document.removeEventListener('keydown', _keydownHandler);
      _keydownHandler = null;
    }

    const btn = document.getElementById('memory-toggle-btn');
    if (btn) btn.classList.remove('active');

    const pane = document.getElementById('memory-pane');
    if (pane) {
      if (pane._removeDrag) pane._removeDrag();
      if (pane._removeResize) pane._removeResize();
      pane.classList.add('notes-pane-leaving');
      const _cleanup = () => { try { pane.remove(); } catch (_) {} };
      pane.addEventListener('animationend', _cleanup, { once: true });
      setTimeout(_cleanup, 220);
    }
    document.getElementById('memory-form-modal')?.remove();
  }

  function togglePanel() { _open ? closePanel() : openPanel(); }

  // ── Public API ────────────────────────────────────────────────────────────
  global.MemoryModule = { openPanel, closePanel, togglePanel };

})(window);
