import { normalizePhone } from '../domain/phone.js';
import type { HandoffReason } from '../domain/types.js';
import type { CoexistenceMode, ConversationCoexistenceState } from './types.js';

export interface CoexistenceEvaluation {
  allowed: boolean;
  mode: CoexistenceMode;
  reason?: string;
}

export interface CoexistenceOptions {
  /** Se > 0, ecos humanos via Business App expiram automaticamente após N minutos (opcional). */
  echoPauseCooldownMinutes?: number;
}

/**
 * Gerencia a coexistência oficial da Meta Cloud API com o WhatsApp Business App
 * no mesmo número do cliente Minas Tchê.
 */
export class CoexistenceManager {
  private readonly states = new Map<string, ConversationCoexistenceState>();
  private readonly echoPauseCooldownMinutes: number;
  private echoPausesCount = 0;

  constructor(options: CoexistenceOptions = {}) {
    this.echoPauseCooldownMinutes = options.echoPauseCooldownMinutes ?? 0;
  }

  getState(rawPhone: string): ConversationCoexistenceState {
    const phone = normalizePhone(rawPhone);
    const existing = this.states.get(phone);
    if (existing) {
      return { ...existing };
    }
    return {
      customerPhone: phone,
      mode: 'AI_ACTIVE',
    };
  }

  /**
   * Verifica se o agente de IA pode responder nesta conversa no momento atual.
   * Quando em `HUMAN_HANDOFF` ou `HUMAN_ECHO_PAUSED`, o bot permanece em silêncio.
   */
  shouldBotRespond(rawPhone: string, now: Date = new Date()): CoexistenceEvaluation {
    const phone = normalizePhone(rawPhone);
    const state = this.states.get(phone);

    if (!state || state.mode === 'AI_ACTIVE') {
      return { allowed: true, mode: 'AI_ACTIVE' };
    }

    if (state.mode === 'HUMAN_ECHO_PAUSED' && state.autoResumeAt) {
      if (now.getTime() >= new Date(state.autoResumeAt).getTime()) {
        const resumed: ConversationCoexistenceState = {
          customerPhone: phone,
          mode: 'AI_ACTIVE',
          resumedAt: now.toISOString(),
          resumedBy: 'AUTO_ECHO_COOLDOWN',
        };
        this.states.set(phone, resumed);
        return { allowed: true, mode: 'AI_ACTIVE' };
      }
    }

    return {
      allowed: false,
      mode: state.mode,
      reason:
        state.mode === 'HUMAN_HANDOFF'
          ? `Conversa em atendimento humano (${state.handoffReason ?? 'HANDOFF'})`
          : 'Conversa pausada porque um atendente respondeu pelo WhatsApp Business App',
    };
  }

  /**
   * Pausa o bot ao transferir para atendimento humano no mesmo número.
   */
  pauseForHandoff(
    rawPhone: string,
    handoffId: string,
    reason: HandoffReason,
    now: Date = new Date(),
  ): ConversationCoexistenceState {
    const phone = normalizePhone(rawPhone);
    const next: ConversationCoexistenceState = {
      customerPhone: phone,
      mode: 'HUMAN_HANDOFF',
      pausedAt: now.toISOString(),
      pausedBy: 'SYSTEM_HANDOFF',
      handoffId,
      handoffReason: reason,
    };
    this.states.set(phone, next);
    return { ...next };
  }

  /**
   * Pausa automaticamente o bot ao receber `smb_message_echoes`, indicando que
   * um humano assumiu a conversa diretamente no WhatsApp Business App.
   */
  pauseFromHumanEcho(
    rawPhone: string,
    echoMessageId: string,
    now: Date = new Date(),
  ): ConversationCoexistenceState {
    const phone = normalizePhone(rawPhone);
    const current = this.states.get(phone);
    if (!current || current.mode === 'AI_ACTIVE') {
      this.echoPausesCount += 1;
    }

    const autoResumeAt =
      this.echoPauseCooldownMinutes > 0
        ? new Date(
            now.getTime() + this.echoPauseCooldownMinutes * 60_000,
          ).toISOString()
        : undefined;

    // Se já estava em HUMAN_HANDOFF explícito, mantém HUMAN_HANDOFF e registra eco humano
    const mode: CoexistenceMode =
      current?.mode === 'HUMAN_HANDOFF' ? 'HUMAN_HANDOFF' : 'HUMAN_ECHO_PAUSED';

    const next: ConversationCoexistenceState = {
      ...current,
      customerPhone: phone,
      mode,
      pausedAt: current?.pausedAt ?? now.toISOString(),
      pausedBy: current?.pausedBy ?? 'WHATSAPP_BUSINESS_APP_ECHO',
      lastEchoMessageId: echoMessageId,
      lastHumanEchoAt: now.toISOString(),
      autoResumeAt: mode === 'HUMAN_ECHO_PAUSED' ? autoResumeAt : undefined,
    };
    this.states.set(phone, next);
    return { ...next };
  }

  /**
   * Retoma explicitamente o atendimento pela IA após conclusão do atendimento humano.
   */
  resumeAI(
    rawPhone: string,
    resumedBy: string,
    now: Date = new Date(),
  ): ConversationCoexistenceState {
    const phone = normalizePhone(rawPhone);
    const next: ConversationCoexistenceState = {
      customerPhone: phone,
      mode: 'AI_ACTIVE',
      resumedAt: now.toISOString(),
      resumedBy,
    };
    this.states.set(phone, next);
    return { ...next };
  }

  getEchoPausesCount(): number {
    return this.echoPausesCount;
  }

  listPausedStates(): ConversationCoexistenceState[] {
    return Array.from(this.states.values())
      .filter((s) => s.mode !== 'AI_ACTIVE')
      .map((s) => ({ ...s }));
  }
}
