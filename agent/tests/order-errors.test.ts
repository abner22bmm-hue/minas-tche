import { describe, expect, it } from 'vitest';
import { MockYunesAdapter } from '../src/adapters/yunes/mock-yunes-adapter.js';
import { WhatsAppAgentOrchestrator } from '../src/orchestrator.js';

describe('Tratamento de pedidos com erro e validações operacionais', () => {
  // Sexta-feira 19:00 BRT (22:00 UTC)
  const FRIDAY_1900 = new Date('2026-12-04T22:00:00.000Z');
  // Segunda-feira 19:30 BRT (22:30 UTC) — fechada no config padrão [PREENCHER]
  const MONDAY_1930 = new Date('2026-12-07T22:30:00.000Z');

  it('recusa pedido de delivery educadamente, oferece retirada no balcão e não envia à Yunes', async () => {
    const orchestrator = new WhatsAppAgentOrchestrator();
    const yunes = orchestrator.yunesAdapter as MockYunesAdapter;

    const res = await orchestrator.simulateInboundText({
      from: '5534999000010',
      customerName: 'Mariana',
      text: 'Quero 1 pizza grande de calabresa para entregar na Av. João Naves, qual a taxa de entrega?',
      now: FRIDAY_1900,
    });

    expect(res.action).toBe('AI_REPLIED');
    expect(res.orderSubmitted).toBeUndefined();
    expect((res.replyText ?? '').toLowerCase()).toContain('não fazemos delivery');
    expect((res.replyText ?? '').toLowerCase()).toContain('somente com retirada no balcão');
    expect((res.replyText ?? '').toLowerCase()).toContain('maquininha stone');
    expect(yunes.getSubmittedOrders()).toHaveLength(0);
  });

  it('rejeita item ou sabor inexistente no cardápio sem enviar lixo à Yunes e escala com OUT_OF_MENU ao insistir', async () => {
    const orchestrator = new WhatsAppAgentOrchestrator();
    const yunes = orchestrator.yunesAdapter as MockYunesAdapter;

    const first = await orchestrator.simulateInboundText({
      from: '5534999000011',
      text: 'Quero 1 pizza grande de lagosta com caviar para retirar às 20:30',
      now: FRIDAY_1900,
    });

    expect(first.action).toBe('AI_REPLIED');
    expect((first.replyText ?? '').toLowerCase()).toContain('não temos');
    expect(yunes.getSubmittedOrders()).toHaveLength(0);

    // Deve ter sinalizado pendência operacional para o Lucas
    const lucasAlerts = orchestrator.governanceRepo.listAlerts('lucas');
    expect(lucasAlerts.some((a) => a.category === 'MISSING_INFO')).toBe(true);

    // Insistência em item fora do cardápio escala com motivo OUT_OF_MENU
    const second = await orchestrator.simulateInboundText({
      from: '5534999000011',
      text: 'Quero 1 hambúrguer artesanal mesmo assim',
      now: new Date(FRIDAY_1900.getTime() + 10_000),
    });

    expect(second.action).toBe('HANDOFF_TRIGGERED');
    expect(second.handoffRecord?.reason).toBe('OUT_OF_MENU');
    expect(yunes.getSubmittedOrders()).toHaveLength(0);
  });

  it('bloqueia quantidades inválidas (0, negativa e excessiva) e tamanho não suportado', async () => {
    const orchestrator = new WhatsAppAgentOrchestrator();
    const yunes = orchestrator.yunesAdapter as MockYunesAdapter;

    const zeroQty = await orchestrator.simulateInboundText({
      from: '5534999000012',
      text: 'Quero 0 pizza de calabresa',
      now: FRIDAY_1900,
    });
    expect((zeroQty.replyText ?? '').toLowerCase()).toContain('pelo menos 1');
    expect(yunes.getSubmittedOrders()).toHaveLength(0);

    const negativeQty = await orchestrator.simulateInboundText({
      from: '5534999000013',
      text: 'Quero -2 pizzas de mussarela',
      now: FRIDAY_1900,
    });
    expect((negativeQty.replyText ?? '').toLowerCase()).toContain('pelo menos 1');
    expect(yunes.getSubmittedOrders()).toHaveLength(0);

    const brotoSize = await orchestrator.simulateInboundText({
      from: '5534999000014',
      text: 'Quero uma pizza broto de calabresa às 20:30',
      now: FRIDAY_1900,
    });
    expect(brotoSize.replyText).toContain('Pizza Grande');
    expect(yunes.getSubmittedOrders()).toHaveLength(0);

    const excessiveQty = await orchestrator.simulateInboundText({
      from: '5534999000015',
      text: 'Quero 40 pizzas de calabresa para hoje',
      now: FRIDAY_1900,
    });
    expect(excessiveQty.action).toBe('HANDOFF_TRIGGERED');
    expect(excessiveQty.handoffRecord?.reason).toBe('OUT_OF_MENU');
    expect(yunes.getSubmittedOrders()).toHaveLength(0);
  });

  it('valida horários inválidos, fora do expediente, abaixo do tempo de preparo e dia fechado', async () => {
    const orchestrator = new WhatsAppAgentOrchestrator();
    const yunes = orchestrator.yunesAdapter as MockYunesAdapter;

    // Horário impossível 25:99
    const invalidFmt = await orchestrator.simulateInboundText({
      from: '5534999000016',
      text: 'Quero 1 pizza grande de calabresa para retirar às 25:99',
      now: FRIDAY_1900,
    });
    expect((invalidFmt.replyText ?? '').toLowerCase()).toContain('não é válido');
    expect(yunes.getSubmittedOrders()).toHaveLength(0);

    // Horário fora do expediente (03:00 da manhã)
    const outsideHours = await orchestrator.simulateInboundText({
      from: '5534999000017',
      text: 'Quero 1 pizza grande de calabresa para retirar às 03:00',
      now: FRIDAY_1900,
    });
    expect((outsideHours.replyText ?? '').toLowerCase()).toContain('fora do nosso expediente');
    expect(yunes.getSubmittedOrders()).toHaveLength(0);

    // Tempo abaixo do preparo mínimo (19:00 -> em 5 minutos)
    const tooSoon = await orchestrator.simulateInboundText({
      from: '5534999000018',
      text: 'Quero 1 pizza grande de calabresa para retirar em 5 minutos',
      now: FRIDAY_1900,
    });
    expect((tooSoon.replyText ?? '').toLowerCase()).toContain('tempo mínimo de preparo');
    expect(yunes.getSubmittedOrders()).toHaveLength(0);

    // Segunda-feira (fechado no mock padrão)
    const closedDay = await orchestrator.simulateInboundText({
      from: '5534999000019',
      text: 'Quero 1 pizza grande de calabresa para retirar às 20:30',
      now: MONDAY_1930,
    });
    expect((closedDay.replyText ?? '').toLowerCase()).toContain('não estamos abertos');
    expect(yunes.getSubmittedOrders()).toHaveLength(0);
  });

  it('reforça que pagamento é somente na maquininha Stone na retirada quando cliente pede Pix ou link', async () => {
    const orchestrator = new WhatsAppAgentOrchestrator();
    const yunes = orchestrator.yunesAdapter as MockYunesAdapter;

    const pixQuestion = await orchestrator.simulateInboundText({
      from: '5534999000020',
      text: 'Manda a chave Pix ou link de pagamento para eu pagar adiantado pelo app',
      now: FRIDAY_1900,
    });
    expect((pixQuestion.replyText ?? '').toLowerCase()).toContain('não trabalhamos com pix');
    expect((pixQuestion.replyText ?? '').toLowerCase()).toContain('maquininha stone');
    expect(pixQuestion.replyText).not.toMatch(/https?:\/\//);

    // Mesmo no meio da confirmação, perguntar de Pix não confirma pedido nem envia link
    await orchestrator.simulateInboundText({
      from: '5534999000021',
      text: 'Quero 1 pizza grande de Mussarela para retirar às 20:30',
      now: FRIDAY_1900,
    });
    const pixAtConfirm = await orchestrator.simulateInboundText({
      from: '5534999000021',
      text: 'Posso pagar no Pix?',
      now: new Date(FRIDAY_1900.getTime() + 5_000),
    });
    expect(pixAtConfirm.orderSubmitted).toBeUndefined();
    expect((pixAtConfirm.replyText ?? '').toLowerCase()).toContain('maquininha stone');
    expect(yunes.getSubmittedOrders()).toHaveLength(0);
  });

  it('executa retry automático em falha transitória do Yunes e escala com segurança em falha persistente', async () => {
    // Caso 1: Falha transitória (1 falha seguida de sucesso no retry)
    const orchestratorRetry = new WhatsAppAgentOrchestrator();
    const yunesRetry = orchestratorRetry.yunesAdapter as MockYunesAdapter;
    yunesRetry.setFailureSimulation({ mode: 'TIMEOUT', remainingFailures: 1 });

    await orchestratorRetry.simulateInboundText({
      from: '5534999000022',
      text: 'Quero 1 pizza grande de Calabresa para retirar às 20:30',
      now: FRIDAY_1900,
    });
    const confirmOk = await orchestratorRetry.simulateInboundText({
      from: '5534999000022',
      text: 'Sim',
      now: new Date(FRIDAY_1900.getTime() + 5_000),
    });

    expect(confirmOk.orderSubmitted).toBeDefined();
    expect(yunesRetry.getAttemptCount()).toBe(2);
    expect(yunesRetry.getSubmittedOrders()).toHaveLength(1);

    // Caso 2: Falha persistente do Yunes -> fallback seguro + ORDER_ISSUE + alerta ao Lucas e Geison
    const orchestratorDown = new WhatsAppAgentOrchestrator();
    const yunesDown = orchestratorDown.yunesAdapter as MockYunesAdapter;
    yunesDown.setFailureSimulation({ mode: 'UNAVAILABLE' });

    await orchestratorDown.simulateInboundText({
      from: '5534999000023',
      text: 'Quero 1 pizza grande de Portuguesa para retirar às 20:30',
      now: FRIDAY_1900,
    });
    const confirmFail = await orchestratorDown.simulateInboundText({
      from: '5534999000023',
      text: 'Sim',
      now: new Date(FRIDAY_1900.getTime() + 5_000),
    });

    expect(confirmFail.action).toBe('HANDOFF_TRIGGERED');
    expect(confirmFail.handoffRecord?.reason).toBe('ORDER_ISSUE');
    expect(confirmFail.handoffRecord?.triggeredBy).toBe('YUNES_FAILURE');
    expect(confirmFail.replyText).not.toContain('MT-');
    expect(yunesDown.getSubmittedOrders()).toHaveLength(0);

    const lucasAlerts = orchestratorDown.governanceRepo.listAlerts('lucas');
    expect(lucasAlerts.some((a) => a.category === 'YUNES_ERROR')).toBe(true);
    expect(orchestratorDown.coexistence.getState('5534999000023').mode).toBe(
      'HUMAN_HANDOFF',
    );
  });

  it('rejeita metade desconhecida em pizza meio-a-meio e expõe healthCheck, snapshot de catálogo e consulta de status no YunesAdapter', async () => {
    const orchestrator = new WhatsAppAgentOrchestrator();
    const yunes = orchestrator.yunesAdapter as MockYunesAdapter;

    const halfUnknown = await orchestrator.simulateInboundText({
      from: '5534999000024',
      text: 'Quero 1 pizza grande meio calabresa meio lagosta para retirar às 20:30',
      now: FRIDAY_1900,
    });
    expect((halfUnknown.replyText ?? '').toLowerCase()).toContain('não temos');
    expect(yunes.getSubmittedOrders()).toHaveLength(0);

    const health = await yunes.healthCheck();
    expect(health.healthy).toBe(true);

    const snapshot = await yunes.getCatalogSnapshot();
    expect(snapshot.source).toBe('MOCK_YUNES');
    expect(snapshot.integrationNotes).toContain('[PREENCHER]');

    // Cria pedido válido e consulta status pelo código MT-0001
    await orchestrator.simulateInboundText({
      from: '5534999000025',
      text: 'Quero 1 pizza grande de Calabresa para retirar às 20:30',
      now: FRIDAY_1900,
    });
    const confirmed = await orchestrator.simulateInboundText({
      from: '5534999000025',
      text: 'Sim',
      now: new Date(FRIDAY_1900.getTime() + 5_000),
    });
    const pickupCode = confirmed.orderSubmitted!.pickupCode;
    yunes.updateOrderStatus(pickupCode, 'READY_FOR_PICKUP');

    const statusReply = await orchestrator.simulateInboundText({
      from: '5534999000025',
      text: `Qual o status do pedido ${pickupCode}?`,
      now: new Date(FRIDAY_1900.getTime() + 60_000),
    });
    expect(statusReply.replyText).toContain(pickupCode);
    expect(statusReply.replyText).toContain('READY_FOR_PICKUP');
  });
});
