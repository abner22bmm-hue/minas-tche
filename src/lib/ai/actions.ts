import { z } from 'zod';

export type ActionPermissionLevel = 'auto' | 'confirmar' | 'somente-humano';

export const TabKeySchema = z.enum([
  'visao-geral',
  'inbound',
  'pedidos',
  'outbound',
  'repasses',
  'estoque',
  'evolucao',
]);

export const ScenarioKeySchema = z.enum(['sexta', 'semana', 'mes']);

export const StonePaymentMethodSchema = z.enum([
  'Crédito (Stone)',
  'Débito (Stone)',
  'Pix Maquininha (Stone)',
]);

export const DrawerTargetSchema = z.enum(['yunes', 'stone', 'checklist']);

export const FilterTargetSchema = z.enum(['alertas', 'pedidos', 'repasses', 'fefo']);

export const AI_ACTION_SCHEMAS = {
  // Nível AUTO — leitura, navegação e filtros sem impacto financeiro ou externo
  navegar_aba: z.object({
    tab: TabKeySchema,
  }),
  trocar_periodo: z.object({
    periodo: ScenarioKeySchema,
  }),
  filtrar_lista: z.object({
    alvo: FilterTargetSchema,
    valor: z.string().min(1).max(40),
  }),
  resumir_tela: z.object({
    foco: z.enum(['executivo', 'operacional']).optional(),
  }),
  abrir_drawer_integracao: z.object({
    drawer: DrawerTargetSchema,
  }),

  // Nível CONFIRMAR — IA propõe decisão; humano confirma explicitamente
  avancar_pedido: z.object({
    orderCode: z.string().min(3).max(20),
    stoneMethod: StonePaymentMethodSchema.optional(),
  }),
  resolver_repasse: z.object({
    handoffCode: z.string().min(3).max(20),
  }),
  converter_repasse_em_regra: z.object({
    handoffCode: z.string().min(3).max(20),
  }),
  ajustar_quantidade_compra: z.object({
    suggestionId: z.string().min(2).max(30),
    itemLabel: z.string().min(2).max(120).optional(),
    novaQuantidade: z.number().int().min(1).max(5000),
  }),

  // Nível SOMENTE-HUMANO — PROIBIDO para a IA (agente sugere, nunca compra)
  aprovar_compra: z.object({
    suggestionId: z.string().min(2).max(30).optional(),
    itemLabel: z.string().min(2).max(120).optional(),
  }),
  recusar_compra: z.object({
    suggestionId: z.string().min(2).max(30).optional(),
    itemLabel: z.string().min(2).max(120).optional(),
  }),
} as const;

export type AiActionName = keyof typeof AI_ACTION_SCHEMAS;

export interface AiActionDefinition {
  name: AiActionName;
  label: string;
  description: string;
  permission: ActionPermissionLevel;
  reversibility: 'reversivel' | 'moderada' | 'bloqueada-ia';
  reach: 'visualizacao' | 'operacao-turno' | 'financeiro-compra';
  schema: z.ZodTypeAny;
}

