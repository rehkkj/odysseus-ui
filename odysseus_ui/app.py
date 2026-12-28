"""Odysseus-style UI — FastAPI app standalone (porta 8503).

Serve o frontend HTML/JS/CSS e expõe APIs REST + SSE para o chat.
Toda lógica de negócio é importada do pacote back_end_ui/.

Arquitetura:
    Browser → proxy:8000 → /odysseus/* → aqui:8503
                                       → /odysseus/api/chat        (SSE streaming)
                                       → /odysseus/api/history
                                       → /odysseus/api/session/{id}
                                       → /odysseus/api/upload
                                       → /odysseus/api/export
                                       → /odysseus/api/log_trace   (MLflow trace)
                                       → /odysseus/api/notes       (per-user notes)
                                       → /odysseus/api/memory      (per-user memory)
                                       → /odysseus/api/skills      (self-evolving skills)
                                       → /odysseus/api/docs/*      (documentos compartilhados / co-edição)
                                       → /odysseus/docs/{id}       (link de compartilhamento)
                                       → /odysseus/static/*        (HTML/CSS/JS)
"""

import asyncio
import json
import logging
import re
import sys
import threading
import time
import uuid
from io import BytesIO
from pathlib import Path
from typing import AsyncGenerator, List, Optional

from fastapi import FastAPI, Header, HTTPException, UploadFile, File
from fastapi.responses import FileResponse, StreamingResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

# ---------------------------------------------------------------------------
# Path setup — adiciona raiz do projeto ao sys.path para pacotes locais
# ---------------------------------------------------------------------------
_HERE = Path(__file__).parent                       # .../odysseus_ui/
_PROJECT_ROOT = _HERE.parent                        # .../unified-riscos-app/

# Volume base paths
_VOLUME_ROOT = "/Volumes/grcisidata/ml_gen_ai/multiagent"
_NOTES_DIR = f"{_VOLUME_ROOT}/notes"
_MEMORY_DIR = f"{_VOLUME_ROOT}/memory"
_SKILLS_DIR = f"{_VOLUME_ROOT}/skills"

# Garante que a raiz do projeto está no sys.path (para back_end_ui e server)
if str(_PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(_PROJECT_ROOT))

# Importa lógica de negócio do pacote compartilhado back_end_ui
from back_end_ui.streaming import stream_agent                          # noqa: E402
from back_end_ui.history import get_conversations, get_session_messages  # noqa: E402
from back_end_ui.file_upload import process_uploads                      # noqa: E402
from back_end_ui.docx_modelos import (                                  # noqa: E402
    gerar_docx_detalhado, listar_modelos, verificar_texto,
)
from back_end_ui.parsers import parse_document                           # noqa: E402
from back_end_ui.config import MLFLOW_EXPERIMENT_ID_SUPERVISOR           # noqa: E402

from odysseus_ui.memory_skill import (
    _load_memories,
    _save_memories,
    _validate_memory_entry,
    _get_relevant_memories,
    MEMORY_CATEGORIES,
    _SLUG_RE,
    _slugify,
    _skill_dir_path,
    _skill_file_path,
    _parse_skill_frontmatter,
    _parse_skill_body,
    _skill_to_dict,
    _dict_to_skill_md,
    _load_all_skills,
    _get_skill_by_name,
    _get_relevant_skills
)
from odysseus_ui.helpers import (
    _resolve_user_email,
    _safe_filename,
    _get_workspace_client,
    _volume_read_json,
    _volume_write_json,
    _volume_write_text,
    _volume_read_text,
    _volume_delete,
    _volume_list_dir,
    _notes_file_path,
    _read_notes_from_volume,
    _write_notes_to_volume
)
from odysseus_ui.shared_docs import router as shared_docs_router  # noqa: E402

import mlflow  # noqa: E402
from mlflow.entities import AssessmentSource, AssessmentSourceType  # noqa: E402

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# FastAPI app
# ---------------------------------------------------------------------------
app = FastAPI(
    title="Odysseus UI — Copilot de Riscos",
    description="UI estilo Odysseus que reutiliza toda a lógica do back_end_ui.",
    version="2.0.0",
)

# Serve arquivos estáticos (CSS, JS, etc.)
_STATIC_DIR = _HERE / "static"
app.mount("/odysseus/static", StaticFiles(directory=str(_STATIC_DIR)), name="static")

