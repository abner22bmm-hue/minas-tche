/**
 * Configurações operacionais do cliente Minas Tchê (Uberlândia - MG).
 * Todos os valores dependentes do cliente estão marcados com `[PREENCHER]`
 * e devem ser validados com Geison, Lucas ou Taliene antes de ir para produção.
 */

export type FulfillmentMode = 'PICKUP_ONLY';
export type PaymentMode = 'STONE_ON_PICKUP';

export interface DailySchedule {
  /** 0 = Domingo ... 6 = Sábado */
  dayOfWeek: 0 | 1 | 2 | 3 | 4 | 5 | 6;
  dayLabel: string;
  isOpen: boolean;
  /** Formato HH:mm no fuso America/Sao_Paulo. `[PREENCHER]` confirmar horário real. */
  openTime: string;
  /** Formato HH:mm no fuso America/Sao_Paulo. `[PREENCHER]` confirmar horário real. */
  closeTime: string;
  /** Último horário aceito para agendamento de retirada (margem de forno). `[PREENCHER]` */
  lastPickupTime: string;
}

export interface InternalContactConfig {
  id: 'geison' | 'lucas' | 'taliene';
  name: string;
  role: 'DONO' | 'GESTOR' | 'SOCIA';
  /** Telefone WhatsApp em formato E.164 (`+5534...`). `[PREENCHER]` */
  whatsappPhone: string;
}

export interface MetaTechProviderConfig {
  /** Nome da provedora de tecnologia oficial Meta */
  techProviderName: 'ROV Soluções Inteligentes';
  /** App ID da ROV como Tech Provider na Meta. `[PREENCHER]` */
  techProviderAppId: string;
  /** WABA ID (WhatsApp Business Account) do cliente Minas Tchê. `[PREENCHER]` */
  wabaId: string;
  /** Phone Number ID vinculado ao número oficial do Minas Tchê. `[PREENCHER]` */
  phoneNumberId: string;
  /** Business Portfolio ID na Meta. `[PREENCHER]` */
  businessPortfolioId: string;
  /** Token de verificação do webhook (`hub.verify_token`). `[PREENCHER]` */
  webhookVerifyToken: string;
  /** App Secret usado para validar `X-Hub-Signature-256`. `[PREENCHER]` */
  appSecret: string;
  /** Coexistência ativa: humanos respondem no WhatsApp Business App no mesmo número */
  coexistenceEnabled: true;
  /** Duração padrão de pausa automática quando humano envia eco no Business App (minutos). `[PREENCHER]` */
  echoPauseCooldownMinutes: number;
}

export interface YunesIntegrationConfig {
  /** URL base da API ou ponte local do sistema Yunes. `[PREENCHER]` */
  baseUrl: string;
  /** Chave/token de autenticação no sistema Yunes. `[PREENCHER]` */
  apiKey: string;
  /** Código da loja/unidade no Yunes. `[PREENCHER]` */
  storeCode: string;
  /** Identificador do caixa/terminal Stone associado à retirada. `[PREENCHER]` */
  stoneTerminalLabel: string;
  /** Timeout em ms para chamadas Yunes */
  timeoutMs: number;
  /** Quantidade máxima de retentativas automáticas em falhas transitórias */
  maxRetries: number;
}

export interface OutboundGovernanceConfig {
  /** Horário-gatilho para lembrete de recorrente que não pediu no dia de costume (HH:mm). `[PREENCHER]` */
  recurringReminderTriggerTime: string;
  /** Intervalo mínimo (em dias) entre mensagens ativas para o mesmo cliente. `[PREENCHER]` */
  cooldownDays: number;
  /** Nome do template aprovado pela Meta para lembrete recorrente. `[PREENCHER]` */
  recurringTemplateName: string;
  /** Nome do template aprovado pela Meta para promoções à base própria. `[PREENCHER]` */
  promoTemplateName: string;
  /** Idioma do template Meta */
  templateLanguageCode: string;
}

