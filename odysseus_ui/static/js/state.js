/**
 * app.js — Copilot de Riscos (Odysseus UI)
 *
 * Organização:
 *   1. Configuração do Markdown
 *   2. Estado da aplicação
 *   3. Utilitários de UI
 *   4. Renderização
 *      4a. extractGenieData()         — detecta resposta Genie Space
 *      4b. parseRetrievalDocs()       — detecta docs de vector search
 *      4c. renderGenieTable()         — tabela Markdown com scroll
 *      4d. renderRetrievalDocs()      — cards expansíveis de documentos
 *      4e. renderToolOutput()         — dispatcher de tool outputs
 *      4f. renderAssistantContent()   — separa Análise (card) + Síntese Final
 *      4g. buildCombinedContent()     — monta sub-agentes + síntese
 *   5. Comunicação com o servidor (API / SSE)
 *   6. Componentes de UI
 *   7. Envio de mensagem e loop SSE
 *   8. Event listeners
 *   9. Inicialização
 */

// ===========================================================================
// 2. ESTADO DA APLICAÇÃO
// ===========================================================================

const state = {
  sessionId:            null,
  lastTraceId:          ''  ,
  userEmail:            '',
  userName:             '',
  messages:             [],    // [{role, content, document?}]
  attachedFiles:        [],
  isStreaming:          false,
  isLoadingSession:     false,
  lastAssistantContent: '',
  lastTraceId:          '',    // trace_id retornado pelo logTrace (para feedback)
};

let activeAbortController = null;

const API = '/odysseus/api';
