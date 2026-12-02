import {
  calculateHalfAndHalfPrice,
  createMockCatalog,
  type CatalogConfig,
} from '../../config/catalog.js';
import {
  YunesAdapterError,
  type YunesAdapter,
  type YunesCatalogSnapshot,
  type YunesErrorCode,
  type YunesHealthStatus,
  type YunesOrderReceipt,
  type YunesOrderStatus,
  type YunesOrderStatusResponse,
  type YunesPickupOrderPayload,
} from './types.js';

export interface MockYunesFailureConfig {
  mode: 'NONE' | 'UNAVAILABLE' | 'TIMEOUT' | 'RATE_LIMIT';
  /** Número de falhas antes de voltar ao normal (undefined = falha contínua) */
  remainingFailures?: number;
}

export interface StoredMockYunesOrder {
  payload: YunesPickupOrderPayload;
  receipt: YunesOrderReceipt;
  updatedAt: string;
}

export interface MockYunesAdapterOptions {
  catalog?: CatalogConfig;
  storeCode?: string;
}

/**
 * Implementação mockada realista do sistema Yunes para Fase 1 e testes.
 * - Valida estritamente payload, preços, sabores, quantidade e regras da casa
 * - Garante idempotência por `clientOrderId`
 * - Simula fila da cozinha, geração de código de retirada e falhas/retentativas
 */
export class MockYunesAdapter implements YunesAdapter {
  private catalog: CatalogConfig;
  private readonly storeCode: string;
  private readonly ordersById = new Map<string, StoredMockYunesOrder>();
  private readonly orderIdByClientOrderId = new Map<string, string>();
  private readonly orderIdByPickupCode = new Map<string, string>();
  private failureConfig: MockYunesFailureConfig = { mode: 'NONE' };
  private orderSeq = 0;
  private attemptCount = 0;

  constructor(options: MockYunesAdapterOptions = {}) {
    this.catalog = options.catalog ?? createMockCatalog();
    this.storeCode = options.storeCode ?? '[PREENCHER: YUNES_STORE_CODE]';
  }

  updateCatalog(catalog: CatalogConfig): void {
    this.catalog = catalog;
  }

  setFailureSimulation(config: MockYunesFailureConfig): void {
    this.failureConfig = { ...config };
  }

  clearFailureSimulation(): void {
    this.failureConfig = { mode: 'NONE' };
  }

  getAttemptCount(): number {
    return this.attemptCount;
  }

  getSubmittedOrders(): StoredMockYunesOrder[] {
    return Array.from(this.ordersById.values()).map((entry) => ({
      payload: structuredClone(entry.payload),
      receipt: { ...entry.receipt },
      updatedAt: entry.updatedAt,
    }));
  }

  updateOrderStatus(
    yunesOrderIdOrPickupCode: string,
    status: YunesOrderStatus,
    updatedAt: string = new Date().toISOString(),
  ): boolean {
    const id =
      this.ordersById.has(yunesOrderIdOrPickupCode)
        ? yunesOrderIdOrPickupCode
        : this.orderIdByPickupCode.get(yunesOrderIdOrPickupCode);

    if (!id) {
      return false;
    }
    const existing = this.ordersById.get(id);
    if (!existing) {
      return false;
    }
    existing.receipt.status = status;
    existing.updatedAt = updatedAt;
    return true;
  }

  private maybeThrowSimulatedFailure(): void {
    if (this.failureConfig.mode === 'NONE') {
      return;
    }

    const mode = this.failureConfig.mode;
    if (typeof this.failureConfig.remainingFailures === 'number') {
      if (this.failureConfig.remainingFailures <= 0) {
        this.failureConfig = { mode: 'NONE' };
        return;
      }
      this.failureConfig.remainingFailures -= 1;
    }

    const codeMap: Record<Exclude<MockYunesFailureConfig['mode'], 'NONE'>, YunesErrorCode> = {
      UNAVAILABLE: 'YUNES_UNAVAILABLE',
      TIMEOUT: 'YUNES_TIMEOUT',
      RATE_LIMIT: 'YUNES_RATE_LIMIT',
    };

    throw new YunesAdapterError(
      codeMap[mode],
      `Falha simulada do Yunes (${mode})`,
      { retryable: true, details: { storeCode: this.storeCode, mode } },
    );
  }