# Documentos compartilhados (edição conjunta do painel "Documento editável")
app.include_router(shared_docs_router)


# ---------------------------------------------------------------------------
# Rota principal: serve o SPA (index.html)
# ---------------------------------------------------------------------------
@app.get("/odysseus/", include_in_schema=False)
@app.get("/odysseus", include_in_schema=False)
async def index():
    """Serve o Single-Page Application principal."""
    return FileResponse(_STATIC_DIR / "index.html")


# ---------------------------------------------------------------------------
# API: informações do usuário logado
# ---------------------------------------------------------------------------
@app.get("/odysseus/api/me", summary="Dados do usuário autenticado")
async def me(
    x_forwarded_email: Optional[str] = Header(None),
    x_forwarded_preferred_username: Optional[str] = Header(None),
    x_forwarded_user: Optional[str] = Header(None),
):
    """Lê os headers X-Forwarded-* injetados pelo Databricks App."""
    return JSONResponse({
        "user_email": x_forwarded_email or "usuario@cassi.com.br",
        "user_name": x_forwarded_preferred_username or "Usuário",
        "user_id": x_forwarded_user or "",
    })


# ---------------------------------------------------------------------------
# API: notas por usuário
# ---------------------------------------------------------------------------
class NotesRequest(BaseModel):
    notes: list = []
    user_email: str = ""


@app.get("/odysseus/api/notes", summary="Carrega notas do usuário")
async def get_notes(
    x_forwarded_email: Optional[str] = Header(None),
    user_email: str = "",
):
    email = _resolve_user_email(x_forwarded_email, user_email)
    try:
        notes = _read_notes_from_volume(email)
        return JSONResponse({"user_email": email, "notes": notes})
    except Exception as exc:
        logger.exception("Erro ao carregar notas de %s", email)
        return JSONResponse(
            {"user_email": email, "notes": [], "error": str(exc)},
            status_code=500,
        )


@app.put("/odysseus/api/notes", summary="Salva notas do usuário")
async def save_notes(
    body: NotesRequest,
    x_forwarded_email: Optional[str] = Header(None),
):
    email = _resolve_user_email(x_forwarded_email, body.user_email)
    try:
        notes = body.notes if isinstance(body.notes, list) else []
        _write_notes_to_volume(email, notes)
        return JSONResponse({"ok": True, "user_email": email, "notes": notes})
    except Exception as exc:
        logger.exception("Erro ao salvar notas de %s", email)
        return JSONResponse(
            {"ok": False, "user_email": email, "error": str(exc)},
            status_code=500,
        )


# ===========================================================================
# API: MEMORY — per-user persistent memory
# ===========================================================================
class MemoryAddRequest(BaseModel):
    text: str
    category: str = "fact"
    source: str = "user"
    session_id: Optional[str] = None
    user_email: str = ""


class MemoryUpdateRequest(BaseModel):
    text: Optional[str] = None
    category: Optional[str] = None
    user_email: str = ""


class MemoryRecallRequest(BaseModel):
    query: str
    threshold: float = 0.15
    limit: int = 10
    user_email: str = ""


class MemoryBulkRequest(BaseModel):
    memories: list = []
    user_email: str = ""


@app.get("/odysseus/api/memory", summary="Lista memórias do usuário")
async def get_memories(
    x_forwarded_email: Optional[str] = Header(None),
    user_email: str = "",
    category: str = "",
):
    """Retorna todas as memórias do usuário, opcionalmente filtradas por categoria."""
    email = _resolve_user_email(x_forwarded_email, user_email)
    try:
        memories = _load_memories(email)
        if category:
            memories = [m for m in memories if m.get("category") == category]
        return JSONResponse({
            "user_email": email,
            "total": len(memories),
            "categories": MEMORY_CATEGORIES,
            "memories": memories,
        })
    except Exception as exc:
        logger.exception("Erro ao carregar memórias de %s", email)
        return JSONResponse(
            {"user_email": email, "memories": [], "error": str(exc)},
            status_code=500,
        )


