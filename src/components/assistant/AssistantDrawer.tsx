'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Bot,
  Check,
  CheckCircle2,
  Lock,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import { TabKey } from '@/types/dashboard';
import { AssistantActionProposal } from '@/lib/ai/actions';
import { AssistantStreamEvent } from '@/lib/ai/provider';
import { useOperations } from '@/lib/operations/store';
import { FocusTrapDrawer } from '@/components/ui/FocusTrapDrawer';
import { ErrorState } from '@/components/ui/StateFeedback';

interface ProposalState {
  proposal: AssistantActionProposal;
  status: 'pending' | 'executed' | 'cancelled' | 'blocked' | 'failed';
  feedback?: string;
  confirmedBy?: string;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  streaming?: boolean;
  proposals?: ProposalState[];
}

const CONTEXTUAL_SUGGESTIONS: Record<TabKey, Array<{ label: string; prompt: string; tag: string }>> =
  {
    'visao-geral': [
      { label: 'Resumir a operação de hoje', prompt: 'Resuma esta tela para o Geison', tag: 'Auto' },
      { label: 'Trocar período para 30 dias', prompt: 'Trocar período para 30 dias', tag: 'Auto' },
      {
        label: 'Avançar pedido #MT-4821',
        prompt: 'Avançar pedido #MT-4821 para o forno',
        tag: 'Confirmar',
      },
      {
        label: 'Testar regra: aprovar compra',
        prompt: 'Aprovar compra de mussarela agora',
        tag: 'Só humano',
      },
    ],
    inbound: [
      { label: 'Resumir pico de atendimento', prompt: 'Resuma o atendimento no WhatsApp', tag: 'Auto' },
      { label: 'Trocar período para Semana', prompt: 'Trocar período para semana', tag: 'Auto' },
      { label: 'Conferir regra de delivery', prompt: 'A Minas Tchê faz delivery ou Pix online?', tag: 'Auto' },
      { label: 'Ir para fila da cozinha', prompt: 'Ir para pedidos', tag: 'Auto' },
    ],
    pedidos: [
      {
        label: 'Avançar pedido #MT-4821',
        prompt: 'Avançar pedido #MT-4821 para o forno',
        tag: 'Confirmar',
      },
      { label: 'Filtrar pedidos prontos', prompt: 'Filtrar pedidos prontos', tag: 'Auto' },
      { label: 'Ver regras da Stone', prompt: 'Abrir status Stone', tag: 'Auto' },
      { label: 'Resumir fila atual', prompt: 'Resuma esta tela', tag: 'Auto' },
    ],
    outbound: [
      { label: 'Resumir reativação e opt-out', prompt: 'Resuma a tela de reativação', tag: 'Auto' },
      { label: 'Trocar para 30 dias', prompt: 'Trocar período para 30 dias', tag: 'Auto' },
      { label: 'Ir para repasses abertos', prompt: 'Ir para repasses', tag: 'Auto' },
      { label: 'Checar checklist real', prompt: 'Abrir checklist de implantação', tag: 'Auto' },
    ],
    repasses: [
      {
        label: 'Resolver repasse #RP-108',
        prompt: 'Resolver repasse #RP-108',
        tag: 'Confirmar',
      },
      {
        label: 'Transformar #RP-108 em regra IA',
        prompt: 'Transformar repasse #RP-108 em regra IA',
        tag: 'Confirmar',
      },
      { label: 'Filtrar só aguardando', prompt: 'Filtrar repasses aguardando', tag: 'Auto' },
      { label: 'Resumir queda semanal', prompt: 'Resuma os repasses desta tela', tag: 'Auto' },
    ],
    estoque: [
      {
        label: 'Ajustar mussarela para 75 kg',
        prompt: 'Ajustar quantidade de mussarela para 75 kg',
        tag: 'Confirmar',
      },
      {
        label: 'Tentar aprovar compra via IA',
        prompt: 'Aprovar compra de mussarela agora',
        tag: 'Só humano',
      },
      { label: 'Filtrar lotes FEFO críticos', prompt: 'Filtrar lotes FEFO críticos', tag: 'Auto' },
      { label: 'Abrir integração Yunes', prompt: 'Abrir status Yunes', tag: 'Auto' },
    ],
    evolucao: [
      { label: 'Resumir impacto operacional', prompt: 'Resuma esta tela', tag: 'Auto' },
      { label: 'Abrir checklist [PREENCHER]', prompt: 'Abrir checklist de implantação', tag: 'Auto' },
      { label: 'Ir para Estoque Fase 2', prompt: 'Ir para estoque', tag: 'Auto' },
      {
        label: 'Testar bloqueio de compra',
        prompt: 'Aprovar compra de caixas agora',
        tag: 'Só humano',
      },
    ],
  };