  private validatePayload(payload: YunesPickupOrderPayload): void {
    if (!payload.clientOrderId || payload.clientOrderId.trim().length < 3) {
      throw new YunesAdapterError(
        'YUNES_VALIDATION_ERROR',
        'clientOrderId obrigatório para idempotência.',
        { retryable: false },
      );
    }

    if (payload.origin !== 'WHATSAPP_AI') {
      throw new YunesAdapterError(
        'YUNES_VALIDATION_ERROR',
        'Origem inválida para este canal.',
        { retryable: false },
      );
    }

    if (payload.fulfillmentType !== 'COUNTER_PICKUP') {
      throw new YunesAdapterError(
        'YUNES_VALIDATION_ERROR',
        'Minas Tchê opera somente com retirada no balcão (COUNTER_PICKUP).',
        { retryable: false },
      );
    }

    if (payload.paymentMethod !== 'STONE_ON_PICKUP') {
      throw new YunesAdapterError(
        'YUNES_VALIDATION_ERROR',
        'Pagamento aceito somente na maquininha Stone na retirada (STONE_ON_PICKUP).',
        { retryable: false },
      );
    }

    if (!/^\d{2}:\d{2}$/.test(payload.pickupTime)) {
      throw new YunesAdapterError(
        'YUNES_VALIDATION_ERROR',
        `Horário de retirada inválido: "${payload.pickupTime}".`,
        { retryable: false },
      );
    }

    if (!payload.items || payload.items.length === 0) {
      throw new YunesAdapterError(
        'YUNES_VALIDATION_ERROR',
        'Pedido não pode ser enviado sem itens.',
        { retryable: false },
      );
    }

    let computedSubtotal = 0;

    for (const item of payload.items) {
      if (!Number.isInteger(item.quantity) || item.quantity <= 0 || item.quantity > 50) {
        throw new YunesAdapterError(
          'YUNES_VALIDATION_ERROR',
          `Quantidade inválida para item: ${item.quantity}.`,
          { retryable: false },
        );
      }

      if (item.kind === 'PIZZA') {
        if (item.size !== 'GRANDE') {
          throw new YunesAdapterError(
            'YUNES_VALIDATION_ERROR',
            `Tamanho de pizza inválido: "${String(item.size)}". Apenas GRANDE é suportado.`,
            { retryable: false },
          );
        }
        if (!item.flavors || item.flavors.length === 0 || item.flavors.length > 2) {
          throw new YunesAdapterError(
            'YUNES_VALIDATION_ERROR',
            'Pizza deve possuir 1 sabor inteiro ou 2 sabores meio-a-meio.',
            { retryable: false },
          );
        }

        const totalFraction = item.flavors.reduce((acc, f) => acc + f.fraction, 0);
        if (Math.abs(totalFraction - 1) > 0.001) {
          throw new YunesAdapterError(
            'YUNES_VALIDATION_ERROR',
            'Soma das frações da pizza deve ser igual a 1.',
            { retryable: false },
          );
        }

        const matchedFlavors = item.flavors.map((f) => {
          const found = this.catalog.flavors.find(
            (catFlavor) => catFlavor.id === f.id && catFlavor.available,
          );
          if (!found) {
            throw new YunesAdapterError(
              'YUNES_VALIDATION_ERROR',
              `Sabor indisponível ou inexistente no catálogo Yunes: "${f.name}" (${f.id}).`,
              { retryable: false },
            );
          }
          return found;
        });

        let basePizzaPrice =
          matchedFlavors.length === 2
            ? calculateHalfAndHalfPrice(
                matchedFlavors[0]!,
                matchedFlavors[1]!,
                this.catalog.halfAndHalfPricingRule,
              )
            : matchedFlavors[0]!.priceLargeBrl;

        if (item.crust) {
          const crustFound = this.catalog.crusts.find(
            (c) => c.id === item.crust!.id && c.available,
          );
          if (!crustFound) {
            throw new YunesAdapterError(
              'YUNES_VALIDATION_ERROR',
              `Borda inexistente no catálogo: "${item.crust.name}".`,
              { retryable: false },
            );
          }
          basePizzaPrice += crustFound.priceBrl;
        }

        for (const addon of item.addons ?? []) {
          const addonFound = this.catalog.addons.find(
            (a) => a.id === addon.id && a.available,
          );
          if (!addonFound) {
            throw new YunesAdapterError(
              'YUNES_VALIDATION_ERROR',
              `Adicional inexistente no catálogo: "${addon.name}".`,
              { retryable: false },
            );
          }
          basePizzaPrice += addonFound.priceBrl;
        }

        const expectedTotal = Number((basePizzaPrice * item.quantity).toFixed(2));
        if (Math.abs(expectedTotal - item.totalPriceBrl) > 0.05) {
          throw new YunesAdapterError(
            'YUNES_VALIDATION_ERROR',
            `Divergência de valor na pizza: esperado ${expectedTotal}, recebido ${item.totalPriceBrl}.`,
            { retryable: false },
          );
        }

        computedSubtotal += item.totalPriceBrl;
      } else if (item.kind === 'BEVERAGE') {
        if (!item.beverage) {
          throw new YunesAdapterError(
            'YUNES_VALIDATION_ERROR',
            'Item BEVERAGE sem referência de bebida.',
            { retryable: false },
          );
        }
        const bevFound = this.catalog.beverages.find(
          (b) => b.id === item.beverage!.id && b.available,
        );
        if (!bevFound) {
          throw new YunesAdapterError(
            'YUNES_VALIDATION_ERROR',
            `Bebida indisponível ou inexistente no catálogo: "${item.beverage.name}".`,
            { retryable: false },
          );
        }
        const expectedTotal = Number((bevFound.priceBrl * item.quantity).toFixed(2));
        if (Math.abs(expectedTotal - item.totalPriceBrl) > 0.05) {
          throw new YunesAdapterError(
            'YUNES_VALIDATION_ERROR',
            `Divergência de valor na bebida: esperado ${expectedTotal}, recebido ${item.totalPriceBrl}.`,
            { retryable: false },
          );
        }
        computedSubtotal += item.totalPriceBrl;
      }
    }

    if (Math.abs(computedSubtotal - payload.totalBrl) > 0.05) {
      throw new YunesAdapterError(
        'YUNES_VALIDATION_ERROR',
        `Total divergente no payload Yunes: esperado ${computedSubtotal.toFixed(2)}, recebido ${payload.totalBrl.toFixed(2)}.`,
        { retryable: false },
      );
    }
  }