@app.post("/odysseus/api/memory", summary="Adiciona uma memória")
async def add_memory(
    body: MemoryAddRequest,
    x_forwarded_email: Optional[str] = Header(None),
):
    """Adiciona uma nova entrada de memória para o usuário."""
    email = _resolve_user_email(x_forwarded_email, body.user_email)
    try:
        memories = _load_memories(email)
        entry = _validate_memory_entry({
            "id": str(uuid.uuid4()),
            "text": body.text.strip(),
            "category": body.category if body.category in MEMORY_CATEGORIES else "fact",
            "source": body.source,
            "timestamp": int(time.time()),
            "session_id": body.session_id,
            "uses": 0,
        })
        memories.append(entry)
        _save_memories(email, memories)
        return JSONResponse({"ok": True, "memory": entry, "total": len(memories)})
    except Exception as exc:
        logger.exception("Erro ao adicionar memória para %s", email)
        return JSONResponse({"ok": False, "error": str(exc)}, status_code=500)


@app.put("/odysseus/api/memory/{memory_id}", summary="Atualiza uma memória")
async def update_memory(
    memory_id: str,
    body: MemoryUpdateRequest,
    x_forwarded_email: Optional[str] = Header(None),
):
    """Atualiza texto ou categoria de uma memória existente."""
    email = _resolve_user_email(x_forwarded_email, body.user_email)
    try:
        memories = _load_memories(email)
        found = None
        for mem in memories:
            if mem.get("id") == memory_id:
                found = mem
                break
        if not found:
            raise HTTPException(status_code=404, detail="Memory not found")

        if body.text is not None:
            found["text"] = body.text.strip()
        if body.category is not None and body.category in MEMORY_CATEGORIES:
            found["category"] = body.category

        _save_memories(email, memories)
        return JSONResponse({"ok": True, "memory": found})
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Erro ao atualizar memória %s", memory_id)
        return JSONResponse({"ok": False, "error": str(exc)}, status_code=500)


@app.delete("/odysseus/api/memory/{memory_id}", summary="Remove uma memória")
async def delete_memory(
    memory_id: str,
    x_forwarded_email: Optional[str] = Header(None),
    user_email: str = "",
):
    """Remove uma memória por ID."""
    email = _resolve_user_email(x_forwarded_email, user_email)
    try:
        memories = _load_memories(email)
        before = len(memories)
        memories = [m for m in memories if m.get("id") != memory_id]
        if len(memories) == before:
            raise HTTPException(status_code=404, detail="Memory not found")
        _save_memories(email, memories)
        return JSONResponse({"ok": True, "total": len(memories)})
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Erro ao deletar memória %s", memory_id)
        return JSONResponse({"ok": False, "error": str(exc)}, status_code=500)


@app.post("/odysseus/api/memory/recall", summary="Busca memórias relevantes")
async def recall_memories(
    body: MemoryRecallRequest,
    x_forwarded_email: Optional[str] = Header(None),
):
    """Retorna memórias relevantes para um query (usado pelo agente antes de responder)."""
    email = _resolve_user_email(x_forwarded_email, body.user_email)
    try:
        memories = _load_memories(email)
        relevant = _get_relevant_memories(body.query, memories, body.threshold, body.limit)

        # Incrementa contador de uso
        if relevant:
            relevant_ids = {m["id"] for m in relevant}
            for mem in memories:
                if mem.get("id") in relevant_ids:
                    mem["uses"] = mem.get("uses", 0) + 1
            _save_memories(email, memories)

        return JSONResponse({
            "user_email": email,
            "query": body.query,
            "total_memories": len(memories),
            "relevant_count": len(relevant),
            "memories": relevant,
        })
    except Exception as exc:
        logger.exception("Erro no recall de memórias para %s", email)
        return JSONResponse({"memories": [], "error": str(exc)}, status_code=500)


@app.put("/odysseus/api/memory", summary="Salva memórias em bulk")
async def save_memories_bulk(
    body: MemoryBulkRequest,
    x_forwarded_email: Optional[str] = Header(None),
):
    """Salva/substitui todas as memórias do usuário (usado para sync do frontend)."""
    email = _resolve_user_email(x_forwarded_email, body.user_email)
    try:
        memories = [_validate_memory_entry(m) for m in body.memories if isinstance(m, dict)]
        _save_memories(email, memories)
        return JSONResponse({"ok": True, "user_email": email, "total": len(memories)})
    except Exception as exc:
        logger.exception("Erro ao salvar memórias em bulk para %s", email)
        return JSONResponse({"ok": False, "error": str(exc)}, status_code=500)


