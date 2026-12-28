# odysseus_ui — Interface Principal do Copilot de Riscos

Interface web principal do Unified Riscos App, inspirada no projeto open-source
[Odysseus](https://github.com/pewdiepie-archdaemon/odysseus).
SPA (Single-Page Application) com FastAPI + HTML/CSS/JS vanilla.

---

## Recursos

- **Chat com streaming SSE** — texto aparece em tempo real (Server-Sent Events)
- **Tool call widgets** — cards animados com argumentos + output expansível
- **Análise + Síntese** — card expansível (colapsado) + Síntese Final visível
- **Upload de PDFs** — OCR via Azure Form Recognizer
- **Exportar DOCX** — botão inline converte markdown para Word
- **Histórico** — sidebar com conversas anteriores (via MLflow Traces)
- **Notas por usuário** — persistidas no Volume por email
- **Memory persistente** — fatos, preferências, contexto aprendido pelo agente
- **Skills self-evolving** — SKILL.md com frontmatter YAML (draft → published → refined)
- **Dark theme** — variáveis CSS customizáveis
- **Documento editável** — painel lateral estilo Docs (split view, abas, contenteditable) aberto a partir de qualquer resposta da IA, 100% front-end sem chamadas ao modelo
- **Responsivo** — mobile-first por padrão

---

## Arquitetura

```
unified-riscos-app/
├── back_end_ui/     ← Lógica de negócio genérica (pacote Python)
│   ├── streaming.py
│   ├── history.py
│   ├── parsers.py
│   ├── file_upload.py
│   ├── docx_export.py
│   └── config.py
│
├── server/
│   ├── main.py      ← inicia Odysseus UI + MCP + proxy
│   └── proxy.py     ← roteia / e /odysseus/* → porta 8503
│
└── odysseus_ui/     ← ESTA PASTA — UI principal (porta 8503)
    ├── __init__.py
    ├── app.py       ← FastAPI com todas as rotas (chat, memory, skills, etc.)
    ├── README.md    ← este arquivo
    ├── MEMORY.md    ← documentação do sistema de memória
    ├── SKILLS.md    ← documentação do sistema de skills
    └── static/
        ├── index.html      ← página única (SPA)
        ├── css/
        │   ├── main.css        ← todo o estilo visual
        │   └── doc-panel.css   ← estilos do painel de documento editável
        └── js/
            ├── config.js       ← configuração do Markdown (marked + hljs)
            ├── state.js        ← estado da aplicação
            ├── utils.js        ← utilitários de UI
            ├── render.js       ← renderização (Genie, docs, tool outputs, síntese)
            ├── api.js          ← comunicação com o servidor (fetch, SSE)
            ├── components.js   ← componentes de UI (feedback, file chips, export)
            ├── chat.js         ← envio de mensagem e loop SSE
            ├── events.js       ← event listeners e inicialização
            ├── notes.js        ← módulo de notas por usuário
            ├── memory.js       ← módulo de memória persistente
            ├── theme.js        ← toggle dark/light theme
            ├── bg-effects.js   ← efeitos visuais de background
            ├── doc-markdown.js ← conversão Markdown ↔ HTML (módulo puro, testável)
            ├── doc-store.js    ← persistência IndexedDB/localStorage (equiv. useDocuments)
            └── doc-panel.js    ← painel lateral: editor, toolbar, abas, versões
```

**Fluxo de uma mensagem:**
```
Browser → proxy:8000 → /odysseus/api/chat
        → odysseus_ui/app.py (FastAPI, porta 8503)
        → back_end_ui.streaming.stream_agent()
        → endpoint mas-b6116b97-endpoint
        → eventos SSE de volta para o browser
        → app.js renderiza em tempo real
```

---

## APIs Disponíveis

| Endpoint | Método | Descrição |
| --- | --- | --- |
| `/odysseus/` | GET | Serve o SPA (index.html) |
| `/odysseus/api/me` | GET | Dados do usuário autenticado |
| `/odysseus/api/chat` | POST | Chat com streaming SSE |
| `/odysseus/api/history` | GET | Lista conversas do usuário |
| `/odysseus/api/session/{id}` | GET | Mensagens de uma sessão |
| `/odysseus/api/upload` | POST | Upload de PDFs com OCR |
| `/odysseus/api/export` | POST | Exporta resposta para DOCX |
| `/odysseus/api/log_trace` | POST | Persiste combined_content no MLflow |
| `/odysseus/api/notes` | GET/PUT | Notas por usuário |
| `/odysseus/api/memory` | GET/POST/PUT/DELETE | Memory persistente por usuário |
| `/odysseus/api/memory/{id}` | PUT/DELETE | Atualiza/remove memória individual |
| `/odysseus/api/memory/recall` | POST | Busca memórias relevantes (Jaccard) |
| `/odysseus/api/skills` | GET/POST | Lista/cria skills |
| `/odysseus/api/skills/{name}` | GET/PUT/DELETE | Detalhe/atualiza/remove skill |
| `/odysseus/api/skills/{name}/markdown` | GET | SKILL.md raw |
| `/odysseus/api/skills/search` | POST | Busca skills relevantes para contexto |

---

## Sistema de Memory

Armazena fatos, preferências e contexto aprendido pelo agente ao longo das conversas.
Persistido em: `/Volumes/grcisidata/ml_gen_ai/multiagent/memory/{user}.json`

**Categorias:** fact, identity, preference, contact, project, goal, task

**Busca:** Jaccard similarity sobre tokens do query vs tokens da memória.
O agente pode chamar `/api/memory/recall` antes de responder para enriquecer contexto.

---

## Sistema de Skills

Skills são arquivos `SKILL.md` com frontmatter YAML + body markdown estruturado.
Persistidos em: `/Volumes/grcisidata/ml_gen_ai/multiagent/skills/{category}/{slug}/SKILL.md`

**Ciclo de vida:** draft → published → refined

**Estrutura de um SKILL.md:**
```yaml
---
name: Nome do Skill
description: Descrição curta
category: general
tags: [tag1, tag2]
status: published
confidence: 0.9
---

## When to Use
Contexto em que este skill é relevante...

## Procedure
1. Passo 1
2. Passo 2

## Pitfalls
- Cuidado com X

## Verification
- Verificar que Y funciona
```

---

## Documento Editável (Doc Panel)

Painel lateral estilo Google Docs / Claude Artifacts que permite editar qualquer
resposta da IA como um documento rico. **100% front-end** — nenhuma chamada ao
modelo é necessária para criar ou editar o documento.

### Fluxo

1. O assistente responde com markdown.
2. Um botão **"Abrir como documento"** aparece ao final de cada resposta.
3. Ao clicar, o markdown é convertido para HTML (`doc-markdown.js`) e aberto
   no editor `contenteditable` dentro de um painel lateral redimensionável.
4. O documento é uma **cópia independente** — editar nunca altera `state.messages`.
5. Clicar em outra resposta abre uma nova aba de documento.

### Módulos

| Arquivo | Papel |
| --- | --- |
| `doc-markdown.js` | `markdownToEditor()` / `editorToMarkdown()` — módulo puro e isolado, testável com Node + jsdom. Preserva títulos, listas, checklists, tabelas, blocos de código, negrito, itálico e links. |
| `doc-store.js` | Persistência em **IndexedDB** (fallback localStorage). Equivalente ao hook `useDocuments()`. Armazena documentos + snapshots de versão, totalmente separado do estado do chat. |
| `doc-panel.js` | Painel split view (DocPanel, DocToolbar, DocEditor, DocVersionHistory, OpenAsDocButton). Editor `contenteditable` com barra de ferramentas, abas, histórico de versões e export. |
| `doc-panel.css` | Estilos usando variáveis de tema do app (claro/escuro automático). Em telas < 900 px vira modal em tela cheia. |

### Funcionalidades

- **Editor rico** — negrito, itálico, sublinhado, tachado, código inline, alinhamento, listas (ul/ol/checklist), links, tabelas
- **Seletor de estilo** — Texto normal, Título 1, 2, 3
- **Desfazer / Refazer** — Ctrl/Cmd+Z / Shift+Z
- **Autosave** — debounce de 1 s, salva em IndexedDB. Ícone de status (salvando / salvo)
- **Histórico de versões** — snapshot a cada 60 s de edição, ao trocar aba ou Ctrl+S, com restauração
- **Abas de documentos** — múltiplos documentos abertos simultaneamente
- **Exportar** — Markdown, HTML, PDF (impressão), DOCX (via `/api/export`)
- **Copiar markdown** — Ctrl+Shift+C
- **Compartilhar** — desabilitado até configurar `DOC_PANEL_CONFIG.shareUrl`
- **Atalho global** — Ctrl/Cmd+Alt+D abre a última resposta do assistente
- **Responsivo** — painel lateral em desktop, modal fullscreen em mobile

### Configuração (opcional)

```js
// Definir ANTES de carregar doc-panel.js
window.DOC_PANEL_CONFIG = {
  synthesisOnly: false,                    // true = abre só a Síntese Final
  shareUrl: async (doc) => 'https://...', // habilita "Compartilhar"
};
```

### Integração

Os scripts são carregados no `index.html` após `events.js`:
```html
<script src="/odysseus/static/js/doc-markdown.js?v=1"></script>
<script src="/odysseus/static/js/doc-store.js?v=1"></script>
<script src="/odysseus/static/js/doc-panel.js?v=1"></script>
```

O botão "Abrir como documento" é injetado em `chat.js` (mensagens novas)
e `api.js` (mensagens do histórico) via `DocPanel.attachOpenButton(wrapper, markdown)`.

---

## Como Acessar

Após o deploy do Databricks App:
- **URL principal:** `https://<sua-app-url>/` (redirect para `/odysseus/`)
- **URL direta:** `https://<sua-app-url>/odysseus/`

---

## Como Customizar Cores

Edite as variáveis no início de `static/css/main.css`:

```css
:root {
  --accent: #7c3aed;       /* cor principal (roxo) */
  --bg-primary: #0d1117;   /* fundo escuro */
  --bg-secondary: #161b22; /* fundo do sidebar */
}
```

---

## Estrutura do app.js (guia rápido)

O arquivo está dividido em seções comentadas:

1. **Configuração do Markdown** — setup das bibliotecas CDN
2. **Estado** — `const state = {...}` (equivalente ao `st.session_state`)
3. **Utilitários** — `escapeHtml`, `generateUUID`, `showToast`
4. **Renderização** — `renderMarkdown`, `renderToolOutput`
5. **API** — `fetchHistory`, `loadSession`, `uploadFiles`, `exportDocx`
6. **Componentes** — `appendMessage`, `createToolWidget`, `renderHistoryList`
7. **Envio de mensagem** — `sendMessage()` — a função principal
8. **Event listeners** — botões, Enter, drag-and-drop
9. **Inicialização** — `fetchUserInfo()`, `fetchHistory()`

---

## Dependências Externas (CDN)

| Biblioteca | Versão | Uso |
| --- | --- | --- |
| [marked.js](https://marked.js.org/) | 9.1.6 | Renderiza Markdown |
| [DOMPurify](https://github.com/cure53/DOMPurify) | 3.0.6 | Sanitiza HTML (segurança) |
| [highlight.js](https://highlightjs.org/) | 11.9.0 | Realce de código |

---

## Dependências Python

O `odysseus_ui/app.py` importa do pacote `back_end_ui/` (lógica genérica)
e das bibliotecas já instaladas: `fastapi`, `uvicorn`, `databricks-sdk`, `mlflow`.
Nenhuma dependência adicional necessária.
