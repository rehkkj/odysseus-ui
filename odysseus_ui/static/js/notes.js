/**
 * notes.js — Painel de Notas estilo Odysseus Notes
 * Google Keep-style: texto, checklists, cores, pin, archive, search, grid/list.
 * Persistência via backend FastAPI + Volume por usuário. Sem dependências externas.
 */
'use strict';

(function (global) {

  // ── State ──────────────────────────────────────────────────────────────────
  let _open           = false;
  let _loading        = false;
  let _notes          = [];
  let _editingId      = null;
  let _searchQuery    = '';
  let _viewMode       = 'list'; // 'list' | 'grid'
  let _showArchived   = false;
  let _keydownHandler = null;
  let _saveChain      = Promise.resolve();

  const VIEW_KEY  = 'copilot-notes-view';
  const NOTES_API = '/odysseus/api/notes';

  // ── Colors ────────────────────────────────────────────────────────────────
  const COLORS = [
    { name: '',       bg: '',        label: 'Padrão'   },
    { name: 'red',    bg: '#3d1515', label: 'Vermelho' },
    { name: 'orange', bg: '#3d2210', label: 'Laranja'  },
    { name: 'yellow', bg: '#35310d', label: 'Amarelo'  },
    { name: 'green',  bg: '#0e2e15', label: 'Verde'    },
    { name: 'blue',   bg: '#0d2038', label: 'Azul'     },
    { name: 'purple', bg: '#220e38', label: 'Roxo'     },
  ];

  // ── API / Storage ─────────────────────────────────────────────────────────
  async function _load() {
    try {
      const resp = await fetch(NOTES_API, {
        method: 'GET',
        headers: { 'Accept': 'application/json' },
        cache: 'no-store',
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      return Array.isArray(data.notes) ? data.notes : [];
    } catch (err) {
      console.warn('Erro ao carregar notas:', err);
      _toast('Não foi possível carregar suas notas.');
      return [];
    }
  }

  function _save() {
    const snapshot = _cloneNotes(_notes);
    _saveChain = _saveChain
      .catch(() => null)
      .then(async () => {
        try {
          const resp = await fetch(NOTES_API, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ notes: snapshot }),
          });
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          const data = await resp.json();
          if (data?.error) throw new Error(data.error);
          return true;
        } catch (err) {
          console.warn('Erro ao salvar notas:', err);
          _toast('Não foi possível salvar suas notas.');
          return false;
        }
      });
    return _saveChain;
  }

  async function _refreshNotesFromServer() {
    _setLoadingState(true);
    _renderNotes();
    const notes = await _load();
    if (!_open) return;
    _notes = Array.isArray(notes) ? notes : [];
    _setLoadingState(false);
    _renderNotes();
  }

  // ── Utils ──────────────────────────────────────────────────────────────────
  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function _uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }
  function _colorBg(name) {
    return COLORS.find(c => c.name === name)?.bg || '';
  }
  function _cloneNotes(notes) {
    try {
      return JSON.parse(JSON.stringify(Array.isArray(notes) ? notes : []));
    } catch (_) {
      return Array.isArray(notes) ? notes.slice() : [];
    }
  }
  function _toast(message) {
    if (typeof global.showToast === 'function') global.showToast(message);
  }
  function _setLoadingState(isLoading) {
    _loading = !!isLoading;
    [
      'notes-search',
      'notes-archive-toggle',
      'notes-view-toggle',
      'notes-new-btn',
      'notes-new-todo-btn',
    ].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.disabled = _loading;
    });
  }

  // ── CRUD ───────────────────────────────────────────────────────────────────
  function _addNote(data) {
    const note = {
      id:        _uid(),
      type:      data.type || 'text',
      title:     (data.title   || '').trim(),
      content:   (data.content || '').trim(),
      items:     Array.isArray(data.items) ? data.items : [],
      color:     data.color || '',
      pinned:    false,
      archived:  false,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    _notes.unshift(note);
    _save();
    return note;
  }

  function _updateNote(id, patch) {
    const idx = _notes.findIndex(n => n.id === id);
    if (idx < 0) return;
    Object.assign(_notes[idx], patch, { updatedAt: Date.now() });
    _save();
  }

  function _deleteNote(id) {
    _notes = _notes.filter(n => n.id !== id);
    _save();
  }

  function _togglePin(id) {
    const n = _notes.find(n => n.id === id);
    if (n) _updateNote(id, { pinned: !n.pinned });
  }

  function _toggleArchive(id) {
    const n = _notes.find(n => n.id === id);
    if (n) _updateNote(id, { archived: !n.archived });
  }

  function _toggleItem(noteId, itemId) {
    const n = _notes.find(n => n.id === noteId);
    if (!n || !Array.isArray(n.items)) return;
    const item = n.items.find(i => i.id === itemId);
    if (item) { item.done = !item.done; n.updatedAt = Date.now(); _save(); }
  }

  // ── Filter / Sort ──────────────────────────────────────────────────────────
  function _filtered() {
    let list = _notes.filter(n => Boolean(n.archived) === _showArchived);
    if (_searchQuery) {
      const q = _searchQuery;
      list = list.filter(n =>
        (n.title   || '').toLowerCase().includes(q) ||
        (n.content || '').toLowerCase().includes(q) ||
        (Array.isArray(n.items) && n.items.some(i => (i.text || '').toLowerCase().includes(q)))
      );
    }
    return list.sort((a, b) => {
      if (_showArchived) return b.updatedAt - a.updatedAt;
      if (a.pinned && !b.pinned) return -1;
      if (!a.pinned &&  b.pinned) return  1;
      return b.updatedAt - a.updatedAt;
    });
  }

  // ── Render cards ──────────────────────────────────────────────────────────
  function _cardHtml(note) {
    const bg = _colorBg(note.color);
    const styleAttr = bg
      ? ` style="background:${bg};border-color:color-mix(in srgb,${bg} 80%,var(--border))"`
      : '';
    const pinnedCls = note.pinned ? ' note-card-pinned' : '';

    let contentHtml = '';
    if (note.type === 'checklist' && Array.isArray(note.items) && note.items.length > 0) {
      const visible = note.items.slice(0, 7);
      const extra   = note.items.length - visible.length;
      contentHtml = `<div class="note-items">` +
        visible.map(item => `
          <label class="note-item${item.done ? ' note-item-done' : ''}">
            <input type="checkbox" class="note-checkbox" data-item-id="${_esc(item.id)}" ${item.done ? 'checked' : ''} />
            <span class="note-item-text">${_esc(item.text)}</span>
          </label>`).join('') +
        (extra > 0 ? `<span class="note-items-more">+${extra} mais…</span>` : '') +
        `</div>`;
    } else if (note.content) {
      const preview = note.content.length > 220
        ? note.content.slice(0, 220) + '…'
        : note.content;
      contentHtml = `<p class="note-content-preview">${_esc(preview)}</p>`;
    }

    const colorDots = COLORS.map(c =>
      `<button class="note-color-dot${note.color === c.name ? ' active' : ''}" data-color="${_esc(c.name)}" title="${_esc(c.label)}"${c.bg ? ` style="background:${c.bg}"` : ''}></button>`
    ).join('');

    const archiveSvg = note.archived
      ? `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 .49-3.43"/></svg>`
      : `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="5" rx="1"/><path d="M4 8v11a2 2 0 002 2h12a2 2 0 002-2V8"/><path d="M10 12h4"/></svg>`;

    return `
      <div class="note-card${pinnedCls}" data-note-id="${_esc(note.id)}"${styleAttr}>
        <div class="note-card-header">
          ${note.title
            ? `<div class="note-card-title">${_esc(note.title)}</div>`
            : `<div class="note-card-title-empty"></div>`}
          <button class="note-card-pin${note.pinned ? ' active' : ''}" title="${note.pinned ? 'Desafixar' : 'Fixar'}">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="${note.pinned ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 10c0 7-9 13-9 13S3 17 3 10a9 9 0 0118 0z"/><circle cx="12" cy="10" r="3"/></svg>
          </button>
        </div>
        ${contentHtml}
        <div class="note-card-actions">
          <div class="note-color-picker">${colorDots}</div>
          <div class="note-card-btns">
            <button class="note-card-edit" title="Editar">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
            </button>
            <button class="note-card-archive" title="${note.archived ? 'Restaurar' : 'Arquivar'}">${archiveSvg}</button>
            <button class="note-card-trash" title="Excluir">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/></svg>
            </button>
          </div>
        </div>
      </div>`;
  }

  function _renderNotes() {
    const body = document.getElementById('notes-pane-body');
    if (!body) return;
    body.className = `notes-pane-body notes-pane-body--${_viewMode}`;

    if (_loading) {
      body.innerHTML = `
        <div class="notes-empty">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" style="opacity:.32;margin-bottom:8px"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>
          <span>Carregando notas…</span>
        </div>`;
      return;
    }

    const list = _filtered();
    if (list.length === 0) {
      body.innerHTML = `
        <div class="notes-empty">
          <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" style="opacity:.22;margin-bottom:8px"><path d="M5 3h10l4 4v14H5z"/><path d="M15 3v5h5"/><path d="M8 17.5 15.5 10l2.5 2.5L10.5 20H8z"/></svg>
          <span>${_showArchived ? 'Arquivo vazio.' : _searchQuery ? 'Nenhuma nota encontrada.' : 'Sem notas ainda.'}</span>
        </div>`;
      return;
    }

    body.innerHTML = list.map(_cardHtml).join('');

    body.querySelectorAll('.note-card').forEach(card => {
      const id = card.dataset.noteId;

      card.querySelector('.note-card-pin').addEventListener('click', e => {
        e.stopPropagation(); _togglePin(id); _renderNotes();
      });
      card.querySelector('.note-card-archive').addEventListener('click', e => {
        e.stopPropagation(); _toggleArchive(id); _renderNotes();
      });
      card.querySelector('.note-card-trash').addEventListener('click', e => {
        e.stopPropagation();
        if (!confirm('Excluir esta nota?')) return;
        _deleteNote(id); _renderNotes();
      });
      card.querySelector('.note-card-edit').addEventListener('click', e => {
        e.stopPropagation(); _openEditForm(id);
      });
      card.querySelectorAll('.note-color-dot').forEach(dot => {
        dot.addEventListener('click', e => {
          e.stopPropagation();
          _updateNote(id, { color: dot.dataset.color });
          _renderNotes();
        });
      });
      card.querySelectorAll('.note-checkbox').forEach(cb => {
        cb.addEventListener('change', e => {
          _toggleItem(id, e.target.dataset.itemId);
          _renderNotes();
        });
      });
    });
  }

  // ── Form (new / edit) ─────────────────────────────────────────────────────
  function _openNewNoteForm(type) {
    if (_loading) return;
    _editingId = null;
    _showForm({ type, title: '', content: '', items: [], color: '' }, false);
  }

  function _openEditForm(id) {
    if (_loading) return;
    const note = _notes.find(n => n.id === id);
    if (!note) return;
    _editingId = id;
    _showForm(note, true);
  }

  function _showForm(data, isEdit) {
    document.getElementById('notes-form-modal')?.remove();

    const modal = document.createElement('div');
    modal.id = 'notes-form-modal';
    modal.className = 'notes-form-modal';

    const colorDots = COLORS.map(c =>
      `<button type="button" class="note-color-dot${(data.color || '') === c.name ? ' active' : ''}" data-color="${_esc(c.name)}" title="${_esc(c.label)}"${c.bg ? ` style="background:${c.bg}"` : ''}></button>`
    ).join('');

    let bodyHtml = '';
    if (data.type === 'text') {
      bodyHtml = `<textarea id="nf-content" class="nf-content-input" placeholder="Sua nota…" rows="6">${_esc(data.content || '')}</textarea>`;
    } else {
      const rows = (data.items || []).map((item, i) => `
        <div class="nf-item-row" data-idx="${i}">
          <input type="checkbox" class="nf-item-check" ${item.done ? 'checked' : ''} />
          <input type="text" class="nf-item-text" value="${_esc(item.text)}" placeholder="Item…" />
          <button class="nf-item-rm" type="button" title="Remover">
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>`).join('');
      bodyHtml = `
        <div id="nf-items" class="nf-items">
          ${rows}
          <button id="nf-add-item" type="button" class="nf-add-item-btn">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            Adicionar item
          </button>
        </div>`;
    }

    modal.innerHTML = `
      <div class="notes-form-backdrop" id="nf-backdrop"></div>
      <div class="notes-form-card" id="nf-card">
        <input type="text" id="nf-title" class="nf-title-input" placeholder="Título" value="${_esc(data.title || '')}" autocomplete="off" />
        ${bodyHtml}
        <div class="nf-footer">
          <div class="nf-colors">${colorDots}</div>
          <div style="flex:1"></div>
          <button type="button" id="nf-cancel" class="nf-btn">Cancelar</button>
          <button type="button" id="nf-save"   class="nf-btn nf-btn-primary">${isEdit ? 'Salvar' : 'Criar'}</button>
        </div>
      </div>`;

    document.body.appendChild(modal);

    let currentColor = data.color || '';

    modal.querySelectorAll('.note-color-dot').forEach(dot => {
      dot.addEventListener('click', () => {
        currentColor = dot.dataset.color;
        modal.querySelectorAll('.note-color-dot').forEach(d =>
          d.classList.toggle('active', d.dataset.color === currentColor));
        const card = document.getElementById('nf-card');
        const bg = _colorBg(currentColor);
        card.style.background  = bg || '';
        card.style.borderColor = bg ? `color-mix(in srgb,${bg} 80%,var(--border))` : '';
      });
    });

    if (data.type === 'checklist') {
      document.getElementById('nf-add-item')?.addEventListener('click', () => {
        const container = document.getElementById('nf-items');
        const addBtn    = document.getElementById('nf-add-item');
        const row = document.createElement('div');
        row.className = 'nf-item-row';
        row.innerHTML = `
          <input type="checkbox" class="nf-item-check" />
          <input type="text" class="nf-item-text" placeholder="Item…" />
          <button class="nf-item-rm" type="button" title="Remover">
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>`;
        container.insertBefore(row, addBtn);
        row.querySelector('.nf-item-text')?.focus();
      });
      document.getElementById('nf-items').addEventListener('click', e => {
        if (e.target.closest('.nf-item-rm')) e.target.closest('.nf-item-row')?.remove();
      });
    }

    document.getElementById('nf-save').addEventListener('click', () => {
      const title = (document.getElementById('nf-title')?.value || '').trim();
      let content = '', items = [];
      if (data.type === 'text') {
        content = (document.getElementById('nf-content')?.value || '').trim();
        if (!title && !content) { document.getElementById('nf-title').focus(); return; }
      } else {
        items = Array.from(document.querySelectorAll('#nf-items .nf-item-row')).map(row => ({
          id:   _uid(),
          text: (row.querySelector('.nf-item-text')?.value || '').trim(),
          done: !!(row.querySelector('.nf-item-check')?.checked),
        })).filter(i => i.text);
        if (!title && items.length === 0) { document.getElementById('nf-title').focus(); return; }
      }
      if (isEdit && _editingId) {
        _updateNote(_editingId, { title, content, items, color: currentColor });
      } else {
        _addNote({ type: data.type, title, content, items, color: currentColor });
      }
      modal.remove();
      _editingId = null;
      _renderNotes();
    });

    const _closeForm = () => { modal.remove(); _editingId = null; };
    document.getElementById('nf-cancel').addEventListener('click', _closeForm);
    document.getElementById('nf-backdrop').addEventListener('click', _closeForm);

    document.getElementById('nf-title')?.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey && data.type === 'text') {
        e.preventDefault(); document.getElementById('nf-save').click();
      }
    });

    setTimeout(() => document.getElementById('nf-title')?.focus(), 40);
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
    _open     = true;
    _notes    = [];
    _viewMode = (typeof localStorage !== 'undefined' && localStorage.getItem(VIEW_KEY)) || 'list';

    const btn = document.getElementById('notes-toggle-btn');
    if (btn) btn.classList.add('active');

    const pane = document.createElement('div');
    pane.id        = 'notes-pane';
    pane.className = 'notes-pane notes-pane-docked';

    pane.innerHTML = `
      <div class="notes-pane-header" id="notes-pane-header">
        <h4 class="notes-pane-title">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2.5px;margin-right:6px;flex-shrink:0"><path d="M5 3h10l4 4v14H5z"/><path d="M15 3v5h5"/><path d="M8 17.5 15.5 10l2.5 2.5L10.5 20H8z"/></svg>
          Notes
        </h4>
        <span style="flex:1"></span>
        <button id="notes-archive-toggle" class="notes-header-btn" title="Ver arquivo" style="gap:5px">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="5" rx="1"/><path d="M4 8v11a2 2 0 002 2h12a2 2 0 002-2V8"/><path d="M10 12h4"/></svg>
          <span class="notes-header-btn-label">Archive</span>
        </button>
        <button id="notes-view-toggle" class="notes-header-btn" title="Alternar lista / grade">
          <svg id="notes-view-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/>
            <rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/>
          </svg>
        </button>
        <button id="notes-minimize-btn" class="notes-header-btn" title="Fechar notas" style="padding:3px 7px">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round"><line x1="6" y1="18" x2="18" y2="18"/></svg>
        </button>
      </div>
      <div class="notes-search-bar">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;opacity:.45"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        <input type="text" id="notes-search" class="notes-search-input" placeholder="Buscar notas…" autocomplete="off" />
      </div>
      <div class="notes-pane-body notes-pane-body--${_viewMode}" id="notes-pane-body"></div>
      <div class="notes-pane-footer">
        <button id="notes-new-btn" class="notes-new-btn" title="Nova nota de texto">
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
          Nova nota
        </button>
        <button id="notes-new-todo-btn" class="notes-new-btn" title="Nova checklist">
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11"/></svg>
          Checklist
        </button>
      </div>`;

    document.body.appendChild(pane);
    _wireEvents(pane);
    _makeDraggable(pane, document.getElementById('notes-pane-header'));
    _makeResizable(pane);
    _setLoadingState(true);
    _renderNotes();

    _keydownHandler = e => {
      if (e.key === 'Escape' && _open && !document.getElementById('notes-form-modal')) {
        e.stopPropagation(); closePanel();
      }
    };
    document.addEventListener('keydown', _keydownHandler);

    await _refreshNotesFromServer();
  }

  function _wireEvents(pane) {
    document.getElementById('notes-minimize-btn').addEventListener('click', closePanel);

    document.getElementById('notes-search').addEventListener('input', e => {
      _searchQuery = e.target.value.trim().toLowerCase();
      _renderNotes();
    });

    const archiveBtn = document.getElementById('notes-archive-toggle');
    archiveBtn.addEventListener('click', () => {
      if (_loading) return;
      _showArchived = !_showArchived;
      archiveBtn.classList.toggle('active', _showArchived);
      pane.classList.toggle('notes-pane-archive', _showArchived);
      _renderNotes();
    });

    document.getElementById('notes-view-toggle').addEventListener('click', () => {
      if (_loading) return;
      _viewMode = _viewMode === 'list' ? 'grid' : 'list';
      try { localStorage.setItem(VIEW_KEY, _viewMode); } catch (_) {}
      _renderNotes();
      const icon = document.getElementById('notes-view-icon');
      if (icon) {
        icon.innerHTML = _viewMode === 'grid'
          ? '<line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/>'
          : '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/>';
      }
    });

    document.getElementById('notes-new-btn').addEventListener('click',     () => _openNewNoteForm('text'));
    document.getElementById('notes-new-todo-btn').addEventListener('click', () => _openNewNoteForm('checklist'));
  }

  function closePanel() {
    if (!_open) return;
    _open         = false;
    _loading      = false;
    _showArchived = false;
    _searchQuery  = '';
    _editingId    = null;

    if (_keydownHandler) {
      document.removeEventListener('keydown', _keydownHandler);
      _keydownHandler = null;
    }

    const btn = document.getElementById('notes-toggle-btn');
    if (btn) btn.classList.remove('active');

    const pane = document.getElementById('notes-pane');
    if (pane) {
      if (pane._removeDrag) pane._removeDrag();
      if (pane._removeResize) pane._removeResize();
      pane.classList.add('notes-pane-leaving');
      const _cleanup = () => { try { pane.remove(); } catch (_) {} };
      pane.addEventListener('animationend', _cleanup, { once: true });
      setTimeout(_cleanup, 220);
    }
    document.getElementById('notes-form-modal')?.remove();
  }

  function togglePanel() { _open ? closePanel() : openPanel(); }

  // ── Public API ────────────────────────────────────────────────────────────
  global.NotesModule = { openPanel, closePanel, togglePanel };

})(window);
