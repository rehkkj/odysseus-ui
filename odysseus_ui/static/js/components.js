
// ===========================================================================
// 6. COMPONENTES DE UI
// ===========================================================================

function clearChat() { document.getElementById('chat-container').innerHTML = ''; }

/**
 * Adiciona mensagem no chat.
 * Para mensagens do assistente inclui um .message-tool-track (oculto por padrão)
 * que recebe os pills de ferramenta em tempo real via createInlineToolIndicator().
 */
function appendMessage(role, content, animate = true) {
  const emptyState = document.getElementById('empty-state');
  if (emptyState) emptyState.remove();

  const container = document.getElementById('chat-container');
  const wrapper   = document.createElement('div');
  wrapper.className = `message-wrapper ${role}`;

  const label = document.createElement('div');
  label.className = 'message-role-label';
  label.textContent = role === 'user' ? 'Você' : 'Agente';

  // Tool track — só para mensagens do assistente.
  let toolTrack = null;
  if (role === 'assistant') {
    toolTrack = document.createElement('div');
    toolTrack.className = 'message-tool-track';
  }

  const bubble = document.createElement('div');
  bubble.className = 'message-bubble';

  if (content) {
    if (role === 'user') {
      const DOC_MARKER = '\n\n[Documento Anexado]\n';
      const docIdx = content.indexOf(DOC_MARKER);

      if (docIdx === -1) {
        const p = document.createElement('p');
        p.textContent = content;
        bubble.appendChild(p);
      } else {
        const mainText = content.slice(0, docIdx).trim();
        const docText  = content.slice(docIdx + DOC_MARKER.length).trim();

        if (mainText) {
          const p = document.createElement('p');
          p.textContent = mainText;
          bubble.appendChild(p);
        }

        const card = document.createElement('div');
        card.className = 'user-doc-card';
        card.innerHTML = `
          <button class="user-doc-header" type="button">
            <span>📎 Documento Anexado</span>
            <span class="user-doc-chevron">▶</span>
          </button>
          <div class="user-doc-body">${escapeHtml(docText)}</div>`;
        card.querySelector('.user-doc-header').addEventListener('click', () => {
          card.classList.toggle('expanded');
          card.querySelector('.user-doc-chevron').textContent =
            card.classList.contains('expanded') ? '▼' : '▶';
        });
        bubble.appendChild(card);
      }
    } else {
      bubble.innerHTML = renderAssistantContent(content);
      bubble.querySelectorAll('pre code').forEach(el => {
        if (!el.dataset.highlighted) hljs.highlightElement(el);
      });
      bindCombinedCardToggles(bubble);
      bindRetrievalDocToggles(bubble);
      postProcessTableCells(bubble);
    }
  }

  wrapper.appendChild(label);
  if (toolTrack) wrapper.appendChild(toolTrack);
  wrapper.appendChild(bubble);
  container.appendChild(wrapper);

  if (animate) {
    wrapper.style.cssText = 'opacity:0;transform:translateY(8px)';
    requestAnimationFrame(() => {
      wrapper.style.cssText = 'opacity:1;transform:translateY(0);transition:opacity 0.2s,transform 0.2s';
    });
  }

  scrollToBottom();
  return { wrapper, bubble, toolTrack };
}

/**
 * Renderiza botões de feedback (👍/👎) abaixo da bolha do assistente.
 * Analogia Python: como streamlit_feedback(feedback_type="thumbs").
 */
