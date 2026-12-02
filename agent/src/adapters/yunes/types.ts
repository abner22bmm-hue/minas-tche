import type { CatalogConfig } from '../../config/catalog.js';

export type YunesOrderOrigin = 'WHATSAPP_AI';
export type YunesPaymentMethod = 'STONE_ON_PICKUP';
export type YunesFulfillmentType = 'COUNTER_PICKUP';

export type YunesOrderStatus =
  | 'QUEUED'
  | 'IN_PREPARATION'
  | 'READY_FOR_PICKUP'
  | 'COMPLETED'
  | 'CANCELED';

export interface YunesPizzaFlavorPayload {
  /** ID interno no catálogo / código SKU no Yunes (`[PREENCHER]` mapear código PDV real) */
  id: string;
  name: string;
  fraction: 1 | 0.5;
}

export interface YunesOrderItem {
  kind: 'PIZZA' | 'BEVERAGE';
  quantity: number;
  size?: 'GRANDE';
  flavors?: YunesPizzaFlavorPayload[];
  crust?: {
    id: string;
    name: string;
    unitPriceBrl: number;
  };
  addons?: {
    id: string;
    name: string;
    unitPriceBrl: number;
  }[];
  beverage?: {
    id: string;
    name: string;
  };
  notes?: string;
  unitPriceBrl: number;
  totalPriceBrl: number;
}

/**
 * Contrato estruturado de envio de pedido para retirada no sistema Yunes.
 * Campos marcados com `[PREENCHER]` devem ser mapeados para os IDs fiscais/PDV reais
 * assim que a documentação da API Yunes for confirmada.
 */
export interface YunesPickupOrderPayload {
  /** Chave de idempotência gerada pelo agente WhatsApp */
  clientOrderId: string;
  /** Código da loja no Yunes (`[PREENCHER]`) */
  storeCode: string;
  origin: YunesOrderOrigin;
  fulfillmentType: YunesFulfillmentType;
  paymentMethod: YunesPaymentMethod;
  paymentStatus: 'PENDING_ON_PICKUP';
  stoneTerminalLabel: string;
  customer: {
    phone: string;
    name?: string;
  };
  pickupDate: string;
  pickupTime: string;
  items: YunesOrderItem[];
  subtotalBrl: number;
  totalBrl: number;
  generalNotes?: string;
  createdAt: string;
}

export interface YunesOrderReceipt {
  yunesOrderId: string;
  pickupCode: string;
  status: YunesOrderStatus;
  estimatedReadyAt: string;
  idempotentReplay: boolean;
  acceptedAt: string;
}

export interface YunesOrderStatusResponse {
  yunesOrderId: string;
  pickupCode: string;
  clientOrderId: string;
  status: YunesOrderStatus;
  pickupTime: string;
  totalBrl: number;
  updatedAt: string;
}

export interface YunesHealthStatus {
  healthy: boolean;
  latencyMs: number;
  queueDepth: number;
  checkedAt: string;
  message?: string;
}

export interface YunesCatalogSnapshot {
  source: 'MOCK_YUNES' | 'YUNES_LIVE_API';
  syncedAt: string;
  catalog: CatalogConfig;
  /** Nota sobre campos pendentes de mapeamento real no PDV (`[PREENCHER]`) */
  integrationNotes: string;
}

export type YunesErrorCode =
  | 'YUNES_UNAVAILABLE'
  | 'YUNES_TIMEOUT'
  | 'YUNES_RATE_LIMIT'
  | 'YUNES_VALIDATION_ERROR';

export class YunesAdapterError extends Error {
  readonly code: YunesErrorCode;
  readonly retryable: boolean;
  readonly details?: Record<string, unknown>;

  constructor(
    code: YunesErrorCode,
    message: string,
    options: { retryable: boolean; details?: Record<string, unknown> },
  ) {
    super(message);
    this.name = 'YunesAdapterError';
    this.code = code;
    this.retryable = options.retryable;
    this.details = options.details;
  }
}

/**
 * Interface desacoplada para integração com o sistema Yunes (PDV / Comanda / Cozinha).
 * A troca do `MockYunesAdapter` pela API real exige apenas implementar esta interface.
 */
export interface YunesAdapter {
  submitPickupOrder(payload: YunesPickupOrderPayload): Promise<YunesOrderReceipt>;
  getOrderStatus(
    yunesOrderIdOrPickupCode: string,
  ): Promise<YunesOrderStatusResponse | null>;
  healthCheck(): Promise<YunesHealthStatus>;
  getCatalogSnapshot(): Promise<YunesCatalogSnapshot>;
}
