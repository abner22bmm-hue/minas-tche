import { normalizePhone } from '../domain/phone.js';
import type {
  MetaSendMessageResponse,
  MetaTemplateComponent,
} from './types.js';

export interface SendTextMessageOptions {
  replyToMessageId?: string;
  metadata?: Record<string, unknown>;
}

export interface SendTemplateMessageOptions {
  /** Texto legível equivalente ao template para auditoria e testes */
  renderedPreviewText?: string;
  metadata?: Record<string, unknown>;
}

/**
 * Interface desacoplada para envio via API Oficial da Meta (WhatsApp Cloud API).
 * Em produção, implementará POST https://graph.facebook.com/v22.0/{phoneNumberId}/messages
 * sob credenciais Tech Provider da ROV Soluções Inteligentes.
 */
export interface MetaWhatsAppClient {
  sendTextMessage(
    to: string,
    body: string,
    options?: SendTextMessageOptions,
  ): Promise<MetaSendMessageResponse>;

  sendTemplateMessage(
    to: string,
    templateName: string,
    languageCode: string,
    components?: MetaTemplateComponent[],
    options?: SendTemplateMessageOptions,
  ): Promise<MetaSendMessageResponse>;

  markMessageAsRead(messageId: string): Promise<void>;
}

export interface RecordedOutboundMessage {
  id: string;
  to: string;
  kind: 'TEXT' | 'TEMPLATE';
  body: string;
  templateName?: string;
  languageCode?: string;
  components?: MetaTemplateComponent[];
  replyToMessageId?: string;
  metadata?: Record<string, unknown>;
  sentAt: string;
}

/**
 * Implementação mockada em memória para desenvolvimento e testes.
 * Nunca faz chamadas HTTP externas nem envia mensagens reais no WhatsApp.
 */
export class MockMetaWhatsAppClient implements MetaWhatsAppClient {
  private readonly sentMessages: RecordedOutboundMessage[] = [];
  private readonly readMessageIds: string[] = [];
  private seq = 0;

  async sendTextMessage(
    to: string,
    body: string,
    options?: SendTextMessageOptions,
  ): Promise<MetaSendMessageResponse> {
    const normalizedTo = normalizePhone(to);
    this.seq += 1;
    const messageId = `wamid.mock.out.${String(this.seq).padStart(6, '0')}`;

    this.sentMessages.push({
      id: messageId,
      to: normalizedTo,
      kind: 'TEXT',
      body,
      replyToMessageId: options?.replyToMessageId,
      metadata: options?.metadata,
      sentAt: new Date().toISOString(),
    });

    return {
      messaging_product: 'whatsapp',
      contacts: [{ input: to, wa_id: normalizedTo }],
      messages: [{ id: messageId }],
    };
  }

  async sendTemplateMessage(
    to: string,
    templateName: string,
    languageCode: string,
    components?: MetaTemplateComponent[],
    options?: SendTemplateMessageOptions,
  ): Promise<MetaSendMessageResponse> {
    const normalizedTo = normalizePhone(to);
    this.seq += 1;
    const messageId = `wamid.mock.tpl.${String(this.seq).padStart(6, '0')}`;

    const preview =
      options?.renderedPreviewText ??
      `[TEMPLATE:${templateName}] ${(components ?? [])
        .flatMap((c) => c.parameters.map((p) => p.text))
        .join(' | ')}`;

    this.sentMessages.push({
      id: messageId,
      to: normalizedTo,
      kind: 'TEMPLATE',
      body: preview,
      templateName,
      languageCode,
      components,
      metadata: options?.metadata,
      sentAt: new Date().toISOString(),
    });

    return {
      messaging_product: 'whatsapp',
      contacts: [{ input: to, wa_id: normalizedTo }],
      messages: [{ id: messageId }],
    };
  }

  async markMessageAsRead(messageId: string): Promise<void> {
    this.readMessageIds.push(messageId);
  }

  getSentMessages(): RecordedOutboundMessage[] {
    return [...this.sentMessages];
  }

  getMessagesFor(rawPhone: string): RecordedOutboundMessage[] {
    const phone = normalizePhone(rawPhone);
    return this.sentMessages.filter((m) => m.to === phone);
  }

  getReadMessageIds(): string[] {
    return [...this.readMessageIds];
  }

  clear(): void {
    this.sentMessages.length = 0;
    this.readMessageIds.length = 0;
    this.seq = 0;
  }
}