# ===========================================================================
# Chat API reestruturado: start + poll (substitui o SSE de longa duração)
#
# Em vez de manter uma única conexão aberta durante todo o processamento:
#   1. POST /start  -> dispara o processamento em background, retorna job_id
#      imediatamente (resposta rápida, sempre dentro da janela de sessão)
#   2. GET  /poll    -> requisição curta e nova a cada 1.5s, busca só os
#      eventos novos desde o último índice recebido pelo cliente
#
# Cada requisição de polling é curta o suficiente para nunca esbarrar no
# timeout de sessão do proxy, não importa quanto tempo a tool leve no backend.
#
# IMPORTANTE — pressupõe instância única (sem múltiplas réplicas/workers).
# O job store é um dict em memória do processo; com múltiplas réplicas, o
# polling poderia cair num worker diferente do que iniciou o job e não
# encontrar nada. Se no futuro isso mudar, trocar o dict por Redis/DB.
# ===========================================================================

import asyncio
import logging
import threading
import time
import uuid as _uuid
from typing import Any

from fastapi import HTTPException
from pydantic import BaseModel

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Job store em memória
# ---------------------------------------------------------------------------
# Estrutura por job_id:
#   {
#     "events": [ {...}, {...}, ... ],  # lista append-only de eventos
#     "done": bool,                      # True quando stream_agent terminou
#     "error": str | None,               # mensagem se a thread explodiu
#     "created_at": float,               # epoch seconds, para limpeza (TTL)
#     "last_polled_at": float,           # epoch seconds, última leitura
#   }
#
# Escrita: só a thread de background (via _run_job) faz .append() na lista.
# Leitura: os endpoints /poll fazem slicing (events[since:]). Em CPython,
# list.append() e slicing são operações atômicas sob o GIL — seguro para
# um único processo sem lock explícito.

JOBS: dict[str, dict[str, Any]] = {}
_JOBS_LOCK = threading.Lock()  # protege apenas create/delete do dict em si

JOB_TTL_SECONDS = 15 * 60       # jobs concluídos são varridos após 15 min
JOB_MAX_AGE_SECONDS = 30 * 60   # limite absoluto de segurança (mesmo sem done)


def _sweep_old_jobs() -> None:
    """Remove jobs antigos para não vazar memória. Chamado a cada start/poll."""
    now = time.time()
    with _JOBS_LOCK:
        stale_ids = [
            jid for jid, job in JOBS.items()
            if (job["done"] and now - job["created_at"] > JOB_TTL_SECONDS)
            or (now - job["created_at"] > JOB_MAX_AGE_SECONDS)
        ]
        for jid in stale_ids:
            del JOBS[jid]
    if stale_ids:
        logger.info("job_sweep removidos=%d restantes=%d", len(stale_ids), len(JOBS))


def _run_job(job_id: str, messages: list, session_id: str, user_email: str) -> None:
    """Roda stream_agent() numa thread e vai empilhando eventos no job store.

    Esta função substitui o antigo `_run_sync` do endpoint SSE — mesma
    ideia, mas em vez de enfileirar num asyncio.Queue consumido por uma
    única conexão aberta, escreve numa lista lida por polls sucessivos.
    """
    job = JOBS[job_id]
    try:
        for event in stream_agent(messages, session_id, user_email):
            job["events"].append(event)
    except Exception as exc:
        logger.exception("Erro no stream_agent (job=%s)", job_id)
        job["events"].append({"type": "error", "message": str(exc)})
        job["error"] = str(exc)
    finally:
        job["events"].append({"type": "stream_end"})
        job["done"] = True
        logger.info("job_done job=%s total_events=%d", job_id, len(job["events"]))


# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------
class ChatStartRequest(BaseModel):
    message: str
    session_id: str
    user_email: str
    history: list = []


class ChatStartResponse(BaseModel):
    job_id: str


