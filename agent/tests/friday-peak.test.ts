import { describe, expect, it } from 'vitest';
import { MockYunesAdapter } from '../src/adapters/yunes/mock-yunes-adapter.js';
import { MockMetaWhatsAppClient } from '../src/meta/client.js';
import { WhatsAppAgentOrchestrator } from '../src/orchestrator.js';

describe('Pico de Sexta-feira (~300 conversas simultâneas/sequenciais)', () => {
  // Sexta-feira 19:30 no horário de Brasília (America/Sao_Paulo = UTC-3)
  const FRIDAY_NIGHT = new Date('2026-12-04T22:30:00.000Z');

  it('processa 300 conversas realísticas com isolamento estrito, idempotência, ticket médio ~R$ 90 e contabilidade exata', async () => {
    const orchestrator = new WhatsAppAgentOrchestrator();
    const metaClient = orchestrator.metaClient as MockMetaWhatsAppClient;
    const yunesAdapter = orchestrator.yunesAdapter as MockYunesAdapter;

    const completeOrderTemplates = [
      {
        msg: 'Boa noite! Quero 1 pizza grande de Calabresa para retirar às 20:15',
        expectedFlavor: 'Calabresa',
      },
      {
        msg: 'Quero 1 pizza grande meio Mussarela meio Calabresa com borda de catupiry para retirar às 20:30',
        expectedFlavor: 'Mussarela',
      },
      {
        msg: 'Oi, quero uma pizza grande de Frango com Catupiry sem cebola e 1 Coca-Cola 2L para retirar às 20:45',
        expectedFlavor: 'Frango com Catupiry',
      },
      {
        msg: 'Quero 1 pizza grande de Picanha na Brasa bem assada para retirar às 21:00',
        expectedFlavor: 'Picanha na Brasa',
      },
      {
        msg: 'Manda 1 pizza grande de Moda Minas Tchê com adicional de bacon para retirar às 21:15',
        expectedFlavor: 'Moda Minas Tchê',
      },
      {
        msg: 'Quero 1 pizza grande de Portuguesa e 1 Guaraná Antarctica 2L para retirar às 20:30',
        expectedFlavor: 'Portuguesa',
      },
      {
        msg: 'Quero 1 pizza grande de Costela Desfiada com borda de cheddar para retirar às 21:30',
        expectedFlavor: 'Costela Desfiada',
      },
      {
        msg: 'Quero 1 pizza grande de Pepperoni e 1 Coca-Cola Lata 350ml para retirar às 20:00',
        expectedFlavor: 'Pepperoni',
      },
    ];

    const customerPhone = (idx: number) =>
      `5534991${String(idx).padStart(6, '0')}`;

    const expectedOrderByPhone = new Map<string, string>();
    const expectedHandoffPhones = new Set<string>();
    const expectedEchoPhones = new Set<string>();
    let expectedConvertedDeliveryOrders = 0;

    const startedAt = performance.now();

    // Executa em lotes concorrentes de 30 conversas para simular pico realístico
    const BATCH_SIZE = 30;
    for (let batchStart = 1; batchStart <= 300; batchStart += BATCH_SIZE) {
      const batchPromises: Promise<void>[] = [];

      for (
        let i = batchStart;
        i < batchStart + BATCH_SIZE && i <= 300;
        i += 1
      ) {
        const phone = customerPhone(i);
        const name = `Cliente_${i}`;

        batchPromises.push(
          (async () => {
            if (i <= 150) {
              // 150 pedidos completos diretos com variações
              const tpl = completeOrderTemplates[i % completeOrderTemplates.length]!;
              const step1 = await orchestrator.simulateInboundText({
                from: phone,
                customerName: name,
                text: tpl.msg,
                now: FRIDAY_NIGHT,
              });
              expect(step1.action).toBe('AI_REPLIED');
              expect(step1.replyText).toContain('maquininha Stone');

              const step2 = await orchestrator.simulateInboundText({
                from: phone,
                customerName: name,
                text: 'Sim, pode confirmar',
                now: new Date(FRIDAY_NIGHT.getTime() + 15_000),
              });
              expect(step2.orderSubmitted).toBeDefined();
              expectedOrderByPhone.set(phone, tpl.expectedFlavor);
            } else if (i <= 190) {
              // 40 pedidos ambíguos esclarecidos antes de enviar à Yunes
              const s1 = await orchestrator.simulateInboundText({
                from: phone,
                customerName: name,
                text: 'Quero uma grande de queijo e calabresa',
                now: FRIDAY_NIGHT,
              });
              expect(s1.orderSubmitted).toBeUndefined();
              expect((s1.replyText ?? '').toLowerCase()).toContain('meio-a-meio');

              const s2 = await orchestrator.simulateInboundText({
                from: phone,
                customerName: name,
                text: '1 meio a meio para retirar às 20:45',
                now: new Date(FRIDAY_NIGHT.getTime() + 10_000),
              });
              expect(s2.replyText).toContain('maquininha Stone');

              const s3 = await orchestrator.simulateInboundText({
                from: phone,
                customerName: name,
                text: 'Sim',
                now: new Date(FRIDAY_NIGHT.getTime() + 20_000),
              });
              expect(s3.orderSubmitted).toBeDefined();
              expectedOrderByPhone.set(phone, 'Mussarela');
            } else if (i <= 225) {
              // 35 perguntas de delivery (metade converte para retirada)
              const d1 = await orchestrator.simulateInboundText({
                from: phone,
                customerName: name,
                text: 'Vocês fazem delivery no bairro Santa Mônica?',
                now: FRIDAY_NIGHT,
              });
              expect((d1.replyText ?? '').toLowerCase()).toContain('retirada no balcão');
              expect(d1.orderSubmitted).toBeUndefined();

              if (i % 2 === 0) {
                const d2 = await orchestrator.simulateInboundText({
                  from: phone,
                  customerName: name,
                  text: 'Entendi, então quero 1 pizza grande de Portuguesa para retirar às 21:00',
                  now: new Date(FRIDAY_NIGHT.getTime() + 12_000),
                });
                expect(d2.replyText).toContain('maquininha Stone');

                const d3 = await orchestrator.simulateInboundText({
                  from: phone,
                  customerName: name,
                  text: 'Sim',
                  now: new Date(FRIDAY_NIGHT.getTime() + 24_000),
                });
                expect(d3.orderSubmitted).toBeDefined();
                expectedOrderByPhone.set(phone, 'Portuguesa');
                expectedConvertedDeliveryOrders += 1;
              }
            } else if (i <= 260) {
              // 35 consultas de cardápio / Pix / saudação
              const q1 = await orchestrator.simulateInboundText({
                from: phone,
                customerName: name,
                text: i % 2 === 0 ? 'Oi, manda o cardápio?' : 'Aceita Pix?',
                now: FRIDAY_NIGHT,
              });
              expect(q1.action).toBe('AI_REPLIED');
              expect(q1.orderSubmitted).toBeUndefined();
            } else if (i <= 285) {
              // 25 repasses para humano (reclamação, pedido errado, pediu humano, fora do cardápio)
              const handoffPrompts = [
                'Demora absurda no meu pedido, isso é um absurdo!',
                'Meu pedido veio errado e a pizza fria',
                'Quero falar com um atendente humano por favor',
                'Quero orçamento de evento para 60 pessoas fora do cardápio',
              ];
              const h1 = await orchestrator.simulateInboundText({
                from: phone,
                customerName: name,
                text: handoffPrompts[i % handoffPrompts.length]!,
                now: FRIDAY_NIGHT,
              });
              expect(h1.action).toBe('HANDOFF_TRIGGERED');
              expectedHandoffPhones.add(phone);

              // Mensagem subsequente deve ser silenciada pela coexistência
              const h2 = await orchestrator.simulateInboundText({
                from: phone,
                customerName: name,
                text: 'Tem alguém aí?',
                now: new Date(FRIDAY_NIGHT.getTime() + 30_000),
              });
              expect(h2.action).toBe('IGNORED_PAUSED');
            } else {
              // 15 conversas assumidas por humano via eco do WhatsApp Business App
              await orchestrator.simulateInboundText({
                from: phone,
                customerName: name,
                text: 'Boa noite!',
                now: FRIDAY_NIGHT,
              });
              const echo = await orchestrator.simulateHumanBusinessAppEcho({
                toCustomerPhone: phone,
                text: 'Oi, aqui é o Lucas da equipe! Já te ajudo.',
                now: new Date(FRIDAY_NIGHT.getTime() + 5_000),
              });
              expect(echo.action).toBe('HUMAN_ECHO_PAUSED');
              expectedEchoPhones.add(phone);

              const afterEcho = await orchestrator.simulateInboundText({
                from: phone,
                customerName: name,
                text: 'Obrigado Lucas, quero ver sobre reserva de mesa',
                now: new Date(FRIDAY_NIGHT.getTime() + 10_000),
              });
              expect(afterEcho.action).toBe('IGNORED_PAUSED');
            }
          })(),
        );
      }

      await Promise.all(batchPromises);
    }

    const totalDurationMs = performance.now() - startedAt;
    const submittedOrders = yunesAdapter.getSubmittedOrders();
    const expectedTotalOrders = 150 + 40 + expectedConvertedDeliveryOrders;

    // 1. Contabilidade exata
    const metrics = orchestrator.getMetricsSnapshot();
    expect(metrics.totalCustomerConversations).toBe(300);
    expect(metrics.ordersSubmitted).toBe(expectedTotalOrders);
    expect(submittedOrders).toHaveLength(expectedTotalOrders);
    expect(metrics.handoffCount).toBe(25);
    expect(metrics.echoPausesCount).toBe(15);
    expect(
      metrics.aiResolvedConversations +
        expectedHandoffPhones.size +
        expectedEchoPhones.size,
    ).toBe(300);

    // 2. Integridade de estado e zero vazamento entre clientes
    const seenClientOrderIds = new Set<string>();
    const seenPickupCodes = new Set<string>();
    for (const stored of submittedOrders) {
      const phone = stored.payload.customer.phone;
      expect(expectedOrderByPhone.has(phone)).toBe(true);
      expect(expectedHandoffPhones.has(phone)).toBe(false);
      expect(expectedEchoPhones.has(phone)).toBe(false);

      const expectedFlavor = expectedOrderByPhone.get(phone)!;
      const pizzaFlavorNames = stored.payload.items
        .filter((item) => item.kind === 'PIZZA')
        .flatMap((item) => item.flavors?.map((f) => f.name) ?? []);
      expect(pizzaFlavorNames).toContain(expectedFlavor);

      // Regras de negócio invioláveis
      expect(stored.payload.fulfillmentType).toBe('COUNTER_PICKUP');
      expect(stored.payload.paymentMethod).toBe('STONE_ON_PICKUP');
      expect(stored.payload.origin).toBe('WHATSAPP_AI');

      // Unicidade de IDs
      expect(seenClientOrderIds.has(stored.payload.clientOrderId)).toBe(false);
      seenClientOrderIds.add(stored.payload.clientOrderId);
      expect(seenPickupCodes.has(stored.receipt.pickupCode)).toBe(false);
      seenPickupCodes.add(stored.receipt.pickupCode);
    }

    // 3. Idempotência na Yunes e deduplicação de webhook Meta
    const sampleOrder = submittedOrders[0]!;
    const replayReceipt = await yunesAdapter.submitPickupOrder(sampleOrder.payload);
    expect(replayReceipt.idempotentReplay).toBe(true);
    expect(replayReceipt.yunesOrderId).toBe(sampleOrder.receipt.yunesOrderId);
    expect(yunesAdapter.getSubmittedOrders()).toHaveLength(expectedTotalOrders);

    // Replay de webhook Meta com mesmo messageId não gera resposta duplicada
    const msgCountBeforeDup = metaClient.getSentMessages().length;
    const dupEvent = await orchestrator.simulateInboundText({
      from: customerPhone(1),
      messageId: 'wamid.duplicate.test.001',
      text: 'Oi',
      now: FRIDAY_NIGHT,
    });
    expect(dupEvent.action).toBe('AI_REPLIED');
    const dupReplay = await orchestrator.simulateInboundText({
      from: customerPhone(1),
      messageId: 'wamid.duplicate.test.001',
      text: 'Oi',
      now: FRIDAY_NIGHT,
    });
    expect(dupReplay.action).toBe('DUPLICATE_IGNORED');
    expect(metaClient.getSentMessages().length).toBe(msgCountBeforeDup + 1);

    // 4. Ticket médio coerente (~R$ 90,00) e baixa latência
    expect(metrics.averageTicketBrl).toBeGreaterThanOrEqual(75);
    expect(metrics.averageTicketBrl).toBeLessThanOrEqual(110);
    expect(totalDurationMs).toBeLessThan(5000);
    expect(metrics.averageResponseTimeMs).toBeLessThan(50);
  });
});
