-- CRM 2.0 · 003 · Cópia de TODOS os dados do CRM antigo (schema public) para o schema crm2.
--
-- Regras (ordem do Yago, 09/12/2026): nenhum dado pode sumir.
-- * As tabelas antigas em public NÃO são alteradas nem apagadas: o CRM antigo segue funcionando como está.
-- * Cada linha copiada guarda a linha antiga completa em `legado` (JSONB), inclusive colunas sem equivalente
--   no 2.0 (valor líquido, comissão, categoria do modelo, setor da tarefa...).
-- * Idempotente: só insere o que ainda não foi copiado (ON CONFLICT DO NOTHING). Pode ser rodada de novo
--   com backend/scripts/crm2_copiar_legado.cjs até o CRM antigo ser desligado.
-- * Pedidos anteriores à instalação entram como históricos (is_historical = true): não disparam régua retroativa.

ALTER TABLE crm2.crm_import_batches    ADD COLUMN IF NOT EXISTS legado JSONB;
ALTER TABLE crm2.crm_orders            ADD COLUMN IF NOT EXISTS legado JSONB;
ALTER TABLE crm2.crm_order_items       ADD COLUMN IF NOT EXISTS legado JSONB;
ALTER TABLE crm2.crm_stage_transitions ADD COLUMN IF NOT EXISTS legado JSONB;
ALTER TABLE crm2.crm_message_templates ADD COLUMN IF NOT EXISTS legado JSONB;
ALTER TABLE crm2.crm_tasks             ADD COLUMN IF NOT EXISTS legado JSONB;
ALTER TABLE crm2.crm_interactions      ADD COLUMN IF NOT EXISTS legado JSONB;