class ChatPollResponse(BaseModel):
    events: list
    next_since: int
    done: bool


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------
@app.post("/odysseus/api/chat/start", response_model=ChatStartResponse, summary="Inicia o processamento do chat em background")
async def chat_start(body: ChatStartRequest):
    """
    Dispara o processamento da mensagem em background e retorna um job_id
    imediatamente. O cliente deve consultar GET /odysseus/api/chat/poll
    repetidamente para receber os eventos conforme forem gerados.
    """
    _sweep_old_jobs()

    job_id = str(_uuid.uuid4())
    messages = list(body.history) + [{"role": "user", "content": body.message}]

    JOBS[job_id] = {
        "events": [],
        "done": False,
        "error": None,
        "created_at": time.time(),
        "last_polled_at": time.time(),
    }

    threading.Thread(
        target=_run_job,
        args=(job_id, messages, body.session_id, body.user_email),
        daemon=True,
    ).start()

    logger.info("job_start job=%s session=%s user=%s", job_id, body.session_id, body.user_email)
    return ChatStartResponse(job_id=job_id)


@app.get("/odysseus/api/chat/poll", response_model=ChatPollResponse, summary="Consulta eventos novos de um job de chat")
async def chat_poll(job_id: str, since: int = 0):
    """
    Retorna os eventos gerados desde o índice `since` (exclusivo).
    O cliente deve guardar `next_since` e usá-lo na próxima chamada.

    Requisição curta e barata — pode (e deve) ser chamada repetidamente
    em intervalo curto (ex: 1.5s) até `done=true`.
    """
    _sweep_old_jobs()

    job = JOBS.get(job_id)
    if job is None:
        # Job não existe mais (varrido por TTL) ou nunca existiu.
        raise HTTPException(status_code=404, detail="job_id não encontrado ou expirado")

    job["last_polled_at"] = time.time()

    # Snapshot da lista até o tamanho atual — evita ler um evento sendo
    # escrito no exato momento do slicing (append é atômico, mas o valor
    # de len() pode mudar entre a leitura e o slice; fixamos localmente).
    all_events = job["events"]
    total = len(all_events)
    new_events = all_events[since:total]

    return ChatPollResponse(events=new_events, next_since=total, done=job["done"])


@app.post("/odysseus/api/chat/cancel", summary="Cancela/descarta um job em andamento")
async def chat_cancel(job_id: str):
    """
    Remove o job do store. Não interrompe a thread em execução no servidor
    (stream_agent não tem um mecanismo de cancelamento cooperativo hoje),
    mas o cliente para de receber/exibir os eventos dali em diante.
    """
    with _JOBS_LOCK:
        existed = JOBS.pop(job_id, None) is not None
    return {"cancelled": existed}

# ---------------------------------------------------------------------------
# API: MLflow Trace — persiste combined_content no histórico
# ---------------------------------------------------------------------------
class LogTraceRequest(BaseModel):
    content: str        # combined_content (sub-agentes + síntese final)
    session_id: str
    user_email: str
    messages: list = [] # [{role, content}, ...]
    user_input: str = ""  # mensagem completa do user com documento inline


@app.post("/odysseus/api/log_trace", summary="Persiste combined_content no MLflow")
async def log_trace(body: LogTraceRequest):
    """
    Porta de _log_combined_trace (streamlit_ui/app.py) para a Odysseus UI.

    Cria um trace MLflow client-side com o combined_content completo,
    incluindo as respostas dos sub-agentes + síntese final do orquestrador.
    Isso garante que o histórico de conversas (via get_session_messages) contenha
    o conteúdo rico ao invés de apenas a resposta bruta do endpoint.
    """
    trace_id_holder: dict = {}
    try:
        mlflow.set_tracking_uri("databricks")
        mlflow.set_experiment(experiment_id=MLFLOW_EXPERIMENT_ID_SUPERVISOR)

        @mlflow.trace(name="chat_turn_combined")
        def _trace_fn(input, custom_inputs):  # noqa: A002
            mlflow.update_current_trace(
                session_id=body.session_id,
                user=body.user_email,
            )
            span = mlflow.get_current_active_span()
            if span:
                tid = (
                    getattr(span, "request_id", None)
                    or getattr(span, "trace_id", None)
                )
                if tid:
                    trace_id_holder["trace_id"] = tid
            return {"final_response": body.content}

        # Filtra só turnos user/assistant
        input_msgs = [
            {"role": m["role"], "content": m.get("content", "")}
            for m in body.messages
            if m.get("role") in ("user", "assistant")
        ]

        # Se user_input foi enviado (com documento inline), usa como content
        # da última mensagem do user — garante que o trace tenha o documento
        # independente de cache do browser no JS
        if body.user_input:
            for msg in reversed(input_msgs):
                if msg["role"] == "user":
                    msg["content"] = body.user_input
                    break

        _trace_fn(
            input=input_msgs,
            custom_inputs={"session_id": body.session_id, "user_email": body.user_email},
        )

        return JSONResponse({
            "ok": True,
            "trace_id": trace_id_holder.get("trace_id"),
        })

    except Exception as exc:
        logger.warning("Erro ao logar trace MLflow: %s", exc)
        return JSONResponse({"ok": False, "error": str(exc)})

