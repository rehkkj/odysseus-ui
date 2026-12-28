// ===========================================================================
// 7. ENVIO DE MENSAGEM + POLLING (substitui o loop SSE de conexão longa)
//
// MOTIVO: o proxy de autenticação do Databricks Apps expira a sessão por
// tempo decorrido, não por atividade — uma conexão SSE aberta por muitos
// minutos eventualmente é corrompida no meio do stream (ERR_HTTP2_PROTOCOL_
// ERROR / ERR_QUIC_PROTOCOL_ERROR), mesmo com heartbeat mantendo tráfego.
// Trocamos por: POST /start (retorna na hora) + GET /poll repetido a cada
// 1.5s — cada requisição é curta o bastante para nunca esbarrar no timeout
// de sessão, não importa quanto tempo a tool leve no backend.
//
// TYPEWRITER ADAPTATIVO (flow): os text_delta caem numa fila consumida por
// timer; a velocidade é proporcional ao tamanho da fila, então a tela nunca
// fica muito atrás do backend. Ao terminar, finish() conclui o restante em
// até TYPEWRITER_FINISH_MS. Aba oculta despeja direto e, ao voltar, acorda
// o poll. O job ativo fica no localStorage para retomada após recarregar.
// ===========================================================================

const POLL_INTERVAL_MS = 1500;

// Ritmo do efeito flow na tela
const TYPEWRITER_TICK_MS    = 16;
const TYPEWRITER_MIN_CHARS  = 2;
const TYPEWRITER_MAX_LAG_MS = 1200;
const TYPEWRITER_FINISH_MS  = 600;
const PENDING_JOB_KEY = 'pendingJob';

let activePollTimer = null;
let activeJobId = null;
let pollCancelled = false;
let activeTypewriter = null;
let wakePoll = null;

/**
 * Typewriter adaptativo do flow: velocidade proporcional à fila durante o
 * stream, conclusão rápida após finish() e despejo imediato com aba oculta.
 */
function createTypewriter(renderFn) {
  let queue = '';
  let timer = null;
  let finishDeadline = null;
  function stopTimer() { clearInterval(timer); timer = null; }
  function charsThisTick() {
    if (finishDeadline !== null) {
      const ticksLeft = Math.max(1, Math.floor((finishDeadline - performance.now()) / TYPEWRITER_TICK_MS));
      return Math.max(TYPEWRITER_MIN_CHARS, Math.ceil(queue.length / ticksLeft));
    }
    const lagTicks = Math.max(1, Math.round(TYPEWRITER_MAX_LAG_MS / TYPEWRITER_TICK_MS));
    return Math.max(TYPEWRITER_MIN_CHARS, Math.ceil(queue.length / lagTicks));
  }
  function flushImmediate() {
    if (queue) { const all = queue; queue = ''; renderFn(all); }
    stopTimer();
  }
  function drain() {
    if (document.hidden) { flushImmediate(); return; }
    if (!queue) { stopTimer(); return; }
    const take = queue.slice(0, charsThisTick());
    queue = queue.slice(take.length);
    renderFn(take);
  }
  return {
    push(chunk) {
      if (!chunk) return;
      queue += chunk;
      if (document.hidden) { flushImmediate(); return; }
      if (!timer) timer = setInterval(drain, TYPEWRITER_TICK_MS);
    },
    finish() {
      if (finishDeadline === null) finishDeadline = performance.now() + TYPEWRITER_FINISH_MS;
      if (document.hidden) flushImmediate();
      else if (queue && !timer) timer = setInterval(drain, TYPEWRITER_TICK_MS);
    },
    flushImmediate,
    stop() { queue = ''; stopTimer(); },
    hasPending() { return queue.length > 0 || timer !== null; },
    pendingLength() { return queue.length; },
  };
}