function renderFeedbackButtons(wrapper) {
  // Evita duplicação
  if (wrapper.querySelector('.feedback-row')) return;

  const row = document.createElement('div');
  row.className = 'feedback-row';
  row.innerHTML = `
    <button class="feedback-btn" data-score="👍" title="Boa resposta">👍</button>
    <button class="feedback-btn" data-score="👎" title="Resposta ruim">👎</button>
    <input class="feedback-input hidden" type="text" placeholder="Comentário (opcional)…" maxlength="500" />
    <button class="feedback-submit hidden">Enviar</button>
  `;

  const btns       = row.querySelectorAll('.feedback-btn');
  const inputEl    = row.querySelector('.feedback-input');
  const submitBtn  = row.querySelector('.feedback-submit');
  let selectedScore = null;

  btns.forEach(btn => {
    btn.addEventListener('click', () => {
      selectedScore = btn.dataset.score;
      btns.forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');
      inputEl.classList.remove('hidden');
      submitBtn.classList.remove('hidden');
    });
  });

  submitBtn.addEventListener('click', async () => {
    if (!selectedScore) return;
    await submitFeedback(selectedScore, inputEl.value.trim());
    // Desabilita após envio
    row.innerHTML = `<span class="feedback-done">✓ Feedback registrado</span>`;
  });

  wrapper.appendChild(row);
}



function appendFileInfoPending(bubble, files) {
  if (!files || files.length === 0) return null;
  const el = document.createElement('div');
  el.className = 'file-attachment-info';
  el.innerHTML = `
    <div class="file-info-label">📎 lendo via ocr</div>
    ${files.map(f => `
      <div class="file-info-row">
        <span class="spinner-xs"></span>
        <span>${escapeHtml(f.name)}</span>
      </div>`).join('')}`;
  bubble.appendChild(el);
  scrollToBottom();
  return el;
}

function updateFileInfoDone(el, uploadedFiles) {
  if (!el || !uploadedFiles) return;

  const filesHtml = uploadedFiles.map(f => {
    const hasText   = Boolean(f.text && f.text.trim().length > 0);
    const charCount = hasText ? f.text.length.toLocaleString('pt-BR') : '0';
    const hashBadge = f.hash ? `<code class="file-hash">${f.hash.slice(0, 8)}…</code>` : '';
    const ocrCard = hasText ? `
      <div class="ocr-expandable">
        <button class="ocr-toggle" type="button">
          <span class="ocr-toggle-icon">▶</span>
          <span>Texto extraído · ${charCount} chars</span>
        </button>
        <div class="ocr-content">${escapeHtml(f.text)}</div>
      </div>` : '';
    return `<div><div class="file-info-row"><span>✅</span><span>${escapeHtml(f.name)}</span>${hashBadge}</div>${ocrCard}</div>`;
  }).join('');

  el.innerHTML = `<div class="file-info-label">📎 documentos enviados</div>${filesHtml}`;

  el.querySelectorAll('.ocr-toggle').forEach(btn => {
    btn.addEventListener('click', () => {
      const exp  = btn.closest('.ocr-expandable');
      const icon = btn.querySelector('.ocr-toggle-icon');
      exp.classList.toggle('expanded');
      icon.textContent = exp.classList.contains('expanded') ? '▼' : '▶';
    });
  });
}

/**
 * Cria um widget de ferramenta no painel lateral (direita).
 * Não vai mais para #chat-container — fica em #tool-panel-list.
 */
