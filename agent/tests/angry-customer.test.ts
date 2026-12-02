import { describe, expect, it } from 'vitest';
import { MockYunesAdapter } from '../src/adapters/yunes/mock-yunes-adapter.js';
import { MockMetaWhatsAppClient } from '../src/meta/client.js';
import { WhatsAppAgentOrchestrator } from '../src/orchestrator.js';

describe('Cliente irritado, reclamações e repasse no mesmo número', () => {
  const FRIDAY_2000 = new Date('2026-12-04T23:00:00.000Z');

  it('responde com empatia sem defensividade, pausa bot no mesmo número e registra COMPLAINT quando cliente grita por demora', async () => {
    const orchestrator = new WhatsAppAgentOrchestrator();
    const metaClient = orchestrator.metaClient as MockMetaWhatsAppClient;
    const yunes = orchestrator.yunesAdapter as MockYunesAdapter;
    const phone = '5534999200001';

    const res = await orchestrator.simulateInboundText({
      from: phone,
      customerName: 'Carlos',
      text: 'DEMORA ABSURDA! FAZ 1 HORA QUE PEDI E NADA!! ISSO É UM ABSURDO!',
      now: FRIDAY_2000,
    });

    expect(res.action).toBe('HANDOFF_TRIGGERED');
    expect(res.coexistenceMode).toBe('HUMAN_HANDOFF');
    expect(res.handoffRecord?.reason).toBe('COMPLAINT');
    expect(res.handoffRecord?.sentimentScore).toBeLessThanOrEqual(-0.45);
    expect((res.replyText ?? '').toLowerCase()).toContain('sinto muito');
    expect((res.replyText ?? '').toLowerCase()).toContain('mesmo whatsapp');
    expect((res.replyText ?? '').toLowerCase()).not.toContain('culpa sua');
    expect(yunes.getSubmittedOrders()).toHaveLength(0);

    // Verifica pausa via coexistência no mesmo número
    expect(orchestrator.coexistence.getState(phone).mode).toBe('HUMAN_HANDOFF');

    // Mensagens subsequentes do cliente irritado NÃO devem ser respondidas pelo bot
    const sentCountAfterHandoff = metaClient.getMessagesFor(phone).length;
    const followUp1 = await orchestrator.simulateInboundText({
      from: phone,
      text: 'Vocês vão resolver isso ou não?!',
      now: new Date(FRIDAY_2000.getTime() + 20_000),
    });
    const followUp2 = await orchestrator.simulateInboundText({
      from: phone,
      text: 'Estou esperando o atendente aqui',
      now: new Date(FRIDAY_2000.getTime() + 40_000),
    });

    expect(followUp1.action).toBe('IGNORED_PAUSED');
    expect(followUp2.action).toBe('IGNORED_PAUSED');
    expect(metaClient.getMessagesFor(phone)).toHaveLength(sentCountAfterHandoff);

    // Histórico preservado na sessão para o atendente humano
    const session = orchestrator.sessionRepo.get(phone)!;
    expect(session.messages.some((m) => m.text.includes('resolver isso'))).toBe(true);

    // Alertas internos gerados para Lucas (operacional) e Geison (executivo)
    expect(
      orchestrator.governanceRepo
        .listAlerts('lucas')
        .some((a) => a.category === 'HANDOFF_ESCALATION'),
    ).toBe(true);
    expect(
      orchestrator.governanceRepo
        .listAlerts('geison')
        .some((a) => a.category === 'COMPLAINT_CRITICAL'),
    ).toBe(true);
  });

  it('classifica reclamação de pizza fria/errada com ameaça de não voltar e registra motivos no HandoffRepository', async () => {
    const orchestrator = new WhatsAppAgentOrchestrator();
    const phone = '5534999200002';

    const res = await orchestrator.simulateInboundText({
      from: phone,
      customerName: 'Fernanda',
      text: 'Minha pizza veio fria e errada, isso é um lixo, nunca mais compro com vocês!',
      now: FRIDAY_2000,
    });

    expect(res.action).toBe('HANDOFF_TRIGGERED');
    expect(res.handoffRecord?.reason).toBe('COMPLAINT');
    expect(res.handoffRecord?.secondaryReasons).toContain('ORDER_ISSUE');
    expect(res.handoffRecord?.createdAt).toBeDefined();

    const storedHandoffs = orchestrator.handoffRepo.findByCustomer(phone);
    expect(storedHandoffs).toHaveLength(1);
    expect(storedHandoffs[0]!.summary).toContain('fria e errada');
  });

  it('repassa imediatamente por REQUESTED_HUMAN e permite retomar IA depois da conclusão humana', async () => {
    const orchestrator = new WhatsAppAgentOrchestrator();
    const phone = '5534999200003';

    const reqHuman = await orchestrator.simulateInboundText({
      from: phone,
      text: 'Não quero falar com robô, quero falar com o gerente por favor',
      now: FRIDAY_2000,
    });

    expect(reqHuman.action).toBe('HANDOFF_TRIGGERED');
    expect(reqHuman.handoffRecord?.reason).toBe('REQUESTED_HUMAN');
    expect(orchestrator.coexistence.getState(phone).mode).toBe('HUMAN_HANDOFF');

    // Bot fica mudo enquanto humano atende
    const silent = await orchestrator.simulateInboundText({
      from: phone,
      text: 'Oi?',
      now: new Date(FRIDAY_2000.getTime() + 10_000),
    });
    expect(silent.action).toBe('IGNORED_PAUSED');

    // Após o atendimento humano terminar, operador retoma a IA
    orchestrator.resumeConversation(
      phone,
      'lucas',
      new Date(FRIDAY_2000.getTime() + 120_000),
    );
    expect(orchestrator.coexistence.getState(phone).mode).toBe('AI_ACTIVE');

    const resumed = await orchestrator.simulateInboundText({
      from: phone,
      text: 'Oi, agora quero pedir 1 pizza grande de Calabresa para retirar às 21:00',
      now: new Date(FRIDAY_2000.getTime() + 180_000),
    });
    expect(resumed.action).toBe('AI_REPLIED');
    expect(resumed.replyText).toContain('Calabresa');
  });
});
