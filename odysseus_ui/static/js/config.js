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

'use strict';

// ===========================================================================
// 1. CONFIGURAÇÃO DO MARKDOWN
// ===========================================================================

marked.setOptions({ breaks: true, gfm: true });

const markedRenderer = new marked.Renderer();
markedRenderer.code = (code, lang) => {
  if (lang && hljs.getLanguage(lang)) {
    try {
      const hl = hljs.highlight(code, { language: lang, ignoreIllegals: true }).value;
      return `<pre><code class="hljs language-${lang}">${hl}</code></pre>`;
    } catch (_) {}
  }
  return `<pre><code class="hljs">${hljs.highlightAuto(code).value}</code></pre>`;
};
marked.use({ renderer: markedRenderer });