function createToolWidget(toolName) {
  const emptyEl = document.getElementById('tool-panel-empty');
  if (emptyEl) emptyEl.style.display = 'none';

  const panelList = document.getElementById('tool-panel-list');

  const widgetEl = document.createElement('div');
  widgetEl.className = 'tool-widget';

  const card = document.createElement('div');
  card.className = 'tool-card running';
  card.innerHTML = `
    <div class="tool-header">
      <svg class="tool-status-icon spinner-icon" viewBox="0 0 24 24" fill="none" stroke="#9e6a03" stroke-width="2">
        <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/>
      </svg>
      <span class="tool-name">🔧 ${escapeHtml(toolName)}</span>
      <span class="tool-chevron">▼</span>
    </div>
    <div class="tool-body">
      <div class="tool-section-label">Status</div>
      <div class="tool-status-text" style="color:var(--text-secondary)">⏳ Executando…</div>
    </div>`;

  card.querySelector('.tool-header').addEventListener('click', () => card.classList.toggle('expanded'));
  widgetEl.appendChild(card);
  panelList.appendChild(widgetEl);
  panelList.scrollTop = panelList.scrollHeight;

  return {
    setArguments(argsJson) {
      const body = card.querySelector('.tool-body');
      const lbl  = document.createElement('div');
      lbl.className = 'tool-section-label';
      lbl.textContent = 'Argumentos enviados';
      let display = argsJson;
      try { display = JSON.stringify(JSON.parse(argsJson), null, 2); } catch (_) {}
      const code = document.createElement('code');
      code.className = 'tool-code';
      code.textContent = display;
      body.appendChild(lbl);
      body.appendChild(code);
      card.classList.add('expanded');
      panelList.scrollTop = panelList.scrollHeight;
    },

    setDone(name, outputHtml) {
      card.classList.remove('running');
      card.classList.add('done');
      card.querySelector('.tool-status-icon').outerHTML = `
        <svg class="tool-status-icon" viewBox="0 0 24 24" fill="none" stroke="#238636" stroke-width="2.5">
          <path d="M20 6L9 17l-5-5"/>
        </svg>`;
      card.querySelector('.tool-name').textContent = `✅ ${name}`;
      const statusText = card.querySelector('.tool-status-text');
      if (statusText) statusText.textContent = '✔ Concluído';

      if (outputHtml) {
        const body      = card.querySelector('.tool-body');
        const lbl       = document.createElement('div');
        lbl.className   = 'tool-section-label';
        lbl.textContent = 'Output da ferramenta';
        const outputDiv = document.createElement('div');
        outputDiv.innerHTML = outputHtml;
        body.appendChild(lbl);
        body.appendChild(outputDiv);
        bindRetrievalDocToggles(outputDiv);
      }

      card.classList.add('expanded');
      panelList.scrollTop = panelList.scrollHeight;
    },

    setError(errorMessage) {
      card.classList.remove('running');
      card.classList.add('error');
      card.querySelector('.tool-name').textContent = `❌ ${toolName}`;
      const st = card.querySelector('.tool-status-text');
      if (st) st.textContent = `Erro: ${errorMessage}`;
    },
  };
}

function renderHistoryList(conversations) {
  const listEl = document.getElementById('history-list');
  if (!conversations || conversations.length === 0) {
    listEl.innerHTML = `<div class="loading-indicator" style="color:var(--text-muted);font-size:12px">Nenhuma conversa encontrada</div>`;
    return;
  }
  listEl.innerHTML = '';
  for (const conv of conversations) {
    const btn = document.createElement('button');
    btn.className = 'history-session';
    btn.dataset.sessionId = conv.session_id;
    btn.title = conv.preview || conv.session_id;
    btn.textContent = conv.preview || `Sessão ${String(conv.session_id).slice(0, 8)}`;
    if (conv.session_id === state.sessionId) btn.classList.add('active');
    btn.addEventListener('click', () => loadSession(conv.session_id));
    listEl.appendChild(btn);
  }
}

function startNewChat() {
  if (state.isStreaming || state.isLoadingSession) return;
  state.sessionId = null; state.messages = [];
  state.lastAssistantContent = ''; state.attachedFiles = [];
  clearChat(); updateFileChips();
  document.querySelectorAll('.history-session').forEach(el => el.classList.remove('active'));

  const container = document.getElementById('chat-container');
  container.innerHTML = `
    <div id="empty-state" class="empty-state">
      <h2>Copiloto de Riscos</h2>
      <p>Consulte normas, gere pareceres, analise documentos ou faça perguntas sobre riscos.</p>
      <div class="suggestion-chips">
        <button class="chip" data-text="Quais são as categorias de riscos segundo a norma NR-14.0001?">Categorias de Riscos</button>
        <button class="chip" data-text="Gere um parecer técnico de riscos com base nos documentos e informações anexados.">Parecer de Riscos</button>
        <button class="chip" data-text="Realize uma análise de conformidade dos documentos anexados com os normativos corporativos aplicáveis.">Análise de conformidade</button>
        <button class="chip" data-text="Gere uma Recomendação Técnica de Controle (RTC) com base nos documentos anexados e na análise realizada.">Gerar RTC</button>
        <button class="chip" data-text="Elabore um Relatório de Impacto à Proteção de Dados Pessoais (RIPD) com base nos documentos anexados.">Gerar RIPD</button>
        <button class="chip" data-text="Consulte os normativos corporativos da SDC relacionados ao tema informado.">Consultar Normativos</button>
        <button class="chip" data-text="Pesquise informações de contas médicas e dados operacionais com base nos filtros informados.">Contas Médicas</button>
        <button class="chip" data-text="Gere o relatório de Due diligence da empresa">Due Diligence</button>
      </div>
    </div>`;

  container.querySelectorAll('.chip').forEach(chip => {
    chip.addEventListener('click', () => {
      const input = document.getElementById('message-input');
      input.value = chip.dataset.text;
      input.dispatchEvent(new Event('input'));
    });
  });
}