export interface RestaurantConfig {
  brandName: string;
  legalName: string;
  city: string;
  timezone: string;
  /** Endereço completo em Uberlândia/MG para retirada no balcão. `[PREENCHER]` */
  address: string;
  /** Ponto de referência ou instruções do balcão de retirada. `[PREENCHER]` */
  pickupCounterInstructions: string;
  /** Link do Google Maps da unidade. `[PREENCHER]` */
  googleMapsUrl: string;
  /** Número oficial exibido ao cliente (mesmo da coexistência). `[PREENCHER]` */
  whatsappDisplayNumber: string;
  /** Regra inegociável: somente retirada no balcão */
  fulfillmentMode: FulfillmentMode;
  /** Regra inegociável: pagamento somente na maquininha Stone na retirada */
  paymentMode: PaymentMode;
  /** Bandeiras e modalidades aceitas na maquininha Stone. `[PREENCHER]` */
  acceptedStoneMethodsText: string;
  /** Informações do rodízio no salão para clientes que perguntarem. `[PREENCHER]` */
  dineInRodizioSummary: string;
  /** Tempo mínimo de preparo em minutos antes do horário de retirada. `[PREENCHER]` */
  minPrepLeadMinutes: number;
  /** Intervalo entre janelas de retirada disponíveis (em minutos). `[PREENCHER]` */
  pickupSlotIntervalMinutes: number;
  /** Limite máximo de pizzas por pedido no WhatsApp sem aprovação humana. `[PREENCHER]` */
  maxPizzasPerOrder: number;
  /** Ticket médio de referência para alertas/relatórios executivos */
  referenceAverageTicketBrl: number;
  /** Volume de referência sexta-feira */
  referenceFridayConversations: number;
  openingHours: DailySchedule[];
  contacts: {
    geison: InternalContactConfig;
    lucas: InternalContactConfig;
    taliene: InternalContactConfig;
  };
  meta: MetaTechProviderConfig;
  yunes: YunesIntegrationConfig;
  outbound: OutboundGovernanceConfig;
}

