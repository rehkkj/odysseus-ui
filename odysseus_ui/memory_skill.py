import re
import time
import uuid
from typing import Optional
from pathlib import Path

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

# ===========================================================================
# MEMORY SYSTEM — Persistente por usuário
# ===========================================================================
# Armazena fatos, preferências, contexto aprendido pelo agente ao longo das
# conversas. Arquivo: /Volumes/.../memory/{user}.json
#
# Categorias: fact, identity, preference, contact, project, goal, task
# Fontes: user (explícito), agent (extraído automaticamente), imported
# ===========================================================================

MEMORY_CATEGORIES = ["fact", "identity", "preference", "contact", "project", "goal", "task"]


def _memory_file_path(user_email: str) -> str:
    return f"{_MEMORY_DIR}/{_safe_filename(user_email)}.json"


def _load_memories(user_email: str) -> list:
    """Carrega todas as memórias do usuário."""
    path = _memory_file_path(user_email)
    payload = _volume_read_json(path)
    if payload is None:
        return []
    if isinstance(payload, dict):
        entries = payload.get("memories", [])
        return entries if isinstance(entries, list) else []
    return payload if isinstance(payload, list) else []


def _save_memories(user_email: str, memories: list) -> None:
    """Persiste memórias do usuário no Volume."""
    path = _memory_file_path(user_email)
    payload = {
        "user_email": user_email,
        "updated_at": int(time.time() * 1000),
        "total": len(memories),
        "memories": memories,
    }
    _volume_write_json(path, payload, ensure_dir=_MEMORY_DIR)


def _validate_memory_entry(entry: dict) -> dict:
    """Garante que uma entrada de memória tem todos os campos obrigatórios."""
    if "id" not in entry:
        entry["id"] = str(uuid.uuid4())
    if "timestamp" not in entry:
        entry["timestamp"] = int(time.time())
    if "source" not in entry:
        entry["source"] = "user"
    if "category" not in entry:
        entry["category"] = "fact"
    if "uses" not in entry:
        entry["uses"] = 0
    if "text" not in entry:
        entry["text"] = ""
    return entry


def _get_relevant_memories(query: str, memories: list, threshold: float = 0.15, limit: int = 10) -> list:
    """Busca memórias relevantes para um query usando Jaccard similarity."""
    if not query or not memories:
        return []

    query_tokens = set(w.strip(".,!?\";:()[]") for w in query.lower().split() if len(w) > 1)
    if not query_tokens:
        return []

    scored = []
    for mem in memories:
        text = mem.get("text", "")
        mem_tokens = set(w.strip(".,!?\";:()[]") for w in text.lower().split() if len(w) > 1)
        if not mem_tokens:
            continue
        intersection = query_tokens & mem_tokens
        union = query_tokens | mem_tokens
        score = len(intersection) / len(union) if union else 0.0
        if score >= threshold:
            scored.append((score, mem))

    scored.sort(key=lambda x: x[0], reverse=True)
    return [item[1] for item in scored[:limit]]


# ===========================================================================
# SKILLS SYSTEM — Self-Evolving
# ===========================================================================
# Skills são arquivos SKILL.md com frontmatter YAML + body markdown estruturado.
# Armazenados em: /Volumes/.../skills/{category}/{slug}/SKILL.md
#
# Ciclo de vida: draft → published → refined
# O agente pode criar, refinar e reutilizar skills ao longo do tempo.
# ===========================================================================

_SLUG_RE = re.compile(r"[^a-z0-9]+")


def _slugify(text: str, fallback: str = "skill") -> str:
    """Converte texto em slug kebab-case para nome de diretório."""
    s = str(text or "").strip().lower()
    s = _SLUG_RE.sub("-", s).strip("-")
    return (s or fallback)[:60]


def _skill_dir_path(category: str, name: str) -> str:
    cat = _slugify(category or "general", fallback="general")
    nm = _slugify(name, fallback="skill")
    return f"{_SKILLS_DIR}/{cat}/{nm}"


def _skill_file_path(category: str, name: str) -> str:
    return f"{_skill_dir_path(category, name)}/SKILL.md"