async function sendMessage() {
  console.group('🚀 [sendMessage] Iniciando envio de mensagem');

  const input   = document.getElementById('message-input');
  const sendBtn = document.getElementById('send-btn');
  const text    = input.value.trim();

  if (!text || state.isStreaming) {
    console.warn('[sendMessage] Cancelado: texto vazio ou já em streaming.', { text, isStreaming: state.isStreaming });
    console.groupEnd();
    return;
  }

  if (!state.sessionId) {
    state.sessionId = generateUUID();
    console.log('[sendMessage] Novo sessionId gerado:', state.sessionId);
  }

  state.messages.push({ role: 'user', content: text, document: '' });
  const { wrapper: userWrapper, bubble: userBubble } = appendMessage('user', text);

  let docTextForHistory = '';
  let fileInfoEl        = null;

  if (state.attachedFiles.length > 0) {
    console.log('[sendMessage] Uploading arquivos anexados:', state.attachedFiles.length);
    fileInfoEl = appendFileInfoPending(userBubble, state.attachedFiles);
    input.disabled = true;
    sendBtn.disabled = true;

    try {
      const uploadResult = await uploadFiles(state.attachedFiles.map(f => f.file));
      console.log('[sendMessage] Resultado do upload:', uploadResult);

      if (uploadResult?.files) {
        updateFileInfoDone(fileInfoEl, uploadResult.files);
        const docTexts = uploadResult.files.map(f => f.text).filter(Boolean);
        if (docTexts.length > 0) docTextForHistory = 'Documentos: \n\n' + docTexts.join('\n\n---\n\n');
      } else if (fileInfoEl) {
        fileInfoEl.innerHTML = `<div class="file-info-label" style="color:var(--danger)">❌ Erro no upload</div>`;
      }
    } catch (uploadErr) {
      console.error('[sendMessage] Falha no upload de arquivos:', uploadErr);
      if (fileInfoEl) {
        fileInfoEl.innerHTML = `<div class="file-info-label" style="color:var(--danger)">❌ Erro no upload</div>`;
      }
    }

    const lastMsg = state.messages[state.messages.length - 1];
    if (lastMsg?.role === 'user') lastMsg.document = docTextForHistory;
    state.attachedFiles = [];
    updateFileChips();
    input.disabled = false;
  }

  let messageContent = text;
  if (docTextForHistory) messageContent += `\n\n[Documento Anexado]\n${docTextForHistory}`;

  input.value = '';
  input.style.height = 'auto';

  const historyToSend = state.messages
    .slice(0, -1)
    .map(m => ({
      role:    m.role,
      content: m.document ? `${m.content}\n\n[Documento Anexado]\n${m.document}` : m.content,
    }));

  await sendMessageRaw(messageContent, historyToSend);

  console.groupEnd();
}

/**
 * Núcleo do envio: dispara o job no backend e processa os eventos via
 * polling. Separado de sendMessage() para poder ser reutilizado por um
 * retry manual sem duplicar a bolha do usuário nem reprocessar upload.
 */
