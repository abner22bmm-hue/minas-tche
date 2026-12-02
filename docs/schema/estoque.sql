-- =============================================================================
-- MINAS TCHÊ (Uberlândia - MG) | ROV Soluções Inteligentes
-- FASE 2 — MÓDULO DE ESTOQUE, FICHAS TÉCNICAS, FEFO, PREVISÃO E GOVERNANÇA
-- =============================================================================
-- Engine alvo: PostgreSQL 15+ (usa gen_random_uuid() nativo do core >= 13)
--
-- PRINCÍPIO INEGOCIÁVEL DA FASE 2:
--   O agente de IA SUGERE compras, NUNCA compra sozinho.
--   Nenhuma sugestão vira ordem de compra sem aprovação explícita de
--   'geison' ou 'lucas' com timestamp e trilha de auditoria imutável.
--
-- CONVENÇÕES DE MARCAÇÃO:
--   [PREENCHER] = Valor/parâmetro real dependente do cliente ainda não coletado.
--   [CONFIRMAR] = Regra de processo ou comportamento da Yunes a validar.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. CADASTRO DE INSUMOS E BEBIDAS (ingredients)
-- -----------------------------------------------------------------------------
CREATE TABLE ingredients (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code                    VARCHAR(64) NOT NULL UNIQUE, -- Ex.: 'INS-MUCARELA' [PREENCHER]
    name                    VARCHAR(160) NOT NULL,       -- Ex.: 'Queijo Muçarela' [PREENCHER]
    category                VARCHAR(40) NOT NULL CHECK (category IN (
                                'MASSA_FARINHA',
                                'LATICINIO_QUEIJO',
                                'PROTEINA_FRIOS',
                                'MOLHO_TEMPERO',
                                'HORTIFRUTI',
                                'DOCE_RECHEIO',
                                'BEBIDA',
                                'EMBALAGEM',
                                'OUTROS'
                            )),
    base_unit               VARCHAR(10) NOT NULL CHECK (base_unit IN ('g', 'ml', 'un')),
    is_perishable           BOOLEAN NOT NULL DEFAULT TRUE,
    -- [PREENCHER] Validade padrão de referência após recebimento (dias)
    shelf_life_days_default INTEGER CHECK (shelf_life_days_default IS NULL OR shelf_life_days_default > 0),
    -- [PREENCHER] Limiares graduais FEFO (ex.: Crítico <= 3 dias, Atenção <= 7 dias)
    expiry_critical_days    INTEGER NOT NULL DEFAULT 3 CHECK (expiry_critical_days >= 0),
    expiry_warning_days     INTEGER NOT NULL DEFAULT 7 CHECK (expiry_warning_days >= expiry_critical_days),
    -- [PREENCHER] Estoque mínimo absoluto de segurança na base_unit
    safety_stock_qty        NUMERIC(14, 3) NOT NULL DEFAULT 0.000 CHECK (safety_stock_qty >= 0),
    -- [PREENCHER] Margem de segurança em dias usada na regra anti-excesso
    safety_stock_days       NUMERIC(6, 2) NOT NULL DEFAULT 2.00 CHECK (safety_stock_days >= 0),
    -- [PREENCHER] Quebra técnica / perda padrão na manipulação (%)
    technical_loss_pct      NUMERIC(5, 2) NOT NULL DEFAULT 0.00 CHECK (technical_loss_pct >= 0 AND technical_loss_pct <= 50.00),
    -- [PREENCHER] Periodicidade do inventário cíclico de reconciliação
    cycle_count_frequency   VARCHAR(20) NOT NULL DEFAULT 'WEEKLY' CHECK (cycle_count_frequency IN (
                                'DAILY',
                                'WEEKLY',
                                'BIWEEKLY',
                                'MONTHLY'
                            )),
    -- [CONFIRMAR] SKU direto na Yunes (aplicável sobretudo a bebidas ou se houver espelho)
    yunes_external_sku      VARCHAR(100),
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    notes                   TEXT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_perishable_shelf_life CHECK (
        is_perishable = FALSE OR shelf_life_days_default IS NULL OR shelf_life_days_default >= expiry_warning_days
    )
);

COMMENT ON TABLE ingredients IS 'Catálogo mestre de insumos, embalagens e bebidas em unidade base canônica (g, ml, un). Todos os limites numéricos padrão estão marcados para [PREENCHER] na implantação.';
COMMENT ON COLUMN ingredients.yunes_external_sku IS '[CONFIRMAR] Código do item/SKU no PDV Yunes quando houver baixa direta (ex.: bebidas).';