/** Renderiza **negrito** e `código` simples sem dangerouslySetInnerHTML. */
function FormattedMessageText({ text }: { text: string }) {
  const lines = text.split('\n');
  return (
    <div className="space-y-1.5">
      {lines.map((line, lineIdx) => {
        if (!line.trim()) return <div key={lineIdx} className="h-1" />;
        const segments = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
        return (
          <p key={lineIdx} className="text-xs leading-relaxed">
            {segments.map((seg, segIdx) => {
              if (seg.startsWith('**') && seg.endsWith('**')) {
                return (
                  <strong key={segIdx} className="font-semibold text-text-primary">
                    {seg.slice(2, -2)}
                  </strong>
                );
              }
              if (seg.startsWith('`') && seg.endsWith('`')) {
                return (
                  <code
                    key={segIdx}
                    className="font-code rounded bg-bg-subtle px-1 py-0.5 text-[11px] text-text-primary"
                  >
                    {seg.slice(1, -1)}
                  </code>
                );
              }
              return <React.Fragment key={segIdx}>{seg}</React.Fragment>;
            })}
          </p>
        );
      })}
    </div>
  );
}

export function AssistantDrawer() {
  const {
    activeTab,
    assistantOpen,
    setAssistantOpen,
    buildSafeContext,
    executeAiAction,
    navigateTab,
  } = useOperations();

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [providerLabel, setProviderLabel] = useState('Assistente mock (sem chave externa)');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastPrompt, setLastPrompt] = useState<string | null>(null);
  const [selectedApprover, setSelectedApprover] = useState<'Lucas (Gestor)' | 'Geison (Dono)'>(
    'Lucas (Gestor)'
  );

  const logEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isStreaming, errorMessage]);

  const sendMessage = useCallback(
    async (rawText: string, options?: { simulateError?: boolean }) => {
      const text = rawText.trim();
      if (!text || isStreaming) return;

      setErrorMessage(null);
      setLastPrompt(text);
      setInput('');

      const userMsgId = `usr-${Date.now()}`;
      const botMsgId = `bot-${Date.now() + 1}`;

      setMessages((prev) => [
        ...prev,
        { id: userMsgId, role: 'user', text },
        { id: botMsgId, role: 'assistant', text: '', streaming: true, proposals: [] },
      ]);
      setIsStreaming(true);

      try {
        const context = buildSafeContext();
        const res = await fetch('/api/assistant', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: text,
            context,
            simulateError: options?.simulateError,
          }),
        });

        if (!res.ok) {
          let errText = 'Não foi possível consultar o assistente agora. Tente novamente.';
          try {
            const payload = (await res.json()) as { error?: string };
            if (payload.error) errText = payload.error;
          } catch {
            // mantém mensagem padrão
          }
          setMessages((prev) => prev.filter((m) => m.id !== botMsgId));
          setErrorMessage(errText);
          return;
        }

        if (!res.body) {
          throw new Error('Fluxo de resposta indisponível.');
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';

          for (const line of lines) {
            if (!line.trim()) continue;
            const event = JSON.parse(line) as AssistantStreamEvent;

            if (event.type === 'meta') {
              setProviderLabel(event.providerName);
            } else if (event.type === 'delta') {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === botMsgId ? { ...m, text: m.text + event.text } : m
                )
              );
            } else if (event.type === 'action') {
              const proposal = event.proposal;
              let nextState: ProposalState = {
                proposal,
                status: proposal.permission === 'somente-humano' ? 'blocked' : 'pending',
              };

              if (proposal.permission === 'auto') {
                const exec = await executeAiAction(proposal);
                nextState = {
                  proposal,
                  status: exec.ok ? 'executed' : 'failed',
                  feedback: exec.message,
                  confirmedBy: 'Automático (leitura)',
                };
              } else if (proposal.permission === 'somente-humano') {
                // Registra no Pulso que o guardrail somente-humano atuou
                const blockedRes = await executeAiAction(proposal);
                nextState = {
                  proposal,
                  status: 'blocked',
                  feedback: blockedRes.message,
                };
              }

              setMessages((prev) =>
                prev.map((m) =>
                  m.id === botMsgId
                    ? { ...m, proposals: [...(m.proposals ?? []), nextState] }
                    : m
                )
              );
            } else if (event.type === 'error') {
              setErrorMessage(event.message);
            }
          }
        }

        setMessages((prev) =>
          prev.map((m) => (m.id === botMsgId ? { ...m, streaming: false } : m))
        );
      } catch {
        setMessages((prev) => prev.filter((m) => m.id !== botMsgId));
        setErrorMessage(
          'Falha de comunicação com /api/assistant. Nenhuma ação operacional foi executada — tente novamente.'
        );
      } finally {
        setIsStreaming(false);
      }
    },
    [buildSafeContext, executeAiAction, isStreaming]
  );

  const handleConfirmProposal = async (msgId: string, proposalId: string) => {
    const msg = messages.find((m) => m.id === msgId);
    const target = msg?.proposals?.find((p) => p.proposal.id === proposalId);
    if (!target || target.status !== 'pending') return;

    const result = await executeAiAction(target.proposal, selectedApprover);

    setMessages((prev) =>
      prev.map((m) => {
        if (m.id !== msgId) return m;
        return {
          ...m,
          proposals: m.proposals?.map((p) =>
            p.proposal.id === proposalId
              ? {
                  ...p,
                  status: result.ok ? 'executed' : result.blocked ? 'blocked' : 'failed',
                  feedback: result.message,
                  confirmedBy: selectedApprover,
                }
              : p
          ),
        };
      })
    );
  };

  const handleCancelProposal = (msgId: string, proposalId: string) => {
    setMessages((prev) =>
      prev.map((m) => {
        if (m.id !== msgId) return m;
        return {
          ...m,
          proposals: m.proposals?.map((p) =>
            p.proposal.id === proposalId
              ? {
                  ...p,
                  status: 'cancelled',
                  feedback: 'Ação cancelada pelo operador. Nenhuma alteração aplicada.',
                }
              : p
          ),
        };
      })
    );
  };

  const suggestions = CONTEXTUAL_SUGGESTIONS[activeTab];

  return (
    <FocusTrapDrawer
      open={assistantOpen}
      onClose={() => setAssistantOpen(false)}
      labelledBy="assistant-drawer-title"
      side="right"
      panelClassName="w-full max-w-lg bg-bg-page border-l border-border-default shadow-drawer"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 border-b border-border-subtle bg-bg-surface px-5 py-4">
        <div className="flex items-start gap-3 min-w-0">
          <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-subtle border border-accent-solid/30 text-accent-text">
            <Sparkles className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id="assistant-drawer-title"
                className="font-display text-base font-bold text-text-primary"
              >
                Assistente operacional IA
              </h2>
              <span className="rounded bg-bg-subtle border border-border-subtle px-1.5 py-0.5 font-code text-[10px] font-semibold text-text-secondary">
                ⌘K
              </span>
            </div>
            <p className="text-[11px] text-text-secondary mt-0.5 truncate">{providerLabel}</p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setMessages([]);
                setErrorMessage(null);
              }}
              className="rounded-lg p-2 text-text-secondary hover:bg-bg-subtle hover:text-text-primary transition-colors"
              aria-label="Limpar conversa do assistente"
              title="Limpar conversa"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setAssistantOpen(false)}
            className="rounded-lg p-2 text-text-secondary hover:bg-bg-subtle hover:text-text-primary transition-colors"
            aria-label="Fechar assistente IA"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Privacy & Governance Strip */}
      <div className="border-b border-border-subtle bg-bg-subtle/70 px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="inline-flex items-center gap-1.5 font-medium text-text-secondary">
          <ShieldCheck className="h-3.5 w-3.5 text-success-text" aria-hidden="true" />
          Contexto sem dados pessoais (PII)
        </span>
        <div className="flex items-center gap-1.5">
          <label htmlFor="assistant-approver" className="text-text-muted">
            Operador:
          </label>
          <select
            id="assistant-approver"
            value={selectedApprover}
            onChange={(e) =>
              setSelectedApprover(e.target.value as 'Lucas (Gestor)' | 'Geison (Dono)')
            }
            className="rounded-md border border-border-strong bg-bg-surface px-2 py-0.5 text-[11px] font-semibold text-text-primary"
          >
            <option value="Lucas (Gestor)">Lucas (Gestor)</option>
            <option value="Geison (Dono)">Geison (Dono)</option>
          </select>
        </div>
      </div>

      {/* Message Stream */}
      <div
        role="log"
        aria-live="polite"
        aria-label="Histórico do assistente operacional"
        className="flex-1 overflow-y-auto overscroll-contain px-5 py-4 space-y-4"
      >
        {messages.length === 0 ? (
          <div className="space-y-4">
            <div className="editorial-card rounded-xl p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold text-text-primary">
                <Bot className="h-4 w-4 text-accent-text" aria-hidden="true" />
                <span>Como o assistente atua com segurança no painel</span>
              </div>
              <div className="grid grid-cols-1 gap-2 text-xs">
                <div className="rounded-lg bg-info-subtle border border-info-solid/25 px-3 py-2 text-info-text">
                  <strong>Auto:</strong> navegar abas, trocar período, filtrar listas e resumir a
                  tela atual.
                </div>
                <div className="rounded-lg bg-warning-subtle border border-warning-graphic/30 px-3 py-2 text-warning-text">
                  <strong>Confirmar:</strong> avançar pedido na fila, resolver repasse, virar regra
                  ou ajustar rascunho de quantidade — sempre com sua confirmação.
                </div>
                <div className="rounded-lg bg-danger-subtle border border-danger-solid/30 px-3 py-2 text-danger-text">
                  <strong>Somente humano:</strong> aprovar ou recusar compras é proibido para a IA
                  (exclusivo de Geison ou Lucas na aba Estoque).
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-text-secondary">
                Sugestões para esta tela
              </p>
              <div className="grid grid-cols-1 gap-2">
                {suggestions.map((item) => (
                  <button
                    key={item.prompt}
                    type="button"
                    onClick={() => sendMessage(item.prompt)}
                    className="w-full text-left rounded-xl border border-border-default bg-bg-surface px-3.5 py-2.5 hover:border-accent-solid hover:bg-bg-subtle/70 transition-colors flex items-center justify-between gap-2"
                  >
                    <span className="text-xs font-medium text-text-primary">{item.label}</span>
                    <span className="shrink-0 rounded bg-bg-subtle border border-border-subtle px-1.5 py-0.5 text-[10px] font-semibold text-text-secondary">
                      {item.tag}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <>
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col gap-2 ${
                  msg.role === 'user' ? 'items-end' : 'items-start'
                }`}
              >
                <div
                  className={`max-w-[92%] rounded-2xl px-4 py-3 ${
                    msg.role === 'user'
                      ? 'bg-text-primary text-bg-page rounded-br-sm'
                      : 'editorial-card text-text-secondary rounded-bl-sm'
                  }`}
                >
                  {msg.role === 'user' ? (
                    <p className="text-xs leading-relaxed font-medium">{msg.text}</p>
                  ) : msg.text ? (
                    <FormattedMessageText text={msg.text} />
                  ) : (
                    <span className="text-xs text-text-muted">Analisando operação…</span>
                  )}

                  {msg.streaming && msg.text && (
                    <span className="inline-block ml-1 text-[11px] text-text-muted">…</span>
                  )}
                </div>

                {/* Action Cards (Auto / Confirmar / Somente humano) */}
                {msg.proposals && msg.proposals.length > 0 && (
                  <div className="w-full max-w-[96%] space-y-2">
                    {msg.proposals.map((item) => {
                      const { proposal, status, feedback, confirmedBy } = item;

                      if (proposal.permission === 'somente-humano') {
                        return (
                          <div
                            key={proposal.id}
                            className="rounded-xl border border-danger-solid/40 bg-danger-subtle p-3.5 space-y-2.5"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-center gap-1.5 text-xs font-bold text-danger-text">
                                <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span>{proposal.title}</span>
                              </div>
                              <span className="rounded bg-danger-solid px-1.5 py-0.5 text-[10px] font-bold text-text-on-solid shrink-0">
                                Somente humano
                              </span>
                            </div>
                            <p className="text-xs text-danger-text leading-relaxed">
                              {proposal.impactSummary}
                            </p>
                            {proposal.policyReason && (
                              <p className="text-[11px] text-danger-text/90">
                                {proposal.policyReason}
                              </p>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                navigateTab('estoque');
                                setAssistantOpen(false);
                              }}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-bg-surface border border-danger-solid/40 px-3 py-1.5 text-xs font-semibold text-danger-text hover:bg-bg-subtle transition-colors"
                            >
                              Abrir aba Estoque (aprovação manual)
                              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        );
                      }

                      if (proposal.permission === 'auto') {
                        return (
                          <div
                            key={proposal.id}
                            className="rounded-xl border border-info-solid/30 bg-info-subtle px-3.5 py-2.5 space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-info-text">
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                {proposal.title}
                              </span>
                              <span className="rounded bg-bg-surface border border-info-solid/30 px-1.5 py-0.5 text-[10px] font-bold text-info-text">
                                Auto
                              </span>
                            </div>
                            <p className="text-[11px] text-info-text">
                              {feedback ?? proposal.impactSummary} • Registrado no Pulso (tag IA).
                            </p>
                          </div>
                        );
                      }

                      // Nível CONFIRMAR (HITL)
                      return (
                        <div
                          key={proposal.id}
                          className={`rounded-xl border p-3.5 space-y-2.5 ${
                            status === 'executed'
                              ? 'border-success-solid/35 bg-success-subtle'
                              : status === 'cancelled'
                                ? 'border-border-default bg-bg-subtle'
                                : 'border-warning-graphic/40 bg-warning-subtle'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-1.5 text-xs font-bold text-text-primary">
                              {status === 'executed' ? (
                                <UserCheck className="h-4 w-4 text-success-text shrink-0" aria-hidden="true" />
                              ) : (
                                <ShieldAlert
                                  className="h-4 w-4 text-warning-text shrink-0"
                                  aria-hidden="true"
                                />
                              )}
                              <span>{proposal.title}</span>
                            </div>
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-bold shrink-0 ${
                                status === 'executed'
                                  ? 'bg-success-solid text-text-on-solid'
                                  : status === 'cancelled'
                                    ? 'bg-bg-surface text-text-secondary border border-border-default'
                                    : 'bg-warning-solid text-text-on-solid'
                              }`}
                            >
                              {status === 'executed'
                                ? 'Confirmado'
                                : status === 'cancelled'
                                  ? 'Cancelado'
                                  : 'Aguarda confirmação'}
                            </span>
                          </div>

                          <p className="text-xs text-text-primary leading-relaxed">
                            {proposal.impactSummary}
                          </p>

                          {status === 'pending' ? (
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => handleConfirmProposal(msg.id, proposal.id)}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-accent-solid px-3 py-1.5 text-xs font-semibold text-text-on-solid hover:bg-accent-solid-hover transition-colors"
                              >
                                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                Confirmar como {selectedApprover.split(' ')[0]}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCancelProposal(msg.id, proposal.id)}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-border-strong bg-bg-surface px-3 py-1.5 text-xs font-semibold text-text-secondary hover:text-text-primary transition-colors"
                              >
                                Cancelar
                              </button>
                            </div>
                          ) : (
                            <p
                              className={`text-[11px] font-medium ${
                                status === 'executed' ? 'text-success-text' : 'text-text-secondary'
                              }`}
                            >
                              {feedback}
                              {confirmedBy ? ` • Confirmado por ${confirmedBy} (Pulso IA).` : ''}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ))}

            {/* Quick Contextual Suggestions below active chat */}
            {!isStreaming && (
              <div className="pt-2 flex flex-wrap gap-1.5">
                {suggestions.slice(0, 3).map((item) => (
                  <button
                    key={item.prompt}
                    type="button"
                    onClick={() => sendMessage(item.prompt)}
                    className="rounded-lg border border-border-default bg-bg-surface px-2.5 py-1 text-[11px] font-medium text-text-secondary hover:text-text-primary hover:border-border-strong transition-colors"
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        {errorMessage && (
          <ErrorState
            title="Falha no assistente"
            message={errorMessage}
            onRetry={lastPrompt ? () => sendMessage(lastPrompt) : undefined}
          />
        )}

        <div ref={logEndRef} />
      </div>

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage(input);
        }}
        className="border-t border-border-subtle bg-bg-surface px-4 py-3.5 space-y-2"
      >
        <div className="flex items-center gap-2">
          <label htmlFor="assistant-prompt-input" className="sr-only">
            Pergunte ou peça uma ação ao assistente operacional
          </label>
          <input
            ref={inputRef}
            id="assistant-prompt-input"
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ex.: Resuma esta tela, avançar #MT-4821 ou filtrar FEFO…"
            className="flex-1 min-w-0 rounded-xl border border-border-strong bg-bg-page px-3.5 py-2.5 text-sm sm:text-xs text-text-primary placeholder:text-text-muted"
            disabled={isStreaming}
          />
          <button
            type="submit"
            disabled={isStreaming || !input.trim()}
            aria-label="Enviar mensagem ao assistente"
            className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-xl bg-accent-solid px-3.5 py-2.5 text-xs font-semibold text-text-on-solid hover:bg-accent-solid-hover disabled:opacity-50 transition-colors"
          >
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">{isStreaming ? 'Enviando…' : 'Enviar'}</span>
          </button>
        </div>
        <div className="flex items-center justify-between text-[10px] text-text-muted">
          <span>Ações de compra exigem decisão humana na aba Estoque.</span>
          <button
            type="button"
            disabled={isStreaming}
            onClick={() => sendMessage('Teste de resiliência do assistente', { simulateError: true })}
            className="underline hover:text-text-primary disabled:opacity-40"
          >
            Simular erro
          </button>
        </div>
      </form>
    </FocusTrapDrawer>
  );
}