class FeedbackRequest(BaseModel):
    trace_id: str
    score: str          # "👍" ou "👎"
    rationale: str = ""
    user_email: str = ""

@app.post("/odysseus/api/feedback", summary="Salva feedback do usuário no MLflow")
async def log_feedback(body: FeedbackRequest):
    score_map = {"👍": 1.0, "👎": 0.0}
    score_value = score_map.get(body.score, 0.5)
    rationale_text = body.rationale.replace('"', "'") or None
    try:
        mlflow.set_tracking_uri("databricks")
        mlflow.set_experiment(experiment_id=MLFLOW_EXPERIMENT_ID_SUPERVISOR)
        if body.trace_id:
            mlflow.log_feedback(
                trace_id=body.trace_id,
                name="user_satisfaction",
                value=score_value,
                rationale=rationale_text,
                source=AssessmentSource(
                    source_type=AssessmentSourceType.HUMAN,
                    source_id=body.user_email,
                ),
            )
        return JSONResponse({"ok": True})
    except Exception as exc:
        logger.warning("Erro ao salvar feedback: %s", exc)
        return JSONResponse({"ok": False, "error": str(exc)})
    

    
# ---------------------------------------------------------------------------
# API: Histórico de conversas
# ---------------------------------------------------------------------------
@app.get("/odysseus/api/history", summary="Lista conversas do usuário")
async def history(user_email: str = ""):
    """Busca conversas via MLflow traces (mesmo mecanismo do Streamlit)."""
    try:
        df = get_conversations(user_email)
        if df.empty:
            return JSONResponse({"conversations": []})
        records = df.to_dict(orient="records")
        return JSONResponse({"conversations": records})
    except Exception as exc:
        logger.exception("Erro ao buscar histórico")
        return JSONResponse({"conversations": [], "error": str(exc)})


@app.get("/odysseus/api/session/{session_id}", summary="Mensagens de uma sessão")
async def session(session_id: str):
    """Retorna todos os turns (user + assistant) de uma sessão."""
    try:
        turns = get_session_messages(session_id)
        return JSONResponse({"messages": turns})
    except Exception as exc:
        logger.exception("Erro ao buscar sessão %s", session_id)
        return JSONResponse({"messages": [], "error": str(exc)})


# ---------------------------------------------------------------------------
# API: Upload de arquivos (PDFs e CSVs pequenos)
# ---------------------------------------------------------------------------
_ALLOWED_UPLOAD_EXTENSIONS = {".docx",".pdf", ".csv"}
_MAX_CSV_SIZE_BYTES = 50 * 1024  # 50 kB — apenas CSVs pequenos


