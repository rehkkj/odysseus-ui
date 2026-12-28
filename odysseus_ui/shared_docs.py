"""shared_docs.py — Documentos compartilhados com edição conjunta (painel "Documento editável").

Modelo
------
* Acesso: qualquer usuário autenticado no Databricks App que tenha o link pode abrir e editar.
  Somente o dono (quem compartilhou) pode encerrar o compartilhamento.
* Documento "vivo": existe uma única cópia no servidor, com número de revisão (`rev`).
* Co-edição por concorrência otimista: o cliente envia `base_rev`. Se outra pessoa salvou
  antes, a API responde 409 com a versão atual; o navegador faz merge 3-way por blocos
  (parágrafos, títulos, listas, tabelas...) e reenvia.
* Presença (quem está com o documento aberto) fica em memória, alimentada pelo polling.

Persistência
------------
`/Volumes/grcisidata/ml_gen_ai/multiagent/shared_docs/{share_id}.json` (write-through),
com cache em memória como fonte da verdade enquanto o processo está vivo.

Premissa: 1 processo servindo /odysseus (padrão do app). Com vários workers/réplicas,
o cache + lock em memória precisariam ir para um store compartilhado (ex.: Lakebase).

Rotas
-----
POST   /odysseus/api/docs/share                 cria (ou devolve) o compartilhamento
GET    /odysseus/api/docs/shared/{id}           lê (since_rev -> {unchanged: true}) + heartbeat de presença
PUT    /odysseus/api/docs/shared/{id}           salva (409 se base_rev desatualizado)
DELETE /odysseus/api/docs/shared/{id}           encerra o compartilhamento (somente o dono)
GET    /odysseus/docs/{id}                      link público -> abre o SPA com o documento
"""

import logging
import re
import secrets
import threading
import time
from typing import Optional

from fastapi import APIRouter, Header, HTTPException
from pathlib import Path

from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, Field

from odysseus_ui.helpers import (
    _VOLUME_ROOT,
    _resolve_user_email,
    _volume_read_json,
    _volume_write_json,
    _volume_delete,
)

logger = logging.getLogger(__name__)
router = APIRouter(tags=["shared-docs"])

_SHARED_DIR = f"{_VOLUME_ROOT}/shared_docs"
_INDEX_HTML = Path(__file__).parent / "static" / "index.html"
_ID_RE = re.compile(r"^[A-Za-z0-9_-]{8,64}$")
_MAX_HTML_CHARS = 2_000_000
_PRESENCE_TTL_S = 15

_lock = threading.RLock()
_cache: dict = {}            # share_id -> doc
_presence: dict = {}         # share_id -> {client_id: {email, name, last_seen}}
_write_locks: dict = {}      # share_id -> threading.Lock (serializa escritas no Volume)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
def _now_ms() -> int:
    return int(time.time() * 1000)


def _doc_path(share_id: str) -> str:
    return f"{_SHARED_DIR}/{share_id}.json"


def _check_id(share_id: str) -> None:
    if not _ID_RE.match(share_id or ""):
        raise HTTPException(status_code=404, detail="Documento não encontrado")


def _load(share_id: str) -> Optional[dict]:
    """Busca no cache; se não houver, carrega do Volume."""
    with _lock:
        if share_id in _cache:
            return _cache[share_id]
    data = _volume_read_json(_doc_path(share_id))
    if not isinstance(data, dict) or data.get("deleted"):
        return None
    with _lock:
        return _cache.setdefault(share_id, data)


def _persist(share_id: str) -> None:
    """Grava no Volume o estado MAIS RECENTE do cache (escritas fora de ordem não regridem)."""
    with _lock:
        wlock = _write_locks.setdefault(share_id, threading.Lock())
    with wlock:
        with _lock:
            doc = _cache.get(share_id)
            snapshot = dict(doc) if doc else None
        if snapshot is not None:
            _volume_write_json(_doc_path(share_id), snapshot, ensure_dir=_SHARED_DIR)


def _touch_presence(share_id: str, client_id: str, email: str, name: str) -> list:
    now = time.time()
    with _lock:
        people = _presence.setdefault(share_id, {})
        if client_id:
            people[client_id[:64]] = {"email": email, "name": name or email.split("@")[0], "last_seen": now}
        for cid in [c for c, p in people.items() if now - p["last_seen"] > _PRESENCE_TTL_S]:
            del people[cid]
        return [{"client_id": c, "email": p["email"], "name": p["name"]} for c, p in people.items()]


def _public(doc: dict) -> dict:
    return {
        "share_id": doc["share_id"],
        "title": doc.get("title") or "Documento sem título",
        "html": doc.get("html") or "",
        "rev": doc.get("rev", 1),
        "owner": doc.get("owner", ""),
        "created_at": doc.get("created_at"),
        "updated_at": doc.get("updated_at"),
        "updated_by": doc.get("updated_by", ""),
        "url": f"/odysseus/docs/{doc['share_id']}",
    }


# ---------------------------------------------------------------------------
# Modelos
# ---------------------------------------------------------------------------
class ShareRequest(BaseModel):
    title: str = Field("Documento sem título", max_length=300)
    html: str = ""
    share_id: Optional[str] = None


class UpdateRequest(BaseModel):
    base_rev: int
    title: str = Field("Documento sem título", max_length=300)
    html: str
    client_id: str = ""