async function sendMessageRaw(messageContent, historyToSend) {
  state.isStreaming = true;
  setStreamingUI(true);
  clearToolPanel();

  const { bubble: assistantBubble, toolTrack } = appendMessage('assistant', '');
  const activity = createActivityTrail(toolTrack);
  const preparingStep = activity.addStep({ kind: 'status', title: 'Preparando' });
  let thinkingStep = null;
  let generatingStep = null;
  let activityFailed = false;
  let streamText = '';
  const cursorEl = document.createElement('span');
  cursorEl.className = 'streaming-cursor';
  assistantBubble.appendChild(cursorEl);

  // Alimenta a tela em ritmo constante, independente de quando os chunks
  // realmente chegam do poll.
  const typewriter = createTypewriter((take) => {
    streamText += take;
    cursorEl.remove();
    assistantBubble.innerHTML = renderMarkdown(streamText);
    assistantBubble.querySelectorAll('pre code:not([data-highlighted])').forEach(el => hljs.highlightElement(el));
    assistantBubble.appendChild(cursorEl);
    scrollToBottom();
  });
  activeTypewriter = typewriter;
  const onVisibilityChange = () => {
    if (document.hidden) typewriter.flushImmediate();
    else if (wakePoll) wakePoll();
  };
  document.addEventListener('visibilitychange', onVisibilityChange);

  const toolWidgetStack = [];
  const toolAiContents  = [];
  let   toolCount       = 0;

  pollCancelled = false;
  activeAbortController = new AbortController();

  const payload = {
    message:    messageContent,
    session_id: state.sessionId,
    user_email: state.userEmail,
    history:    historyToSend,
  };

  console.log('[sendMessageRaw] Iniciando job...', { payloadSize: JSON.stringify(payload).length, payload });

  let jobId = null;
  let sawStreamEnd = false;
  let keepPendingJob = false;

  try {
    // ── 1. Inicia o job (resposta rápida — sempre dentro da janela de sessão) ──
    const startResp = await fetch(`${API}/chat/start`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify(payload),
      signal:  activeAbortController.signal,
    });

    if (!startResp.ok) throw new Error(`Servidor retornou HTTP ${startResp.status} (${startResp.statusText})`);

    const { job_id } = await startResp.json();
    preparingStep.complete();
    thinkingStep = activity.addStep({ kind: 'thinking', title: 'Pensando' });
    jobId = job_id;
    activeJobId = jobId;
    savePendingJob(jobId, state.sessionId);
    console.log('[sendMessageRaw] Job iniciado:', jobId);

    // ── 2. Loop de polling ──────────────────────────────────────────────────
    let since = 0;
    let pollCount = 0;

    while (!pollCancelled) {
      pollCount++;
      await sleepPoll(POLL_INTERVAL_MS);
      if (pollCancelled) break;

      const pollResp = await fetch(`${API}/chat/poll?job_id=${encodeURIComponent(jobId)}&since=${since}`, {
        method: 'GET',
        signal: activeAbortController.signal,
      });

      if (!pollResp.ok) {
        if (pollResp.status === 404) {
          throw new Error('Sessão do job expirou ou não foi encontrada no servidor.');
        }
        throw new Error(`Poll retornou HTTP ${pollResp.status}`);
      }

      const { events, next_since, done } = await pollResp.json();
      console.log(`[sendMessageRaw] Poll #${pollCount} — ${events.length} evento(s) novo(s), done=${done}`);
      since = next_since;

      for (const event of events) {
        console.log(`[sendMessageRaw] Evento [${event.type}]:`, event);

        if (event.type === 'text_delta') {
          if (thinkingStep) { thinkingStep.complete(); thinkingStep = null; }
          if (!generatingStep) {
            generatingStep = activity.addStep({ kind: 'generating', title: 'Gerando resposta' });
          }
          // Antes: escrevia direto no innerHTML e causava o "salto" visual.
          // Agora: só enfileira; quem escreve na tela é o typewriter.
          typewriter.push(event.content || '');
        }
        else if (['thinking', 'reasoning', 'status', 'activity'].includes(event.type)) {
          const detail = event.content || event.message || event.detail || event.summary || '';
          const title = event.title || (event.type === 'status' || event.type === 'activity' ? 'Processando' : 'Pensando');
          if (thinkingStep && title === 'Pensando') thinkingStep.setDetail(detail);
          else activity.addStep({ kind: event.type, title, detail }).complete();
        }
        else if (event.type === 'search_start') {
          const label = event.query ? `Pesquisando: ${event.query}` : (event.title || 'Pesquisando');
          const step = activity.addStep({ kind: 'search', title: label, detail: event.detail || '' });
          toolWidgetStack.push({ name: event.name || '__search__', widget: null, indicator: null, activityStep: step, done: false });
        }
        else if (event.type === 'search_end') {
          const entry = [...toolWidgetStack].reverse().find(e => !e.done && e.activityStep);
          if (entry) {
            entry.done = true;
            entry.activityStep.complete(event.summary || event.output || event.detail || '');
          }
        }
        else if (event.type === 'tool_start') {
          const widget    = createToolWidget(event.name || 'ferramenta');
          const indicator = createInlineToolIndicator(event.name || 'ferramenta', toolTrack);
          const kind = activityKindForTool(event.name);
          const activityStep = activity.addStep({
            kind,
            title: kind === 'search' ? `Pesquisando com ${event.name || 'ferramenta'}` : `Usando ${event.name || 'ferramenta'}`,
          });
          toolWidgetStack.push({ name: event.name, widget, indicator, activityStep, done: false });
          toolCount++;
          updatePanelBadge(toolCount);
          openToolPanel(); // comportamento da seção 7 dele; setinha também acompanha
        }
        else if (event.type === 'tool_args') {
          const entry = [...toolWidgetStack].reverse().find(e =>
            !e.done && (e.name === event.name || (e.name && event.name && e.name.startsWith(event.name + ' (')))
          );
          if (entry) {
            entry.widget.setArguments(event.arguments || '{}');
            if (entry.activityStep) {
              entry.activityStep.setDetail(`Entrada: ${summarizeActivityValue(event.arguments || '{}', 300)}`);
            }
          }
        }
        else if (event.type === 'tool_end') {
          const entry = [...toolWidgetStack].reverse().find(e => e.name === event.name && !e.done);
          if (entry) {
            entry.done = true;
            const rawOut = event.output || '';
            entry.widget.setDone(event.name, renderToolOutput(rawOut));
            entry.indicator.setDone();
            if (entry.activityStep) {
              entry.activityStep.complete(`Resultado: ${summarizeActivityValue(rawOut, 300) || 'concluído'}`);
            }

            let aiText = '';
            try {
              const docs      = parseRetrievalDocs(rawOut);
              const genieData = docs ? null : extractGenieData(rawOut);

              if (docs) {
                aiText = docs.map(d => `**${(d.metadata || {}).Titulo || ''}**\n\n${d.page_content || ''}`).join('\n\n---\n\n');
              } else if (genieData) {
                const cell = v => String(v ?? '').replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ');
                const hdr  = '| ' + genieData.columns.map(c => cell(c)).join(' | ') + ' |';
                const sep  = '| ' + genieData.columns.map(() => ':---').join(' | ') + ' |';
                const tblRows = genieData.rows.map(row =>
                  '| ' + genieData.columns.map((_, i) => cell(row[i])).join(' | ') + ' |'
                );
                aiText = `📊 **Dados consultados (${genieData.rows.length} linhas)**\n\n` + [hdr, sep, ...tblRows].join('\n');
              } else {
                aiText = extractAiContent(rawOut);
              }
            } catch (err) {
              console.warn('[tool_end] Erro ao extrair conteúdo para combined:', err);
              aiText = extractAiContent(rawOut);
            }

            if (!aiText && rawOut) {
              const t = (typeof rawOut === 'string' ? rawOut : JSON.stringify(rawOut)).trim();
              if (t && (t.startsWith('{') || t.startsWith('['))) {
                try {
                  const fallbackParsed = JSON.parse(t);
                  aiText = '```json\n' + JSON.stringify(fallbackParsed, null, 2) + '\n```';
                } catch (_) {
                  aiText = t.length > 200 ? t.slice(0, 200) + '…' : t;
                }
              } else if (t.length > 10) {
                aiText = t;
              }
            }
            if (aiText) toolAiContents.push({ toolName: event.name || 'agente', content: aiText });
          }
        }
        else if (event.type === 'tool_waiting') {
          const waitingEntry = [...toolWidgetStack].reverse().find(e => e.name === event.name && !e.done);
          if (waitingEntry?.activityStep) {
            waitingEntry.activityStep.setDetail(`Aguardando finalizar (${Math.round(event.elapsed_seconds || 0)}s)`);
          }
          // Tool ficou rodando além do limite do supervisor; estamos
          // consultando o MLflow em background até ela terminar de verdade
          // (sem reexecutar). Mostra tempo decorrido pro usuário não achar
          // que travou. Isso não passa pelo typewriter — é um indicador
          // à parte, não faz parte do texto da resposta.
          const mins = Math.floor(event.elapsed_seconds / 60);
          const secs = Math.round(event.elapsed_seconds % 60);
          const elapsedLabel = mins > 0 ? `${mins}m${secs}s` : `${secs}s`;
          cursorEl.remove();
          assistantBubble.innerHTML = renderMarkdown(streamText) +
            `<div class="tool-waiting-indicator">Aguardando "${escapeHtml(event.name || '')}" finalizar (${elapsedLabel})…</div>`;
          assistantBubble.appendChild(cursorEl);
          scrollToBottom();
        }
        else if (event.type === 'auto_continue') {
          activity.addStep({
            kind: 'status',
            title: 'Continuando processamento',
            detail: event.attempt ? `Tentativa ${event.attempt}` : '',
          }).complete();
          // Agente bateu no limite interno de tempo e está continuando
          // automaticamente nos bastidores — mostra feedback discreto em
          // vez de deixar a bolha vazia/parada por vários segundos.
          cursorEl.remove();
          assistantBubble.innerHTML = renderMarkdown(streamText) +
            `<div class="auto-continue-indicator">Continuando processamento (tentativa ${escapeHtml(String(event.attempt ?? ''))})…</div>`;
          assistantBubble.appendChild(cursorEl);
          scrollToBottom();
        }
        else if (event.type === 'done') {
          // full_content é o texto definitivo do backend. Se ele tiver mais
          // conteúdo do que já foi digitado + o que ainda está na fila,
          // empurramos só a diferença pro typewriter — assim o "final" da
          // resposta continua fluindo em vez de aparecer tudo de uma vez.
          if (event.full_content) {
            const alreadyAccountedFor = streamText.length + typewriter.pendingLength();
            if (event.full_content.length > alreadyAccountedFor) {
              typewriter.push(event.full_content.slice(alreadyAccountedFor));
            }
          }
          typewriter.finish();
        }
        else if (event.type === 'error') {
          activityFailed = true;
          activity.addStep({ kind: 'error', title: 'Erro', detail: event.message || 'desconhecido' }).fail(event.message || 'desconhecido');
          typewriter.push(`\n\n**Erro:** ${event.message || 'desconhecido'}`);
          typewriter.finish();
        }
        else if (event.type === 'stream_end') { sawStreamEnd = true; typewriter.finish(); }
      }

      if (done || sawStreamEnd) {
        console.log('[sendMessageRaw] Job concluído.');
        break;
      }
    }

  } catch (err) {
    console.group('🚨 [sendMessageRaw] Captura de Erro');
    console.error('Nome do Erro:', err.name);
    console.error('Mensagem do Erro:', err.message);
    console.error('Stack Trace:', err.stack);
    console.log('Job ID:', jobId);
    console.groupEnd();

    // Em erro/abort não faz sentido continuar digitando devagar — esvazia
    // o buffer na hora pra UI refletir o estado real imediatamente.
    typewriter.flushImmediate();

    if (err.name === 'AbortError') {
      activity.interrupt();
      if (!streamText) streamText = '_[resposta interrompida antes de começar]_';
      else streamText += '\n\n_[geração interrompida pelo usuário]_';
    } else {
      // Erro real de rede/servidor durante o polling — preserva o parcial
      // e oferece retry manual em vez de sobrescrever tudo com uma mensagem
      // de erro genérica.
      activityFailed = true;
      activity.fail('A conexão caiu');
      state.lastFailedRetry = { messageContent, historyToSend };
      keepPendingJob = true;
      console.warn('[sendMessageRaw] Falha durante polling — oferecendo retry manual.');
    }
  }

  // Espera o typewriter esvaziar antes de montar a bolha final — senão o
  // texto "definitivo" (renderAssistantContent) aparece de repente por
  // cima do que ainda estava sendo digitado, recriando o mesmo salto que
  // essa mudança existe pra evitar.
  typewriter.finish();
  while (typewriter.hasPending()) {
    await sleep(TYPEWRITER_TICK_MS);
  }
  document.removeEventListener('visibilitychange', onVisibilityChange);

  // ── Finaliza ───────────────────────────────────────────────────────────────
  activeAbortController = null;
  activeJobId = null;
  wakePoll = null;
  if (!keepPendingJob) clearPendingJob();
  if (activeTypewriter === typewriter) activeTypewriter = null;
  setStreamingUI(false);
  cursorEl.remove();
  if (thinkingStep) thinkingStep.complete();
  if (generatingStep) generatingStep.complete();
  if (!activityFailed && !pollCancelled) activity.finish();

  const exportContent = buildCombinedContent(toolAiContents, streamText);

  if (state.lastFailedRetry) {
    const partialHtml = renderAssistantContent(exportContent || '(sem resposta)');
    assistantBubble.innerHTML = partialHtml + renderRetryBanner();
    bindRetryButton(assistantBubble);
  } else {
    assistantBubble.innerHTML = renderAssistantContent(exportContent || '(sem resposta)');
  }

  bindCombinedCardToggles(assistantBubble);
  postProcessTableCells(assistantBubble);
  assistantBubble.querySelectorAll('pre code:not([data-highlighted])').forEach(el => hljs.highlightElement(el));
  scrollToBottom();

  state.messages.push({ role: 'assistant', content: exportContent });
  state.lastAssistantContent = exportContent;
  state.isStreaming = false;

  // Botão "Abrir como documento" (front-end puro, sem nova chamada ao modelo)
  const assistantWrapper = assistantBubble.closest('.message-wrapper');
  if (assistantWrapper && exportContent && window.DocPanel) {
    DocPanel.attachOpenButton(assistantWrapper, exportContent);
  }

  try {
    await logTrace(exportContent, state.messages, messageContent);
  } catch (traceErr) {
    console.error('[sendMessageRaw] Falha no logTrace:', traceErr);
  }

  const lastWrapper = document.querySelector('#chat-container .message-wrapper.assistant:last-child');
  if (lastWrapper) renderFeedbackButtons(lastWrapper);

  try {
    await fetchHistory();
  } catch (histErr) {
    console.error('[sendMessageRaw] Falha no fetchHistory:', histErr);
  }
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function sleepPoll(ms) {
  return new Promise(resolve => {
    const t = setTimeout(() => { wakePoll = null; resolve(); }, ms);
    wakePoll = () => { clearTimeout(t); wakePoll = null; resolve(); };
  });
}