  async submitPickupOrder(
    payload: YunesPickupOrderPayload,
  ): Promise<YunesOrderReceipt> {
    this.attemptCount += 1;
    this.maybeThrowSimulatedFailure();
    this.validatePayload(payload);

    // Idempotência por clientOrderId
    const existingOrderId = this.orderIdByClientOrderId.get(payload.clientOrderId);
    if (existingOrderId) {
      const existing = this.ordersById.get(existingOrderId)!;
      return {
        ...existing.receipt,
        idempotentReplay: true,
      };
    }

    this.orderSeq += 1;
    const yunesOrderId = `YUN-${String(this.orderSeq).padStart(6, '0')}`;
    const pickupCode = `MT-${String(this.orderSeq).padStart(4, '0')}`;
    const acceptedAt = new Date().toISOString();

    const receipt: YunesOrderReceipt = {
      yunesOrderId,
      pickupCode,
      status: 'QUEUED',
      estimatedReadyAt: `${payload.pickupDate}T${payload.pickupTime}:00`,
      idempotentReplay: false,
      acceptedAt,
    };

    this.ordersById.set(yunesOrderId, {
      payload: structuredClone(payload),
      receipt: { ...receipt },
      updatedAt: acceptedAt,
    });
    this.orderIdByClientOrderId.set(payload.clientOrderId, yunesOrderId);
    this.orderIdByPickupCode.set(pickupCode, yunesOrderId);

    return { ...receipt };
  }

  async getOrderStatus(
    yunesOrderIdOrPickupCode: string,
  ): Promise<YunesOrderStatusResponse | null> {
    this.maybeThrowSimulatedFailure();
    const id = this.ordersById.has(yunesOrderIdOrPickupCode)
      ? yunesOrderIdOrPickupCode
      : this.orderIdByPickupCode.get(yunesOrderIdOrPickupCode);

    if (!id) {
      return null;
    }

    const stored = this.ordersById.get(id);
    if (!stored) {
      return null;
    }

    return {
      yunesOrderId: stored.receipt.yunesOrderId,
      pickupCode: stored.receipt.pickupCode,
      clientOrderId: stored.payload.clientOrderId,
      status: stored.receipt.status,
      pickupTime: stored.payload.pickupTime,
      totalBrl: stored.payload.totalBrl,
      updatedAt: stored.updatedAt,
    };
  }

  async healthCheck(): Promise<YunesHealthStatus> {
    const checkedAt = new Date().toISOString();
    if (this.failureConfig.mode !== 'NONE') {
      return {
        healthy: false,
        latencyMs: 0,
        queueDepth: this.ordersById.size,
        checkedAt,
        message: `Simulação de indisponibilidade ativa: ${this.failureConfig.mode}`,
      };
    }
    return {
      healthy: true,
      latencyMs: 12,
      queueDepth: this.ordersById.size,
      checkedAt,
    };
  }

  async getCatalogSnapshot(): Promise<YunesCatalogSnapshot> {
    return {
      source: 'MOCK_YUNES',
      syncedAt: new Date().toISOString(),
      catalog: structuredClone(this.catalog),
      integrationNotes:
        '[PREENCHER] Substituir MockYunesAdapter por cliente HTTP/Ponte Yunes com códigos SKU reais, CNPJ/loja e endpoint de criação de comanda.',
    };
  }
}

export async function submitOrderWithRetry(
  adapter: YunesAdapter,
  payload: YunesPickupOrderPayload,
  maxRetries: number,
  retryDelayMs = 0,
): Promise<{ receipt: YunesOrderReceipt; attempts: number }> {
  let attempts = 0;
  let lastError: unknown;

  while (attempts <= maxRetries) {
    attempts += 1;
    try {
      const receipt = await adapter.submitPickupOrder(payload);
      return { receipt, attempts };
    } catch (error) {
      lastError = error;
      const isRetryable =
        error instanceof YunesAdapterError ? error.retryable : false;

      if (!isRetryable || attempts > maxRetries) {
        throw error;
      }

      if (retryDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
      }
    }
  }

  throw lastError;
}
