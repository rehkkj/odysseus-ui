---
name: fix-hljs-idle-disconnect
description: Diagnostica e corrige erro "hljs is not defined" que ocorre na Odysseus UI após período de inatividade do browser
version: 1.0.0
category: dev
tags: [hljs, highlight.js, idle, CDN, browser, marked, rendering, error-handling]
platforms: [odysseus-ui]
requires_toolsets: []
fallback_for_toolsets: []
status: published
confidence: 0.95
source: learned
owner: usuario@exemplo.com
teacher_model: null
created: 2025-07-15T12:00:00Z
---

## When to Use

Quando o usuário reportar um dos seguintes sintomas na Odysseus UI:
- Mensagem "❌ Erro de conexão: hljs is not defined"
- Erro "Please report this to https://github.com/markedjs/marked"
- Blocos de código sem syntax highlight após tab ficar em background
- Erros no console: "ReferenceError: hljs is not defined"
- A UI funciona normalmente mas quebra após ~5+ minutos sem uso

## Root Cause

### Fluxo do Erro

```
1. Usuário abre UI → hljs carrega do CDN ✓
2. Tab fica em background / sem uso por tempo prolongado
3. Browser aplica Page Lifecycle policies:
   - Tab freeze (Chrome)
   - Discard/suspend (memória baixa)
   - CDN cache expira + SW não renova
4. Referência `window.hljs` fica undefined ou corrompida
5. Usuário envia mensagem → IA responde com código
6. `marked.parse()` → `markedRenderer.code()` → `hljs.getLanguage(lang)`
7. THROW: "hljs is not defined"
8. Erro borbulha até o catch genérico do SSE loop (sendMessage)
9. catch(err) → exibe "❌ Erro de conexão: {err.message}"
```

### Locais onde hljs é chamado diretamente (app.js)

| Linha ~  | Contexto                              | Chamada                           |
| ---      | ---                                   | ---                               |
| 32-39    | `markedRenderer.code` (renderer)      | `hljs.getLanguage`, `hljs.highlight`, `hljs.highlightAuto` |
| 709-710  | `appendMessage` (assistant bubble)    | `hljs.highlightElement(el)`       |
| 1227     | SSE loop `text_delta` (streaming)     | `hljs.highlightElement(el)`       |
| 1320     | Post-streaming finalization           | `hljs.highlightElement(el)`       |

### Por que aparece como "Erro de conexão"

O erro não é de rede. O catch genérico no SSE loop (linha ~1304) classifica qualquer
erro que não seja `AbortError` como "Erro de conexão":

```javascript
} catch (err) {
  if (err.name === 'AbortError') { ... }
  else { streamText += `\n\n❌ **Erro de conexão:** ${err.message}`; }
}
```

O throw do `markedRenderer.code` propaga até aqui porque ocorre DENTRO do while-loop
de leitura SSE (a chamada a `renderMarkdown(streamText)` na linha 1226 é síncrona).

## Procedure

### 1. Implementar hljs-guard.js

Criar `static/js/hljs-guard.js` que:

1. **Define um stub no-op** para hljs com interface compatível:
   ```javascript
   { getLanguage: () => null, highlight: (c) => ({value:c}),
     highlightAuto: (c) => ({value:c}), highlightElement: () => {}, _isStub: true }
   ```

2. **Usa `Object.defineProperty(window, 'hljs', {...})`** com getter que:
   - Se `_hljsRef` existe e não é stub → retorna normalmente
   - Se `_hljsRef` é null/stub → retorna stub + agenda reload em background

3. **Implementa reload dinâmico**:
   - Remove `<script>` antigo do DOM
   - Cria novo `<script src="CDN_URL">` com timeout de 8s
   - Após reload: atualiza `_hljsRef` e re-highlights blocos visíveis

4. **Detecta idle via Page Visibility API**:
   - Tracka última interação (`click`, `keydown`, `scroll`, `touchstart`)
   - No `visibilitychange` → `visible`: se idle > 5min, chama `verifyHljs()`
   - `verifyHljs()`: teste funcional (`hljs.highlight('x', {language:'plaintext'})`)
   - Se teste falha → instala stub + scheduleReload

5. **Page Lifecycle (Chrome)**: listener em `document.resume` para verificar após freeze

### 2. Registrar no index.html

Adicionar `<script src="/odysseus/static/js/hljs-guard.js?v=1"></script>` **imediatamente
após** a tag `<script>` do CDN highlight.js (antes do inline de tema e antes do app.js).

Ordem de carregamento:
```
highlight.js (CDN) → hljs-guard.js → [theme inline] → notes/memory/theme/app.js
```

### 3. Bump cache version do app.js

No `index.html`, incrementar o query param de cache:
```html
<script src="/odysseus/static/js/app.js?v=5"></script>
```

### 4. Verificação funcional

1. Abrir a UI normalmente → verificar que syntax highlight funciona
2. No DevTools: `delete window.hljs` → enviar mensagem com código
3. Esperado: código aparece sem highlight (stub), toast "⏳ Recarregando...", após ~2s highlight volta
4. Console deve mostrar: `[hljs-guard] highlight.js recarregado com sucesso.`

## Pitfalls

- **Object.defineProperty e CDN**: O script CDN do hljs usa `var hljs = ...` que pode
  bypassar o setter em alguns engines. O guard captura a ref inicial em `_hljsRef`
  antes do defineProperty para evitar perda.

- **Não usar apenas try/catch no renderer**: Um try/catch no `markedRenderer.code`
  isolaria o erro mas o código apareceria SEM escape/formatting. O stub é melhor
  porque retorna `{value: code}` preservando o texto legível.

- **Rate limit de reload**: Máximo 2 tentativas por sessão para evitar loop infinito
  se CDN estiver permanentemente inacessível. Após idle, reseta o contador.

- **showToast dependency**: O guard chama `window.showToast` que é definido em app.js.
  Se app.js não carregou ainda, o toast silenciosamente falha (typeof check).

- **Não confundir com erro de rede real**: Se o erro aparecer junto com
  `net::ERR_NETWORK_CHANGED` no console, é problema de conectividade do fetch SSE,
  não de hljs. Verificar `err.message` no catch — se contém "hljs", é este bug.

## Verification

- [ ] DevTools > Console: nenhum `ReferenceError: hljs is not defined` após idle
- [ ] Após 5+ min sem uso: enviar msg com código → highlight funciona ou degrada graciosamente
- [ ] `delete window.hljs` no console → enviar msg → stub ativa → reload automático → highlight volta
- [ ] Console mostra logs `[hljs-guard]` informativos (não errors)
- [ ] Performance: nenhum polling — detecção é event-driven (visibilitychange/resume)

## Arquivos Relacionados

```
odysseus_ui/
├── static/
│   ├── index.html                  ← script tag do hljs-guard.js
│   └── js/
│       ├── hljs-guard.js           ← NOVO: proxy + stub + reload + idle detection
│       └── app.js                  ← consumidor de hljs (sem alterações necessárias)
```

## Histórico

| Versão | Data       | Alteração                                    |
| ---    | ---        | ---                                          |
| 1.0.0  | 2025-07-15 | Skill criado a partir de debugging session   |