function updateFileChips() {
  const area = document.getElementById('file-chips-area');
  if (state.attachedFiles.length === 0) { area.classList.add('hidden'); area.innerHTML = ''; return; }
  area.classList.remove('hidden');
  area.innerHTML = '';
  state.attachedFiles.forEach((item, idx) => {
    const chip = document.createElement('div');
    chip.className = 'file-chip';
    chip.innerHTML = `📄 ${escapeHtml(item.name)} <button class="remove-chip" data-idx="${idx}" title="Remover">✕</button>`;
    area.appendChild(chip);
  });
  area.querySelectorAll('.remove-chip').forEach(btn => {
    btn.addEventListener('click', () => {
      state.attachedFiles.splice(parseInt(btn.dataset.idx, 10), 1);
      updateFileChips();
    });
  });
}

// ─── PAINEL DE FERRAMENTAS ─────────────────────────────────────────────────

/**
 * Abre o painel e exibe o resize handle.
 * Analogia Python: como st.session_state['panel_open'] = True + rerun.
 */
function openToolPanel() {
  document.getElementById('tool-panel').classList.add('open');
  const r = document.getElementById('tool-panel-resizer');
  if (r) r.classList.add('visible');
}

/** Fecha o painel e oculta o resize handle. */
function closeToolPanel() {
  document.getElementById('tool-panel').classList.remove('open');
  const r = document.getElementById('tool-panel-resizer');
  if (r) r.classList.remove('visible');
}

/** Alterna o painel sincronizando o estado do resize handle. */
function toggleToolPanel() {
  const panel = document.getElementById('tool-panel');
  panel.classList.toggle('open');
  const isOpen = panel.classList.contains('open');
  const r = document.getElementById('tool-panel-resizer');
  if (r) r.classList.toggle('visible', isOpen);
}

/**
 * Atualiza o badge no botão de toggle e o contador no header do painel.
 * n = 0 oculta ambos.
 */
function updatePanelBadge(n) {
  const badge = document.getElementById('tool-panel-badge');
  const count = document.getElementById('tool-panel-count');
  if (n > 0) {
    if (badge) { badge.textContent = String(n); badge.classList.remove('hidden'); }
    if (count) { count.textContent = String(n); count.classList.remove('hidden'); }
  } else {
    if (badge) badge.classList.add('hidden');
    if (count) count.classList.add('hidden');
  }
}

/** Limpa todos os widgets do painel e restaura o estado vazio. */
function clearToolPanel() {
  const list = document.getElementById('tool-panel-list');
  if (!list) return;
  list.innerHTML = `
    <div id="tool-panel-empty">
      <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
        <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>
      </svg>
      <span>Nenhuma ferramenta executada</span>
    </div>`;
  updatePanelBadge(0);
}

/**
 * Trilha de atividade expansível (setinha) da resposta do assistente.
 * Mostra só etapas que o front realmente conhece ou que o backend mandar
 * nos eventos do polling: preparando, pensando/aguardando, ferramenta ou
 * pesquisa, gerando e concluído. Não inventa etapa que não aconteceu.
 */