function savePendingJob(jobId, sessionId) {
  try { localStorage.setItem(PENDING_JOB_KEY, JSON.stringify({ jobId, sessionId, startedAt: Date.now() })); } catch (_) {}
}
function clearPendingJob() {
  try { localStorage.removeItem(PENDING_JOB_KEY); } catch (_) {}
}
function readPendingJob() {
  try { const raw = localStorage.getItem(PENDING_JOB_KEY); return raw ? JSON.parse(raw) : null; }
  catch (_) { return null; }
}

let resumePendingJobStarted = false;
async function resumePendingJob() {
  if (resumePendingJobStarted) return;
  resumePendingJobStarted = true;
  const pending = readPendingJob();
  if (!pending?.jobId) return;
  if (Date.now() - (pending.startedAt || 0) > 60 * 60 * 1000) { clearPendingJob(); return; }
  try {
    while (true) {
      const resp = await fetch(`${API}/chat/poll?job_id=${encodeURIComponent(pending.jobId)}&since=0`);
      if (resp.status === 404) break;
      if (!resp.ok) throw new Error(`Poll HTTP ${resp.status}`);
      const { done, events } = await resp.json();
      if (done || (events || []).some(e => e.type === 'stream_end')) break;
      await sleep(POLL_INTERVAL_MS);
    }
  } catch (err) {
    console.warn('[resumePendingJob] Falha ao retomar job:', err);
  } finally {
    clearPendingJob();
    try { await fetchHistory(); } catch (histErr) { console.error('[resumePendingJob] Falha no fetchHistory:', histErr); }
  }
}
window.resumePendingJob = resumePendingJob;

