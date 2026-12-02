import { OrderStatus, PickupOrder } from '@/types/dashboard';

export interface YunesAdapterStatus {
  mode: 'mock';
  providerName: string;
  endpointConfigured: boolean;
  lastOrderId: string;
  lastSyncAt: string;
  simulatedLatencyMs: number;
  rodizioInYunesConfirmed: boolean;
  pendingFields: Array<{
    field: string;
    tag: 'PREENCHER' | 'CONFIRMAR';
    owner: string;
    detail: string;
  }>;
}

export interface YunesOrderPushResult {
  success: boolean;
  yunesSyncId: string;
  latencyMs: number;
  mode: 'mock';
  timestamp: string;
}

export interface YunesAdapter {
  getStatusSnapshot: (lastOrderCode?: string) => YunesAdapterStatus;
  ping: () => Promise<{ ok: boolean; latencyMs: number; timestamp: string; message: string }>;
  pushPickupOrder: (order: PickupOrder) => Promise<YunesOrderPushResult>;
  syncOrderStatus: (yunesSyncId: string, nextStatus: OrderStatus) => Promise<{ ok: boolean; latencyMs: number }>;
}

const INITIAL_PENDING_FIELDS: YunesAdapterStatus['pendingFields'] = [
  {
    field: 'YUNES_API_BASE_URL',
    tag: 'PREENCHER',
    owner: 'Suporte Yunes / Lucas',
    detail: 'Endpoint oficial de produção ou gateway local do PDV da Minas Tchê.',
  },
  {
    field: 'YUNES_API_TOKEN & STORE_ID',
    tag: 'PREENCHER',
    owner: 'Lucas / Geison',
    detail: 'Credenciais de autenticação e código da loja em Uberlândia.',
  },
  {
    field: 'PDV_COD_RETIRADA_BALCAO',
    tag: 'PREENCHER',
    owner: 'Lucas',
    detail: 'Código de tipo de pedido "Retirada no Balcão" (delivery desativado).',
  },
  {
    field: 'RODIZIO_PASSA_PELA_YUNES',
    tag: 'CONFIRMAR',
    owner: 'Geison / Lucas',
    detail: 'Confirmar se o consumo de rodízio no salão é lançado na Yunes para compor baixa de estoque.',
  },
];

export const yunesMockAdapter: YunesAdapter = {
  getStatusSnapshot(lastOrderCode = '#MT-4821') {
    return {
      mode: 'mock',
      providerName: 'Yunes PDV (Adapter Isolado)',
      endpointConfigured: false,
      lastOrderId: lastOrderCode,
      lastSyncAt: '20:14:08',
      simulatedLatencyMs: 42,
      rodizioInYunesConfirmed: false,
      pendingFields: INITIAL_PENDING_FIELDS,
    };
  },

  async ping() {
    const latencyMs = 36 + (Date.now() % 19);
    await new Promise((resolve) => setTimeout(resolve, 260));
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    return {
      ok: true,
      latencyMs,
      timestamp: `${hh}:${mm}:${ss}`,
      message: `Adapter Mock respondeu em ${latencyMs}ms • Pronto para trocar para endpoint real Yunes [PREENCHER].`,
    };
  },

  async pushPickupOrder(order: PickupOrder) {
    const latencyMs = 34 + (order.code.length * 3);
    await new Promise((resolve) => setTimeout(resolve, 180));
    return {
      success: true,
      yunesSyncId: order.yunesSyncId,
      latencyMs,
      mode: 'mock',
      timestamp: new Date().toLocaleTimeString('pt-BR', { hour12: false }),
    };
  },

  async syncOrderStatus(yunesSyncId: string, nextStatus: OrderStatus) {
    const latencyMs = 28 + (nextStatus.length * 2);
    await new Promise((resolve) => setTimeout(resolve, 120));
    return {
      ok: Boolean(yunesSyncId),
      latencyMs,
    };
  },
};
