"""Utilitários canônicos de normalização de telefone e texto para o ROV Core."""

from __future__ import annotations

import re
import unicodedata


def normalize_phone(raw_phone: str) -> str:
    """Normaliza telefones para dígitos canônicos (ex.: 5534999990001)."""
    digits = re.sub(r"\D", "", raw_phone or "")
    if not digits:
        raise ValueError(f'Número de telefone inválido: "{raw_phone}"')
    return digits


def format_e164(raw_phone: str) -> str:
    """Retorna telefone no formato E.164 (+5534...)."""
    digits = normalize_phone(raw_phone)
    return f"+{digits}"


def normalize_text_for_matching(text: str) -> str:
    """Remove acentos, converte para minúsculas e colapsa espaços."""
    nfd = unicodedata.normalize("NFD", text or "")
    no_accents = "".join(ch for ch in nfd if unicodedata.category(ch) != "Mn")
    collapsed = re.sub(r"\s+", " ", no_accents.lower()).strip()
    return collapsed
