-- CRM 2.0 · 001 · Núcleo: cliente normalizado, pedidos, oportunidades, tarefas, régua, mensagens,
-- interações, equipamentos do cliente, importação, campanhas e métricas derivadas.
-- Migração ADITIVA: não remove nem renomeia nada existente.

-- Tudo do CRM 2.0 vive no schema crm2: não colide com as tabelas do CRM antigo (public), que seguem intactas.
CREATE SCHEMA IF NOT EXISTS crm2;

-- Configurações do CRM 2.0 -----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS crm2.crm2_settings (
  key VARCHAR(80) PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT now(),
  updated_by VARCHAR(100)
);
INSERT INTO crm2.crm2_settings (key, value) VALUES
  ('abc_thresholds', '{"a": 0.80, "b": 0.95}'),
  ('recency_bands',  '{"r5": 30, "r4": 90, "r3": 180, "r2": 365}'),
  ('reconecta_daily_capacity', '5'),
  ('reconecta_pause_days', '90')
ON CONFLICT (key) DO NOTHING;

-- Cliente ------------------------------------------------------------------------------------
ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS document_norm VARCHAR(20);
ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS document_valid BOOLEAN;
ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS phone_norm VARCHAR(20);
ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS bond VARCHAR(20) DEFAULT 'prospect';
ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS origin VARCHAR(20);
ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS contact_preference VARCHAR(20) DEFAULT 'permitido';
ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS owner_user_id VARCHAR(100);
ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS merged_into_id VARCHAR(64);
ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS is_strategic BOOLEAN DEFAULT false;
CREATE UNIQUE INDEX IF NOT EXISTS ux_crm_customers_document_norm
  ON crm_customers (document_norm) WHERE document_valid AND merged_into_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_crm_customers_phone_norm ON crm_customers (phone_norm);

-- Importação ---------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS crm2.crm_import_batches (
  id VARCHAR(64) PRIMARY KEY DEFAULT gen_random_uuid()::text,
  source VARCHAR(40) NOT NULL,
  file_name TEXT,
  file_sha256 VARCHAR(64),
  created_by VARCHAR(100),
  created_at TIMESTAMPTZ DEFAULT now(),
  summary JSONB DEFAULT '{}'::jsonb
);
CREATE TABLE IF NOT EXISTS crm2.crm_import_rows (
  id BIGSERIAL PRIMARY KEY,
  batch_id VARCHAR(64) NOT NULL REFERENCES crm2.crm_import_batches(id) ON DELETE CASCADE,
  row_ref TEXT,
  import_key VARCHAR(64),
  raw JSONB,
  outcome VARCHAR(20) NOT NULL,          -- aceito | duplicado | revisao | rejeitado
  reason TEXT,
  order_id VARCHAR(64),
  customer_id VARCHAR(64),
  resolved_at TIMESTAMPTZ,
  resolved_by VARCHAR(100),
  resolution TEXT
);
CREATE INDEX IF NOT EXISTS idx_crm_import_rows_batch ON crm2.crm_import_rows (batch_id, outcome);