function summarizeActivityValue(value, maxLength = 420) {
  if (value == null || value === '') return '';
  let text = '';
  if (typeof value === 'string') {
    text = value;
    const trimmed = text.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try { text = JSON.stringify(JSON.parse(trimmed), null, 2); } catch (_) {}
    }
  } else {
    try { text = JSON.stringify(value, null, 2); } catch (_) { text = String(value); }
  }
  text = text.replace(/\s+\n/g, '\n').trim();
  return text.length > maxLength ? text.slice(0, maxLength).trimEnd() + '…' : text;
}

function activityKindForTool(toolName) {
  return /search|pesquis|retriev|vector|genie|consulta|web|document|normativ/i.test(String(toolName || ''))
    ? 'search'
    : 'tool';
}

function createActivityTrail(trackEl) {
  if (!trackEl) {
    const noopStep = { setDetail() {}, complete() {}, fail() {} };
    return {
      addStep: () => noopStep,
      finish() {}, fail() {}, interrupt() {},
    };
  }

  trackEl.classList.add('visible');
  const startedAt = Date.now();
  const steps = [];
  let finished = false;
  let timer = null;

  const root = document.createElement('div');
  root.className = 'activity-trail running';
  root.innerHTML = `
    <button class="activity-toggle" type="button" aria-expanded="false">
      <span class="activity-dot agent-forge" aria-hidden="true"><svg viewBox="0 0 44 32" focusable="false"><ellipse class="forge-shadow" cx="17" cy="28.5" rx="12" ry="2"/><path class="forge-anvil" d="M4 21h20l-3.2 3.2H15v3.3H9v-3.3H6.2L4 21Zm20 0 7.5-2.2-3.7 4.4H24V21Z"/><circle class="forge-ball" cx="15" cy="16.5" r="4.6"/><g class="forge-hammer"><path class="forge-handle" d="M34 3 20.5 15.2"/><rect class="forge-head" x="15.2" y="10.6" width="11" height="6.4" rx="1.6" transform="rotate(42 20.7 13.8)"/></g><g class="forge-sparks"><path d="M9 12 5.5 9.5M12 10.5 10.5 6.5M19 11l2.8-3.6M21.5 15h4.6"/></g><path class="forge-check" d="m11.5 16.8 2.6 2.6 4.8-5.4"/></svg></span>
      <span class="activity-summary">Preparando…</span>
      <span class="activity-elapsed" aria-hidden="true"></span>
      <svg class="activity-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
    </button>
    <div class="activity-body" hidden>
      <ol class="activity-steps"></ol>
    </div>`;
  trackEl.appendChild(root);

  const toggle = root.querySelector('.activity-toggle');
  const summaryEl = root.querySelector('.activity-summary');
  const elapsedEl = root.querySelector('.activity-elapsed');
  const body = root.querySelector('.activity-body');
  const list = root.querySelector('.activity-steps');

  const formatSeconds = (ms) => {
    const seconds = Math.max(0, Math.round(ms / 1000));
    if (seconds < 60) return `${seconds}s`;
    return `${Math.floor(seconds / 60)}m${String(seconds % 60).padStart(2, '0')}s`;
  };

  function currentStep() {
    return [...steps].reverse().find(step => step.status === 'running') || steps[steps.length - 1];
  }

  function refreshHeader() {
    const elapsed = formatSeconds(Date.now() - startedAt);
    elapsedEl.textContent = elapsed;
    if (finished) return;
    const step = currentStep();
    summaryEl.textContent = step ? `${step.title}…` : 'Preparando…';
  }

  function renderStep(step) {
    const icon = step.status === 'done' ? '✓' : step.status === 'error' ? '!' : '';
    const duration = step.endedAt
      ? formatSeconds(step.endedAt - step.startedAt)
      : formatSeconds(Date.now() - step.startedAt);
    step.el.className = `activity-step ${step.status} kind-${step.kind}`;
    step.el.innerHTML = `
      <span class="activity-step-icon" aria-hidden="true">${icon}</span>
      <span class="activity-step-main">
        <span class="activity-step-head">
          <span class="activity-step-title">${escapeHtml(step.title)}</span>
          <span class="activity-step-time">${duration}</span>
        </span>
        ${step.detail ? `<span class="activity-step-detail">${escapeHtml(step.detail)}</span>` : ''}
      </span>`;
  }

  function renderAll() {
    steps.forEach(renderStep);
    refreshHeader();
  }

  toggle.addEventListener('click', () => {
    const expanded = toggle.getAttribute('aria-expanded') === 'true';
    toggle.setAttribute('aria-expanded', String(!expanded));
    body.hidden = expanded;
    root.classList.toggle('expanded', !expanded);
    if (!expanded) renderAll();
  });

  timer = setInterval(() => {
    if (!body.hidden) renderAll();
    else refreshHeader();
  }, 1000);
  refreshHeader();

  function addStep({ kind = 'status', title = 'Processando', detail = '' } = {}) {
    const step = {
      kind,
      title,
      detail: summarizeActivityValue(detail),
      status: 'running',
      startedAt: Date.now(),
      endedAt: null,
      el: document.createElement('li'),
    };
    steps.push(step);
    list.appendChild(step.el);
    renderAll();
    return {
      setDetail(nextDetail) {
        step.detail = summarizeActivityValue(nextDetail);
        renderAll();
      },
      complete(nextDetail) {
        if (step.status !== 'running') return;
        step.status = 'done';
        step.endedAt = Date.now();
        if (nextDetail) step.detail = summarizeActivityValue(nextDetail);
        renderAll();
      },
      fail(nextDetail) {
        if (step.status !== 'running') return;
        step.status = 'error';
        step.endedAt = Date.now();
        if (nextDetail) step.detail = summarizeActivityValue(nextDetail);
        renderAll();
      },
    };
  }

  function closeTrail(state, label) {
    if (finished) return;
    finished = true;
    clearInterval(timer);
    steps.forEach(step => {
      if (step.status === 'running') {
        step.status = state === 'error' ? 'error' : 'done';
        step.endedAt = Date.now();
      }
    });
    root.classList.remove('running');
    root.classList.add(state);
    const count = steps.length;
    summaryEl.textContent = label || `Fez ${count} ${count === 1 ? 'etapa' : 'etapas'}`;
    elapsedEl.textContent = formatSeconds(Date.now() - startedAt);
    toggle.setAttribute('aria-expanded', 'false');
    body.hidden = true;
    root.classList.remove('expanded');
    steps.forEach(renderStep);
  }

  return {
    addStep,
    finish() { closeTrail('done'); },
    fail(message) { closeTrail('error', message || 'Algo deu errado'); },
    interrupt() { closeTrail('interrupted', 'Geração interrompida'); },
  };
}