# ---------------------------------------------------------------------------
# Rotas
# (funções síncronas: o FastAPI as executa no threadpool, pois o I/O no Volume bloqueia)
# ---------------------------------------------------------------------------
@router.post("/odysseus/api/docs/share", summary="Compartilha um documento (edição conjunta)")
def share_doc(
    body: ShareRequest,
    x_forwarded_email: Optional[str] = Header(None),
):
    email = _resolve_user_email(x_forwarded_email)
    if len(body.html) > _MAX_HTML_CHARS:
        raise HTTPException(status_code=413, detail="Documento grande demais para compartilhar")

    # Já compartilhado: devolve o documento vivo atual
    if body.share_id and _ID_RE.match(body.share_id):
        existing = _load(body.share_id)
        if existing:
            return JSONResponse(_public(existing))

    share_id = secrets.token_urlsafe(12)
    now = _now_ms()
    doc = {
        "share_id": share_id,
        "title": (body.title or "Documento sem título").strip(),
        "html": body.html,
        "rev": 1,
        "owner": email,
        "created_at": now,
        "updated_at": now,
        "updated_by": email,
    }
    with _lock:
        _cache[share_id] = doc
    try:
        _persist(share_id)
    except Exception as exc:
        with _lock:
            _cache.pop(share_id, None)
        logger.exception("Erro ao compartilhar documento")
        raise HTTPException(status_code=500, detail=str(exc))
    logger.info("Documento compartilhado %s por %s", share_id, email)
    return JSONResponse(_public(doc), status_code=201)


@router.get("/odysseus/api/docs/shared/{share_id}", summary="Lê documento compartilhado")
def get_shared_doc(
    share_id: str,
    since_rev: Optional[int] = None,
    client_id: str = "",
    x_forwarded_email: Optional[str] = Header(None),
    x_forwarded_preferred_username: Optional[str] = Header(None),
):
    _check_id(share_id)
    doc = _load(share_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Documento não encontrado ou não está mais compartilhado")
    email = _resolve_user_email(x_forwarded_email)
    presence = _touch_presence(share_id, client_id, email, x_forwarded_preferred_username or "")
    with _lock:
        rev = doc.get("rev", 1)
        if since_rev is not None and since_rev >= rev:
            return JSONResponse({"unchanged": True, "rev": rev, "presence": presence})
        payload = _public(doc)
    payload["presence"] = presence
    return JSONResponse(payload)


@router.put("/odysseus/api/docs/shared/{share_id}", summary="Salva documento compartilhado")
def update_shared_doc(
    share_id: str,
    body: UpdateRequest,
    x_forwarded_email: Optional[str] = Header(None),
    x_forwarded_preferred_username: Optional[str] = Header(None),
):
    _check_id(share_id)
    if len(body.html) > _MAX_HTML_CHARS:
        raise HTTPException(status_code=413, detail="Documento grande demais")
    if not _load(share_id):
        raise HTTPException(status_code=404, detail="Documento não encontrado ou não está mais compartilhado")

    email = _resolve_user_email(x_forwarded_email)
    presence = _touch_presence(share_id, body.client_id, email, x_forwarded_preferred_username or "")
    with _lock:
        doc = _cache.get(share_id)
        if doc is None:
            raise HTTPException(status_code=404, detail="Documento não encontrado")
        if body.base_rev != doc.get("rev", 1):
            conflict = _public(doc)
            conflict.update({"conflict": True, "presence": presence})
            return JSONResponse(conflict, status_code=409)
        doc.update({
            "title": (body.title or "Documento sem título").strip(),
            "html": body.html,
            "rev": doc.get("rev", 1) + 1,
            "updated_at": _now_ms(),
            "updated_by": email,
        })
        result = _public(doc)
    try:
        _persist(share_id)
    except Exception:
        # Mantém em memória (outros usuários continuam vendo); a próxima escrita tenta de novo.
        logger.exception("Falha ao gravar documento compartilhado %s no Volume", share_id)
    result["presence"] = presence
    return JSONResponse(result)


@router.delete("/odysseus/api/docs/shared/{share_id}", summary="Encerra o compartilhamento (somente o dono)")
def unshare_doc(
    share_id: str,
    x_forwarded_email: Optional[str] = Header(None),
):
    _check_id(share_id)
    doc = _load(share_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Documento não encontrado")
    email = _resolve_user_email(x_forwarded_email)
    if email != (doc.get("owner") or "").lower():
        raise HTTPException(status_code=403, detail="Somente o dono pode encerrar o compartilhamento")
    with _lock:
        _cache.pop(share_id, None)
        _presence.pop(share_id, None)
    _volume_delete(_doc_path(share_id))
    logger.info("Compartilhamento %s encerrado por %s", share_id, email)
    return JSONResponse({"ok": True})


@router.get("/odysseus/docs/{share_id}", include_in_schema=False)
def open_shared_link(share_id: str):
    """Link copiado pelo usuário: serve o SPA direto neste caminho.

    Não usa redirect: o proxy (server/proxy.py, aiohttp) segue redirects internamente,
    então o navegador nunca veria o `?shared_doc=`. O doc-panel.js lê o ID do próprio path.
    """
    _check_id(share_id)
    return FileResponse(_INDEX_HTML, headers={"Cache-Control": "no-store"})
