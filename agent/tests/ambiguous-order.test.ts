import { describe, expect, it } from 'vitest';
import { MockYunesAdapter } from '../src/adapters/yunes/mock-yunes-adapter.js';
import { WhatsAppAgentOrchestrator } from '../src/orchestrator.js';

describe('Tratamento de pedidos ambíguos antes do envio à Yunes', () => {
  // Sexta-feira 19:00 BRT (22:00 UTC)
  const FRIDAY_1900 = new Date('2026-12-04T22:00:00.000Z');

  it('esclarece "quero uma grande de queijo e calabresa" para 1 meio-a-meio antes de enviar à Yunes', async () => {
    const orchestrator = new WhatsAppAgentOrchestrator();
    const yunes = orchestrator.yunesAdapter as MockYunesAdapter;
    const phone = '5534999100001';

    const step1 = await orchestrator.simulateInboundText({
      from: phone,
      customerName: 'Bruno',
      text: 'Quero uma grande de queijo e calabresa',
      now: FRIDAY_1900,
    });

    expect(step1.orderSubmitted).toBeUndefined();
    expect(yunes.getSubmittedOrders()).toHaveLength(0);
    expect((step1.replyText ?? '').toLowerCase()).toContain('meio-a-meio');
    expect((step1.replyText ?? '').toLowerCase()).toContain('2 pizzas grandes inteiras');

    const step2 = await orchestrator.simulateInboundText({
      from: phone,
      text: '1 meio a meio',
      now: new Date(FRIDAY_1900.getTime() + 10_000),
    });

    // Ainda falta o horário de retirada -> não pode enviar à Yunes!
    expect(step2.orderSubmitted).toBeUndefined();
    expect(yunes.getSubmittedOrders()).toHaveLength(0);
    expect((step2.replyText ?? '').toLowerCase()).toContain('horário');

    const step3 = await orchestrator.simulateInboundText({
      from: phone,
      text: '20:30',
      now: new Date(FRIDAY_1900.getTime() + 20_000),
    });

    expect(step3.orderSubmitted).toBeUndefined();
    expect(yunes.getSubmittedOrders()).toHaveLength(0);
    expect(step3.replyText).toContain('Meio Mussarela / Meio Calabresa');
    expect((step3.replyText ?? '').toLowerCase()).toContain('maquininha stone');

    const step4 = await orchestrator.simulateInboundText({
      from: phone,
      text: 'Sim, pode confirmar',
      now: new Date(FRIDAY_1900.getTime() + 30_000),
    });

    expect(step4.orderSubmitted).toBeDefined();
    const orders = yunes.getSubmittedOrders();
    expect(orders).toHaveLength(1);
    expect(orders[0]!.payload.items).toHaveLength(1);
    expect(orders[0]!.payload.items[0]!.flavors).toHaveLength(2);
    expect(orders[0]!.payload.pickupTime).toBe('20:30');
  });

  it('esclarece "quero uma grande de queijo e calabresa" para 2 pizzas inteiras quando cliente opta por 2 inteiras', async () => {
    const orchestrator = new WhatsAppAgentOrchestrator();
    const yunes = orchestrator.yunesAdapter as MockYunesAdapter;
    const phone = '5534999100002';

    await orchestrator.simulateInboundText({
      from: phone,
      text: 'Quero uma grande de queijo e calabresa para retirar às 20:45',
      now: FRIDAY_1900,
    });
    expect(yunes.getSubmittedOrders()).toHaveLength(0);

    const clarify = await orchestrator.simulateInboundText({
      from: phone,
      text: 'São 2 pizzas inteiras',
      now: new Date(FRIDAY_1900.getTime() + 10_000),
    });

    expect(clarify.orderSubmitted).toBeUndefined();
    expect(clarify.replyText).toContain('Mussarela');
    expect(clarify.replyText).toContain('Calabresa');
    expect(clarify.replyText).toContain('20:45');

    const confirm = await orchestrator.simulateInboundText({
      from: phone,
      text: 'Sim',
      now: new Date(FRIDAY_1900.getTime() + 20_000),
    });

    expect(confirm.orderSubmitted).toBeDefined();
    const orders = yunes.getSubmittedOrders();
    expect(orders).toHaveLength(1);
    expect(orders[0]!.payload.items).toHaveLength(2);
    expect(orders[0]!.payload.totalBrl).toBe(138); // 68 + 70
  });

  it('esclarece pedido vago "quero a mesma de sempre" antes de criar pedido na Yunes', async () => {
    const orchestrator = new WhatsAppAgentOrchestrator();
    const yunes = orchestrator.yunesAdapter as MockYunesAdapter;
    const phone = '5534999100003';

    const s1 = await orchestrator.simulateInboundText({
      from: phone,
      text: 'Oi, quero a mesma de sempre',
      now: FRIDAY_1900,
    });

    expect(s1.orderSubmitted).toBeUndefined();
    expect(yunes.getSubmittedOrders()).toHaveLength(0);
    expect((s1.replyText ?? '').toLowerCase()).toContain('sabor');

    const s2 = await orchestrator.simulateInboundText({
      from: phone,
      text: 'Quero 1 pizza grande de Frango com Catupiry para retirar às 20:30',
      now: new Date(FRIDAY_1900.getTime() + 10_000),
    });
    expect(s2.replyText).toContain('Frango com Catupiry');

    const s3 = await orchestrator.simulateInboundText({
      from: phone,
      text: 'Sim',
      now: new Date(FRIDAY_1900.getTime() + 20_000),
    });
    expect(s3.orderSubmitted).toBeDefined();
    expect(yunes.getSubmittedOrders()).toHaveLength(1);
  });

  it('detecta observação contraditória ("sem cebola mas com bastante cebola") e só finaliza após resposta objetiva', async () => {
    const orchestrator = new WhatsAppAgentOrchestrator();
    const yunes = orchestrator.yunesAdapter as MockYunesAdapter;
    const phone = '5534999100004';

    const s1 = await orchestrator.simulateInboundText({
      from: phone,
      text: 'Quero 1 pizza grande de calabresa sem cebola mas com bastante cebola para retirar às 20:30',
      now: FRIDAY_1900,
    });

    expect(s1.orderSubmitted).toBeUndefined();
    expect(yunes.getSubmittedOrders()).toHaveLength(0);
    expect((s1.replyText ?? '').toLowerCase()).toContain('sem cebola');
    expect((s1.replyText ?? '').toLowerCase()).toContain('com cebola');

    const s2 = await orchestrator.simulateInboundText({
      from: phone,
      text: 'Sem cebola mesmo',
      now: new Date(FRIDAY_1900.getTime() + 10_000),
    });

    expect(s2.orderSubmitted).toBeUndefined();
    expect(s2.replyText).toContain('Calabresa');
    expect(s2.replyText).toContain('sem cebola');
    expect(s2.replyText).toContain('20:30');

    const s3 = await orchestrator.simulateInboundText({
      from: phone,
      text: 'Sim',
      now: new Date(FRIDAY_1900.getTime() + 20_000),
    });

    expect(s3.orderSubmitted).toBeDefined();
    const orders = yunes.getSubmittedOrders();
    expect(orders).toHaveLength(1);
    expect(orders[0]!.payload.items[0]!.notes).toContain('sem cebola');
  });

  it('esclarece bebida genérica ("uma coca") e horário conflitante antes de confirmar', async () => {
    const orchestrator = new WhatsAppAgentOrchestrator();
    const yunes = orchestrator.yunesAdapter as MockYunesAdapter;
    const phone = '5534999100005';

    // Horário conflitante
    const conflictTime = await orchestrator.simulateInboundText({
      from: phone,
      text: 'Quero 1 pizza grande de Calabresa para retirar às 20:00 ou 21:00',
      now: FRIDAY_1900,
    });
    expect(conflictTime.replyText).toContain('20:00');
    expect(conflictTime.replyText).toContain('21:00');
    expect(yunes.getSubmittedOrders()).toHaveLength(0);

    const resolveTime = await orchestrator.simulateInboundText({
      from: phone,
      text: '21:00',
      now: new Date(FRIDAY_1900.getTime() + 10_000),
    });
    expect(resolveTime.replyText).toContain('21:00');
    expect(resolveTime.replyText).toContain('Calabresa');

    // Bebida genérica em outro cliente
    const phone2 = '5534999100006';
    const bevAmbiguous = await orchestrator.simulateInboundText({
      from: phone2,
      text: 'Quero uma coca',
      now: FRIDAY_1900,
    });
    expect(bevAmbiguous.replyText).toContain('Coca-Cola 2L');
    expect(bevAmbiguous.replyText).toContain('Lata 350ml');
    expect(yunes.getSubmittedOrders()).toHaveLength(0);
  });
});