DO $copia$
BEGIN
  -- Só copia se o CRM antigo existir neste banco (banco novo/teste sem public.crm_orders: nada a fazer)
  IF to_regclass('public.crm_orders') IS NULL THEN
    RETURN;
  END IF;

  -- 1. Lotes de importação ----------------------------------------------------------------------------
  INSERT INTO crm2.crm_import_batches (id, source, file_name, created_by, created_at, summary, legado)
  SELECT b.id,
         'legado:' || COALESCE(b.mode, 'importacao'),
         b.source_file,
         b.created_by,
         b.created_at,
         jsonb_build_object('accepted', b.accepted_count, 'skipped', b.skipped_count,
                            'rejected', b.rejected_count, 'total_amount', b.total_amount, 'report', b.report),
         to_jsonb(b)
  FROM public.crm_import_batches b
  ON CONFLICT (id) DO NOTHING;

  -- 2. Pedidos ----------------------------------------------------------------------------------------
  INSERT INTO crm2.crm_orders (id, customer_id, modality, supplier, source, external_id, import_key, ordered_at, status,
                               gross_value, discount_value, returned_value, needs_installation, delivered_at, installed_at,
                               is_historical, import_batch_id, notes, created_at, updated_at, legado)
  SELECT o.id,
         o.customer_id,
         CASE WHEN o.origin IN ('distribuicao', 'representacao') THEN o.origin ELSE 'distribuicao' END,
         COALESCE(NULLIF(o.supplier, ''), 'ATHENA'),
         CASE WHEN o.import_batch_id IS NOT NULL THEN 'planilha'
              WHEN o.external_id IS NOT NULL THEN 'omie'
              ELSE 'manual' END,
         -- número da planilha se repete entre pedidos diferentes: só vira external_id quando veio do Omie
         -- (o número original fica no legado e dentro da chave de importação)
         CASE WHEN o.import_batch_id IS NULL THEN o.external_id END,
         LEFT(o.dedup_key, 64),
         COALESCE(o.order_date, o.created_at::date, CURRENT_DATE),
         CASE WHEN o.status IN ('valido', 'cancelado', 'devolvido', 'devolvido_parcial') THEN o.status ELSE 'valido' END,
         COALESCE(o.gross_amount, 0),
         COALESCE(o.discount_amount, 0),
         COALESCE(o.return_amount, 0),
         COALESCE(o.needs_installation, false),
         o.delivery_date,
         o.installation_date,
         -- histórico = tudo o que já existia quando o 2.0 foi instalado (sem régua retroativa). Pedido que entra
         -- depois pelo CRM antigo/Omie durante a convivência segue a régua normal do 2.0.
         COALESCE(COALESCE(o.order_date, o.created_at::date) < (SELECT applied_at::date FROM crm2.crm2_schema_migrations
                                                                WHERE version = '003'), true),
         CASE WHEN o.import_batch_id IN (SELECT id FROM crm2.crm_import_batches) THEN o.import_batch_id END,
         o.notes,
         o.created_at,
         o.updated_at,
         to_jsonb(o)
  FROM public.crm_orders o
  WHERE o.customer_id IN (SELECT id FROM public.crm_customers)
  ON CONFLICT (id) DO NOTHING;

  -- 3. Itens de pedido --------------------------------------------------------------------------------
  INSERT INTO crm2.crm_order_items (id, order_id, product_ref, description, brand, model, quantity, unit_value, total_value, legado)
  SELECT i.id, i.order_id, i.sku, i.product_name, i.brand, i.model, COALESCE(i.quantity, 1), i.unit_price, i.total_price, to_jsonb(i)
  FROM public.crm_order_items i
  WHERE i.order_id IN (SELECT id FROM crm2.crm_orders)
  ON CONFLICT (id) DO NOTHING;

  -- 4. Trilha de etapas dos funis (mantém o mesmo id) ---------------------------------------------------
  INSERT INTO crm2.crm_stage_transitions (id, lead_id, funnel_id, from_stage_id, to_stage_id, user_id, reason, created_at, legado)
  SELECT t.id, COALESCE(t.lead_id, ''), t.funnel_id, t.from_stage_id, COALESCE(t.to_stage_id, ''), t.user_id, t.reason, t.created_at, to_jsonb(t)
  FROM public.crm_stage_transitions t
  ON CONFLICT (id) DO NOTHING;
  PERFORM setval(pg_get_serial_sequence('crm2.crm_stage_transitions', 'id'),
                 GREATEST((SELECT COALESCE(MAX(id), 0) FROM crm2.crm_stage_transitions), 1));

  -- 5. Modelos de mensagem ------------------------------------------------------------------------------
  -- Mesmo código e versão de um modelo do 2.0: o antigo entra como a versão seguinte, INATIVO
  -- (nada é sobrescrito; o 2.0 segue com o texto dele até alguém ativar o antigo).
  INSERT INTO crm2.crm_message_templates (id, code, version, title, channel, body, active, created_at, legado)
  SELECT m.id,
         m.code,
         CASE WHEN EXISTS (SELECT 1 FROM crm2.crm_message_templates n WHERE n.code = m.code AND n.version = COALESCE(m.version, 1))
              THEN (SELECT MAX(n.version) + 1 FROM crm2.crm_message_templates n WHERE n.code = m.code)
              ELSE COALESCE(m.version, 1) END,
         COALESCE(NULLIF(m.title, ''), m.code),
         m.channel,
         COALESCE(m.body, ''),
         CASE WHEN EXISTS (SELECT 1 FROM crm2.crm_message_templates n WHERE n.code = m.code AND n.version = COALESCE(m.version, 1))
              THEN false
              ELSE COALESCE(m.is_active, true) END,
         COALESCE(m.updated_at, now()),
         to_jsonb(m)
  FROM public.crm_message_templates m
  WHERE NOT EXISTS (SELECT 1 FROM crm2.crm_message_templates x WHERE x.id = m.id);

  -- 6. Tarefas --------------------------------------------------------------------------------------------
  CREATE TEMP TABLE IF NOT EXISTS _crm2_legado_usuarios (email TEXT PRIMARY KEY, id TEXT) ON COMMIT DROP;
  IF to_regclass('public.users') IS NOT NULL THEN
    EXECUTE 'INSERT INTO _crm2_legado_usuarios SELECT DISTINCT ON (lower(email)) lower(email), id::text
             FROM public.users WHERE email IS NOT NULL ON CONFLICT DO NOTHING';
  END IF;
  INSERT INTO crm2.crm_tasks (id, customer_id, order_id, lead_id, type, kind, title, channel, assignee_role, assignee_user_id, due_at,
                              priority, status, template_code, template_version, result, next_action, completed_at,
                              dedupe_key, created_at, updated_at, legado)
  SELECT t.id,
         CASE WHEN t.customer_id IN (SELECT id FROM public.crm_customers) THEN t.customer_id END,
         CASE WHEN t.order_id IN (SELECT id FROM crm2.crm_orders) THEN t.order_id END,
         t.opportunity_id,
         LEFT(COALESCE(NULLIF(t.task_type, ''), 'manual'), 40),
         CASE WHEN t.customer_id IN (SELECT id FROM public.crm_customers) THEN 'contato' ELSE 'interno' END,
         COALESCE(NULLIF(t.title, ''), t.task_type, 'Tarefa'),
         t.channel,
         -- a fila do 2.0 é por papel: tarefa antiga do comercial vai para 'comercial', o resto (régua e Reconecta) é pós-venda
         CASE WHEN COALESCE(t.assigned_sector, '') || ' ' || COALESCE(t.assigned_name, '') ILIKE '%comercial%' THEN 'comercial'
              ELSE 'posvenda' END,
         -- o antigo guarda o e-mail do responsável; o 2.0 usa o id do usuário (fica o e-mail se não achar)
         COALESCE((SELECT u.id FROM _crm2_legado_usuarios u WHERE u.email = lower(t.assigned_to)), t.assigned_to),
         COALESCE(t.due_date::timestamptz, t.created_at, now()),
         CASE WHEN t.priority ~ '^[Pp][0-4]$' THEN substring(t.priority, 2)::smallint ELSE 4 END,
         CASE WHEN t.status IN ('pendente', 'em_andamento', 'aguardando_resposta', 'concluida', 'reagendada', 'cancelada')
              THEN t.status ELSE 'pendente' END,
         t.template_id,
         t.template_version,
         t.outcome,
         t.next_action,
         t.completed_at,
         t.dedup_key,
         t.created_at,
         t.updated_at,
         to_jsonb(t)
  FROM public.crm_tasks t
  ON CONFLICT (id) DO NOTHING;

  -- 7. Interações -----------------------------------------------------------------------------------------
  INSERT INTO crm2.crm_interactions (id, customer_id, author_id, occurred_at, channel, summary, response, satisfaction,
                                     is_issue, issue_status, resolution, task_id, legado)
  SELECT i.id,
         i.customer_id,
         i.author_name,
         COALESCE(i.occurred_at, now()),
         i.channel,
         COALESCE(i.summary, ''),
         i.customer_reply,
         CASE WHEN i.satisfaction_score BETWEEN 0 AND 10 THEN i.satisfaction_score END,
         COALESCE(i.is_issue, false),
         i.issue_status,
         i.resolution,
         i.task_id,
         to_jsonb(i)
  FROM public.crm_interactions i
  WHERE i.customer_id IN (SELECT id FROM public.crm_customers)
  ON CONFLICT (id) DO NOTHING;
END
$copia$;