/**
 * Cria um pill indicador no .message-tool-track da bolha do assistente.
 * Estados: running (spinner) → done (✅) ou error (❌).
 * Clicar no pill abre o painel lateral.
 */
function createInlineToolIndicator(toolName, trackEl) {
  if (!trackEl) return { setDone() {}, setError() {} };

  trackEl.classList.add('visible');

  const pill = document.createElement('span');
  pill.className = 'tool-pill running';
  pill.title = `Ver detalhes no painel: ${toolName}`;
  pill.innerHTML = `<span class="tool-pill-spinner"></span>${escapeHtml(toolName)}`;
  pill.addEventListener('click', () => openToolPanel());
  trackEl.appendChild(pill);

  return {
    setDone() {
      pill.className = 'tool-pill done';
      pill.innerHTML = `✅ ${escapeHtml(toolName)}`;
    },
    setError() {
      pill.className = 'tool-pill error';
      pill.innerHTML = `❌ ${escapeHtml(toolName)}`;
    },
  };
}

/**
 * Habilita o redimensionamento do painel arrastando a borda esquerda.
 *
 * O #tool-panel-resizer usa position:fixed com right: var(--tool-panel-width),
 * o que o alinha automaticamente com a borda esquerda do painel via CSS variable.
 * Arrastar para a esquerda (dx positivo) aumenta a largura; para direita, diminui.
 * Largura mín: 200px | máx: 700px. Persiste via localStorage.
 *
 * Analogia Python: como ajustar o tamanho de uma coluna via drag —
 * cada px de movimento atualiza a CSS var --tool-panel-width, que recalcula
 * tanto a largura do painel (#tool-panel.open { width: var(--tool-panel-width) })
 * quanto a posição do handle (right: var(--tool-panel-width)) em tempo real.
 */