def _parse_skill_frontmatter(text: str) -> dict:
    """Parse YAML frontmatter de um SKILL.md (subset simplificado)."""
    fm = {}
    if not text.startswith("---"):
        return fm, text

    parts = text.split("---", 2)
    if len(parts) < 3:
        return fm, text

    yaml_block = parts[1].strip()
    body = parts[2].strip()

    for line in yaml_block.split("\n"):
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        match = re.match(r"^([a-z_][a-z0-9_]*):\s*(.*)$", line, re.IGNORECASE)
        if match:
            key = match.group(1).lower()
            val = match.group(2).strip()
            # Parse inline lists [a, b, c]
            if val.startswith("[") and val.endswith("]"):
                inner = val[1:-1].strip()
                fm[key] = [v.strip().strip("'\"") for v in inner.split(",") if v.strip()] if inner else []
            elif val.lower() in ("true", "yes"):
                fm[key] = True
            elif val.lower() in ("false", "no"):
                fm[key] = False
            elif val.lower() in ("null", "none", "~", ""):
                fm[key] = None
            else:
                # Try number
                try:
                    fm[key] = float(val) if "." in val else int(val)
                except ValueError:
                    fm[key] = val.strip("'\"") if val.startswith(("'", '"')) else val

    return fm, body


def _parse_skill_body(body: str) -> dict:
    """Parse o body markdown de um SKILL.md em seções estruturadas."""
    sections = {
        "when_to_use": "",
        "procedure": [],
        "pitfalls": [],
        "verification": [],
        "body_extra": "",
    }

    current_section = None
    current_lines = []
    extra_lines = []

    section_map = {
        "when to use": "when_to_use",
        "procedure": "procedure",
        "pitfalls": "pitfalls",
        "verification": "verification",
    }

    for line in body.split("\n"):
        heading_match = re.match(r"^##\s+(.+)$", line)
        if heading_match:
            # Salva seção anterior
            if current_section == "when_to_use":
                sections["when_to_use"] = "\n".join(current_lines).strip()
            elif current_section in ("procedure", "pitfalls", "verification"):
                items = []
                for l in current_lines:
                    l = l.strip()
                    if re.match(r"^(\d+\.\s+|[-*•]\s+)", l):
                        items.append(re.sub(r"^(\d+\.\s+|[-*•]\s+)", "", l).strip())
                    elif l and items:
                        items[-1] += " " + l
                    elif l:
                        items.append(l)
                sections[current_section] = items
            elif current_section is None and current_lines:
                extra_lines.extend(current_lines)

            # Nova seção
            heading_text = heading_match.group(1).strip().lower()
            current_section = section_map.get(heading_text)
            current_lines = []
        else:
            current_lines.append(line)

    # Última seção
    if current_section == "when_to_use":
        sections["when_to_use"] = "\n".join(current_lines).strip()
    elif current_section in ("procedure", "pitfalls", "verification"):
        items = []
        for l in current_lines:
            l = l.strip()
            if re.match(r"^(\d+\.\s+|[-*•]\s+)", l):
                items.append(re.sub(r"^(\d+\.\s+|[-*•]\s+)", "", l).strip())
            elif l and items:
                items[-1] += " " + l
            elif l:
                items.append(l)
        sections[current_section] = items
    elif current_section is None:
        extra_lines.extend(current_lines)

    if extra_lines:
        sections["body_extra"] = "\n".join(extra_lines).strip()

    return sections


def _skill_to_dict(fm: dict, body_sections: dict, path: str = "") -> dict:
    """Monta um dict completo de skill a partir do frontmatter + body."""
    return {
        "name": fm.get("name", ""),
        "description": fm.get("description", ""),
        "version": fm.get("version", "1.0.0"),
        "category": fm.get("category", "general"),
        "tags": fm.get("tags", []),
        "platforms": fm.get("platforms", []),
        "requires_toolsets": fm.get("requires_toolsets", []),
        "fallback_for_toolsets": fm.get("fallback_for_toolsets", []),
        "status": fm.get("status", "draft"),
        "confidence": fm.get("confidence", 0.8),
        "source": fm.get("source", "learned"),
        "owner": fm.get("owner", ""),
        "teacher_model": fm.get("teacher_model"),
        "created": fm.get("created", ""),
        "when_to_use": body_sections.get("when_to_use", ""),
        "procedure": body_sections.get("procedure", []),
        "pitfalls": body_sections.get("pitfalls", []),
        "verification": body_sections.get("verification", []),
        "body_extra": body_sections.get("body_extra", ""),
        "path": path,
    }