export function createDefaultRestaurantConfig(): RestaurantConfig {
  return {
    brandName: 'Minas Tchê',
    legalName: '[PREENCHER: Razão Social / CNPJ Minas Tchê]',
    city: 'Uberlândia - MG',
    timezone: 'America/Sao_Paulo',
    address: '[PREENCHER: Endereço completo do Minas Tchê em Uberlândia - MG, número e bairro]',
    pickupCounterInstructions:
      '[PREENCHER: Instruções de retirada no balcão, ex: informar código do pedido no caixa]',
    googleMapsUrl: '[PREENCHER: URL Google Maps Minas Tchê Uberlândia]',
    whatsappDisplayNumber: '[PREENCHER: +55 34 9XXXX-XXXX]',
    fulfillmentMode: 'PICKUP_ONLY',
    paymentMode: 'STONE_ON_PICKUP',
    acceptedStoneMethodsText:
      '[PREENCHER: Débito, Crédito e Vale-Refeição aceitos na maquininha Stone no balcão]',
    dineInRodizioSummary:
      'Nosso rodízio de pizza grande no salão tem valor e horários definidos pela casa ([PREENCHER: valor por pessoa e dias do rodízio presencial]). Pelo WhatsApp fazemos pedidos para retirada no balcão!',
    minPrepLeadMinutes: 25, // [PREENCHER: tempo médio real de forno]
    pickupSlotIntervalMinutes: 15, // [PREENCHER: granularidade real das janelas]
    maxPizzasPerOrder: 15, // [PREENCHER: limite máximo sem intervenção de atendente]
    referenceAverageTicketBrl: 90,
    referenceFridayConversations: 300,
    openingHours: [
      {
        dayOfWeek: 0,
        dayLabel: 'Domingo',
        isOpen: true, // [PREENCHER: confirmar funcionamento domingo]
        openTime: '18:00', // [PREENCHER]
        closeTime: '23:30', // [PREENCHER]
        lastPickupTime: '23:15', // [PREENCHER]
      },
      {
        dayOfWeek: 1,
        dayLabel: 'Segunda-feira',
        isOpen: false, // [PREENCHER: confirmar se abre segunda]
        openTime: '18:00',
        closeTime: '23:00',
        lastPickupTime: '22:45',
      },
      {
        dayOfWeek: 2,
        dayLabel: 'Terça-feira',
        isOpen: true, // [PREENCHER]
        openTime: '18:00', // [PREENCHER]
        closeTime: '23:30', // [PREENCHER]
        lastPickupTime: '23:15', // [PREENCHER]
      },
      {
        dayOfWeek: 3,
        dayLabel: 'Quarta-feira',
        isOpen: true, // [PREENCHER]
        openTime: '18:00', // [PREENCHER]
        closeTime: '23:30', // [PREENCHER]
        lastPickupTime: '23:15', // [PREENCHER]
      },
      {
        dayOfWeek: 4,
        dayLabel: 'Quinta-feira',
        isOpen: true, // [PREENCHER]
        openTime: '18:00', // [PREENCHER]
        closeTime: '23:30', // [PREENCHER]
        lastPickupTime: '23:15', // [PREENCHER]
      },
      {
        dayOfWeek: 5,
        dayLabel: 'Sexta-feira',
        isOpen: true, // [PREENCHER]
        openTime: '18:00', // [PREENCHER]
        closeTime: '23:45', // [PREENCHER]
        lastPickupTime: '23:30', // [PREENCHER]
      },
      {
        dayOfWeek: 6,
        dayLabel: 'Sábado',
        isOpen: true, // [PREENCHER]
        openTime: '18:00', // [PREENCHER]
        closeTime: '23:45', // [PREENCHER]
        lastPickupTime: '23:30', // [PREENCHER]
      },
    ],
    contacts: {
      geison: {
        id: 'geison',
        name: 'Geison',
        role: 'DONO',
        whatsappPhone: '[PREENCHER: +55 34 WhatsApp Geison]',
      },
      lucas: {
        id: 'lucas',
        name: 'Lucas',
        role: 'GESTOR',
        whatsappPhone: '[PREENCHER: +55 34 WhatsApp Lucas]',
      },
      taliene: {
        id: 'taliene',
        name: 'Taliene',
        role: 'SOCIA',
        whatsappPhone: '[PREENCHER: +55 34 WhatsApp Taliene]',
      },
    },
    meta: {
      techProviderName: 'ROV Soluções Inteligentes',
      techProviderAppId: '[PREENCHER: ROV_META_APP_ID]',
      wabaId: '[PREENCHER: MINAS_TCHE_WABA_ID]',
      phoneNumberId: '[PREENCHER: MINAS_TCHE_PHONE_NUMBER_ID]',
      businessPortfolioId: '[PREENCHER: MINAS_TCHE_BUSINESS_ID]',
      webhookVerifyToken: '[PREENCHER: META_WEBHOOK_VERIFY_TOKEN]',
      appSecret: '[PREENCHER: META_APP_SECRET]',
      coexistenceEnabled: true,
      echoPauseCooldownMinutes: 45, // [PREENCHER: tempo de pausa após resposta humana no Business App]
    },
    yunes: {
      baseUrl: '[PREENCHER: YUNES_API_BASE_URL]',
      apiKey: '[PREENCHER: YUNES_API_KEY]',
      storeCode: '[PREENCHER: YUNES_STORE_CODE]',
      stoneTerminalLabel: '[PREENCHER: STONE_POS_BALCAO_01]',
      timeoutMs: 4000,
      maxRetries: 2,
    },
    outbound: {
      recurringReminderTriggerTime: '19:30', // [PREENCHER: melhor horário para lembrete de recorrente]
      cooldownDays: 7, // [PREENCHER: frequência máxima de contato ativo]
      recurringTemplateName: '[PREENCHER: template_meta_lembrete_recorrente]',
      promoTemplateName: '[PREENCHER: template_meta_promocao_base]',
      templateLanguageCode: 'pt_BR',
    },
  };
}
