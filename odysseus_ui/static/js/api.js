
// ===========================================================================
// 5. COMUNICAÇÃO COM O SERVIDOR
// ===========================================================================

async function fetchUserInfo() {
  try {
    const resp = await fetch(`${API}/me`);
    if (!resp.ok) return;
    const data = await resp.json();
    state.userEmail = data.user_email || '';
    state.userName  = data.user_name  || 'Usuário';
    document.getElementById('user-email-display').textContent = state.userEmail;
  } catch (err) { console.warn('Info do usuário indisponível:', err); }
}

async function fetchHistory() {
  const listEl = document.getElementById('history-list');
  listEl.innerHTML = '<div class="loading-indicator"><span class="spinner"></span> Carregando…</div>';
  try {
    const resp = await fetch(`${API}/history?user_email=${encodeURIComponent(state.userEmail)}`);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();
    renderHistoryList(data.conversations || []);
  } catch (err) {
    listEl.innerHTML = '<div class="loading-indicator">Não foi possível carregar.</div>';
    console.warn('Erro histórico:', err);
  }
}

async function loadSession(sessionId) {
  if (state.isStreaming || state.isLoadingSession) return;
  state.isLoadingSession = true;

  const allBtns = document.querySelectorAll('.history-session');
  allBtns.forEach(btn => {
    if (btn.dataset.sessionId === sessionId) btn.classList.add('active', 'loading');
    else btn.classList.add('inactive');
  });

  const container = document.getElementById('chat-container');
  container.innerHTML = `
    <div class="session-loading">
      <span class="spinner"></span>
      <span>Carregando conversa…</span>
    </div>`;

  try {
    const resp = await fetch(`${API}/session/${encodeURIComponent(sessionId)}`);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();

    state.sessionId = sessionId;
    state.messages  = [];
    state.lastAssistantContent = '';
    clearChat();

    for (const turn of (data.messages || [])) {
      let role    = turn.role;
      let content = turn.content;
      if (!role) {
        if (turn.user_msg)           { role = 'user';      content = turn.user_msg; }
        else if (turn.assistant_msg) { role = 'assistant'; content = turn.assistant_msg; }
      }
      if (!role || !content) continue;
      state.messages.push({ role, content });
      const { wrapper } = appendMessage(role, content, false);
      if (role === 'assistant' && window.DocPanel) DocPanel.attachOpenButton(wrapper, content);
      if (role === 'assistant') state.lastAssistantContent = content;
    }

    allBtns.forEach(btn => {
      btn.classList.remove('loading', 'inactive');
      btn.classList.toggle('active', btn.dataset.sessionId === sessionId);
    });
    scrollToBottom();

  } catch (err) {
    container.innerHTML = `<div class="session-loading session-loading-error">❌ Erro ao carregar conversa.</div>`;
    allBtns.forEach(btn => btn.classList.remove('loading', 'inactive', 'active'));
    showToast('Erro ao carregar conversa.');
    console.warn('Erro sessão:', err);
  } finally {
    state.isLoadingSession = false;
  }
}

async function uploadFiles(fileList) {
  const formData = new FormData();
  for (const file of fileList) formData.append('files', file);
  try {
    const resp = await fetch(`${API}/upload`, { method: 'POST', body: formData });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();
    if (data.error) throw new Error(data.error);
    return data;
  } catch (err) {
    showToast(`Erro no upload: ${err.message}`);
    return null;
  }
}

// Nome base do .docx a partir dos agentes citados no conteúdo (cabeçalhos
// "### 🔹 [n] agente" do conteúdo combinado). Usado pelo painel de documento;
// retorna '' quando o texto não cita agentes (o painel usa o título).
function buildDocxFilename(content) {
  const names = content ? [...content.matchAll(/^### 🔹 \[\d+\] (.+)$/gm)].map(m => m[1].trim()) : [];
  return [...new Set(names)]
    .map(n => n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w-]+/g, '_').replace(/^_+|_+$/g, ''))
    .filter(Boolean)
    .join('_')
    .slice(0, 100);
}
window.buildDocxFilename = buildDocxFilename;


async function logTrace(combinedContent, messages, userInput) {
  try {
    const resp = await fetch(`${API}/log_trace`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({
        content:    combinedContent,
        session_id: state.sessionId,
        user_email: state.userEmail,
        user_input: userInput,
        messages:   messages.map(m => ({ role: m.role, content: m.document ? `${m.content}\n\n[Documento Anexado]\n${m.document}` : m.content })),
      }),
    });
    const data = await resp.json();
    if (data.ok && data.trace_id) {
      state.lastTraceId = data.trace_id;
    }
  } catch (err) { console.warn('Erro ao logar trace MLflow:', err); }
}

async function submitFeedback(score, rationale = '') {
  if (!state.lastTraceId) {
    showToast('Sem trace para registrar feedback.');
    return;
  }
  try {
    const resp = await fetch(`${API}/feedback`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({
        trace_id:   state.lastTraceId,
        score:      score,       // "👍" ou "👎"
        rationale:  rationale,
        user_email: state.userEmail,
      }),
    });
    const data = await resp.json();
    if (data.ok) showToast('✓ Feedback salvo!');
    else showToast('Erro ao salvar feedback.');
  } catch (err) {
    console.warn('Erro ao enviar feedback:', err);
    showToast('Erro ao salvar feedback.');
  }
}
