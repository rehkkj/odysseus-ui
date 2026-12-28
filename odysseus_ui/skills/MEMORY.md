# Memory System — Per-User Persistent Memory

## Visão Geral

O sistema de Memory permite que o assistente construa e reutilize conhecimento
persistente sobre cada usuário ao longo de todas as conversas. Diferente do
histórico de chat (que é por sessão), a memória captura fatos, preferências,
contexto de projetos e metas que devem ser lembrados indefinidamente.

## Storage

```
/Volumes/grcisidata/ml_gen_ai/multiagent/memory/{user_safe_name}.json
```

Cada usuário tem um arquivo JSON isolado. O `user_safe_name` é derivado do email
com caracteres especiais substituídos por `_`.

## Schema do Arquivo

```json
{
  "user_email": "usuario@exemplo.com",
  "updated_at": 1719849600000,
  "total": 12,
  "memories": [
    {
      "id": "uuid-v4",
      "text": "O usuário prefere respostas em português formal",
      "category": "preference",
      "source": "agent",
      "timestamp": 1719849500,
      "session_id": "abc-123",
      "uses": 3
    }
  ]
}
```

## Campos de uma Memória

| Campo | Tipo | Descrição |
| --- | --- | --- |
| `id` | string (UUID) | Identificador único |
| `text` | string | Conteúdo da memória |
| `category` | string | Classificação (ver categorias abaixo) |
| `source` | string | Origem: `user`, `agent`, `imported` |
| `timestamp` | int | Unix timestamp da criação |
| `session_id` | string? | Sessão onde foi extraída (opcional) |
| `uses` | int | Contador de vezes que foi utilizada pelo recall |

## Categorias

| Categoria | Quando Usar |
| --- | --- |
| `fact` | Fatos objetivos sobre o usuário ou seu trabalho |
| `identity` | Nome, cargo, formação, time |
| `preference` | Preferências de formato, estilo, ferramentas |
| `contact` | Informações de contato ou stakeholders |
| `project` | Contexto de projetos ativos |
| `goal` | Objetivos e metas declaradas |
| `task` | Tarefas pendentes ou recorrentes |

## API Endpoints

### `GET /odysseus/api/memory`
Lista todas as memórias do usuário.

**Query params:** `user_email`, `category` (filtro opcional)

**Response:**
```json
{
  "user_email": "...",
  "total": 12,
  "categories": ["fact", "identity", ...],
  "memories": [...]
}
```

### `POST /odysseus/api/memory`
Adiciona uma nova memória.

**Body:**
```json
{
  "text": "O usuário trabalha na área de GRC/SI",
  "category": "fact",
  "source": "agent",
  "session_id": "optional-session-id",
  "user_email": ""
}
```

### `PUT /odysseus/api/memory/{memory_id}`
Atualiza texto ou categoria de uma memória.

### `DELETE /odysseus/api/memory/{memory_id}`
Remove uma memória por ID.

### `POST /odysseus/api/memory/recall`
**Endpoint principal para o agente.** Busca memórias relevantes para um contexto.

**Body:**
```json
{
  "query": "qual a preferência do usuário para formato de relatório",
  "threshold": 0.15,
  "limit": 10,
  "user_email": ""
}
```

**Response:**
```json
{
  "query": "...",
  "total_memories": 12,
  "relevant_count": 3,
  "memories": [...]
}
```

### `PUT /odysseus/api/memory` (bulk)
Salva/substitui todas as memórias (sync do frontend).

## Fluxo de Uso pelo Agente

```
1. Usuário envia mensagem
2. Agente chama POST /api/memory/recall com o contexto
3. Memórias relevantes são injetadas no system prompt
4. Agente processa e responde
5. Se aprendeu algo novo → POST /api/memory (source: "agent")
6. Se corrigiu algo → PUT /api/memory/{id}
```

## Algoritmo de Recall

Usa **Jaccard Similarity** entre tokens do query e tokens da memória:
- Threshold padrão: 0.15 (15% de overlap)
- Limite padrão: 10 memórias
- Incrementa `uses` a cada recall bem-sucedido

## Segurança

- Cada usuário só acessa suas próprias memórias (isolamento por email)
- Email é resolvido via header `X-Forwarded-Email` (injetado pelo Databricks App)
- Fallback para parâmetro `user_email` no body/query
