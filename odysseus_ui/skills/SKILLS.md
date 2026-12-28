# Skills System — Self-Evolving

## Visão Geral

O sistema de Skills permite que o assistente **escreva, refine e reutilize** suas
próprias capacidades ao longo do tempo. Cada skill é um arquivo `SKILL.md` com
frontmatter YAML e body markdown estruturado, inspirado no formato do projeto
[Odysseus](https://github.com/nicholasgasior/odysseus).

O assistente se torna progressivamente mais capaz conforme:
1. **Aprende** skills novos a partir de conversas bem-sucedidas
2. **Refina** skills existentes quando descobre melhores abordagens
3. **Reutiliza** skills relevantes automaticamente via search semântico

## Storage

```
/Volumes/grcisidata/ml_gen_ai/multiagent/skills/{category}/{slug}/SKILL.md
```

Exemplos:
```
/Volumes/.../skills/general/analise-risco-operacional/SKILL.md
/Volumes/.../skills/compliance/parecer-normativo/SKILL.md
/Volumes/.../skills/dev/deploy-databricks-app/SKILL.md
```

## Formato SKILL.md

```markdown
---
name: analise-risco-operacional
description: Analisa riscos operacionais usando matriz de probabilidade x impacto
version: 1.2.0
category: general
tags: [risco, operacional, matriz]
platforms: []
requires_toolsets: []
fallback_for_toolsets: []
status: published
confidence: 0.9
source: learned
owner: usuario@exemplo.com
teacher_model: null
created: 2025-07-01T14:30:00Z
---

## When to Use
Quando o usuário pedir análise de risco operacional, avaliação de controles
internos, ou classificação de eventos de risco por probabilidade e impacto.

## Procedure
1. Identificar o evento/cenário de risco descrito pelo usuário
2. Classificar probabilidade (raro, improvável, possível, provável, quase certo)
3. Classificar impacto (insignificante, baixo, moderado, alto, catastrófico)
4. Posicionar na matriz 5x5 e determinar nível de risco residual
5. Sugerir controles mitigatórios proporcionais ao nível

## Pitfalls
- Não confundir risco inerente com risco residual
- Sempre perguntar se já existem controles implementados antes de avaliar
- Considerar o apetite a risco da organização declarado na política

## Verification
- O nível de risco está coerente com a combinação probabilidade x impacto?
- Os controles sugeridos são proporcionais e factíveis?
- A linguagem está alinhada com a terminologia do framework de riscos da CASSI?
```

## Schema do Frontmatter

| Campo | Tipo | Obrigatório | Descrição |
| --- | --- | --- | --- |
| `name` | string | Sim | Slug kebab-case (máx 80 chars) |
| `description` | string | Sim | One-liner descritivo (máx 200 chars) |
| `version` | string | Não | Semver (auto-incrementa no update) |
| `category` | string | Não | Categoria/pasta (default: "general") |
| `tags` | list[str] | Não | Tags para busca semântica |
| `platforms` | list[str] | Não | Plataformas onde se aplica |
| `requires_toolsets` | list[str] | Não | Ferramentas necessárias |
| `fallback_for_toolsets` | list[str] | Não | Alternativa quando tool X não está disponível |
| `status` | string | Não | `draft` ou `published` |
| `confidence` | float | Não | 0.0 a 1.0 (confiança do agente) |
| `source` | string | Não | `user`, `learned`, `imported` |
| `owner` | string | Não | Email do criador |
| `teacher_model` | string | Não | Modelo que ensinou/verificou |
| `created` | string | Não | ISO 8601 timestamp |

## Body Sections

| Seção | Formato | Descrição |
| --- | --- | --- |
| `## When to Use` | Texto livre | Condições de trigger em linguagem natural |
| `## Procedure` | Lista numerada | Passos para executar o skill |
| `## Pitfalls` | Lista com bullets | Erros comuns e como evitar |
| `## Verification` | Lista com bullets | Como confirmar que funcionou |

Conteúdo adicional após as seções é preservado em `body_extra`.

## API Endpoints

### `GET /odysseus/api/skills`
Lista todos os skills disponíveis.

**Query params:** `owner`, `category`, `status` (filtros opcionais)

**Response:**
```json
{
  "skills": [...],
  "total": 8
}
```

### `POST /odysseus/api/skills`
Cria um novo skill.

**Body:**
```json
{
  "name": "analise-risco-operacional",
  "description": "Analisa riscos operacionais usando matriz P x I",
  "category": "general",
  "tags": ["risco", "operacional"],
  "when_to_use": "Quando o usuário pedir análise de risco...",
  "procedure": ["Identificar evento", "Classificar probabilidade", ...],
  "pitfalls": ["Não confundir inerente com residual"],
  "verification": ["Nível coerente com P x I?"],
  "status": "draft",
  "confidence": 0.8,
  "source": "learned",
  "owner": ""
}
```

### `GET /odysseus/api/skills/{skill_name}`
Retorna detalhes completos de um skill.

### `GET /odysseus/api/skills/{skill_name}/markdown`
Retorna o SKILL.md raw (para edição ou visualização).

### `PUT /odysseus/api/skills/{skill_name}`
Atualiza campos de um skill (partial update). Auto-incrementa `version`.

### `DELETE /odysseus/api/skills/{skill_name}`
Remove um skill do Volume.

### `POST /odysseus/api/skills/search`
Busca skills relevantes para um contexto.

**Body:**
```json
{
  "query": "preciso analisar risco operacional de um processo",
  "limit": 5,
  "owner": ""
}
```

**Response:**
```json
{
  "query": "...",
  "total_available": 8,
  "results": [...]
}
```

## Ciclo de Vida Self-Evolving

```
┌─────────────┐    ┌───────────┐    ┌────────────┐
│   LEARNED   │───→│   DRAFT   │───→│ PUBLISHED  │
│ (conversa)  │    │ (criado)  │    │ (validado) │
└─────────────┘    └───────────┘    └────────────┘
                         │                  │
                         │    ┌─────────┐   │
                         └───→│ REFINED │←──┘
                              │ (v+1)   │
                              └─────────┘
```

### 1. Aprendizado (source: "learned")
Quando o agente completa uma tarefa complexa com sucesso, ele pode extrair
o padrão como um novo skill:
- Identifica que a abordagem pode ser generalizada
- Cria o skill via `POST /api/skills` com `source: "learned"`
- Inicia com `status: "draft"` e `confidence: 0.7`

### 2. Refinamento (version bump)
A cada vez que o agente usa um skill e obtém feedback positivo:
- Atualiza via `PUT /api/skills/{name}` com melhorias
- Version é incrementada automaticamente (1.0.0 → 1.0.1)
- Confidence pode aumentar

### 3. Publicação
Quando um skill tem confidence >= 0.85 e foi usado com sucesso múltiplas vezes:
- Status muda para `published`
- Passa a ser retornado pelo `/search` para uso automático

### 4. Recall pelo Agente
Antes de responder, o agente pode consultar skills relevantes:
```
POST /api/skills/search
→ retorna procedure + pitfalls + verification
→ agente segue os passos e verifica o resultado
```

## Integração com o Chat Flow

```
1. Usuário envia mensagem
2. Agente analisa intent
3. POST /api/skills/search com contexto da mensagem
4. Se skill relevante encontrado:
   a. Injeta procedure no raciocínio
   b. Segue os passos
   c. Valida contra verification
5. Ao final, se aprendeu algo novo:
   a. POST /api/skills (novo skill)
   b. ou PUT /api/skills/{name} (refinamento)
```

## Segurança e Isolamento

- Skills são **compartilhados** por padrão (todos os usuários podem ver/usar)
- Apenas o `owner` pode editar/deletar seus próprios skills
- Skills criados por `source: "user"` são manuais (o usuário criou)
- Skills criados por `source: "learned"` são automáticos (o agente criou)
- O campo `owner` identifica quem criou via header `X-Forwarded-Email`
