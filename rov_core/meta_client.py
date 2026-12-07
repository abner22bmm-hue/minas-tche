"""Cliente oficial da Meta Cloud API (Webhooks, HMAC, Textos, Templates, Mídia em Cache e vCard)."""

from __future__ import annotations

import hashlib
import hmac
import http.client
import json
import logging
import re
import time
import urllib.error
import urllib.request
import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any, Literal, Protocol

from rov_core.config import MediaAsset, MetaCloudConfig
from rov_core.persistence import (
    SQLiteStorage,
    is_media_cache_fresh,
    parse_iso_datetime,
    utc_now_iso,
)
from rov_core.phone import format_e164, normalize_phone

logger = logging.getLogger(__name__)

ALLOWED_IMAGE_MIME_TYPES = {"image/jpeg", "image/png", "image/webp"}
MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024
ALLOWED_CONTACT_PHONE_TYPES = {"CELL", "MAIN", "IPHONE", "HOME", "WORK", "MOBILE"}
ALLOWED_TEXT_FIELDS = {"body", "preview_url"}
ALLOWED_IMAGE_FIELDS = {"id", "link", "caption"}


class MetaPayloadValidationError(ValueError):
    """Erro determinístico lançado antes de enviar payloads fora da especificação Meta Cloud API."""


class MetaConfigurationError(RuntimeError):
    """Erro lançado quando o cliente Live da Meta está sem credenciais reais válidas."""


