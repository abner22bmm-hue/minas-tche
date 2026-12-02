import { describe, expect, it } from 'vitest';
import { validateOutboundCopy } from '../src/flows/outbound.js';
import { MockMetaWhatsAppClient } from '../src/meta/client.js';
import { signWebhookPayload } from '../src/meta/webhook.js';
import { WhatsAppAgentOrchestrator } from '../src/orchestrator.js';

describe('Fluxo Ativo Ético, Coexistência Meta (smb_message_echoes) e Canal Interno + Governança', () => {
  // Sexta-feira 20:00 BRT (23:00 UTC) — após gatilho padrão 19:30
  const FRIDAY_2000 = new Date('2026-12-04T23:00:00.000Z');
  // Sexta-feira 18:30 BRT (21:30 UTC) — antes do gatilho padrão 19:30
  const FRIDAY_1830 = new Date('2026-12-04T21:30:00.000Z');

  it('envia lembrete gentil apenas para recorrente que não pediu no dia de costume e respeita opt-out para sempre', async () => {
    const orchestrator = new WhatsAppAgentOrchestrator();
    const metaClient = orchestrator.metaClient as MockMetaWhatsAppClient;

    // 1. Cliente recorrente de sexta (day 5) que NÃO pediu hoje
    orchestrator.customerRepo.upsert({
      phone: '5534999300001',
      name: 'Rafael',
      isExistingCustomer: true,
      hasConsent: true,
      optedOut: false,
      typicalOrderDays: [5],
      orderHistory: [
        {
          yunesOrderId: 'YUN-000001',
          pickupCode: 'MT-0001',
          totalBrl: 84,
          createdAt: '2026-11-27T23:00:00.000Z',
          summary: '1x Pizza Grande Moda Minas Tchê',
        },
      ],
      lastOrderAt: '2026-11-27T23:00:00.000Z',
    });

    // 2. Cliente recorrente de sexta que JÁ pediu hoje
    orchestrator.customerRepo.upsert({
      phone: '5534999300002',
      name: 'Juliana',
      isExistingCustomer: true,
      hasConsent: true,
      optedOut: false,
      typicalOrderDays: [5],
      orderHistory: [
        {
          yunesOrderId: 'YUN-000002',
          pickupCode: 'MT-0002',
          totalBrl: 90,
          createdAt: '2026-12-04T21:45:00.000Z',
          summary: '1x Pizza Grande Calabresa',
        },
      ],
      lastOrderAt: '2026-12-04T21:45:00.000Z',
    });

    // 3. Lead que NÃO é da base própria
    orchestrator.customerRepo.upsert({
      phone: '5534999300003',
      name: 'Desconhecido',
      isExistingCustomer: false,
      hasConsent: false,
      optedOut: false,
      typicalOrderDays: [5],
      orderHistory: [],
    });

    // Antes do horário-gatilho (18:30 < 19:30) ninguém recebe
    const tooEarly = await orchestrator.runRecurringReminderCampaign(FRIDAY_1830);
    expect(tooEarly.sentCount).toBe(0);
    expect(tooEarly.decisions.every((d) => d.reason === 'BEFORE_TRIGGER_TIME')).toBe(
      true,
    );

    // Após horário-gatilho (20:00): apenas Rafael recebe
    const campaign = await orchestrator.runRecurringReminderCampaign(FRIDAY_2000);
    expect(campaign.sentCount).toBe(1);
    expect(campaign.blockedCount).toBe(2);

    const rafaelDecision = campaign.decisions.find(
      (d) => d.phone === '5534999300001',
    )!;
    const julianaDecision = campaign.decisions.find(
      (d) => d.phone === '5534999300002',
    )!;
    const unknownDecision = campaign.decisions.find(
      (d) => d.phone === '5534999300003',
    )!;

    expect(rafaelDecision.sent).toBe(true);
    expect(julianaDecision.sent).toBe(false);
    expect(julianaDecision.reason).toBe('ALREADY_ORDERED_TODAY');
    expect(unknownDecision.sent).toBe(false);
    expect(unknownDecision.reason).toBe('NOT_EXISTING_CUSTOMER');

    // Rafael responde "PARAR" -> opt-out imediato e permanente
    const optOutRes = await orchestrator.simulateInboundText({
      from: '5534999300001',
      text: 'PARAR',
      now: new Date(FRIDAY_2000.getTime() + 60_000),
    });
    expect(optOutRes.action).toBe('OPT_OUT_CONFIRMED');
    expect(orchestrator.customerRepo.get('5534999300001')?.optedOut).toBe(true);

    // Tentativa futura de promoção (8 dias depois, fora do cooldown) bloqueia Rafael (OPTED_OUT) e não-cliente
    const nextFriday = new Date('2026-12-12T23:00:00.000Z');
    const promo = await orchestrator.sendPromotionalCampaign({
      promoTitle: 'Combo da Casa para Clientes Minas Tchê',
      promoMessage:
        'Clientes cadastrados ganham borda de catupiry em pedidos de sexta para retirada no balcão.',
      now: nextFriday,
    });

    expect(promo.sentCount).toBe(1); // Somente Juliana
    expect(
      promo.decisions.find((d) => d.phone === '5534999300001')?.reason,
    ).toBe('OPTED_OUT');
    expect(
      promo.decisions.find((d) => d.phone === '5534999300003')?.reason,
    ).toBe('NOT_EXISTING_CUSTOMER');
    expect(metaClient.getMessagesFor('5534999300003')).toHaveLength(0);
  });

  it('não confunde "não quero borda" com opt-out e bloqueia copy manipuladora', async () => {
    const orchestrator = new WhatsAppAgentOrchestrator();

    const orderWithNoCrust = await orchestrator.simulateInboundText({
      from: '5534999300004',
      text: 'Quero 1 pizza grande de Calabresa, não quero borda, retirar às 20:30',
      now: FRIDAY_2000,
    });
    expect(orderWithNoCrust.action).toBe('AI_REPLIED');
    expect(orchestrator.customerRepo.get('5534999300004')?.optedOut).toBe(false);

    // Validação anti-manipulação bloqueia urgência falsa e promessa de delivery/Pix
    const badCopy = validateOutboundCopy(
      'ÚLTIMA CHANCE! SÓ HOJE OU NUNCA! CORRE AGORA!! Pague via Pix com delivery grátis!!!',
    );
    expect(badCopy.valid).toBe(false);
    expect(badCopy.violations.length).toBeGreaterThanOrEqual(3);

    orchestrator.customerRepo.upsert({
      phone: '5534999300005',
      name: 'Patricia',
      isExistingCustomer: true,
      hasConsent: true,
      optedOut: false,
      typicalOrderDays: [5],
      orderHistory: [],
    });

    const blockedCampaign = await orchestrator.sendPromotionalCampaign({
      promoTitle: 'ÚLTIMA CHANCE IMPERDÍVEL',
      promoMessage: 'Vai perder se não pedir agora! Pague via Pix.',
      now: FRIDAY_2000,
    });
    expect(blockedCampaign.sentCount).toBe(0);
    expect(blockedCampaign.decisions[0]!.reason).toBe('COMPLIANCE_VIOLATION');
  });

  it('verifica assinatura HMAC-SHA256, challenge GET da Meta e pausa o bot automaticamente em smb_message_echoes', async () => {
    const orchestrator = new WhatsAppAgentOrchestrator();
    const metaClient = orchestrator.metaClient as MockMetaWhatsAppClient;

    // 1. Verificação GET hub.verify_token
    const okChallenge = orchestrator.verifyWebhookGet({
      'hub.mode': 'subscribe',
      'hub.verify_token': orchestrator.config.meta.webhookVerifyToken,
      'hub.challenge': 'challenge_12345',
    });
    expect(okChallenge).toEqual({
      verified: true,
      statusCode: 200,
      challenge: 'challenge_12345',
    });

    const badChallenge = orchestrator.verifyWebhookGet({
      'hub.mode': 'subscribe',
      'hub.verify_token': 'token_errado',
      'hub.challenge': 'challenge_12345',
    });
    expect(badChallenge.verified).toBe(false);
    expect(badChallenge.statusCode).toBe(403);

    // 2. Verificação HMAC-SHA256 em payload oficial com smb_message_echoes
    const phone = '5534999300006';
    const echoPayload = {
      object: 'whatsapp_business_account' as const,
      entry: [
        {
          id: orchestrator.config.meta.wabaId,
          changes: [
            {
              field: 'smb_message_echoes' as const,
              value: {
                messaging_product: 'whatsapp' as const,
                metadata: {
                  display_phone_number: '+5534999999999',
                  phone_number_id: orchestrator.config.meta.phoneNumberId,
                },
                message_echoes: [
                  {
                    from: '5534999999999',
                    to: phone,
                    id: 'wamid.echo.001',
                    timestamp: String(Math.floor(FRIDAY_2000.getTime() / 1000)),
                    type: 'text' as const,
                    text: {
                      body: 'Oi! Aqui é o Lucas no celular da loja, já separei sua pizza.',
                    },
                  },
                ],
              },
            },
          ],
        },
      ],
    };

    const rawBody = JSON.stringify(echoPayload);
    const badSigRes = await orchestrator.processMetaWebhook(rawBody, {
      verifySignature: true,
      signatureHeader: 'sha256=invalid000',
      now: FRIDAY_2000,
    });
    expect(badSigRes.accepted).toBe(false);
    expect(badSigRes.statusCode).toBe(401);

    const validSig = signWebhookPayload(
      rawBody,
      orchestrator.config.meta.appSecret,
    );
    const okSigRes = await orchestrator.processMetaWebhook(rawBody, {
      verifySignature: true,
      signatureHeader: validSig,
      now: FRIDAY_2000,
    });
    expect(okSigRes.accepted).toBe(true);
    expect(okSigRes.events[0]!.action).toBe('HUMAN_ECHO_PAUSED');
    expect(orchestrator.coexistence.getState(phone).mode).toBe(
      'HUMAN_ECHO_PAUSED',
    );

    // Cliente responde na sequência -> bot permanece em silêncio
    const afterEcho = await orchestrator.simulateInboundText({
      from: phone,
      text: 'Beleza Lucas, obrigado!',
      now: new Date(FRIDAY_2000.getTime() + 15_000),
    });
    expect(afterEcho.action).toBe('IGNORED_PAUSED');
    expect(metaClient.getMessagesFor(phone)).toHaveLength(0);
  });

  it('usa tons distintos para Geison (executivo) e Lucas (operacional), gera resumo diário e exige aprovação humana para sugestões', async () => {
    const orchestrator = new WhatsAppAgentOrchestrator();
    const phone = '5534999300007';

    // Simula pedido concluído + falta de info operacional + resumo diário
    await orchestrator.simulateInboundText({
      from: phone,
      customerName: 'André',
      text: 'Quero 1 pizza grande de Picanha na Brasa para retirar às 21:00',
      now: FRIDAY_2000,
    });
    await orchestrator.simulateInboundText({
      from: phone,
      text: 'Sim',
      now: new Date(FRIDAY_2000.getTime() + 10_000),
    });

    orchestrator.notifyMissingOperationalInfo({
      category: 'HOURS',
      detail: 'Confirmar horário exato de fechamento aos domingos.',
      suggestedFieldMarker: '[PREENCHER]',
      now: FRIDAY_2000,
    });

    const summaries = orchestrator.sendDailySummaries('04/12/2026', FRIDAY_2000);

    // Geison: tom executivo, receita, ticket médio, decisão
    expect(summaries.geisonAlert.recipient).toBe('geison');
    expect(summaries.geisonAlert.title).toContain('Resumo Executivo');
    expect(summaries.geisonAlert.body).toContain('Faturamento estimado');
    expect(summaries.geisonAlert.body).toContain('Ticket médio');
    expect(summaries.geisonAlert.metadata?.tone).toBe('EXECUTIVE');

    // Lucas: tom operacional, fila Yunes, repasses detalhados, checklist
    expect(summaries.lucasAlert.recipient).toBe('lucas');
    expect(summaries.lucasAlert.title).toContain('Relatório Operacional');
    expect(summaries.lucasAlert.body).toContain('fila Yunes');
    expect(summaries.lucasAlert.body).toContain('Repasses por motivo');
    expect(summaries.lucasAlert.body).toContain('Checklist operacional');
    expect(summaries.lucasAlert.metadata?.tone).toBe('OPERATIONAL');

    // Governança estrita: sugestão NUNCA altera configuração antes da aprovação humana
    const originalPrice = orchestrator.catalog.flavors.find(
      (f) => f.id === 'pizza_calabresa',
    )!.priceLargeBrl;
    const newPrice = originalPrice + 5;

    const suggestion = orchestrator.proposeSuggestion({
      category: 'MENU_UPDATE',
      title: 'Reajuste de Calabresa Grande',
      description: 'Ajustar preço da Calabresa grande após validação no Yunes',
      proposedBy: 'AI_AGENT',
      proposedPatch: {
        kind: 'UPDATE_FLAVOR_PRICE',
        flavorId: 'pizza_calabresa',
        newPriceLargeBrl: newPrice,
      },
      now: FRIDAY_2000,
    });

    expect(suggestion.status).toBe('PENDING_APPROVAL');
    // Preço ativo NÃO mudou!
    expect(
      orchestrator.catalog.flavors.find((f) => f.id === 'pizza_calabresa')!
        .priceLargeBrl,
    ).toBe(originalPrice);

    // Tentativa de aplicar diretamente sem aprovação deve falhar
    expect(() =>
      orchestrator.internalChannel.assertAndApplySuggestion(suggestion.id),
    ).toThrow(/GOVERNANCE_APPROVAL_REQUIRED/);

    // Rejeição também não altera nada
    const suggestion2 = orchestrator.proposeSuggestion({
      category: 'RULE_CHANGE',
      title: 'Alterar tempo mínimo de forno',
      description: 'Aumentar tempo mínimo para 40 minutos',
      proposedBy: 'AI_AGENT',
      proposedPatch: {
        kind: 'UPDATE_PREP_LEAD_MINUTES',
        newMinPrepLeadMinutes: 40,
      },
      now: FRIDAY_2000,
    });
    const prevLead = orchestrator.config.minPrepLeadMinutes;
    const rejected = orchestrator.rejectSuggestion(
      suggestion2.id,
      'lucas',
      'Forno está dando conta em 25 min',
      FRIDAY_2000,
    );
    expect(rejected.status).toBe('REJECTED');
    expect(orchestrator.config.minPrepLeadMinutes).toBe(prevLead);

    // Somente após aprovação explícita de Geison ou Lucas a mudança é aplicada
    const approved = orchestrator.approveSuggestion(
      suggestion.id,
      'geison',
      new Date(FRIDAY_2000.getTime() + 30_000),
    );
    expect(approved.status).toBe('APPROVED');
    expect(approved.reviewedBy).toBe('geison');
    expect(approved.appliedAt).toBeDefined();
    expect(
      orchestrator.catalog.flavors.find((f) => f.id === 'pizza_calabresa')!
        .priceLargeBrl,
    ).toBe(newPrice);
  });
});