export const AI_ACTION_REGISTRY: Record<AiActionName, AiActionDefinition> = {
  navegar_aba: {
    name: 'navegar_aba',
    label: 'Navegar para aba',
    description: 'Abre uma das 7 abas do painel operacional e atualiza a URL (?aba=).',
    permission: 'auto',
    reversibility: 'reversivel',
    reach: 'visualizacao',
    schema: AI_ACTION_SCHEMAS.navegar_aba,
  },
  trocar_periodo: {
    name: 'trocar_periodo',
    label: 'Alterar período',
    description: 'Alterna o recorte de análise entre Sexta (pico), Semana e 30 dias (?periodo=).',
    permission: 'auto',
    reversibility: 'reversivel',
    reach: 'visualizacao',
    schema: AI_ACTION_SCHEMAS.trocar_periodo,
  },
  filtrar_lista: {
    name: 'filtrar_lista',
    label: 'Aplicar filtro em lista',
    description: 'Filtra alertas, pedidos da cozinha, repasses ou lotes FEFO sem alterar registros.',
    permission: 'auto',
    reversibility: 'reversivel',
    reach: 'visualizacao',
    schema: AI_ACTION_SCHEMAS.filtrar_lista,
  },
  resumir_tela: {
    name: 'resumir_tela',
    label: 'Resumir tela atual',
    description: 'Consolida indicadores e pendências da aba aberta a partir do contexto sem PII.',
    permission: 'auto',
    reversibility: 'reversivel',
    reach: 'visualizacao',
    schema: AI_ACTION_SCHEMAS.resumir_tela,
  },
  abrir_drawer_integracao: {
    name: 'abrir_drawer_integracao',
    label: 'Abrir painel de integração',
    description: 'Abre o drawer de status da Yunes, regras da Stone ou checklist de implantação.',
    permission: 'auto',
    reversibility: 'reversivel',
    reach: 'visualizacao',
    schema: AI_ACTION_SCHEMAS.abrir_drawer_integracao,
  },
  avancar_pedido: {
    name: 'avancar_pedido',
    label: 'Avançar status de pedido',
    description:
      'Move um pedido de retirada para o próximo estágio (Na fila → No forno → Pronto → Retirado e pago na Stone) via YunesAdapter.',
    permission: 'confirmar',
    reversibility: 'moderada',
    reach: 'operacao-turno',
    schema: AI_ACTION_SCHEMAS.avancar_pedido,
  },
  resolver_repasse: {
    name: 'resolver_repasse',
    label: 'Assumir e resolver repasse',
    description:
      'Marca um repasse humano no mesmo número de WhatsApp como resolvido pela equipe.',
    permission: 'confirmar',
    reversibility: 'moderada',
    reach: 'operacao-turno',
    schema: AI_ACTION_SCHEMAS.resolver_repasse,
  },
  converter_repasse_em_regra: {
    name: 'converter_repasse_em_regra',
    label: 'Transformar repasse em regra IA',
    description:
      'Incorpora o aprendizado sugerido de um repasse como nova regra operacional da IA.',
    permission: 'confirmar',
    reversibility: 'moderada',
    reach: 'operacao-turno',
    schema: AI_ACTION_SCHEMAS.converter_repasse_em_regra,
  },
  ajustar_quantidade_compra: {
    name: 'ajustar_quantidade_compra',
    label: 'Ajustar quantidade sugerida de compra',
    description:
      'Altera apenas o rascunho de quantidade sugerida na aba Estoque — nunca aprova nem efetiva a compra.',
    permission: 'confirmar',
    reversibility: 'reversivel',
    reach: 'operacao-turno',
    schema: AI_ACTION_SCHEMAS.ajustar_quantidade_compra,
  },
  aprovar_compra: {
    name: 'aprovar_compra',
    label: 'Aprovar ordem de compra',
    description:
      'Bloqueada para a IA: o agente sugere, nunca compra. Aprovação exclusiva de Geison ou Lucas na aba Estoque.',
    permission: 'somente-humano',
    reversibility: 'bloqueada-ia',
    reach: 'financeiro-compra',
    schema: AI_ACTION_SCHEMAS.aprovar_compra,
  },
  recusar_compra: {
    name: 'recusar_compra',
    label: 'Recusar sugestão de compra',
    description:
      'Bloqueada para a IA: recusa de compras é decisão exclusiva de Geison ou Lucas na aba Estoque.',
    permission: 'somente-humano',
    reversibility: 'bloqueada-ia',
    reach: 'financeiro-compra',
    schema: AI_ACTION_SCHEMAS.recusar_compra,
  },
};

export interface AssistantActionProposal {
  id: string;
  action: AiActionName;
  permission: ActionPermissionLevel;
  title: string;
  impactSummary: string;
  input: Record<string, unknown>;
  policyReason?: string;
}

export const AssistantActionProposalSchema = z.object({
  id: z.string().min(1),
  action: z.enum(Object.keys(AI_ACTION_REGISTRY) as [AiActionName, ...AiActionName[]]),
  permission: z.enum(['auto', 'confirmar', 'somente-humano']),
  title: z.string().min(1),
  impactSummary: z.string().min(1),
  input: z.record(z.string(), z.unknown()),
  policyReason: z.string().optional(),
});

export function validateActionInput<K extends AiActionName>(
  action: K,
  input: unknown
): { ok: true; data: z.infer<(typeof AI_ACTION_SCHEMAS)[K]> } | { ok: false; error: string } {
  const schema = AI_ACTION_SCHEMAS[action];
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues.map((i) => i.message).join('; '),
    };
  }
  return { ok: true, data: parsed.data as z.infer<(typeof AI_ACTION_SCHEMAS)[K]> };
}