/**
 * Interrompe o polling em andamento (chamado pelo botão de "parar" da UI,
 * se existir, ligado a activeAbortController.abort() como antes).
 * Como o backend não tem cancelamento cooperativo do stream_agent, o job
 * continua rodando no servidor — só paramos de consumir no cliente.
 */
function stopPolling() {
  pollCancelled = true;
  if (wakePoll) wakePoll();
  if (activeAbortController) activeAbortController.abort();
  if (activeJobId) {
    fetch(`${API}/chat/cancel?job_id=${encodeURIComponent(activeJobId)}`, { method: 'POST' }).catch(() => {});
  }
  clearPendingJob();
  // Sem isso, o typewriter continuava esvaziando sozinho a fila de texto
  // que já tinha chegado antes do stop — dando a impressão de que o
  // streaming não parou de verdade.
  if (activeTypewriter) {
    activeTypewriter.stop();
    activeTypewriter = null;
  }
}

// ===========================================================================
// Retry manual após falha de rede durante o polling
// ===========================================================================

function renderRetryBanner() {
  return `
    <div class="retry-banner">
      <span>A conexão caiu antes da resposta terminar.</span>
      <button class="retry-btn" type="button">Tentar novamente</button>
    </div>`;
}

function bindRetryButton(bubbleEl) {
  const btn = bubbleEl.querySelector('.retry-btn');
  if (!btn) return;
  btn.addEventListener('click', async () => {
    const retryCtx = state.lastFailedRetry;
    if (!retryCtx) return;
    state.lastFailedRetry = null;
    btn.disabled = true;
    btn.textContent = 'Reenviando…';
    if (state.messages[state.messages.length - 1]?.role === 'assistant') {
      state.messages.pop();
    }
    bubbleEl.closest('.message-wrapper')?.remove();
    await sendMessageRaw(retryCtx.messageContent, retryCtx.historyToSend);
  });
}