-- -----------------------------------------------------------------------------
-- 2. FORNECEDORES (suppliers) — [PREENCHER]
-- -----------------------------------------------------------------------------
CREATE TABLE suppliers (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name                VARCHAR(160) NOT NULL, -- [PREENCHER] Razão social ou nome fantasia
    trade_name          VARCHAR(160),          -- [PREENCHER]
    tax_id              VARCHAR(20),           -- [PREENCHER] CNPJ
    contact_name        VARCHAR(120),          -- [PREENCHER] Vendedor/contato
    whatsapp_phone      VARCHAR(32),           -- [PREENCHER]
    email               VARCHAR(160),          -- [PREENCHER]
    city                VARCHAR(80) NOT NULL DEFAULT 'Uberlândia', -- [PREENCHER]
    -- [PREENCHER] Prazo padrão entre envio do pedido e entrega na pizzaria (dias)
    lead_time_days      INTEGER NOT NULL DEFAULT 2 CHECK (lead_time_days >= 0),
    -- [PREENCHER] Dias da semana de entrega (0=Dom, 1=Seg, ..., 5=Sex, 6=Sáb)
    delivery_weekdays   SMALLINT[] NOT NULL DEFAULT ARRAY[1, 3, 5]::SMALLINT[],
    -- [PREENCHER] Horário de corte para faturamento no mesmo ciclo
    order_cutoff_time   TIME,
    -- [PREENCHER] Condição comercial combinada com Geison/Lucas
    payment_terms       VARCHAR(120),
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    notes               TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE suppliers IS '[PREENCHER] Cadastro real de fornecedores do Minas Tchê (Uberlândia e região), com lead time e janela de entrega.';

-- -----------------------------------------------------------------------------
-- 3. VÍNCULO FORNECEDOR x INSUMO (supplier_ingredients) — [PREENCHER]
-- -----------------------------------------------------------------------------
CREATE TABLE supplier_ingredients (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    supplier_id                 UUID NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
    ingredient_id               UUID NOT NULL REFERENCES ingredients(id) ON DELETE RESTRICT,
    supplier_sku                VARCHAR(80),           -- [PREENCHER]
    -- [PREENCHER] Descrição comercial da embalagem (ex.: 'Peça 4kg', 'Saco 25kg', 'Fardo 6x2L')
    purchase_unit_label         VARCHAR(60) NOT NULL,
    -- [PREENCHER] Quantidade na base_unit do ingrediente contida em 1 embalagem de compra
    conversion_to_base_qty      NUMERIC(14, 3) NOT NULL CHECK (conversion_to_base_qty > 0),
    -- [PREENCHER] Preço de referência por embalagem de compra (BRL)
    reference_unit_price_brl    NUMERIC(12, 2) CHECK (reference_unit_price_brl IS NULL OR reference_unit_price_brl >= 0),
    -- [PREENCHER] Pedido mínimo em quantidade de embalagens
    min_order_packs             NUMERIC(10, 2) NOT NULL DEFAULT 1.00 CHECK (min_order_packs > 0),
    -- [PREENCHER] Sobrescrita opcional do lead time do fornecedor para este insumo específico
    lead_time_days_override     INTEGER CHECK (lead_time_days_override IS NULL OR lead_time_days_override >= 0),
    is_preferred                BOOLEAN NOT NULL DEFAULT FALSE,
    is_active                   BOOLEAN NOT NULL DEFAULT TRUE,
    last_price_quoted_at        DATE,                  -- [PREENCHER]
    notes                       TEXT,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_supplier_ingredient_pack UNIQUE (supplier_id, ingredient_id, purchase_unit_label)
);

COMMENT ON TABLE supplier_ingredients IS '[PREENCHER] Embalagens de compra, fator de conversão para unidade base, lote mínimo e preço de referência por fornecedor.';

-- -----------------------------------------------------------------------------
-- 4. ITENS DE CARDÁPIO E FICHAS TÉCNICAS (menu_items & recipe_components)
-- -----------------------------------------------------------------------------
CREATE TABLE menu_items (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    -- [CONFIRMAR] Identificador oficial vindo do Yunes Adapter
    yunes_item_id               VARCHAR(100) UNIQUE,
    code                        VARCHAR(64) NOT NULL UNIQUE, -- Alinhado ao catálogo (ex.: 'pizza_calabresa')
    name                        VARCHAR(160) NOT NULL,
    item_type                   VARCHAR(30) NOT NULL CHECK (item_type IN (
                                    'PIZZA_GRANDE',
                                    'BORDA_RECHEADA',
                                    'ADICIONAL',
                                    'BEBIDA',
                                    'RODIZIO_ENTRADA',
                                    'RODIZIO_MIX_PADRAO'
                                )),
    -- TRUE para sabores de pizza grande (suporta inteira 1.0 e meio-a-meio 0.5 + 0.5)
    fraction_supported          BOOLEAN NOT NULL DEFAULT FALSE,
    available_counter_pickup    BOOLEAN NOT NULL DEFAULT TRUE,
    -- [CONFIRMAR] Confirmar quais itens passam pela Yunes no salão de rodízio
    available_dine_in_rodizio   BOOLEAN NOT NULL DEFAULT TRUE,
    is_active                   BOOLEAN NOT NULL DEFAULT TRUE,
    recipe_version              INTEGER NOT NULL DEFAULT 1 CHECK (recipe_version >= 1),
    -- FALSE enquanto a ficha técnica estiver com quantidades ilustrativas [PREENCHER]
    recipe_confirmed            BOOLEAN NOT NULL DEFAULT FALSE,
    notes                       TEXT,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE menu_items IS 'Itens vendáveis e modelos de produção mapeados ao Yunes Adapter (pizzas grandes, bordas, adicionais, bebidas e mix de rodízio [CONFIRMAR]).';

CREATE TABLE recipe_components (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    menu_item_id                UUID NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
    ingredient_id               UUID NOT NULL REFERENCES ingredients(id) ON DELETE RESTRICT,
    portion_type                VARCHAR(30) NOT NULL CHECK (portion_type IN (
                                    'WHOLE_PIZZA_BASE',      -- Massa/disco e molho base (1x por pizza física)
                                    'HALF_OR_WHOLE_TOPPING', -- Queijo/cobertura proporcional à fração (1.0 ou 0.5)
                                    'STUFFED_EDGE',          -- Borda recheada (1x por pizza)
                                    'ADDON',                 -- Adicional extra multiplicado pela qtd selecionada
                                    'BEVERAGE_UNIT',         -- Baixa unitária direta de bebida (1:1 por SKU)
                                    'PACKAGING',             -- Caixa/papel/sachê (exclusivo retirada no balcão)
                                    'RODIZIO_BATCH'          -- Componente para lote de fechamento de rodízio [CONFIRMAR]
                                )),
    -- Se TRUE, multiplica pela fração (0.5 ou 1.0). Se FALSE (massa/caixa), aplica 1x por pizza física.
    fraction_supported          BOOLEAN NOT NULL DEFAULT FALSE,
    -- Evita baixar caixa de viagem em pizzas servidas no salão de rodízio
    applies_to_channel          VARCHAR(30) NOT NULL DEFAULT 'ALL' CHECK (applies_to_channel IN (
                                    'ALL',
                                    'COUNTER_PICKUP_ONLY',
                                    'DINE_IN_RODIZIO_ONLY'
                                )),
    -- [PREENCHER] Quantidade líquida por unidade/pizza na base_unit do ingrediente
    quantity_base               NUMERIC(14, 3) NOT NULL CHECK (quantity_base > 0),
    -- [PREENCHER] Sobrescrita opcional do fator de perda técnica do ingrediente
    waste_factor_pct_override   NUMERIC(5, 2) CHECK (
                                    waste_factor_pct_override IS NULL
                                    OR (waste_factor_pct_override >= 0 AND waste_factor_pct_override <= 50.00)
                                ),
    is_optional                 BOOLEAN NOT NULL DEFAULT FALSE,
    -- FALSE enquanto pendente de pesagem real na cozinha com o Lucas [PREENCHER]
    is_confirmed                BOOLEAN NOT NULL DEFAULT FALSE,
    notes                       TEXT,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_recipe_component UNIQUE (menu_item_id, ingredient_id, portion_type, applies_to_channel),
    CONSTRAINT chk_beverage_no_fraction CHECK (
        portion_type <> 'BEVERAGE_UNIT' OR fraction_supported = FALSE
    ),
    CONSTRAINT chk_packaging_channel CHECK (
        portion_type <> 'PACKAGING' OR applies_to_channel = 'COUNTER_PICKUP_ONLY'
    )
);

COMMENT ON TABLE recipe_components IS 'Explosão de ficha técnica (BOM) por canal e fração. Componentes WHOLE_PIZZA_BASE e PACKAGING com fraction_supported=FALSE são deduplicados por pizza física em pedidos meio-a-meio.';

-- -----------------------------------------------------------------------------
-- 5. APONTAMENTO DE RODÍZIO PLANO B (rodizio_shift_logs) — [CONFIRMAR]
-- -----------------------------------------------------------------------------
CREATE TABLE rodizio_shift_logs (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shift_date              DATE NOT NULL,
    shift_label             VARCHAR(30) NOT NULL DEFAULT 'NOITE' CHECK (shift_label IN ('ALMOCO', 'NOITE', 'INTEGRAL')),
    -- [CONFIRMAR] Quantidade de entradas/rodízios cobrados na Yunes (quando Yunes não detalha pizzas)
    yunes_covers_count      INTEGER CHECK (yunes_covers_count IS NULL OR yunes_covers_count >= 0),
    -- Total de discos/pizzas grandes assadas no salão informadas pelo Lucas no fechamento
    pizzas_produced_count   INTEGER NOT NULL CHECK (pizzas_produced_count >= 0),
    mix_template_item_id    UUID REFERENCES menu_items(id) ON DELETE RESTRICT,
    custom_flavor_breakdown JSONB, -- Opcional: rateio informado no fechamento (ex.: {"pizza_calabresa": 28, ...})
    reported_by             VARCHAR(30) NOT NULL CHECK (reported_by IN ('lucas', 'geison')),
    reporting_channel       VARCHAR(30) NOT NULL CHECK (reporting_channel IN ('dashboard', 'whatsapp_interno')),
    notes                   TEXT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_rodizio_shift UNIQUE (shift_date, shift_label)
);

COMMENT ON TABLE rodizio_shift_logs IS '[CONFIRMAR] Plano B caso o rodízio não lance pizzas item-a-item na Yunes: registro rápido de fechamento de turno pelo Lucas/Geison.';

-- -----------------------------------------------------------------------------
-- 6. PREVISÃO DE DEMANDA POR SAZONALIDADE (demand_forecasts) — [PREENCHER]
-- -----------------------------------------------------------------------------
CREATE TABLE demand_forecasts (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ingredient_id           UUID NOT NULL REFERENCES ingredients(id) ON DELETE CASCADE,
    forecast_date           DATE NOT NULL,
    day_of_week             SMALLINT NOT NULL CHECK (day_of_week BETWEEN 0 AND 6), -- 0=Dom .. 5=Sex .. 6=Sáb
    -- TRUE para sexta/sábado (sexta ~300 atendimentos + demanda do rodízio [PREENCHER])
    is_peak_day             BOOLEAN NOT NULL DEFAULT FALSE,
    -- [PREENCHER] Peso sazonal relativo ao dia médio da semana (ex.: Sexta >= 2.000)
    seasonality_weight      NUMERIC(6, 3) NOT NULL DEFAULT 1.000 CHECK (seasonality_weight > 0),
    -- [PREENCHER] Consumo projetado para retirada no balcão (na base_unit)
    predicted_counter_qty   NUMERIC(14, 3) NOT NULL DEFAULT 0.000 CHECK (predicted_counter_qty >= 0),
    -- [PREENCHER] Consumo projetado para salão de rodízio (na base_unit)
    predicted_rodizio_qty   NUMERIC(14, 3) NOT NULL DEFAULT 0.000 CHECK (predicted_rodizio_qty >= 0),
    predicted_total_qty     NUMERIC(14, 3) GENERATED ALWAYS AS (predicted_counter_qty + predicted_rodizio_qty) STORED,
    model_version           VARCHAR(40) NOT NULL DEFAULT 'v1_dow_weighted',
    confidence_score        NUMERIC(4, 3) CHECK (confidence_score IS NULL OR (confidence_score >= 0 AND confidence_score <= 1)),
    computed_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_demand_forecast_day UNIQUE (ingredient_id, forecast_date)
);

COMMENT ON TABLE demand_forecasts IS 'Projeção diária de consumo por ingrediente com sazonalidade (peso maior para sexta-feira de ~300 atendimentos + rodízio [PREENCHER]).';

-- -----------------------------------------------------------------------------
-- 7. SUGESTÕES DE COMPRA COM GOVERNANÇA HUMANA (purchase_suggestions)
-- -----------------------------------------------------------------------------
CREATE TABLE purchase_suggestions (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    suggestion_code         VARCHAR(32) NOT NULL UNIQUE, -- Ex.: 'SUG-2026-0001'
    ingredient_id           UUID NOT NULL REFERENCES ingredients(id) ON DELETE RESTRICT,
    supplier_id             UUID REFERENCES suppliers(id) ON DELETE RESTRICT,
    supplier_ingredient_id  UUID REFERENCES supplier_ingredients(id) ON DELETE RESTRICT,
    status                  VARCHAR(30) NOT NULL DEFAULT 'SUGGESTED' CHECK (status IN (
                                'SUGGESTED',
                                'APPROVED_BY_GEISON',
                                'APPROVED_BY_LUCAS',
                                'ADJUSTED_AND_APPROVED',
                                'REJECTED',
                                'EXPIRED'
                            )),
    -- Métricas de cobertura e regra anti-excesso no instante da geração
    usable_stock_qty        NUMERIC(14, 3) NOT NULL CHECK (usable_stock_qty >= 0),
    in_transit_qty          NUMERIC(14, 3) NOT NULL DEFAULT 0.000 CHECK (in_transit_qty >= 0),
    expiring_soon_qty       NUMERIC(14, 3) NOT NULL DEFAULT 0.000 CHECK (expiring_soon_qty >= 0),
    projected_coverage_days NUMERIC(6, 2) NOT NULL CHECK (projected_coverage_days >= 0),
    lead_time_days          INTEGER NOT NULL CHECK (lead_time_days >= 0),          -- [PREENCHER]
    safety_margin_days      NUMERIC(6, 2) NOT NULL CHECK (safety_margin_days >= 0), -- [PREENCHER]
    trigger_threshold_days  NUMERIC(6, 2) GENERATED ALWAYS AS (lead_time_days + safety_margin_days) STORED,
    target_coverage_days    NUMERIC(6, 2) NOT NULL CHECK (target_coverage_days >= lead_time_days + safety_margin_days),
    avg_daily_demand_qty    NUMERIC(14, 3) NOT NULL CHECK (avg_daily_demand_qty >= 0),
    -- Proposta gerada pela IA (em unidade base e embalagens do fornecedor)
    suggested_qty_base      NUMERIC(14, 3) NOT NULL CHECK (suggested_qty_base > 0),
    suggested_packs         NUMERIC(10, 2) NOT NULL CHECK (suggested_packs > 0),
    estimated_total_brl     NUMERIC(12, 2) CHECK (estimated_total_brl IS NULL OR estimated_total_brl >= 0), -- [PREENCHER]
    -- Quantidades efetivamente autorizadas pelo humano (preenchidas na aprovação)
    approved_qty_base       NUMERIC(14, 3) CHECK (approved_qty_base IS NULL OR approved_qty_base > 0),
    approved_packs          NUMERIC(10, 2) CHECK (approved_packs IS NULL OR approved_packs > 0),
    approved_supplier_id    UUID REFERENCES suppliers(id) ON DELETE RESTRICT,
    -- Explicabilidade e alertas FEFO
    ai_rationale            TEXT NOT NULL,
    expiry_risk_warning     TEXT,
    generated_by            VARCHAR(40) NOT NULL DEFAULT 'ai_forecast_agent' CHECK (generated_by = 'ai_forecast_agent'),
    generated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at              TIMESTAMPTZ NOT NULL,
    -- Bloqueio estrutural contra execução automática (PRINCÍPIO INEGOCIÁVEL)
    execution_authorized    BOOLEAN NOT NULL DEFAULT FALSE,
    approved_by             VARCHAR(20) CHECK (approved_by IS NULL OR approved_by IN ('geison', 'lucas')),
    approved_at             TIMESTAMPTZ,
    approval_channel        VARCHAR(30) CHECK (approval_channel IS NULL OR approval_channel IN ('dashboard', 'whatsapp_interno')),
    adjustment_reason       TEXT,
    rejected_by             VARCHAR(20) CHECK (rejected_by IS NULL OR rejected_by IN ('geison', 'lucas')),
    rejected_at             TIMESTAMPTZ,
    rejection_reason        TEXT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- 1) Regra anti-excesso: só permite existir sugestão se cobertura_projetada < lead_time + margem_segurança
    CONSTRAINT chk_anti_excess_trigger CHECK (
        projected_coverage_days < (lead_time_days + safety_margin_days)
    ),
    -- 2) Constraint explícita impedindo execução automática sem aprovação de geison/lucas e timestamp
    CONSTRAINT chk_no_auto_execution_without_human_approval CHECK (
        execution_authorized = FALSE
        OR (
            approved_by IN ('geison', 'lucas')
            AND approved_at IS NOT NULL
            AND approval_channel IN ('dashboard', 'whatsapp_interno')
            AND status IN ('APPROVED_BY_GEISON', 'APPROVED_BY_LUCAS', 'ADJUSTED_AND_APPROVED')
        )
    ),
    -- 3) Consistência estrita da máquina de estados
    CONSTRAINT chk_status_governance_consistency CHECK (
        (
            status IN ('SUGGESTED', 'EXPIRED')
            AND execution_authorized = FALSE
            AND approved_by IS NULL
            AND approved_at IS NULL
            AND approval_channel IS NULL
            AND approved_qty_base IS NULL
            AND approved_packs IS NULL
            AND rejected_by IS NULL
            AND rejected_at IS NULL
        )
        OR (
            status = 'APPROVED_BY_GEISON'
            AND execution_authorized = TRUE
            AND approved_by = 'geison'
            AND approved_at IS NOT NULL
            AND approval_channel IS NOT NULL
            AND approved_qty_base IS NOT NULL
            AND approved_packs IS NOT NULL
            AND rejected_by IS NULL
            AND rejected_at IS NULL
        )
        OR (
            status = 'APPROVED_BY_LUCAS'
            AND execution_authorized = TRUE
            AND approved_by = 'lucas'
            AND approved_at IS NOT NULL
            AND approval_channel IS NOT NULL
            AND approved_qty_base IS NOT NULL
            AND approved_packs IS NOT NULL
            AND rejected_by IS NULL
            AND rejected_at IS NULL
        )
        OR (
            status = 'ADJUSTED_AND_APPROVED'
            AND execution_authorized = TRUE
            AND approved_by IN ('geison', 'lucas')
            AND approved_at IS NOT NULL
            AND approval_channel IS NOT NULL
            AND approved_qty_base IS NOT NULL
            AND approved_packs IS NOT NULL
            AND adjustment_reason IS NOT NULL
            AND LENGTH(TRIM(adjustment_reason)) > 0
            AND rejected_by IS NULL
            AND rejected_at IS NULL
        )
        OR (
            status = 'REJECTED'
            AND execution_authorized = FALSE
            AND approved_by IS NULL
            AND approved_at IS NULL
            AND rejected_by IN ('geison', 'lucas')
            AND rejected_at IS NOT NULL
            AND approval_channel IS NOT NULL
            AND rejection_reason IS NOT NULL
            AND LENGTH(TRIM(rejection_reason)) > 0
        )
    ),
    CONSTRAINT uq_suggestion_auth_pair UNIQUE (id, execution_authorized)
);