def _dict_to_skill_md(skill: dict) -> str:
    """Serializa um skill dict para SKILL.md com frontmatter YAML."""
    lines = ["---"]

    def _yaml_val(v):
        if isinstance(v, list):
            return "[" + ", ".join(str(x) for x in v) + "]"
        if isinstance(v, bool):
            return "true" if v else "false"
        if v is None:
            return "null"
        return str(v)

    fm_fields = [
        "name", "description", "version", "category", "tags", "platforms",
        "requires_toolsets", "fallback_for_toolsets", "status", "confidence",
        "source", "owner", "teacher_model", "created",
    ]
    for key in fm_fields:
        val = skill.get(key)
        if val is not None and val != "" and val != []:
            lines.append(f"{key}: {_yaml_val(val)}")

    lines.append("---")
    lines.append("")

    # Body sections
    if skill.get("when_to_use"):
        lines.append("## When to Use")
        lines.append(skill["when_to_use"])
        lines.append("")

    if skill.get("procedure"):
        lines.append("## Procedure")
        for i, step in enumerate(skill["procedure"], 1):
            lines.append(f"{i}. {step}")
        lines.append("")

    if skill.get("pitfalls"):
        lines.append("## Pitfalls")
        for pit in skill["pitfalls"]:
            lines.append(f"- {pit}")
        lines.append("")

    if skill.get("verification"):
        lines.append("## Verification")
        for ver in skill["verification"]:
            lines.append(f"- {ver}")
        lines.append("")

    if skill.get("body_extra"):
        lines.append(skill["body_extra"])
        lines.append("")

    return "\n".join(lines)


def _load_all_skills(owner: Optional[str] = None) -> list:
    """Carrega todos os skills do Volume, opcionalmente filtrados por owner."""
    skills = []
    # Lista categorias (diretórios de primeiro nível)
    categories = _volume_list_dir(_SKILLS_DIR)
    for cat_item in categories:
        cat_name = getattr(cat_item, "name", "") or getattr(cat_item, "path", "").rstrip("/").split("/")[-1]
        if not cat_name or cat_name.startswith("_"):
            continue
        cat_path = f"{_SKILLS_DIR}/{cat_name}"
        # Lista skills dentro da categoria
        skill_items = _volume_list_dir(cat_path)
        for skill_item in skill_items:
            skill_name = getattr(skill_item, "name", "") or getattr(skill_item, "path", "").rstrip("/").split("/")[-1]
            if not skill_name:
                continue
            skill_file = f"{cat_path}/{skill_name}/SKILL.md"
            text = _volume_read_text(skill_file)
            if text is None:
                continue
            fm, body = _parse_skill_frontmatter(text)
            body_sections = _parse_skill_body(body)
            skill_dict = _skill_to_dict(fm, body_sections, path=skill_file)
            # Filtro por owner
            if owner and skill_dict.get("owner") and skill_dict["owner"] != owner:
                continue
            skills.append(skill_dict)
    return skills


def _get_skill_by_name(name: str) -> Optional[dict]:
    """Busca um skill pelo nome (busca em todas as categorias)."""
    slug = _slugify(name)
    categories = _volume_list_dir(_SKILLS_DIR)
    for cat_item in categories:
        cat_name = getattr(cat_item, "name", "") or getattr(cat_item, "path", "").rstrip("/").split("/")[-1]
        if not cat_name or cat_name.startswith("_"):
            continue
        skill_file = f"{_SKILLS_DIR}/{cat_name}/{slug}/SKILL.md"
        text = _volume_read_text(skill_file)
        if text is not None:
            fm, body = _parse_skill_frontmatter(text)
            body_sections = _parse_skill_body(body)
            return _skill_to_dict(fm, body_sections, path=skill_file)
    return None


def _get_relevant_skills(query: str, skills: list, limit: int = 5) -> list:
    """Busca skills relevantes para um query usando tags + when_to_use."""
    if not query or not skills:
        return []

    query_tokens = set(w.strip(".,!?\";:()[]") for w in query.lower().split() if len(w) > 2)
    if not query_tokens:
        return []

    scored = []
    for sk in skills:
        # Combina nome, description, tags, when_to_use para matching
        text_parts = [
            sk.get("name", ""),
            sk.get("description", ""),
            " ".join(sk.get("tags", [])),
            sk.get("when_to_use", ""),
        ]
        combined = " ".join(text_parts).lower()
        sk_tokens = set(w.strip(".,!?\";:()[]") for w in combined.split() if len(w) > 2)
        if not sk_tokens:
            continue
        intersection = query_tokens & sk_tokens
        union = query_tokens | sk_tokens
        score = len(intersection) / len(union) if union else 0.0
        if score > 0.05:
            scored.append((score, sk))

    scored.sort(key=lambda x: x[0], reverse=True)
    return [item[1] for item in scored[:limit]]