function initToolPanelResize() {
  const panel   = document.getElementById('tool-panel');
  const resizer = document.getElementById('tool-panel-resizer');
  if (!panel || !resizer) return;

  // Injeta os estilos do resizer dinamicamente — position:fixed alinhado com
  // a borda esquerda do painel. Não requer position:relative no pai.
  if (!document.getElementById('_tpr_style')) {
    const s = document.createElement('style');
    s.id = '_tpr_style';
    s.textContent = `
      #tool-panel-resizer {
        position: fixed;
        right: var(--tool-panel-width);
        top: 0;
        height: 100vh;
        width: 6px;
        cursor: col-resize;
        background: transparent;
        z-index: 95;
        display: none;
        transition: background 0.15s;
        touch-action: none;
      }
      #tool-panel-resizer.visible { display: block; }
      #tool-panel-resizer:hover,
      #tool-panel-resizer.resizing {
        background: var(--accent);
        opacity: 0.4;
      }
      @media (max-width: 768px) {
        #tool-panel-resizer { display: none !important; }
      }
    `;
    document.head.appendChild(s);
  }

  const MIN_W  = 200;
  const MAX_W  = 700;
  const LS_KEY = 'tool-panel-width';

  // Restaura largura salva da sessão anterior
  const savedW = parseInt(localStorage.getItem(LS_KEY), 10);
  if (savedW && savedW >= MIN_W && savedW <= MAX_W) {
    document.documentElement.style.setProperty('--tool-panel-width', savedW + 'px');
  }

  let isResizing = false, startX, startW, raf = 0, pendingX = null, activeId = null;
  const applyResize = () => {
    raf = 0;
    if (!isResizing || pendingX === null) return;
    const dx = startX - pendingX;
    const maxW = Math.max(MIN_W, Math.min(MAX_W, window.innerWidth - 80));
    const newW = Math.min(maxW, Math.max(MIN_W, startW + dx));
    document.documentElement.style.setProperty('--tool-panel-width', newW + 'px');
  };
  resizer.addEventListener('pointerdown', e => {
    if (e.button !== undefined && e.button !== 0) return;
    isResizing = true; activeId = e.pointerId;
    startX = e.clientX; pendingX = e.clientX;
    startW = panel.getBoundingClientRect().width ||
      parseInt(getComputedStyle(document.documentElement).getPropertyValue('--tool-panel-width'), 10) || 380;
    resizer.classList.add('resizing');
    panel.style.transition = 'none';
    panel.style.animation = 'none';
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    try { resizer.setPointerCapture(e.pointerId); } catch (_) {}
    e.preventDefault();
  });
  resizer.addEventListener('pointermove', e => {
    if (!isResizing || e.pointerId !== activeId) return;
    pendingX = e.clientX;
    if (!raf) raf = requestAnimationFrame(applyResize);
  });
  const endResize = e => {
    if (!isResizing || (e && e.pointerId !== undefined && e.pointerId !== activeId)) return;
    if (raf) cancelAnimationFrame(raf);
    applyResize();
    isResizing = false; activeId = null; pendingX = null;
    resizer.classList.remove('resizing');
    panel.style.transition = '';
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
    const w = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--tool-panel-width'), 10);
    if (!isNaN(w)) localStorage.setItem(LS_KEY, w);
  };
  resizer.addEventListener('pointerup', endResize);
  resizer.addEventListener('pointercancel', endResize);
}