COMMENT ON TABLE purchase_suggestions IS 'Sugestões de compra geradas pela IA. Nunca gera ordem automática: execution_authorized exige approved_by IN (''geison'', ''lucas'') e approved_at IS NOT NULL.';

-- -----------------------------------------------------------------------------
-- 8. TRILHA DE AUDITORIA IMUTÁVEL (purchase_suggestion_audit)
-- -----------------------------------------------------------------------------
CREATE TABLE purchase_suggestion_audit (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    suggestion_id       UUID NOT NULL REFERENCES purchase_suggestions(id) ON DELETE RESTRICT,
    event_type          VARCHAR(40) NOT NULL CHECK (event_type IN (
                            'CREATED_BY_AI',
                            'NOTIFICATION_SENT',
                            'APPROVED',
                            'ADJUSTED_AND_APPROVED',
                            'REJECTED',
                            'EXPIRED'
                        )),
    actor               VARCHAR(30) NOT NULL CHECK (actor IN ('ai_agent', 'system', 'geison', 'lucas')),
    channel             VARCHAR(30) NOT NULL CHECK (channel IN (
                            'forecast_engine',
                            'dashboard',
                            'whatsapp_interno',
                            'scheduler'
                        )),
    previous_status     VARCHAR(30),
    new_status          VARCHAR(30) NOT NULL,
    previous_snapshot   JSONB,
    new_snapshot        JSONB NOT NULL,
    comment             TEXT,
    actor_metadata      JSONB, -- Ex.: hash/máscara do número WhatsApp ou user_id no Dashboard
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE purchase_suggestion_audit IS 'Log append-only imutável (UPDATE/DELETE bloqueados por trigger) de todas as transições das sugestões de compra.';

-- -----------------------------------------------------------------------------
-- 9. ORDENS DE COMPRA AUTORIZADAS (purchase_orders)
--    Impossível inserir sem sugestão aprovada explicitamente por Geison/Lucas
-- -----------------------------------------------------------------------------
CREATE TABLE purchase_orders (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_code              VARCHAR(32) NOT NULL UNIQUE, -- Ex.: 'OC-2026-0001'
    suggestion_id           UUID NOT NULL UNIQUE,
    execution_authorized    BOOLEAN NOT NULL DEFAULT TRUE CHECK (execution_authorized = TRUE),
    supplier_id             UUID NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
    ingredient_id           UUID NOT NULL REFERENCES ingredients(id) ON DELETE RESTRICT,
    ordered_qty_base        NUMERIC(14, 3) NOT NULL CHECK (ordered_qty_base > 0),
    ordered_packs           NUMERIC(10, 2) NOT NULL CHECK (ordered_packs > 0),
    agreed_total_brl        NUMERIC(12, 2) CHECK (agreed_total_brl IS NULL OR agreed_total_brl >= 0), -- [PREENCHER]
    expected_delivery_date  DATE,
    order_status            VARCHAR(30) NOT NULL DEFAULT 'AUTHORIZED_TO_SEND' CHECK (order_status IN (
                                'AUTHORIZED_TO_SEND',
                                'SENT_TO_SUPPLIER',
                                'PARTIALLY_RECEIVED',
                                'RECEIVED',
                                'CANCELLED'
                            )),
    authorized_by           VARCHAR(20) NOT NULL CHECK (authorized_by IN ('geison', 'lucas')),
    authorized_at           TIMESTAMPTZ NOT NULL,
    notes                   TEXT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_po_authorized_suggestion FOREIGN KEY (suggestion_id, execution_authorized)
        REFERENCES purchase_suggestions(id, execution_authorized) ON DELETE RESTRICT
);

COMMENT ON TABLE purchase_orders IS 'Pedidos autorizados após aprovação humana. FK composta + trigger garantem que nenhuma ordem exista sem aprovação de geison ou lucas.';

-- -----------------------------------------------------------------------------
-- 10. LOTES E CONTROLE FEFO DE VALIDADE (stock_lots)
-- -----------------------------------------------------------------------------
CREATE TABLE stock_lots (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ingredient_id       UUID NOT NULL REFERENCES ingredients(id) ON DELETE RESTRICT,
    supplier_id         UUID REFERENCES suppliers(id) ON DELETE SET NULL,
    purchase_order_id   UUID REFERENCES purchase_orders(id) ON DELETE SET NULL,
    lot_code            VARCHAR(80) NOT NULL, -- Lote do fabricante ou código interno de entrada
    received_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    manufactured_at     DATE,
    expires_at          DATE,                 -- NULL apenas para não-perecíveis (ex.: caixas)
    initial_qty         NUMERIC(14, 3) NOT NULL CHECK (initial_qty > 0),
    remaining_qty       NUMERIC(14, 3) NOT NULL CHECK (remaining_qty >= 0 AND remaining_qty <= initial_qty),
    -- [PREENCHER] Custo unitário real na base_unit (R$/g, R$/ml, R$/un)
    unit_cost_brl       NUMERIC(12, 4) CHECK (unit_cost_brl IS NULL OR unit_cost_brl >= 0),
    fefo_status         VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (fefo_status IN (
                            'ACTIVE',
                            'DEPLETED',
                            'EXPIRED',
                            'BLOCKED_QUALITY',
                            'DISCARDED'
                        )),
    notes               TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_depleted_lot_qty CHECK (
        fefo_status <> 'DEPLETED' OR remaining_qty = 0
    )
);

COMMENT ON TABLE stock_lots IS 'Lotes físicos para controle FEFO (First Expired, First Out). Baixas consomem lotes ACTIVE com menor expires_at e expires_at >= CURRENT_DATE.';

-- -----------------------------------------------------------------------------
-- 11. LEDGER IMUTÁVEL DE MOVIMENTAÇÕES (stock_movements)
-- -----------------------------------------------------------------------------
CREATE TABLE stock_movements (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ingredient_id           UUID NOT NULL REFERENCES ingredients(id) ON DELETE RESTRICT,
    stock_lot_id            UUID REFERENCES stock_lots(id) ON DELETE RESTRICT,
    movement_type           VARCHAR(40) NOT NULL CHECK (movement_type IN (
                                'PURCHASE_RECEIPT',
                                'INITIAL_BALANCE',
                                'THEORETICAL_YUNES_ORDER',
                                'RODIZIO_SHIFT_CONSUMPTION',
                                'TECHNICAL_LOSS',
                                'EXPIRED_DISPOSAL',
                                'INVENTORY_RECONCILIATION'
                            )),
    quantity_delta          NUMERIC(14, 3) NOT NULL CHECK (quantity_delta <> 0), -- >0 entrada, <0 saída
    unit_cost_brl           NUMERIC(12, 4) CHECK (unit_cost_brl IS NULL OR unit_cost_brl >= 0),
    source_system           VARCHAR(40) NOT NULL CHECK (source_system IN (
                                'YUNES_ADAPTER',
                                'DASHBOARD',
                                'WHATSAPP_INTERNO',
                                'INVENTORY_ENGINE',
                                'MIGRATION'
                            )),
    external_event_id       VARCHAR(120), -- Chave de idempotência do Yunes Adapter / evento
    menu_item_id            UUID REFERENCES menu_items(id) ON DELETE SET NULL,
    rodizio_shift_log_id    UUID REFERENCES rodizio_shift_logs(id) ON DELETE RESTRICT,
    service_channel         VARCHAR(30) CHECK (service_channel IS NULL OR service_channel IN (
                                'COUNTER_PICKUP',
                                'DINE_IN_RODIZIO',
                                'INTERNAL_ADJUSTMENT'
                            )),
    actor                   VARCHAR(60) NOT NULL, -- 'yunes_adapter', 'inventory_engine', 'lucas', 'geison'
    notes                   TEXT,
    occurred_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE stock_movements IS 'Ledger append-only imutável de entradas, baixas teóricas Yunes, consumo de rodízio [CONFIRMAR], perdas e reconciliações de inventário.';

-- -----------------------------------------------------------------------------
-- 12. FUNÇÕES E TRIGGERS DE INTEGRIDADE E IMUTABILIDADE
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION fn_prevent_immutable_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'Operação % proibida na tabela imutável % (apenas INSERT permitido).', TG_OP, TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION fn_verify_po_human_approval()
RETURNS TRIGGER AS $$
DECLARE
    v_suggestion RECORD;
BEGIN
    SELECT id, status, execution_authorized, approved_by, approved_at
      INTO v_suggestion
      FROM purchase_suggestions
     WHERE id = NEW.suggestion_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Sugestão % não encontrada.', NEW.suggestion_id;
    END IF;

    IF v_suggestion.execution_authorized IS DISTINCT FROM TRUE
       OR v_suggestion.approved_by NOT IN ('geison', 'lucas')
       OR v_suggestion.approved_at IS NULL
       OR v_suggestion.status NOT IN ('APPROVED_BY_GEISON', 'APPROVED_BY_LUCAS', 'ADJUSTED_AND_APPROVED') THEN
        RAISE EXCEPTION 'Bloqueado: sugestão % não possui aprovação humana válida de geison ou lucas.', NEW.suggestion_id;
    END IF;

    IF NEW.authorized_by IS DISTINCT FROM v_suggestion.approved_by
       OR NEW.authorized_at IS DISTINCT FROM v_suggestion.approved_at THEN
        RAISE EXCEPTION 'Divergência de auditoria: authorized_by/authorized_at da ordem devem corresponder exatamente à aprovação da sugestão %.', NEW.suggestion_id;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Triggers updated_at
CREATE TRIGGER trg_ingredients_updated_at
    BEFORE UPDATE ON ingredients
    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

CREATE TRIGGER trg_suppliers_updated_at
    BEFORE UPDATE ON suppliers
    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

CREATE TRIGGER trg_supplier_ingredients_updated_at
    BEFORE UPDATE ON supplier_ingredients
    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

CREATE TRIGGER trg_menu_items_updated_at
    BEFORE UPDATE ON menu_items
    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

CREATE TRIGGER trg_recipe_components_updated_at
    BEFORE UPDATE ON recipe_components
    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

CREATE TRIGGER trg_purchase_suggestions_updated_at
    BEFORE UPDATE ON purchase_suggestions
    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

CREATE TRIGGER trg_purchase_orders_updated_at
    BEFORE UPDATE ON purchase_orders
    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

CREATE TRIGGER trg_stock_lots_updated_at
    BEFORE UPDATE ON stock_lots
    FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

-- Triggers de imutabilidade (append-only)
CREATE TRIGGER trg_purchase_suggestion_audit_immutable
    BEFORE UPDATE OR DELETE ON purchase_suggestion_audit
    FOR EACH ROW EXECUTE FUNCTION fn_prevent_immutable_log_mutation();

CREATE TRIGGER trg_stock_movements_immutable
    BEFORE UPDATE OR DELETE ON stock_movements
    FOR EACH ROW EXECUTE FUNCTION fn_prevent_immutable_log_mutation();

-- Trigger de dupla validação de aprovação humana para purchase_orders
CREATE TRIGGER trg_po_verify_human_approval
    BEFORE INSERT OR UPDATE ON purchase_orders
    FOR EACH ROW EXECUTE FUNCTION fn_verify_po_human_approval();

-- -----------------------------------------------------------------------------
-- 13. ÍNDICES DE PERFORMANCE E IDEMPOTÊNCIA
-- -----------------------------------------------------------------------------
CREATE INDEX idx_supplier_ingredients_ingredient ON supplier_ingredients (ingredient_id, is_active, is_preferred);
CREATE INDEX idx_recipe_components_menu_item ON recipe_components (menu_item_id);
CREATE INDEX idx_recipe_components_ingredient ON recipe_components (ingredient_id);

-- Índice crítico para alocação FEFO (menor expires_at primeiro)
CREATE INDEX idx_stock_lots_fefo ON stock_lots (ingredient_id, fefo_status, expires_at ASC NULLS LAST, received_at ASC)
    WHERE remaining_qty > 0;
CREATE INDEX idx_stock_lots_expiry_scan ON stock_lots (expires_at ASC)
    WHERE fefo_status = 'ACTIVE' AND remaining_qty > 0 AND expires_at IS NOT NULL;

CREATE INDEX idx_stock_movements_ingredient_time ON stock_movements (ingredient_id, occurred_at DESC);
CREATE INDEX idx_stock_movements_lot ON stock_movements (stock_lot_id) WHERE stock_lot_id IS NOT NULL;
CREATE UNIQUE INDEX uq_stock_movements_idempotency
    ON stock_movements (external_event_id, ingredient_id, stock_lot_id, movement_type)
    WHERE external_event_id IS NOT NULL AND stock_lot_id IS NOT NULL;
CREATE UNIQUE INDEX uq_stock_movements_idempotency_nolot
    ON stock_movements (external_event_id, ingredient_id, movement_type)
    WHERE external_event_id IS NOT NULL AND stock_lot_id IS NULL;

CREATE INDEX idx_demand_forecasts_date ON demand_forecasts (forecast_date, ingredient_id);
CREATE INDEX idx_purchase_suggestions_status_date ON purchase_suggestions (status, generated_at DESC);
CREATE INDEX idx_purchase_suggestions_ingredient_open ON purchase_suggestions (ingredient_id, status)
    WHERE status = 'SUGGESTED';
CREATE INDEX idx_purchase_suggestion_audit_lookup ON purchase_suggestion_audit (suggestion_id, created_at ASC);
CREATE INDEX idx_purchase_orders_in_transit ON purchase_orders (ingredient_id, order_status)
    WHERE order_status IN ('AUTHORIZED_TO_SEND', 'SENT_TO_SUPPLIER', 'PARTIALLY_RECEIVED');

-- -----------------------------------------------------------------------------
-- 14. VIEWS OPERACIONAIS PARA DASHBOARD E AGENTE
-- -----------------------------------------------------------------------------

-- View 1: Posição atual de estoque utilizável, vencido pendente e em trânsito por insumo
CREATE VIEW v_current_stock_by_ingredient AS
WITH lot_agg AS (
    SELECT
        sl.ingredient_id,
        COALESCE(SUM(sl.remaining_qty) FILTER (
            WHERE sl.fefo_status = 'ACTIVE'
              AND sl.remaining_qty > 0
              AND (sl.expires_at IS NULL OR sl.expires_at >= CURRENT_DATE)
        ), 0.000) AS usable_stock_qty,
        COALESCE(SUM(sl.remaining_qty) FILTER (
            WHERE sl.remaining_qty > 0
              AND (
                  sl.fefo_status = 'EXPIRED'
                  OR (sl.fefo_status = 'ACTIVE' AND sl.expires_at IS NOT NULL AND sl.expires_at < CURRENT_DATE)
              )
        ), 0.000) AS expired_pending_disposal_qty,
        MIN(sl.expires_at) FILTER (
            WHERE sl.fefo_status = 'ACTIVE'
              AND sl.remaining_qty > 0
              AND sl.expires_at IS NOT NULL
              AND sl.expires_at >= CURRENT_DATE
        ) AS nearest_valid_expiry_date,
        COUNT(*) FILTER (
            WHERE sl.fefo_status = 'ACTIVE'
              AND sl.remaining_qty > 0
              AND (sl.expires_at IS NULL OR sl.expires_at >= CURRENT_DATE)
        ) AS active_lots_count
    FROM stock_lots sl
    GROUP BY sl.ingredient_id
),
transit_agg AS (
    SELECT
        po.ingredient_id,
        COALESCE(SUM(po.ordered_qty_base), 0.000) AS in_transit_qty,
        MIN(po.expected_delivery_date) AS next_expected_delivery_date
    FROM purchase_orders po
    WHERE po.order_status IN ('AUTHORIZED_TO_SEND', 'SENT_TO_SUPPLIER', 'PARTIALLY_RECEIVED')
    GROUP BY po.ingredient_id
)
SELECT
    i.id AS ingredient_id,
    i.code,
    i.name,
    i.category,
    i.base_unit,
    i.is_perishable,
    i.safety_stock_qty,
    i.safety_stock_days,
    COALESCE(la.usable_stock_qty, 0.000) AS usable_stock_qty,
    COALESCE(la.expired_pending_disposal_qty, 0.000) AS expired_pending_disposal_qty,
    COALESCE(ta.in_transit_qty, 0.000) AS in_transit_qty,
    (COALESCE(la.usable_stock_qty, 0.000) + COALESCE(ta.in_transit_qty, 0.000)) AS projected_total_qty,
    la.nearest_valid_expiry_date,
    ta.next_expected_delivery_date,
    COALESCE(la.active_lots_count, 0) AS active_lots_count,
    CASE
        WHEN COALESCE(la.usable_stock_qty, 0.000) <= 0 THEN 'OUT_OF_STOCK'
        WHEN COALESCE(la.usable_stock_qty, 0.000) < i.safety_stock_qty THEN 'BELOW_SAFETY_STOCK'
        ELSE 'OK'
    END AS safety_status
FROM ingredients i
LEFT JOIN lot_agg la ON la.ingredient_id = i.id
LEFT JOIN transit_agg ta ON ta.ingredient_id = i.id
WHERE i.is_active = TRUE;

-- View 2: Lotes em atenção/crítico/vencido para painel FEFO e alertas ao Lucas
CREATE VIEW v_expiring_lots AS
SELECT
    sl.id AS stock_lot_id,
    sl.lot_code,
    i.id AS ingredient_id,
    i.code AS ingredient_code,
    i.name AS ingredient_name,
    i.category,
    i.base_unit,
    sl.remaining_qty,
    sl.unit_cost_brl,
    ROUND((sl.remaining_qty * COALESCE(sl.unit_cost_brl, 0))::NUMERIC, 2) AS estimated_value_at_risk_brl,
    sl.received_at,
    sl.expires_at,
    (sl.expires_at - CURRENT_DATE) AS days_to_expire,
    i.expiry_critical_days,
    i.expiry_warning_days,
    CASE
        WHEN sl.expires_at < CURRENT_DATE OR sl.fefo_status = 'EXPIRED' THEN 'EXPIRED'
        WHEN (sl.expires_at - CURRENT_DATE) <= i.expiry_critical_days THEN 'CRITICAL'
        WHEN (sl.expires_at - CURRENT_DATE) <= i.expiry_warning_days THEN 'ATTENTION'
        ELSE 'OK'
    END AS alert_level,
    CASE
        WHEN sl.expires_at < CURRENT_DATE OR sl.fefo_status = 'EXPIRED'
            THEN 'BLOQUEADO_PARA_USO: Lucas deve conferir fisicamente e registrar descarte manual'
        WHEN (sl.expires_at - CURRENT_DATE) <= i.expiry_critical_days
            THEN 'CRITICO_FEFO: Priorizar saída imediata no balcão e no rodízio (especialmente sexta/sábado)'
        WHEN (sl.expires_at - CURRENT_DATE) <= i.expiry_warning_days
            THEN 'ATENCAO_FEFO: Consumir antes de lotes mais novos e considerar na próxima previsão de compra'
        ELSE 'NORMAL'
    END AS recommended_action
FROM stock_lots sl
JOIN ingredients i ON i.id = sl.ingredient_id
WHERE sl.remaining_qty > 0
  AND sl.fefo_status IN ('ACTIVE', 'EXPIRED')
  AND sl.expires_at IS NOT NULL
  AND (sl.expires_at - CURRENT_DATE) <= i.expiry_warning_days
ORDER BY sl.expires_at ASC, sl.received_at ASC;

-- View 3: Fila de sugestões pendentes aguardando aprovação do Geison ou Lucas
CREATE VIEW v_pending_purchase_suggestions AS
SELECT
    ps.id AS suggestion_id,
    ps.suggestion_code,
    ps.status,
    ps.execution_authorized,
    i.id AS ingredient_id,
    i.code AS ingredient_code,
    i.name AS ingredient_name,
    i.category,
    i.base_unit,
    s.id AS supplier_id,
    s.name AS supplier_name,
    si.purchase_unit_label,
    si.conversion_to_base_qty,
    si.min_order_packs,
    ps.usable_stock_qty,
    ps.in_transit_qty,
    ps.expiring_soon_qty,
    ps.avg_daily_demand_qty,
    ps.projected_coverage_days,
    ps.lead_time_days,
    ps.safety_margin_days,
    ps.trigger_threshold_days,
    ps.target_coverage_days,
    ps.suggested_qty_base,
    ps.suggested_packs,
    ps.estimated_total_brl,
    ps.ai_rationale,
    ps.expiry_risk_warning,
    ps.generated_at,
    ps.expires_at,
    (ps.expires_at <= NOW()) AS is_past_suggestion_deadline,
    (
        SELECT MIN(sl.expires_at)
          FROM stock_lots sl
         WHERE sl.ingredient_id = ps.ingredient_id
           AND sl.fefo_status = 'ACTIVE'
           AND sl.remaining_qty > 0
           AND sl.expires_at IS NOT NULL
           AND sl.expires_at >= CURRENT_DATE
    ) AS nearest_active_lot_expiry
FROM purchase_suggestions ps
JOIN ingredients i ON i.id = ps.ingredient_id
LEFT JOIN suppliers s ON s.id = ps.supplier_id
LEFT JOIN supplier_ingredients si ON si.id = ps.supplier_ingredient_id
WHERE ps.status = 'SUGGESTED'
ORDER BY ps.projected_coverage_days ASC, ps.generated_at ASC;

COMMIT;
