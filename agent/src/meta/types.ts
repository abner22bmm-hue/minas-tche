import type { HandoffReason } from '../domain/types.js';

export type CoexistenceMode =
  | 'AI_ACTIVE'
  | 'HUMAN_HANDOFF'
  | 'HUMAN_ECHO_PAUSED';

export interface ConversationCoexistenceState {
  customerPhone: string;
  mode: CoexistenceMode;
  pausedAt?: string;
  pausedBy?: 'SYSTEM_HANDOFF' | 'WHATSAPP_BUSINESS_APP_ECHO' | 'OPERATOR';
  handoffId?: string;
  handoffReason?: HandoffReason;
  lastEchoMessageId?: string;
  lastHumanEchoAt?: string;
  autoResumeAt?: string;
  resumedAt?: string;
  resumedBy?: string;
}

export interface MetaWebhookMetadata {
  display_phone_number: string;
  phone_number_id: string;
}

export interface MetaWebhookContact {
  wa_id: string;
  profile?: {
    name?: string;
  };
}

export interface MetaInboundMessage {
  from: string;
  id: string;
  timestamp: string;
  type: 'text' | 'interactive' | 'button' | 'audio' | 'image' | 'unknown';
  text?: {
    body: string;
  };
  interactive?: {
    type: 'button_reply' | 'list_reply';
    button_reply?: { id: string; title: string };
    list_reply?: { id: string; title: string; description?: string };
  };
  button?: {
    text: string;
    payload?: string;
  };
}

export interface MetaSmbMessageEcho {
  from: string;
  to: string;
  id: string;
  timestamp: string;
  type: 'text' | 'image' | 'audio' | 'document' | 'unknown';
  text?: {
    body: string;
  };
}

export interface MetaMessageStatus {
  id: string;
  status: 'sent' | 'delivered' | 'read' | 'failed';
  timestamp: string;
  recipient_id: string;
}

export interface MetaMessagesChangeValue {
  messaging_product: 'whatsapp';
  metadata: MetaWebhookMetadata;
  contacts?: MetaWebhookContact[];
  messages?: MetaInboundMessage[];
  statuses?: MetaMessageStatus[];
}

export interface MetaSmbMessageEchoesChangeValue {
  messaging_product: 'whatsapp';
  metadata: MetaWebhookMetadata;
  message_echoes?: MetaSmbMessageEcho[];
}

export type MetaWebhookChange =
  | {
      field: 'messages';
      value: MetaMessagesChangeValue;
    }
  | {
      field: 'smb_message_echoes';
      value: MetaSmbMessageEchoesChangeValue;
    };

export interface MetaWebhookEntry {
  id: string;
  changes: MetaWebhookChange[];
}

export interface MetaWebhookPayload {
  object: 'whatsapp_business_account';
  entry: MetaWebhookEntry[];
}

export interface ParsedCustomerMessageEvent {
  kind: 'CUSTOMER_MESSAGE';
  wabaId: string;
  phoneNumberId: string;
  messageId: string;
  customerPhone: string;
  customerName?: string;
  text: string;
  rawType: MetaInboundMessage['type'];
  timestampIso: string;
}

export interface ParsedHumanEchoEvent {
  kind: 'HUMAN_ECHO';
  wabaId: string;
  phoneNumberId: string;
  messageId: string;
  businessPhone: string;
  customerPhone: string;
  text: string;
  timestampIso: string;
}

export interface ParsedStatusEvent {
  kind: 'MESSAGE_STATUS';
  wabaId: string;
  phoneNumberId: string;
  messageId: string;
  status: MetaMessageStatus['status'];
  recipientPhone: string;
  timestampIso: string;
}

export type ParsedMetaWebhookEvent =
  | ParsedCustomerMessageEvent
  | ParsedHumanEchoEvent
  | ParsedStatusEvent;

export interface MetaTemplateComponent {
  type: 'body' | 'header' | 'button';
  parameters: {
    type: 'text';
    text: string;
  }[];
}

export interface MetaSendMessageResponse {
  messaging_product: 'whatsapp';
  contacts: { input: string; wa_id: string }[];
  messages: { id: string }[];
}