-- Pedidos ------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS crm2.crm_orders (
  id VARCHAR(64) PRIMARY KEY DEFAULT gen_random_uuid()::text,
  customer_id VARCHAR(64) NOT NULL REFERENCES crm_customers(id),
  modality VARCHAR(20) NOT NULL CHECK (modality IN ('distribuicao','representacao')),
  supplier VARCHAR(40) NOT NULL DEFAULT 'ATHENA',
  source VARCHAR(20) NOT NULL CHECK (source IN ('omie','planilha','manual')),
  external_id VARCHAR(64),
  import_key VARCHAR(64),
  ordered_at DATE NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'valido'
    CHECK (status IN ('valido','cancelado','devolvido','devolvido_parcial')),
  gross_value NUMERIC(14,2) NOT NULL,
  discount_value NUMERIC(14,2) NOT NULL DEFAULT 0,
  returned_value NUMERIC(14,2) NOT NULL DEFAULT 0,
  needs_installation BOOLEAN DEFAULT false,
  delivered_at DATE,
  installed_at DATE,
  is_historical BOOLEAN NOT NULL DEFAULT false,   -- importado do histórico: não dispara régua retroativa
  import_batch_id VARCHAR(64) REFERENCES crm2.crm_import_batches(id),
  notes TEXT,
  created_by VARCHAR(100),
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_crm_orders_external
  ON crm2.crm_orders (source, supplier, external_id) WHERE external_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ux_crm_orders_import_key
  ON crm2.crm_orders (import_key) WHERE import_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_crm_orders_customer ON crm2.crm_orders (customer_id, ordered_at DESC);

CREATE TABLE IF NOT EXISTS crm2.crm_order_items (
  id VARCHAR(64) PRIMARY KEY DEFAULT gen_random_uuid()::text,
  order_id VARCHAR(64) NOT NULL REFERENCES crm2.crm_orders(id) ON DELETE CASCADE,
  product_ref VARCHAR(80),
  description TEXT,
  brand VARCHAR(80),
  model VARCHAR(120),
  quantity NUMERIC(12,3) DEFAULT 1,
  unit_value NUMERIC(14,2),
  total_value NUMERIC(14,2)
);
CREATE INDEX IF NOT EXISTS idx_crm_order_items_order ON crm2.crm_order_items (order_id);

-- Oportunidades (evolução de crm_leads) e trilha de funil ------------------------------------
ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS product_desired TEXT;
ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS quantity NUMERIC(12,3);
ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS expected_date DATE;
ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS next_action TEXT;
ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS next_action_at TIMESTAMPTZ;
ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS lost_reason TEXT;
ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS opportunity_origin VARCHAR(20);
ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS source_order_id VARCHAR(64);
ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS campaign_id VARCHAR(64);
ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS closed_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS crm2.crm_stage_transitions (
  id BIGSERIAL PRIMARY KEY,
  lead_id VARCHAR(64) NOT NULL,
  funnel_id VARCHAR(64),
  from_stage_id VARCHAR(64),
  to_stage_id VARCHAR(64) NOT NULL,
  user_id VARCHAR(100),
  reason TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_crm_stage_transitions_lead ON crm2.crm_stage_transitions (lead_id, created_at);

-- Régua e modelos de mensagem ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS crm2.crm_message_templates (
  id VARCHAR(64) PRIMARY KEY DEFAULT gen_random_uuid()::text,
  code VARCHAR(60) NOT NULL,
  version INT NOT NULL DEFAULT 1,
  title TEXT NOT NULL,
  channel VARCHAR(30),
  body TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT true,
  created_by VARCHAR(100),
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (code, version)
);
CREATE TABLE IF NOT EXISTS crm2.crm_cadence_rules (
  id VARCHAR(64) PRIMARY KEY DEFAULT gen_random_uuid()::text,
  cadence VARCHAR(30) NOT NULL,          -- posvenda | reconecta
  version INT NOT NULL DEFAULT 1,
  step_code VARCHAR(40) NOT NULL,
  position INT NOT NULL,
  anchor VARCHAR(20) NOT NULL,           -- venda | entrega | instalacao | campanha
  offset_days INT NOT NULL,
  offset_hours INT NOT NULL DEFAULT 0,
  action TEXT NOT NULL,
  role VARCHAR(20) NOT NULL,             -- posvenda | comercial
  channel VARCHAR(30) NOT NULL,          -- whatsapp_comercial | whatsapp_posvenda
  template_code VARCHAR(60),
  is_offer BOOLEAN NOT NULL DEFAULT false,
  only_if_installation BOOLEAN NOT NULL DEFAULT false,
  active BOOLEAN NOT NULL DEFAULT true,
  UNIQUE (cadence, version, step_code)
);

-- Campanhas (Reconecta / Athena Evoluiu) -----------------------------------------------------
CREATE TABLE IF NOT EXISTS crm2.crm_campaigns (
  id VARCHAR(64) PRIMARY KEY DEFAULT gen_random_uuid()::text,
  code VARCHAR(40) NOT NULL,
  name TEXT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'ativa',   -- ativa | encerrada | arquivada
  started_at DATE NOT NULL DEFAULT CURRENT_DATE,
  ended_at DATE,
  created_by VARCHAR(100),
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE IF NOT EXISTS crm2.crm_campaign_members (
  id VARCHAR(64) PRIMARY KEY DEFAULT gen_random_uuid()::text,
  campaign_id VARCHAR(64) NOT NULL REFERENCES crm2.crm_campaigns(id) ON DELETE CASCADE,
  customer_id VARCHAR(64) NOT NULL REFERENCES crm_customers(id),
  status VARCHAR(30) NOT NULL DEFAULT 'fila',
    -- fila | selecionado | aguardando_retorno | reconectado | necessidade_mapeada | oportunidade
    -- | sem_resposta | sem_interesse | recusou | encerrado
  priority SMALLINT,
  score NUMERIC(14,2),
  assignee_role VARCHAR(20),
  selected_at DATE,
  attempts INT NOT NULL DEFAULT 0,
  paused_until DATE,
  lead_id VARCHAR(64),
  updated_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (campaign_id, customer_id)
);

-- Tarefas ------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS crm2.crm_tasks (
  id VARCHAR(64) PRIMARY KEY DEFAULT gen_random_uuid()::text,
  customer_id VARCHAR(64) REFERENCES crm_customers(id),   -- opcional: tarefas internas não têm cliente
  order_id VARCHAR(64) REFERENCES crm2.crm_orders(id),
  lead_id VARCHAR(64),
  campaign_member_id VARCHAR(64) REFERENCES crm2.crm_campaign_members(id),
  type VARCHAR(40) NOT NULL,             -- posvenda:<step> | reconecta:<step> | manual | pendencia | confirmar_entrega
  kind VARCHAR(10) NOT NULL DEFAULT 'contato' CHECK (kind IN ('contato','interno')),
  title TEXT NOT NULL,
  channel VARCHAR(30),
  assignee_role VARCHAR(20),
  assignee_user_id VARCHAR(100),
  due_at TIMESTAMPTZ NOT NULL,
  priority SMALLINT NOT NULL DEFAULT 4,  -- 0 (P0) .. 4 (P4)
  status VARCHAR(25) NOT NULL DEFAULT 'pendente'
    CHECK (status IN ('pendente','em_andamento','aguardando_resposta','concluida','reagendada','cancelada')),
  is_offer BOOLEAN NOT NULL DEFAULT false,
  template_code VARCHAR(60),
  template_version INT,
  rendered_message TEXT,
  result TEXT,
  next_action TEXT,
  completed_at TIMESTAMPTZ,
  completed_by VARCHAR(100),
  cadence_version INT,
  dedupe_key VARCHAR(200),
  created_by VARCHAR(100),
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_crm_tasks_dedupe ON crm2.crm_tasks (dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_crm_tasks_queue ON crm2.crm_tasks (status, due_at);
CREATE INDEX IF NOT EXISTS idx_crm_tasks_customer ON crm2.crm_tasks (customer_id);
CREATE INDEX IF NOT EXISTS idx_crm_tasks_assignee ON crm2.crm_tasks (assignee_role, assignee_user_id, status);

CREATE TABLE IF NOT EXISTS crm2.crm_task_events (
  id BIGSERIAL PRIMARY KEY,
  task_id VARCHAR(64) NOT NULL REFERENCES crm2.crm_tasks(id) ON DELETE CASCADE,
  user_id VARCHAR(100),
  action VARCHAR(30) NOT NULL,
  payload JSONB,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- Interações e pendências --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS crm2.crm_interactions (
  id VARCHAR(64) PRIMARY KEY DEFAULT gen_random_uuid()::text,
  customer_id VARCHAR(64) NOT NULL REFERENCES crm_customers(id),
  author_id VARCHAR(100),
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  channel VARCHAR(30),
  summary TEXT NOT NULL,
  response TEXT,
  satisfaction SMALLINT CHECK (satisfaction BETWEEN 0 AND 10),
  is_issue BOOLEAN NOT NULL DEFAULT false,
  issue_status VARCHAR(20),               -- aberta | em_tratativa | resolvida
  resolution TEXT,
  resolved_at TIMESTAMPTZ,
  task_id VARCHAR(64)
);
CREATE INDEX IF NOT EXISTS idx_crm_interactions_customer ON crm2.crm_interactions (customer_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_crm_interactions_open_issue ON crm2.crm_interactions (customer_id) WHERE is_issue AND issue_status <> 'resolvida';

-- Equipamentos do cliente (parque) -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS crm2.crm_customer_equipments (
  id VARCHAR(64) PRIMARY KEY DEFAULT gen_random_uuid()::text,
  customer_id VARCHAR(64) NOT NULL REFERENCES crm_customers(id),
  branch_id VARCHAR(64),
  type VARCHAR(80) NOT NULL,
  brand VARCHAR(80),
  model VARCHAR(120),
  quantity INT NOT NULL DEFAULT 1,
  year INT,
  origin VARCHAR(30),                     -- comprado_athena | terceiros | informado_cliente
  condition VARCHAR(30),
  replace_forecast DATE,
  confirmed BOOLEAN NOT NULL DEFAULT false,
  info_date DATE DEFAULT CURRENT_DATE,
  order_id VARCHAR(64),
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_crm_customer_equipments_customer ON crm2.crm_customer_equipments (customer_id);

-- Necessidades (demanda futura) --------------------------------------------------------------
CREATE TABLE IF NOT EXISTS crm2.crm_customer_needs (
  id VARCHAR(64) PRIMARY KEY DEFAULT gen_random_uuid()::text,
  customer_id VARCHAR(64) NOT NULL REFERENCES crm_customers(id),
  product TEXT NOT NULL,
  quantity NUMERIC(12,3),
  desired_date DATE,
  estimated_value NUMERIC(14,2),
  status VARCHAR(20) NOT NULL DEFAULT 'aberta',   -- aberta | encaminhada | atendida | descartada
  lead_id VARCHAR(64),
  owner_user_id VARCHAR(100),
  source VARCHAR(20),                     -- posvenda | reconecta | comercial
  created_by VARCHAR(100),
  created_at TIMESTAMPTZ DEFAULT now()
);

-- Métricas derivadas (nunca digitadas) -------------------------------------------------------
CREATE MATERIALIZED VIEW IF NOT EXISTS crm2.crm_customer_metrics AS
WITH cfg AS (
  SELECT
    COALESCE((SELECT (value->>'a')::numeric FROM crm2.crm2_settings WHERE key = 'abc_thresholds'), 0.80) AS abc_a,
    COALESCE((SELECT (value->>'b')::numeric FROM crm2.crm2_settings WHERE key = 'abc_thresholds'), 0.95) AS abc_b,
    COALESCE((SELECT (value->>'r5')::int FROM crm2.crm2_settings WHERE key = 'recency_bands'), 30)  AS r5,
    COALESCE((SELECT (value->>'r4')::int FROM crm2.crm2_settings WHERE key = 'recency_bands'), 90)  AS r4,
    COALESCE((SELECT (value->>'r3')::int FROM crm2.crm2_settings WHERE key = 'recency_bands'), 180) AS r3,
    COALESCE((SELECT (value->>'r2')::int FROM crm2.crm2_settings WHERE key = 'recency_bands'), 365) AS r2
),
valid AS (
  SELECT o.*, (o.gross_value - o.discount_value - o.returned_value) AS net_value
  FROM crm2.crm_orders o
  WHERE o.status IN ('valido','devolvido_parcial')
),
agg AS (
  SELECT
    customer_id,
    COUNT(DISTINCT id)                                                      AS orders_count,
    SUM(net_value)                                                          AS total_value,
    SUM(net_value) FILTER (WHERE modality = 'distribuicao')                 AS total_distribuicao,
    SUM(net_value) FILTER (WHERE modality = 'representacao')                AS total_representacao,
    COUNT(DISTINCT id) FILTER (WHERE modality = 'distribuicao')             AS orders_distribuicao,
    COUNT(DISTINCT id) FILTER (WHERE modality = 'representacao')            AS orders_representacao,
    MIN(ordered_at)                                                         AS first_order_at,
    MAX(ordered_at)                                                         AS last_order_at
  FROM valid
  GROUP BY customer_id
),
ranked AS (
  SELECT a.*,
    SUM(total_value) OVER (ORDER BY total_value DESC, customer_id ROWS UNBOUNDED PRECEDING) AS cum_value,
    SUM(total_value) OVER ()                                                               AS grand_total
  FROM agg a
)
SELECT
  r.customer_id,
  r.orders_count,
  r.total_value,
  COALESCE(r.total_distribuicao, 0)  AS total_distribuicao,
  COALESCE(r.total_representacao, 0) AS total_representacao,
  r.orders_distribuicao,
  r.orders_representacao,
  r.first_order_at,
  r.last_order_at,
  ROUND(r.total_value / NULLIF(r.orders_count, 0), 2)                       AS ticket,
  (CURRENT_DATE - r.last_order_at)                                          AS days_since_last,
  CASE WHEN r.orders_distribuicao > 0 AND r.orders_representacao > 0 THEN 'ambos'
       WHEN r.orders_representacao > 0 THEN 'representacao' ELSE 'distribuicao' END AS modality_mix,
  CASE WHEN r.orders_count > 1 THEN 'recorrente' ELSE 'unica' END            AS frequency_type,
  ROUND(100 * r.total_value / NULLIF(r.grand_total, 0), 2)                  AS share_pct,
  ROUND(100 * r.cum_value / NULLIF(r.grand_total, 0), 2)                    AS cum_share_pct,
  CASE WHEN (r.cum_value - r.total_value) < c.abc_a * r.grand_total THEN 'A'
       WHEN (r.cum_value - r.total_value) < c.abc_b * r.grand_total THEN 'B'
       ELSE 'C' END                                                         AS abc,
  CASE WHEN (CURRENT_DATE - r.last_order_at) <= c.r5 THEN 5
       WHEN (CURRENT_DATE - r.last_order_at) <= c.r4 THEN 4
       WHEN (CURRENT_DATE - r.last_order_at) <= c.r3 THEN 3
       WHEN (CURRENT_DATE - r.last_order_at) <= c.r2 THEN 2
       ELSE 1 END                                                           AS r_score,
  LEAST(r.orders_count, 5)::int                                             AS f_score,
  now()                                                                     AS computed_at
FROM ranked r CROSS JOIN cfg c;

CREATE UNIQUE INDEX IF NOT EXISTS ux_crm_customer_metrics_customer ON crm2.crm_customer_metrics (customer_id);

-- Nota de valor (V) segue a curva ABC, conforme seção 02 do plano: A=5, B=3, C=1.
CREATE OR REPLACE VIEW crm2.crm_customer_scores AS
SELECT m.*,
  CASE m.abc WHEN 'A' THEN 5 WHEN 'B' THEN 3 ELSE 1 END                         AS v_score,
  m.r_score::text || m.f_score::text || (CASE m.abc WHEN 'A' THEN 5 WHEN 'B' THEN 3 ELSE 1 END)::text AS rfv_code
FROM crm2.crm_customer_metrics m;
