import { createHmac, timingSafeEqual } from 'node:crypto';
import { normalizePhone } from '../domain/phone.js';
import type {
  MetaInboundMessage,
  MetaWebhookPayload,
  ParsedMetaWebhookEvent,
} from './types.js';

export interface WebhookChallengeQuery {
  'hub.mode'?: string;
  'hub.verify_token'?: string;
  'hub.challenge'?: string;
}

export interface WebhookChallengeResult {
  verified: boolean;
  statusCode: 200 | 403;
  challenge?: string;
  reason?: string;
}

function safeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

/**
 * Verificação oficial GET do webhook Meta (`hub.mode`, `hub.verify_token`, `hub.challenge`).
 */
export function verifyWebhookChallenge(
  query: WebhookChallengeQuery,
  expectedVerifyToken: string,
): WebhookChallengeResult {
  const mode = query['hub.mode'];
  const token = query['hub.verify_token'];
  const challenge = query['hub.challenge'];

  if (
    mode === 'subscribe' &&
    typeof token === 'string' &&
    typeof challenge === 'string' &&
    expectedVerifyToken.length > 0 &&
    safeEqualStrings(token, expectedVerifyToken)
  ) {
    return {
      verified: true,
      statusCode: 200,
      challenge,
    };
  }

  return {
    verified: false,
    statusCode: 403,
    reason: 'Falha na validação de hub.mode ou hub.verify_token.',
  };
}

/**
 * Gera assinatura HMAC-SHA256 no formato oficial Meta (`sha256=<hex>`).
 */
export function signWebhookPayload(
  rawBody: string | Buffer,
  appSecret: string,
): string {
  const digest = createHmac('sha256', appSecret).update(rawBody).digest('hex');
  return `sha256=${digest}`;
}

/**
 * Valida o header `X-Hub-Signature-256` enviado pela Meta Cloud API.
 */
export function verifyWebhookSignature(
  rawBody: string | Buffer,
  signatureHeader: string | undefined,
  appSecret: string,
): boolean {
  if (!signatureHeader || !appSecret) {
    return false;
  }
  if (!signatureHeader.startsWith('sha256=')) {
    return false;
  }
  const expectedSignature = signWebhookPayload(rawBody, appSecret);
  return safeEqualStrings(signatureHeader, expectedSignature);
}

function unixSecondsToIso(timestamp: string): string {
  const numeric = Number(timestamp);
  if (Number.isFinite(numeric) && numeric > 0) {
    const ms = numeric < 1e12 ? numeric * 1000 : numeric;
    return new Date(ms).toISOString();
  }
  return new Date().toISOString();
}

function extractInboundText(msg: MetaInboundMessage): string {
  if (msg.type === 'text' && msg.text?.body) {
    return msg.text.body;
  }
  if (msg.type === 'interactive') {
    if (msg.interactive?.button_reply?.title) {
      return msg.interactive.button_reply.title;
    }
    if (msg.interactive?.list_reply?.title) {
      return msg.interactive.list_reply.title;
    }
  }
  if (msg.type === 'button' && msg.button?.text) {
    return msg.button.text;
  }
  return '';
}

/**
 * Converte payload oficial Meta (`messages` e `smb_message_echoes`) em eventos tipados.
 */
export function parseMetaWebhookEvents(
  payload: MetaWebhookPayload,
): ParsedMetaWebhookEvent[] {
  if (payload.object !== 'whatsapp_business_account' || !Array.isArray(payload.entry)) {
    return [];
  }

  const events: ParsedMetaWebhookEvent[] = [];

  for (const entry of payload.entry) {
    const wabaId = entry.id;
    for (const change of entry.changes ?? []) {
      const phoneNumberId = change.value?.metadata?.phone_number_id ?? '';

      if (change.field === 'messages') {
        const contactNames = new Map<string, string>();
        for (const contact of change.value.contacts ?? []) {
          if (contact.wa_id && contact.profile?.name) {
            contactNames.set(normalizePhone(contact.wa_id), contact.profile.name);
          }
        }

        for (const msg of change.value.messages ?? []) {
          const customerPhone = normalizePhone(msg.from);
          events.push({
            kind: 'CUSTOMER_MESSAGE',
            wabaId,
            phoneNumberId,
            messageId: msg.id,
            customerPhone,
            customerName: contactNames.get(customerPhone),
            text: extractInboundText(msg),
            rawType: msg.type,
            timestampIso: unixSecondsToIso(msg.timestamp),
          });
        }

        for (const status of change.value.statuses ?? []) {
          events.push({
            kind: 'MESSAGE_STATUS',
            wabaId,
            phoneNumberId,
            messageId: status.id,
            status: status.status,
            recipientPhone: normalizePhone(status.recipient_id),
            timestampIso: unixSecondsToIso(status.timestamp),
          });
        }
      } else if (change.field === 'smb_message_echoes') {
        for (const echo of change.value.message_echoes ?? []) {
          events.push({
            kind: 'HUMAN_ECHO',
            wabaId,
            phoneNumberId,
            messageId: echo.id,
            businessPhone: normalizePhone(echo.from),
            customerPhone: normalizePhone(echo.to),
            text: echo.text?.body ?? '[mensagem sem texto via WhatsApp Business App]',
            timestampIso: unixSecondsToIso(echo.timestamp),
          });
        }
      }
    }
  }

  return events;
}
