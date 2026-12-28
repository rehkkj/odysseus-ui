import re
import json
from io import BytesIO
from typing import Optional
from pathlib import Path
import time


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

# ---------------------------------------------------------------------------
# Helpers comuns: resolução de usuário + Volume I/O
# ---------------------------------------------------------------------------
def _resolve_user_email(x_forwarded_email: Optional[str], fallback_email: str = "") -> str:
    return (x_forwarded_email or fallback_email or "usuario@cassi.com.br").strip().lower()


def _safe_filename(user_email: str) -> str:
    """Converte email em nome de arquivo seguro."""
    safe_name = re.sub(r"[^a-z0-9._-]+", "_", user_email.strip().lower()).strip("._")
    return safe_name if safe_name else "usuario"


def _get_workspace_client():
    """Lazy import do WorkspaceClient."""
    from databricks.sdk import WorkspaceClient
    return WorkspaceClient()


def _volume_read_json(path: str) -> Optional[dict | list]:
    """Lê um arquivo JSON do Volume. Retorna None se não existir."""
    wc = _get_workspace_client()
    try:
        response = wc.files.download(path)
    except Exception as exc:
        message = str(exc).lower()
        if "not found" in message or "does not exist" in message or "404" in message:
            return None
        raise

    with response.contents as handle:
        raw = handle.read().decode("utf-8")

    if not raw.strip():
        return None
    return json.loads(raw)

def _volume_write_json(path: str, data, ensure_dir: str = None) -> None:
    """Escreve JSON no Volume, criando diretório se necessário."""
    wc = _get_workspace_client()
    if ensure_dir:
        wc.files.create_directory(ensure_dir)
    wc.files.upload(
        path,
        BytesIO(json.dumps(data, ensure_ascii=False, indent=2).encode("utf-8")),
        overwrite=True,
    )


def _volume_write_text(path: str, text: str, ensure_dir: str = None) -> None:
    """Escreve texto (markdown) no Volume."""
    wc = _get_workspace_client()
    if ensure_dir:
        wc.files.create_directory(ensure_dir)
    wc.files.upload(
        path,
        BytesIO(text.encode("utf-8")),
        overwrite=True,
    )


def _volume_read_text(path: str) -> Optional[str]:
    """Lê texto do Volume. Retorna None se não existir."""
    wc = _get_workspace_client()
    try:
        response = wc.files.download(path)
    except Exception as exc:
        message = str(exc).lower()
        if "not found" in message or "does not exist" in message or "404" in message:
            return None
        raise
    with response.contents as handle:
        return handle.read().decode("utf-8")


def _volume_delete(path: str) -> bool:
    """Deleta arquivo do Volume. Retorna True se deletou."""
    wc = _get_workspace_client()
    try:
        wc.files.delete(path)
        return True
    except Exception:
        return False


def _volume_list_dir(path: str) -> list:
    """Lista arquivos/dirs num path do Volume."""
    wc = _get_workspace_client()
    try:
        items = list(wc.files.list_directory_contents(path))
        return items
    except Exception:
        return []
    

# ---------------------------------------------------------------------------
# Helpers: notas por usuário no Volume
# ---------------------------------------------------------------------------
def _notes_file_path(user_email: str) -> str:
    return f"{_NOTES_DIR}/{_safe_filename(user_email)}.json"


def _read_notes_from_volume(user_email: str) -> list:
    path = _notes_file_path(user_email)
    payload = _volume_read_json(path)
    if payload is None:
        return []
    if isinstance(payload, dict):
        notes = payload.get("notes", [])
        return notes if isinstance(notes, list) else []
    return payload if isinstance(payload, list) else []


def _write_notes_to_volume(user_email: str, notes: list) -> None:
    path = _notes_file_path(user_email)
    payload = {
        "user_email": user_email,
        "updated_at": int(time.time() * 1000),
        "notes": notes if isinstance(notes, list) else [],
    }
    _volume_write_json(path, payload, ensure_dir=_NOTES_DIR)