class MetaAPIError(RuntimeError):
    def __init__(
        self,
        code: int,
        message: str,
        *,
        payload: dict[str, Any] | None = None,
        http_status: int | None = None,
        subcode: int | None = None,
        details: str | None = None,
        retryable: bool = False,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.payload = payload or {}
        self.http_status = http_status
        self.subcode = subcode
        self.details = details
        self.retryable = retryable


@dataclass(slots=True)
class WebhookChallengeResult:
    verified: bool
    status_code: int
    challenge: str | None = None
    reason: str | None = None


@dataclass(slots=True)
class ParsedCustomerMessageEvent:
    kind: Literal["CUSTOMER_MESSAGE"]
    waba_id: str
    phone_number_id: str
    message_id: str
    customer_phone: str
    customer_name: str | None
    text: str
    raw_type: str
    timestamp_iso: str
    referral_source: str | None = None


@dataclass(slots=True)
class ParsedHumanEchoEvent:
    kind: Literal["HUMAN_ECHO"]
    waba_id: str
    phone_number_id: str
    message_id: str
    business_phone: str
    customer_phone: str
    text: str
    timestamp_iso: str


@dataclass(slots=True)
class ParsedStatusEvent:
    kind: Literal["MESSAGE_STATUS"]
    waba_id: str
    phone_number_id: str
    message_id: str
    status: str
    recipient_phone: str
    timestamp_iso: str
    error_codes: list[int] = field(default_factory=list)


ParsedMetaWebhookEvent = ParsedCustomerMessageEvent | ParsedHumanEchoEvent | ParsedStatusEvent


def sanitize_template_param_text(
    text: str,
    *,
    fallback: str = "-",
    max_len: int = 1024,
) -> str:
    """Remove quebras de linha, tabs e 4+ espaços consecutivos exigidos pela Meta (#132018)."""
    cleaned = re.sub(r"[\r\n\t]+", " ", text or "")
    cleaned = re.sub(r" {2,}", " ", cleaned).strip()
    if not cleaned:
        cleaned = fallback
    if len(cleaned) > max_len:
        cleaned = cleaned[:max_len].rstrip()
    return cleaned or fallback


@dataclass(slots=True)
class VCardContact:
    full_name: str
    phone: str
    organization: str = "Lead WhatsApp"
    note: str = ""

    def to_meta_contact_object(self) -> dict[str, Any]:
        digits = normalize_phone(self.phone)
        e164 = format_e164(self.phone)
        cleaned_name = self.full_name.strip()
        parts = cleaned_name.split()
        first_name = parts[0] if parts else "Cliente"
        last_name = " ".join(parts[1:]) if len(parts) > 1 else ""
        name_obj: dict[str, str] = {
            "formatted_name": cleaned_name or e164,
            "first_name": first_name,
        }
        if last_name:
            name_obj["last_name"] = last_name

        contact_obj: dict[str, Any] = {
            "name": name_obj,
            "phones": [{"phone": e164, "type": "CELL", "wa_id": digits}],
        }
        org_name = self.organization.strip()
        if org_name:
            contact_obj["org"] = {"company": org_name}
        return contact_obj

    def to_vcf(self) -> str:
        e164 = format_e164(self.phone)
        name = self.full_name.strip() or e164
        lines = [
            "BEGIN:VCARD",
            "VERSION:3.0",
            f"FN:{name}",
        ]
        if self.organization.strip():
            lines.append(f"ORG:{self.organization.strip()}")
        lines.append(f"TEL;TYPE=CELL:{e164}")
        if self.note:
            lines.append(f"NOTE:{self.note}")
        lines.append("END:VCARD")
        return "\n".join(lines)


def build_text_payload(
    to: str,
    body: str,
    *,
    reply_to_message_id: str | None = None,
    preview_url: bool = False,
) -> dict[str, Any]:
    text_obj: dict[str, Any] = {"body": body}
    if preview_url:
        text_obj["preview_url"] = True
    payload: dict[str, Any] = {
        "messaging_product": "whatsapp",
        "recipient_type": "individual",
        "to": normalize_phone(to),
        "type": "text",
        "text": text_obj,
    }
    if reply_to_message_id:
        payload["context"] = {"message_id": reply_to_message_id}
    return payload


def build_template_payload(
    to: str,
    template_name: str,
    language_code: str,
    components: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    template_obj: dict[str, Any] = {
        "name": template_name,
        "language": {"code": language_code},
    }
    if components:
        template_obj["components"] = components
    return {
        "messaging_product": "whatsapp",
        "recipient_type": "individual",
        "to": normalize_phone(to),
        "type": "template",
        "template": template_obj,
    }


def build_image_payload(
    to: str,
    *,
    media_id: str | None = None,
    image_url: str | None = None,
    caption: str = "",
) -> dict[str, Any]:
    image_obj: dict[str, Any] = {}
    if media_id:
        image_obj["id"] = media_id
    elif image_url:
        image_obj["link"] = image_url
    if caption:
        image_obj["caption"] = caption
    return {
        "messaging_product": "whatsapp",
        "recipient_type": "individual",
        "to": normalize_phone(to),
        "type": "image",
        "image": image_obj,
    }


def build_contacts_payload(to: str, contact: VCardContact) -> dict[str, Any]:
    return {
        "messaging_product": "whatsapp",
        "recipient_type": "individual",
        "to": normalize_phone(to),
        "type": "contacts",
        "contacts": [contact.to_meta_contact_object()],
    }


def build_mark_read_payload(message_id: str) -> dict[str, Any]:
    return {
        "messaging_product": "whatsapp",
        "status": "read",
        "message_id": message_id,
    }


def validate_meta_message_payload(payload: dict[str, Any]) -> None:
    """Valida estritamente o payload contra a especificação oficial da WhatsApp Cloud API."""
    if payload.get("messaging_product") != "whatsapp":
        raise MetaPayloadValidationError('Campo "messaging_product" deve ser "whatsapp".')

    if payload.get("status") == "read":
        msg_id = payload.get("message_id")
        if not isinstance(msg_id, str) or not msg_id.strip():
            raise MetaPayloadValidationError('Payload status="read" exige "message_id" não vazio.')
        return

    if payload.get("recipient_type") not in ("individual", "group"):
        raise MetaPayloadValidationError(
            'Campo "recipient_type" deve ser "individual" ou "group".'
        )

    to_val = payload.get("to")
    if not isinstance(to_val, str) or not re.fullmatch(r"\d{7,20}", to_val):
        raise MetaPayloadValidationError(
            f'Campo "to" inválido para Cloud API (esperado 7-20 dígitos): {to_val!r}'
        )

    msg_type = payload.get("type")
    if msg_type == "text":
        text_obj = payload.get("text")
        if not isinstance(text_obj, dict):
            raise MetaPayloadValidationError('Objeto "text" obrigatório para type="text".')
        extra = set(text_obj.keys()) - ALLOWED_TEXT_FIELDS
        if extra:
            raise MetaPayloadValidationError(f'Campos não permitidos em "text": {sorted(extra)}')
        body = text_obj.get("body")
        if not isinstance(body, str) or not body.strip():
            raise MetaPayloadValidationError('Campo "text.body" deve ser string não vazia.')
        if len(body) > 4096:
            raise MetaPayloadValidationError(
                f'Campo "text.body" excede limite de 4096 caracteres ({len(body)}).'
            )
        return

    if msg_type == "image":
        img_obj = payload.get("image")
        if not isinstance(img_obj, dict):
            raise MetaPayloadValidationError('Objeto "image" obrigatório para type="image".')
        if "view_once" in img_obj:
            raise MetaPayloadValidationError(
                'Campo "image.view_once" não é aceito pela WhatsApp Cloud API (causa HTTP 400 #100).'
            )
        extra = set(img_obj.keys()) - ALLOWED_IMAGE_FIELDS
        if extra:
            raise MetaPayloadValidationError(f'Campos não permitidos em "image": {sorted(extra)}')
        has_id = isinstance(img_obj.get("id"), str) and bool(img_obj["id"].strip())
        has_link = isinstance(img_obj.get("link"), str) and bool(img_obj["link"].strip())
        if has_id == has_link:
            raise MetaPayloadValidationError(
                'Objeto "image" exige exatamente um entre "id" ou "link" (nunca ambos ou nenhum).'
            )
        if has_link and not re.match(r"^https?://\S+$", str(img_obj["link"])):
            raise MetaPayloadValidationError('Campo "image.link" deve ser URL HTTP(S) válida.')
        if "caption" in img_obj:
            cap = img_obj["caption"]
            if not isinstance(cap, str) or not cap:
                raise MetaPayloadValidationError('Campo "image.caption" não pode ser vazio.')
            if len(cap) > 1024:
                raise MetaPayloadValidationError(
                    f'Campo "image.caption" excede limite de 1024 caracteres ({len(cap)}).'
                )
        return

    if msg_type == "template":
        tpl_obj = payload.get("template")
        if not isinstance(tpl_obj, dict):
            raise MetaPayloadValidationError('Objeto "template" obrigatório para type="template".')
        tpl_name = tpl_obj.get("name")
        if not isinstance(tpl_name, str) or not tpl_name.strip():
            raise MetaPayloadValidationError('Campo "template.name" obrigatório.')
        lang = tpl_obj.get("language")
        if not isinstance(lang, dict) or not isinstance(lang.get("code"), str) or not lang["code"].strip():
            raise MetaPayloadValidationError('Campo "template.language.code" obrigatório.')
        components = tpl_obj.get("components")
        if components is not None:
            if not isinstance(components, list):
                raise MetaPayloadValidationError('Campo "template.components" deve ser lista.')
            for comp in components:
                if not isinstance(comp, dict) or comp.get("type") not in ("header", "body", "button"):
                    raise MetaPayloadValidationError(f"Componente de template inválido: {comp!r}")
                params = comp.get("parameters") or []
                if not isinstance(params, list):
                    raise MetaPayloadValidationError('Campo "parameters" de template deve ser lista.')
                for param in params:
                    if not isinstance(param, dict):
                        raise MetaPayloadValidationError("Parâmetro de template inválido.")
                    ptype = param.get("type")
                    if ptype == "text":
                        pval = param.get("text")
                        if not isinstance(pval, str) or not pval.strip():
                            raise MetaPayloadValidationError(
                                "Parâmetro text de template não pode ser vazio."
                            )
                        if len(pval) > 1024:
                            raise MetaPayloadValidationError(
                                "Parâmetro text de template excede 1024 caracteres."
                            )
                        if re.search(r"[\r\n\t]| {4,}", pval):
                            raise MetaPayloadValidationError(
                                "Parâmetro text de template não pode conter \\n, \\t ou 4+ espaços consecutivos (#132018)."
                            )
                    elif ptype == "image":
                        h_img = param.get("image")
                        if not isinstance(h_img, dict) or "view_once" in h_img:
                            raise MetaPayloadValidationError("Header image inválido no template.")
                        h_id = isinstance(h_img.get("id"), str) and bool(h_img["id"].strip())
                        h_link = isinstance(h_img.get("link"), str) and bool(h_img["link"].strip())
                        if h_id == h_link:
                            raise MetaPayloadValidationError(
                                'Header image em template exige exatamente "id" ou "link".'
                            )
        return

    if msg_type == "contacts":
        contacts = payload.get("contacts")
        if not isinstance(contacts, list) or not (1 <= len(contacts) <= 257):
            raise MetaPayloadValidationError('Campo "contacts" deve conter de 1 a 257 contatos.')
        allowed_contact_keys = {"addresses", "birthday", "emails", "name", "org", "phones", "urls"}
        allowed_name_keys = {
            "formatted_name",
            "first_name",
            "last_name",
            "middle_name",
            "prefix",
            "suffix",
        }
        allowed_phone_keys = {"phone", "type", "wa_id"}
        for contact in contacts:
            if not isinstance(contact, dict):
                raise MetaPayloadValidationError("Contato inválido em contacts[].")
            extra_c = set(contact.keys()) - allowed_contact_keys
            if extra_c:
                raise MetaPayloadValidationError(f"Chaves extras não permitidas em contact: {sorted(extra_c)}")
            name_obj = contact.get("name")
            if not isinstance(name_obj, dict):
                raise MetaPayloadValidationError('Contato exige objeto "name".')
            extra_n = set(name_obj.keys()) - allowed_name_keys
            if extra_n:
                raise MetaPayloadValidationError(f"Chaves extras em name: {sorted(extra_n)}")
            formatted_name = name_obj.get("formatted_name")
            if not isinstance(formatted_name, str) or not formatted_name.strip():
                raise MetaPayloadValidationError('Contato exige "name.formatted_name" não vazio.')
            other_names = [
                k for k in ("first_name", "last_name", "middle_name", "prefix", "suffix")
                if isinstance(name_obj.get(k), str) and str(name_obj.get(k)).strip()
            ]
            if not other_names:
                raise MetaPayloadValidationError(
                    'Contato exige ao menos um campo adicional em "name" (ex.: first_name).'
                )
            phones = contact.get("phones")
            if phones is not None:
                if not isinstance(phones, list) or not phones:
                    raise MetaPayloadValidationError('Campo "phones" não pode ser lista vazia.')
                for p in phones:
                    if not isinstance(p, dict):
                        raise MetaPayloadValidationError("Telefone de contato inválido.")
                    extra_p = set(p.keys()) - allowed_phone_keys
                    if extra_p:
                        raise MetaPayloadValidationError(f"Chaves extras em phone: {sorted(extra_p)}")
                    if not isinstance(p.get("phone"), str) or not p["phone"].strip():
                        raise MetaPayloadValidationError('Cada item em "phones" exige campo "phone".')
                    if "type" in p and str(p["type"]).upper() not in ALLOWED_CONTACT_PHONE_TYPES:
                        raise MetaPayloadValidationError(f'Tipo de telefone inválido: {p["type"]!r}')
                    if "wa_id" in p and (
                        not isinstance(p["wa_id"], str) or not re.fullmatch(r"\d{7,20}", p["wa_id"])
                    ):
                        raise MetaPayloadValidationError(f'wa_id inválido: {p["wa_id"]!r}')
        return

    raise MetaPayloadValidationError(f'Tipo de mensagem não suportado: {msg_type!r}')


def verify_webhook_challenge(
    query: dict[str, str | None],
    expected_verify_token: str,
) -> WebhookChallengeResult:
    mode = query.get("hub.mode")
    token = query.get("hub.verify_token")
    challenge = query.get("hub.challenge")

    if (
        mode == "subscribe"
        and isinstance(token, str)
        and isinstance(challenge, str)
        and len(expected_verify_token) > 0
        and hmac.compare_digest(token.encode("utf-8"), expected_verify_token.encode("utf-8"))
    ):
        return WebhookChallengeResult(verified=True, status_code=200, challenge=challenge)

    return WebhookChallengeResult(
        verified=False,
        status_code=403,
        reason="Falha na validação de hub.mode ou hub.verify_token.",
    )


def sign_webhook_payload(raw_body: str | bytes, app_secret: str) -> str:
    body_bytes = raw_body.encode("utf-8") if isinstance(raw_body, str) else raw_body
    digest = hmac.new(app_secret.encode("utf-8"), body_bytes, hashlib.sha256).hexdigest()
    return f"sha256={digest}"


def verify_webhook_signature(
    raw_body: str | bytes,
    signature_header: str | None,
    app_secret: str,
) -> bool:
    if not signature_header or not app_secret or not signature_header.startswith("sha256="):
        return False
    expected = sign_webhook_payload(raw_body, app_secret)
    return hmac.compare_digest(signature_header.encode("utf-8"), expected.encode("utf-8"))


def _unix_to_iso(timestamp: str | int | None) -> str:
    if timestamp is None:
        return utc_now_iso()
    try:
        numeric = float(timestamp)
        if numeric > 0:
            if numeric >= 1e12:
                numeric /= 1000.0
            return datetime.fromtimestamp(numeric, tz=UTC).isoformat()
    except (TypeError, ValueError):
        pass
    return utc_now_iso()


def _extract_inbound_text(msg: dict[str, Any]) -> str:
    msg_type = msg.get("type", "unknown")
    if msg_type == "text":
        return str((msg.get("text") or {}).get("body") or "")
    if msg_type == "interactive":
        interactive = msg.get("interactive") or {}
        if interactive.get("button_reply", {}).get("title"):
            return str(interactive["button_reply"]["title"])
        if interactive.get("list_reply", {}).get("title"):
            return str(interactive["list_reply"]["title"])
    if msg_type == "button":
        return str((msg.get("button") or {}).get("text") or "")
    if msg_type == "image":
        return str((msg.get("image") or {}).get("caption") or "")
    return ""


def parse_meta_webhook_events(payload: dict[str, Any]) -> list[ParsedMetaWebhookEvent]:
    if payload.get("object") != "whatsapp_business_account" or not isinstance(payload.get("entry"), list):
        return []

    events: list[ParsedMetaWebhookEvent] = []
    for entry in payload["entry"]:
        waba_id = str(entry.get("id") or "")
        for change in entry.get("changes") or []:
            field_name = change.get("field")
            value = change.get("value") or {}
            phone_number_id = str((value.get("metadata") or {}).get("phone_number_id") or "")

            if field_name == "messages":
                contact_names: dict[str, str] = {}
                for contact in value.get("contacts") or []:
                    wa_id = contact.get("wa_id")
                    name = (contact.get("profile") or {}).get("name")
                    if wa_id and name:
                        contact_names[normalize_phone(str(wa_id))] = str(name)

                for msg in value.get("messages") or []:
                    if not msg.get("from"):
                        continue
                    customer_phone = normalize_phone(str(msg["from"]))
                    referral = msg.get("referral") or {}
                    referral_source = referral.get("source_type") or referral.get("headline")
                    events.append(
                        ParsedCustomerMessageEvent(
                            kind="CUSTOMER_MESSAGE",
                            waba_id=waba_id,
                            phone_number_id=phone_number_id,
                            message_id=str(msg["id"]),
                            customer_phone=customer_phone,
                            customer_name=contact_names.get(customer_phone),
                            text=_extract_inbound_text(msg),
                            raw_type=str(msg.get("type") or "unknown"),
                            timestamp_iso=_unix_to_iso(msg.get("timestamp")),
                            referral_source=str(referral_source) if referral_source else None,
                        )
                    )

                for status in value.get("statuses") or []:
                    if not status.get("recipient_id"):
                        continue
                    errors = status.get("errors") or []
                    error_codes = [int(e["code"]) for e in errors if "code" in e]
                    events.append(
                        ParsedStatusEvent(
                            kind="MESSAGE_STATUS",
                            waba_id=waba_id,
                            phone_number_id=phone_number_id,
                            message_id=str(status["id"]),
                            status=str(status.get("status") or ""),
                            recipient_phone=normalize_phone(str(status["recipient_id"])),
                            timestamp_iso=_unix_to_iso(status.get("timestamp")),
                            error_codes=error_codes,
                        )
                    )

            elif field_name == "smb_message_echoes":
                for echo in value.get("message_echoes") or []:
                    if not echo.get("from") or not echo.get("to"):
                        continue
                    echo_text = (echo.get("text") or {}).get("body") or "[mensagem sem texto via WhatsApp Business App]"
                    events.append(
                        ParsedHumanEchoEvent(
                            kind="HUMAN_ECHO",
                            waba_id=waba_id,
                            phone_number_id=phone_number_id,
                            message_id=str(echo["id"]),
                            business_phone=normalize_phone(str(echo["from"])),
                            customer_phone=normalize_phone(str(echo["to"])),
                            text=str(echo_text),
                            timestamp_iso=_unix_to_iso(echo.get("timestamp")),
                        )
                    )

    return events


@dataclass(slots=True)
class RecordedOutboundMessage:
    id: str
    to: str
    kind: Literal["TEXT", "TEMPLATE", "IMAGE_VIEW_ONCE", "VCARD"]
    body: str
    template_name: str | None = None
    language_code: str | None = None
    components: list[dict[str, Any]] | None = None
    reply_to_message_id: str | None = None
    media_asset_key: str | None = None
    media_id: str | None = None
    image_url: str | None = None
    view_once: bool = False
    reused_media_cache: bool = False
    vcard_payload: str | None = None
    contacts_payload: list[dict[str, Any]] | None = None
    raw_meta_payload: dict[str, Any] = field(default_factory=dict)
    metadata: dict[str, Any] = field(default_factory=dict)
    sent_at: str = ""


class MetaWhatsAppClient(Protocol):
    def send_text_message(
        self,
        to: str,
        body: str,
        *,
        reply_to_message_id: str | None = None,
        metadata: dict[str, Any] | None = None,
    ) -> dict[str, Any]: ...

    def send_template_message(
        self,
        to: str,
        template_name: str,
        language_code: str,
        components: list[dict[str, Any]] | None = None,
        *,
        rendered_preview_text: str | None = None,
        metadata: dict[str, Any] | None = None,
    ) -> dict[str, Any]: ...

    def send_catalog_image_view_once(
        self,
        to: str,
        asset: MediaAsset,
        *,
        caption: str = "",
        storage: SQLiteStorage | None = None,
        now_iso: str | None = None,
        metadata: dict[str, Any] | None = None,
    ) -> dict[str, Any]: ...

    def send_vcard_contact(
        self,
        to: str,
        contact: VCardContact,
        *,
        metadata: dict[str, Any] | None = None,
    ) -> dict[str, Any]: ...

    def upload_media(self, file_bytes: bytes, *, filename: str, mime_type: str) -> str: ...

    def mark_message_as_read(self, message_id: str) -> None: ...


class MockMetaWhatsAppClient:
    """Cliente Meta Cloud API em memória com validação estrita de schema para dev/testes."""

    def __init__(self, *, media_cache_ttl_days: int = 29) -> None:
        self.sent_messages: list[RecordedOutboundMessage] = []
        self.read_message_ids: list[str] = []
        self.uploaded_media: dict[str, bytes] = {}
        self.media_cache_ttl_days = media_cache_ttl_days
        self._seq = 0
        self._simulated_error_code: int | None = None

    def set_simulated_error(self, error_code: int | None) -> None:
        self._simulated_error_code = error_code

    def _maybe_raise_simulated(self) -> None:
        if self._simulated_error_code is not None:
            code = self._simulated_error_code
            self._simulated_error_code = None
            raise MetaAPIError(code, f"Erro simulado da Meta Graph API ({code})")

    def upload_media(self, file_bytes: bytes, *, filename: str, mime_type: str) -> str:
        self._maybe_raise_simulated()
        if mime_type not in ALLOWED_IMAGE_MIME_TYPES:
            raise MetaPayloadValidationError(f"MIME type não suportado pela Meta: {mime_type}")
        if not file_bytes or len(file_bytes) > MAX_IMAGE_SIZE_BYTES:
            raise MetaPayloadValidationError("Tamanho da imagem fora do limite (1B..5MB).")
        self._seq += 1
        media_id = f"meta.mock.media.{self._seq:06d}"
        self.uploaded_media[media_id] = file_bytes
        return media_id

    def send_text_message(
        self,
        to: str,
        body: str,
        *,
        reply_to_message_id: str | None = None,
        metadata: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        self._maybe_raise_simulated()
        normalized_to = normalize_phone(to)
        payload = build_text_payload(to, body, reply_to_message_id=reply_to_message_id)
        validate_meta_message_payload(payload)

        self._seq += 1
        msg_id = f"wamid.mock.out.{self._seq:06d}"
        self.sent_messages.append(
            RecordedOutboundMessage(
                id=msg_id,
                to=normalized_to,
                kind="TEXT",
                body=body,
                reply_to_message_id=reply_to_message_id,
                raw_meta_payload=payload,
                metadata=metadata or {},
                sent_at=utc_now_iso(),
            )
        )
        return {
            "messaging_product": "whatsapp",
            "contacts": [{"input": to, "wa_id": normalized_to}],
            "messages": [{"id": msg_id}],
        }

    def send_template_message(
        self,
        to: str,
        template_name: str,
        language_code: str,
        components: list[dict[str, Any]] | None = None,
        *,
        rendered_preview_text: str | None = None,
        metadata: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        self._maybe_raise_simulated()
        normalized_to = normalize_phone(to)
        payload = build_template_payload(to, template_name, language_code, components)
        validate_meta_message_payload(payload)

        self._seq += 1
        msg_id = f"wamid.mock.tpl.{self._seq:06d}"
        preview = rendered_preview_text or f"[TEMPLATE:{template_name}]"
        self.sent_messages.append(
            RecordedOutboundMessage(
                id=msg_id,
                to=normalized_to,
                kind="TEMPLATE",
                body=preview,
                template_name=template_name,
                language_code=language_code,
                components=components,
                raw_meta_payload=payload,
                metadata=metadata or {},
                sent_at=utc_now_iso(),
            )
        )
        return {
            "messaging_product": "whatsapp",
            "contacts": [{"input": to, "wa_id": normalized_to}],
            "messages": [{"id": msg_id}],
        }

    def send_catalog_image_view_once(
        self,
        to: str,
        asset: MediaAsset,
        *,
        caption: str = "",
        storage: SQLiteStorage | None = None,
        now_iso: str | None = None,
        metadata: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        self._maybe_raise_simulated()
        normalized_to = normalize_phone(to)
        ts = now_iso or utc_now_iso()
        now_dt = parse_iso_datetime(ts) or datetime.now(UTC)

        cached_row = storage.get_media_cache(asset.asset_key) if storage else None
        if cached_row is not None:
            cached_media_id = (
                str(cached_row["meta_media_id"])
                if is_media_cache_fresh(cached_row, now_dt, self.media_cache_ttl_days)
                else None
            )
        else:
            cached_media_id = asset.meta_media_id

        reused_cache = bool(cached_media_id)
        safe_caption = caption[:1024] if caption else ""
        payload = build_image_payload(
            to,
            media_id=cached_media_id,
            image_url=None if cached_media_id else asset.image_url,
            caption=safe_caption,
        )
        validate_meta_message_payload(payload)

        if storage:
            storage.upsert_media_cache(
                asset_key=asset.asset_key,
                image_url=asset.image_url,
                meta_media_id=cached_media_id,
                mime_type=asset.mime_type,
                view_once=asset.view_once,
                now_iso=ts,
            )
            storage.increment_media_reuse(asset.asset_key)

        self._seq += 1
        msg_id = f"wamid.mock.img.{self._seq:06d}"
        self.sent_messages.append(
            RecordedOutboundMessage(
                id=msg_id,
                to=normalized_to,
                kind="IMAGE_VIEW_ONCE",
                body=safe_caption or asset.caption or asset.title,
                media_asset_key=asset.asset_key,
                media_id=cached_media_id,
                image_url=asset.image_url,
                view_once=asset.view_once,
                reused_media_cache=reused_cache,
                raw_meta_payload=payload,
                metadata=metadata or {},
                sent_at=ts,
            )
        )
        return {
            "messaging_product": "whatsapp",
            "contacts": [{"input": to, "wa_id": normalized_to}],
            "messages": [{"id": msg_id}],
        }

    def send_vcard_contact(
        self,
        to: str,
        contact: VCardContact,
        *,
        metadata: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        self._maybe_raise_simulated()
        normalized_to = normalize_phone(to)
        payload = build_contacts_payload(to, contact)
        validate_meta_message_payload(payload)

        vcf = contact.to_vcf()
        self._seq += 1
        msg_id = f"wamid.mock.vcard.{self._seq:06d}"
        self.sent_messages.append(
            RecordedOutboundMessage(
                id=msg_id,
                to=normalized_to,
                kind="VCARD",
                body=f"[vCard] {contact.full_name} ({format_e164(contact.phone)})",
                vcard_payload=vcf,
                contacts_payload=payload["contacts"],
                raw_meta_payload=payload,
                metadata=metadata or {},
                sent_at=utc_now_iso(),
            )
        )
        return {
            "messaging_product": "whatsapp",
            "contacts": [{"input": to, "wa_id": normalized_to}],
            "messages": [{"id": msg_id}],
        }

    def mark_message_as_read(self, message_id: str) -> None:
        payload = build_mark_read_payload(message_id)
        validate_meta_message_payload(payload)
        self.read_message_ids.append(message_id)

    def get_messages_for(self, raw_phone: str) -> list[RecordedOutboundMessage]:
        phone = normalize_phone(raw_phone)
        return [m for m in self.sent_messages if m.to == phone]


class LiveMetaWhatsAppClient:
    """Cliente de produção para Meta Graph API usando stdlib urllib com validação, retry e upload de mídia."""

    def __init__(
        self,
        meta_config: MetaCloudConfig,
        timeout_seconds: float = 10.0,
        *,
        max_retries: int = 2,
        backoff_base_seconds: float = 0.25,
    ) -> None:
        self.meta_config = meta_config
        self.timeout_seconds = timeout_seconds
        self.max_retries = max_retries
        self.backoff_base_seconds = backoff_base_seconds

    def _validate_credentials(self) -> None:
        pid = (self.meta_config.phone_number_id or "").strip()
        tok = (self.meta_config.access_token or "").strip()
        if not pid or "[PREENCHER" in pid:
            raise MetaConfigurationError(
                "MINAS_TCHE_PHONE_NUMBER_ID não configurado para LiveMetaWhatsAppClient."
            )
        if not tok or "[PREENCHER" in tok:
            raise MetaConfigurationError(
                "META_SYSTEM_USER_TOKEN não configurado para LiveMetaWhatsAppClient."
            )

    def _endpoint(self, suffix: str) -> str:
        base = self.meta_config.graph_api_base_url.rstrip("/")
        return f"{base}/{self.meta_config.graph_api_version}/{self.meta_config.phone_number_id}/{suffix.lstrip('/')}"

    def _parse_http_error(self, exc: urllib.error.HTTPError) -> MetaAPIError:
        raw = exc.read().decode("utf-8", errors="ignore")
        subcode: int | None = None
        details: str | None = None
        try:
            err_json = json.loads(raw)
            err_obj = err_json.get("error") or {}
            code = int(err_obj.get("code") or exc.code)
            msg = str(err_obj.get("message") or raw)
            if err_obj.get("error_subcode") is not None:
                subcode = int(err_obj["error_subcode"])
            err_data = err_obj.get("error_data")
            if isinstance(err_data, dict) and err_data.get("details"):
                details = str(err_data["details"])
        except (ValueError, TypeError):
            err_json = {"raw": raw}
            code = int(exc.code)
            msg = raw

        retryable = exc.code == 429 or exc.code >= 500 or code in (131048,)
        return MetaAPIError(
            code,
            msg,
            payload=err_json,
            http_status=int(exc.code),
            subcode=subcode,
            details=details,
            retryable=retryable,
        )

    def _execute_request(self, req: urllib.request.Request) -> dict[str, Any]:
        self._validate_credentials()
        attempts = 0
        last_err: MetaAPIError | None = None
        while attempts <= self.max_retries:
            attempts += 1
            try:
                with urllib.request.urlopen(req, timeout=self.timeout_seconds) as resp:
                    raw = resp.read().decode("utf-8")
                    return dict(json.loads(raw)) if raw else {}
            except urllib.error.HTTPError as exc:
                api_err = self._parse_http_error(exc)
                last_err = api_err
                if not api_err.retryable or attempts > self.max_retries:
                    raise api_err from exc
            except (urllib.error.URLError, http.client.HTTPException, TimeoutError, json.JSONDecodeError) as exc:
                last_err = MetaAPIError(
                    0,
                    f"Falha de rede/timeout Meta Cloud API: {exc}",
                    retryable=True,
                )
                if attempts > self.max_retries:
                    raise last_err from exc

            if self.backoff_base_seconds > 0:
                time.sleep(self.backoff_base_seconds * (2 ** (attempts - 1)))

        assert last_err is not None
        raise last_err

    def _post_messages(self, payload: dict[str, Any]) -> dict[str, Any]:
        validate_meta_message_payload(payload)
        self._validate_credentials()
        req = urllib.request.Request(
            self._endpoint("messages"),
            data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {self.meta_config.access_token}",
            },
            method="POST",
        )
        return self._execute_request(req)

    def upload_media(self, file_bytes: bytes, *, filename: str, mime_type: str) -> str:
        self._validate_credentials()
        if mime_type not in ALLOWED_IMAGE_MIME_TYPES:
            raise MetaPayloadValidationError(f"MIME type não suportado pela Meta: {mime_type}")
        if not file_bytes or len(file_bytes) > MAX_IMAGE_SIZE_BYTES:
            raise MetaPayloadValidationError("Tamanho da imagem fora do limite (1B..5MB).")

        boundary = f"----ROVCoreBoundary{uuid.uuid4().hex}"
        safe_filename = re.sub(r"[^A-Za-z0-9._-]", "_", filename or "catalog.jpg")
        parts: list[bytes] = [
            f"--{boundary}\r\n".encode("ascii"),
            b'Content-Disposition: form-data; name="messaging_product"\r\n\r\nwhatsapp\r\n',
            f"--{boundary}\r\n".encode("ascii"),
            b'Content-Disposition: form-data; name="type"\r\n\r\n',
            mime_type.encode("ascii") + b"\r\n",
            f"--{boundary}\r\n".encode("ascii"),
            (
                f'Content-Disposition: form-data; name="file"; filename="{safe_filename}"\r\n'
                f"Content-Type: {mime_type}\r\n\r\n"
            ).encode(),
            file_bytes + b"\r\n",
            f"--{boundary}--\r\n".encode("ascii"),
        ]
        body = b"".join(parts)

        req = urllib.request.Request(
            self._endpoint("media"),
            data=body,
            headers={
                "Content-Type": f"multipart/form-data; boundary={boundary}",
                "Authorization": f"Bearer {self.meta_config.access_token}",
            },
            method="POST",
        )
        resp = self._execute_request(req)
        media_id = str(resp.get("id") or "").strip()
        if not media_id:
            raise MetaAPIError(0, f"Resposta Meta /media sem campo id: {resp}", payload=resp)
        return media_id

    def send_text_message(
        self,
        to: str,
        body: str,
        *,
        reply_to_message_id: str | None = None,
        metadata: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        payload = build_text_payload(to, body, reply_to_message_id=reply_to_message_id)
        return self._post_messages(payload)

    def send_template_message(
        self,
        to: str,
        template_name: str,
        language_code: str,
        components: list[dict[str, Any]] | None = None,
        *,
        rendered_preview_text: str | None = None,
        metadata: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        payload = build_template_payload(to, template_name, language_code, components)
        return self._post_messages(payload)

    def send_catalog_image_view_once(
        self,
        to: str,
        asset: MediaAsset,
        *,
        caption: str = "",
        storage: SQLiteStorage | None = None,
        now_iso: str | None = None,
        metadata: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        ts = now_iso or utc_now_iso()
        now_dt = parse_iso_datetime(ts) or datetime.now(UTC)

        cached_row = storage.get_media_cache(asset.asset_key) if storage else None
        if cached_row is not None:
            cached_media_id = (
                str(cached_row["meta_media_id"])
                if is_media_cache_fresh(cached_row, now_dt, self.meta_config.media_cache_ttl_days)
                else None
            )
        else:
            cached_media_id = asset.meta_media_id

        safe_caption = caption[:1024] if caption else ""
        payload = build_image_payload(
            to,
            media_id=cached_media_id,
            image_url=None if cached_media_id else asset.image_url,
            caption=safe_caption,
        )

        try:
            resp = self._post_messages(payload)
        except MetaAPIError as exc:
            err_hint = f"{exc} {exc.details or ''}".lower()
            is_expired_media = bool(cached_media_id) and (
                exc.code == 131053
                or (exc.code == 100 and ("media" in err_hint or "id" in err_hint))
            )
            if is_expired_media and asset.image_url and re.match(r"^https?://\S+$", asset.image_url):
                logger.warning(
                    "Meta media_id %s expirado/inválido para %s; invalidando cache e fazendo fallback via link.",
                    cached_media_id,
                    asset.asset_key,
                )
                if storage:
                    storage.invalidate_media_cache_id(asset.asset_key)
                cached_media_id = None
                fallback_payload = build_image_payload(
                    to,
                    image_url=asset.image_url,
                    caption=safe_caption,
                )
                resp = self._post_messages(fallback_payload)
            else:
                raise

        if storage:
            storage.upsert_media_cache(
                asset_key=asset.asset_key,
                image_url=asset.image_url,
                meta_media_id=cached_media_id,
                mime_type=asset.mime_type,
                view_once=asset.view_once,
                now_iso=ts,
            )
            storage.increment_media_reuse(asset.asset_key, meta_media_id=cached_media_id, now_iso=ts)
        return resp

    def send_vcard_contact(
        self,
        to: str,
        contact: VCardContact,
        *,
        metadata: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        payload = build_contacts_payload(to, contact)
        return self._post_messages(payload)

    def mark_message_as_read(self, message_id: str) -> None:
        payload = build_mark_read_payload(message_id)
        self._post_messages(payload)