@app.post("/odysseus/api/upload", summary="Upload de PDFs (OCR) e CSVs pequenos")
async def upload(files: list[UploadFile] = File(...)):
    """
    Salva PDFs/CSVs no Volume Databricks.

    PDFs: extrai texto via Azure OCR.
    CSVs: lê o conteúdo diretamente como texto (sem OCR), limitado a
    arquivos pequenos (_MAX_CSV_SIZE_BYTES).

    Retorna o texto para ser incluído na mensagem do chat.
    """
    try:
        from databricks.sdk import WorkspaceClient
        wc = WorkspaceClient()

        # Adaptador: lê os bytes uma vez e expõe interface .read() + .name
        class _FileWrapper:
            def __init__(self, upload_file: UploadFile, data: bytes):
                self.name = upload_file.filename
                self._data = data

            def read(self):
                return self._data

        wrapped = []
        rejected = []
        for f in files:
            data = await f.read()
            ext = Path(f.filename or "").suffix.lower()

            if ext not in _ALLOWED_UPLOAD_EXTENSIONS:
                rejected.append({
                    "name": f.filename,
                    "error": f"Tipo de arquivo não suportado ({ext or 'sem extensão'}). Use PDF ou CSV.",
                })
                continue

            if ext == ".csv" and len(data) > _MAX_CSV_SIZE_BYTES:
                rejected.append({
                    "name": f.filename,
                    "error": (
                        f"CSV muito grande ({len(data) / 1024:.0f} KB). "
                        f"Limite: {_MAX_CSV_SIZE_BYTES // 1024} KB."
                    ),
                })
                continue

            wrapped.append(_FileWrapper(f, data))

        # Salva no Volume e calcula hashes (reutiliza lógica existente)
        result = process_uploads(wrapped, wc) if wrapped else {"files": [], "hashs_imprimir": ""}

        # Extrai texto: OCR para PDFs, leitura direta (utf-8) para CSVs
        texts = []
        for fw, item in zip(wrapped, result["files"]):
            ext = Path(fw.name or "").suffix.lower()
            try:
                if ext == ".csv":
                    text = fw._data.decode("utf-8", errors="replace")
                elif ext in _ALLOWED_UPLOAD_EXTENSIONS:
                    text = parse_document(item["file_path"], fw._data)
                else:
                    text = "Extensão não suportada"
            except Exception:
                text = ""
            texts.append({
                "name": fw.name,
                "text": text,
                "file_path": item["file_path"],
                "hash": item.get("hash", ""),
            })

        return JSONResponse({
            "files": texts,
            "hashs_imprimir": result["hashs_imprimir"],
            "rejected": rejected,
        })

    except Exception as exc:
        logger.exception("Erro no upload")
        return JSONResponse(
            {"files": [], "hashs_imprimir": "", "error": str(exc)},
            status_code=500,
        )


# ---------------------------------------------------------------------------
# API: Export para DOCX
# ---------------------------------------------------------------------------
class ExportRequest(BaseModel):
    content: str                       # Markdown da resposta / documento
    modelo: str = "auto"               # auto | parecer | due_diligence | generico | sem_modelo
    campos: dict = Field(default_factory=dict)  # data, classificacao, sumula, anexos, assinatura_1...
    nome_arquivo: str = ""
    user_email: str = ""


class ExportCheckRequest(BaseModel):
    content: str
    modelo: str = "auto"


@app.get("/odysseus/api/export/modelos", summary="Modelos Word disponíveis")
async def export_modelos():
    return JSONResponse({"modelos": listar_modelos()})


@app.post("/odysseus/api/export/verificar", summary="Pré-checagem do texto para o modelo")
async def export_verificar(body: ExportCheckRequest):
    try:
        return JSONResponse(verificar_texto(body.content, body.modelo))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/odysseus/api/export", summary="Exporta resposta para DOCX")
async def export_docx(
    body: ExportRequest,
    x_forwarded_email: Optional[str] = Header(None),
):
    """Converte o markdown para Word usando o modelo escolhido (ou detectado)."""
    from urllib.parse import quote
    analista = body.campos.get("analista") or _resolve_user_email(x_forwarded_email, body.user_email)
    try:
        docx_bytes, info = gerar_docx_detalhado(
            body.content, modelo=body.modelo, campos=body.campos, analista=analista,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        logger.exception("Erro ao gerar DOCX")
        raise HTTPException(status_code=500, detail=str(exc))

    nome = (body.nome_arquivo or info["modelo"]).strip() or "documento"
    if not nome.lower().endswith(".docx"):
        nome += ".docx"
    nome_ascii = re.sub(r"[^A-Za-z0-9._-]+", "_", nome) or "documento.docx"
    return StreamingResponse(
        BytesIO(docx_bytes),
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        headers={
            "Content-Disposition": f"attachment; filename={nome_ascii}; filename*=UTF-8''{quote(nome)}",
            "X-Docx-Modelo": info["modelo"],
            "X-Docx-Avisos": quote(json.dumps(info["avisos"], ensure_ascii=False)),
        },
    )
