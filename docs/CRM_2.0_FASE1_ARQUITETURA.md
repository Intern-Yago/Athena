# Athena CRM 2.0 — Fase 1: Auditoria e Arquitetura

> Versão 0.1 · 04/12/2026 · Base: *Plano Diretor Athena CRM 2.0 v1.0* (04/12/2026)
> Escopo da Fase 1 (seção 11 do plano): mapear código, banco, integrações, permissões, tarefas e riscos, e definir a arquitetura, as estimativas e o plano de rollback.
> Este documento **não altera nada** em produção. Ele é a proposta a ser aprovada pela gestão antes da Fase 2.

---

## 1. Resumo executivo

- O CRM atual (`crm/` + `backend/crm/`) tem uma boa base de **cadastro, filiais, equipamentos, timeline, funis Kanban, agenda e permissões**.
- **Ainda não existe** a espinha dorsal do plano: **pedidos por cliente**, **tarefas**, **régua**, **métricas ABC/RFV** e **importação controlada**. Também não há ambiente de teste separado.
- Os dados históricos estão disponíveis e conciliam com o plano: a planilha pós-venda (abas 1 e 3) mais 9 pedidos do Omie somam **221 pedidos, R$ 1.800.498,11 e 108 clientes**. O lote fica em `crm-import/`, fora do git.
- Proposta: **evoluir o sistema atual, sem reescrever**. Isso significa migrações SQL versionadas e só aditivas, um motor de tarefas idempotente, um job diário externo (o Render free hiberna) e uma flag `CRM2_ENABLED` para ligar por etapas.
- Estimativa total: **~19–27 dias de desenvolvimento**, nas fases 2 a 6 (detalhe na seção 9).

---

## 2. Auditoria do estado atual

### 2.1 Código

| Área | Onde | Observação |
|---|---|---|
| Front CRM | `crm/src` (~19,6 mil linhas, React + Vite + Tailwind, deploy Vercel) | Telas grandes: `CustomerProfilePage.jsx` (1.953), `AgendaView.jsx` (1.767), `CustomersView.jsx` (1.612), `AgentAgencyView.jsx` (1.396) |
| API CRM | `backend/crm/crmRoutes.js` (967) + `crmService.js` (1.857) | Montada no `server.js` (~10 mil linhas, deploy Render **free**) |
| Schema CRM | `backend/crm/db.js` → `initCrmSchema()` | Tabelas criadas e alteradas **no boot** com `CREATE/ALTER ... IF NOT EXISTS`. **Não há migração versionada para o CRM** (a pasta `backend/migrations/` existe só para outros módulos) |
| Agendamentos | `setInterval` dentro do processo (heartbeat de 4h, agentes de 5 em 5 min, blog) | **Não confiável no Render free**: o serviço hiberna depois de ~15 min sem tráfego |
| Permissões | `crmAuthMiddleware.js`: papéis `admin`, `administrativo`, `financeiro`, `tecnico`, `comercial` + `crm_role_permissions` / `crm_user_permissions` | Base boa para o controle por função que o plano pede |

### 2.2 Banco (tabelas `crm_*` existentes)

`crm_customers`, `crm_customer_branches`, `crm_customer_history`, `crm_customer_equipment_options`, `crm_funnels`, `crm_stages`, `crm_leads`, `crm_activities`, `crm_appointments`, `crm_equipments` (catálogo Omie), `crm_agents`, `crm_agent_runs`, `crm_kommo_analyzed_talks`, `crm_role_permissions`, `crm_user_permissions`.

Lacunas em relação ao plano (seção 04):

| Entidade do plano | Situação |
|---|---|
| Cliente | Existe (`crm_customers`), mas **sem documento normalizado e único**, sem vínculo (prospect/comprador/parceiro), sem origem, sem preferência de contato e sem responsável comercial. `allow_marketing_campaigns` e `is_inactive` cobrem parte do "não contatar" |
| Pedido e itens | **Não existe.** A tabela `orders` é do e-commerce do site |
| Equipamento do cliente | Parcial: o campo `crm_customers.equipments` e as opções existem, mas não há entidade com ano, condição, previsão de troca e data da informação |
| Oportunidade | Parcial: `crm_leads` é o card do Kanban (tem `estimated_value`, `customer_id`, `equipment_id`), mas faltam produto, quantidade, previsão, próxima ação e motivo de perda |
| Tarefa | **Não existe.** `crm_activities` é só um log do lead |
| Interação / pendência | Parcial: `crm_customer_history` funciona como timeline, mas não tem status, resolução nem vínculo com tarefa |
| Histórico de funil | **Não existe.** Mover um card não registra usuário, data nem etapa anterior |
| Configuração / auditoria | Parcial: permissões existem; régua, modelos versionados e lotes de importação não |

### 2.3 Integrações

| Integração | Situação |
|---|---|
| Omie | Uma conta só (a mesma chave no backend e no Hermes). Dados a partir de 09/04/2026: 124 pedidos faturados válidos, 129 NF-e de saída, 55 OS, 323 clientes. **O webhook `/api/webhooks/omie` já recebe `VendaProduto.Faturada/Cancelada/Devolvida`** (usado pelo fulfillment do site), o que serve de ponto de entrada para a sincronização incremental do CRM |
| Representação (Mahovi/EAATA) | Não passa pelo Omie. A fonte é a planilha (aba 3). Pedidos novos precisarão de lançamento manual ou importação |
| Google Agenda | `crm/src/utils/googleCalendarSync.js` + `google_event_id` em `crm_appointments` |
| WhatsApp / Kommo | Kommo integrado (OAuth + webhook + analisador). O plano exige **envio manual com mensagem revisada**, e o CRM só abre o `wa.me` |

### 2.4 Achados que afetam o plano

1. **Dado falso na tela:** `getEquipmentSalesHistory()` (`backend/crm/crmService.js:1188`) devolve vendas **simuladas e fixas**. Deve ser trocado por consulta a `crm_orders` na Fase 3.
2. **Possível dupla contagem:** o mesmo pedido de R$ 8.700,00 (20/02/2026, mesmo CNPJ) aparece nas abas de distribuição **e** de representação.
3. **13 CPF/CNPJ com dígito inválido** e 1 pedido sem documento. O plano manda não fundir cadastros automaticamente nesses casos, então eles vão para revisão.
4. **Pedido 102:** na planilha R$ 39.230,00, no Omie R$ 1.961,53.
5. A numeração "N° PEDIDO" dos pedidos antigos da planilha **colide** com outros pedidos do Omie. A conciliação deve usar documento + data + valor.
6. **Segredo do Omie escrito no código** do Hermes (`athena-hermes/scripts/omie_client.py`, linhas 43–44), que está no GitHub. É preciso gerar uma chave nova e ler só do `.env`.
7. Não existe ambiente de **staging**, que o plano exige (seção 09).

### 2.5 Contagem atual do banco

Não medida nesta etapa: a leitura do `.env` de produção foi bloqueada pela política de privacidade da sessão. Para medir, rode no `backend/` (consulta só de leitura):

```bash
node -e "require('dotenv').config();const{Pool}=require('pg');const p=new Pool({connectionString:process.env.DATABASE_URL,ssl:{rejectUnauthorized:false}});(async()=>{for(const t of['crm_customers','crm_leads','crm_funnels','crm_customer_history','crm_appointments'])console.log(t,(await p.query('select count(*) from '+t)).rows[0].count);p.end()})()"
```

---

## 3. Arquitetura-alvo

```
CRM (React, Vercel) ──► API CRM (Express, Render) ──► PostgreSQL (Supabase)
                              │    ▲                        ▲
                              │    └── webhook Omie ────────┤ (incremental)
                              │                             │
                              └── POST /api/crm/jobs/daily ◄┘◄── cron externo (diário + reprocesso)
```

- **Sem reescrita:** as telas e rotas atuais continuam. O que é novo entra em módulos separados: `backend/crm/v2/*` e `crm/src/components/v2/*`.
- **Flag `CRM2_ENABLED`** (variável de ambiente + `system_settings`) liga cada fase sem precisar de deploy.
- **Métricas derivadas, nunca digitadas:** ABC, RFV, ticket e recência saem de `crm_orders` por uma visão materializada, recalculada todo dia e depois de qualquer mudança em pedidos.
- **Idempotência em tudo:** pedidos, tarefas e linhas de importação têm chave única. Reprocessar nunca duplica.

---

## 4. Modelo de dados proposto

Todas as mudanças são **aditivas**: nenhuma coluna ou tabela atual é removida ou renomeada. Os tipos de ID seguem o padrão atual: `VARCHAR(64)` nas tabelas `crm_*` e `VARCHAR(100)` em `users`.

### 4.1 Cliente (alteração em `crm_customers`)

```sql
ALTER TABLE crm_customers
  ADD COLUMN document_norm TEXT,            -- só dígitos
  ADD COLUMN document_valid BOOLEAN,        -- dígito verificador ok
  ADD COLUMN bond TEXT,                     -- prospect | comprador | parceiro
  ADD COLUMN origin TEXT,                   -- distribuicao | representacao | ambos | lead
  ADD COLUMN contact_preference TEXT DEFAULT 'permitido', -- permitido | restrito | nao_contatar
  ADD COLUMN owner_user_id VARCHAR(100),            -- responsável comercial
  ADD COLUMN merged_into_id VARCHAR(64);           -- fusão manual auditada
CREATE UNIQUE INDEX ux_crm_customers_doc ON crm_customers(document_norm)
  WHERE document_valid AND merged_into_id IS NULL;
```

### 4.2 Pedidos

```sql
CREATE TABLE crm_orders (
  id VARCHAR(64) PRIMARY KEY DEFAULT gen_random_uuid()::text,
  customer_id VARCHAR(64) NOT NULL REFERENCES crm_customers(id),
  modality TEXT NOT NULL,          -- distribuicao | representacao
  supplier TEXT,                   -- ATHENA | EAATA | MAHOVI | ...
  source TEXT NOT NULL,            -- omie | planilha | manual
  external_id TEXT,                -- nº Omie / id do fornecedor
  import_key TEXT,                 -- hash estável para linhas sem ID
  ordered_at DATE NOT NULL,
  status TEXT NOT NULL,            -- valido | cancelado | devolvido | devolvido_parcial
  gross_value NUMERIC(14,2) NOT NULL,
  discount_value NUMERIC(14,2) DEFAULT 0,
  returned_value NUMERIC(14,2) DEFAULT 0,
  delivered_at DATE, installed_at DATE, needs_installation BOOLEAN,
  import_batch_id VARCHAR(64),
  created_at TIMESTAMPTZ DEFAULT now(), updated_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (source, supplier, external_id),
  UNIQUE (import_key)
);
CREATE TABLE crm_order_items (
  id VARCHAR(64) PRIMARY KEY DEFAULT gen_random_uuid()::text,
  order_id VARCHAR(64) NOT NULL REFERENCES crm_orders(id) ON DELETE CASCADE,
  product_ref TEXT, description TEXT, brand TEXT, model TEXT,
  quantity NUMERIC(12,3), unit_value NUMERIC(14,2), total_value NUMERIC(14,2)
);
```

### 4.3 Oportunidades e funis (evolução de `crm_leads`)

`crm_leads` continua sendo o card do Kanban, e isso preserva os funis atuais. Colunas novas: `product_desired`, `quantity`, `expected_date`, `next_action`, `next_action_at`, `lost_reason`, `origin` (`posvenda | reconecta | comercial | site | kommo`), `source_order_id`, `campaign`.

```sql
CREATE TABLE crm_stage_transitions (      -- trilha obrigatória do plano
  id BIGSERIAL PRIMARY KEY, lead_id VARCHAR(64) NOT NULL, from_stage_id VARCHAR(64), to_stage_id VARCHAR(64) NOT NULL,
  user_id VARCHAR(100), reason TEXT, created_at TIMESTAMPTZ DEFAULT now()
);
```

Os três funis do plano (Comercial, Pós-vendas e Reconecta Athena) são criados por seed com `funnel_type` próprio. Funis existentes não são alterados.

### 4.4 Tarefas, régua e mensagens

```sql
CREATE TABLE crm_tasks (
  id VARCHAR(64) PRIMARY KEY DEFAULT gen_random_uuid()::text,
  customer_id VARCHAR(64) NOT NULL, order_id VARCHAR(64), lead_id VARCHAR(64),
  type TEXT NOT NULL,                 -- regua_24h, regua_3d, ..., reconecta_d0, interno, ...
  kind TEXT NOT NULL,                 -- contato | interno
  channel TEXT,                       -- whatsapp_comercial | whatsapp_nathalia | visita | ...
  assignee_user_id VARCHAR(100), due_at TIMESTAMPTZ NOT NULL,
  priority SMALLINT,                  -- P0..P4
  status TEXT NOT NULL DEFAULT 'pendente', -- pendente|em_andamento|aguardando_resposta|concluida|reagendada|cancelada
  template_id VARCHAR(64), template_version INT, rendered_message TEXT,
  result TEXT, completed_at TIMESTAMPTZ, completed_by VARCHAR(100), next_action TEXT,
  cadence_version INT, dedupe_key TEXT UNIQUE,  -- ex.: order_id|regua_24h|v1
  created_at TIMESTAMPTZ DEFAULT now(), updated_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE crm_task_events (id BIGSERIAL PRIMARY KEY, task_id VARCHAR(64), user_id VARCHAR(100), action TEXT, payload JSONB, created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE crm_cadence_rules (       -- régua versionada (seção 06 do plano)
  id VARCHAR(64) PRIMARY KEY DEFAULT gen_random_uuid()::text, cadence TEXT, version INT, step_code TEXT,
  anchor TEXT,                          -- venda | entrega | instalacao | campanha
  offset_days INT, role TEXT, channel TEXT, template_code TEXT, active BOOLEAN DEFAULT true,
  UNIQUE (cadence, version, step_code)
);
CREATE TABLE crm_message_templates (   -- seções 12 e 13 do plano
  id VARCHAR(64) PRIMARY KEY DEFAULT gen_random_uuid()::text, code TEXT, version INT, title TEXT, body TEXT,
  variables TEXT[], active BOOLEAN DEFAULT true, created_by VARCHAR(100), created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (code, version)
);
```

### 4.5 Interações, pendências, equipamentos e importação

```sql
CREATE TABLE crm_interactions (
  id VARCHAR(64) PRIMARY KEY DEFAULT gen_random_uuid()::text, customer_id VARCHAR(64) NOT NULL, author_id VARCHAR(100),
  occurred_at TIMESTAMPTZ DEFAULT now(), channel TEXT, summary TEXT, response TEXT,
  satisfaction SMALLINT, is_issue BOOLEAN DEFAULT false, issue_status TEXT, resolution TEXT, task_id VARCHAR(64)
);
CREATE TABLE crm_customer_equipments (
  id VARCHAR(64) PRIMARY KEY DEFAULT gen_random_uuid()::text, customer_id VARCHAR(64) NOT NULL, branch_id VARCHAR(64),
  type TEXT, brand TEXT, model TEXT, quantity INT DEFAULT 1, year INT, origin TEXT,
  condition TEXT, replace_forecast DATE, confirmed BOOLEAN, info_date DATE
);
CREATE TABLE crm_import_batches (id VARCHAR(64) PRIMARY KEY DEFAULT gen_random_uuid()::text, source TEXT, file_name TEXT, file_sha256 TEXT, created_by VARCHAR(100), created_at TIMESTAMPTZ DEFAULT now(), summary JSONB);
CREATE TABLE crm_import_rows (
  id BIGSERIAL PRIMARY KEY, batch_id VARCHAR(64) NOT NULL, row_ref TEXT, import_key TEXT, raw JSONB,
  outcome TEXT,   -- aceito | rejeitado | duplicado | divergente | revisao
  reason TEXT, order_id VARCHAR(64), customer_id VARCHAR(64)
);
```

A pendência aberta (`crm_interactions.is_issue AND issue_status <> 'resolvida'`) **bloqueia ofertas**: o motor não gera tarefas de oferta e a fila mostra o aviso.

### 4.6 Métricas derivadas

```sql
CREATE MATERIALIZED VIEW crm_customer_metrics AS ...  -- por cliente:
-- total_distrib, total_repres, total, pedidos, primeira/última compra, ticket,
-- dias_sem_comprar, R/F/V (notas), abc, rfv_code, frequencia (unica|recorrente)
```

As regras seguem a seção 02 do plano, com faixas configuráveis em `system_settings`. A visão é recalculada pelo job diário e depois de cada importação ou webhook de pedido (`REFRESH MATERIALIZED VIEW CONCURRENTLY`). Prévia calculada sobre o lote atual: **A = 28 (80,1%), B = 22 (15,1%), C = 58 (4,8%)**.

---

## 5. Motor de tarefas e processamento agendado

- **Gatilhos:** pedido válido criado (via webhook Omie ou lançamento manual) → gera os passos da régua ancorados na venda. Data de entrega ou instalação informada → reancora os passos dependentes. Cancelamento → cancela as tarefas futuras daquele pedido.
- **Chave de deduplicação:** `order_id | step_code | cadence_version`. Reprocessar não cria nada novo.
- **Pedidos importados do histórico não disparam régua retroativa** (seções 07 e 11). O Reconecta cria um marco de campanha e gera só a tarefa D0, limitada a 5 por dia útil.
- **Regras de bloqueio:** `contact_preference = nao_contatar`, pendência aberta e cliente `bloqueado` suspendem tarefas de oferta. Tarefas operacionais continuam.
- **Execução:** endpoint autenticado `POST /api/crm/jobs/daily`, chamado por **cron externo** (GitHub Actions agendado ou Render Cron Job). O job recalcula as métricas, gera as tarefas do dia, marca atrasos e notifica. Não depende de `setInterval`, porque o Render free hiberna.
- **WhatsApp:** a tarefa abre o `wa.me` com a mensagem já preenchida. Só é marcada como enviada quando o usuário confirma.

---

## 6. Permissões

| Papel do plano | Papel no sistema | Acesso principal |
|---|---|---|
| Gestora / comercial | `admin` / `comercial` | Tudo do comercial, oportunidades, estratégicos, configuração da régua (só admin) |
| Nathalia (pós-vendas) | `administrativo` | Central de tarefas, pós-vendas, Reconecta, interações. **Não edita** régua nem modelos |
| Administrador técnico | `admin` | Importação, jobs, logs, reprocessamento |
| Técnico | `tecnico` | Agenda e visitas. Não vê valores comerciais |

Permissões novas em `crm_role_permissions`: `canImport`, `canManageCadence`, `canEditTemplates`, `canViewCommercialValues` e `canReassignTasks`.

---

## 7. Importação inicial (Fase 2)

1. Fazer upload da planilha e dos pedidos do Omie para um `crm_import_batch`, guardando o hash do arquivo.
2. Normalizar CPF/CNPJ e validar o dígito verificador. Documento inválido vai para `revisao`, sem fusão automática.
3. Conciliar por documento. Sem documento, sugerir correspondência por telefone ou nome, **para decisão humana**.
4. Criar pedidos com `import_key`. Em reimportação, linhas com chave igual viram `duplicado`.
5. Gerar o relatório de aceitos, rejeitados, duplicados e divergentes e conferir os totais com a origem.
6. Fazer tudo **primeiro em staging**. Produção só depois do aceite.

Pendências que precisam de decisão antes da Fase 2: duplicata de R$ 8.700 entre as abas, pedido 102, 13 documentos inválidos, 1 pedido sem documento e o Omie nº 2 (R$ 15,16).

---

## 8. Ambientes, segurança e rollback

- **Staging:** um segundo projeto Supabase (free) + backend local ou serviço Render separado + preview da Vercel apontando para ele. A importação e os 12 testes do plano rodam ali.
- **Migrações:** arquivos `backend/migrations/2026_12_xx_crm2_*.sql` com tabela `schema_migrations` e script `up`/`down`. O `initCrmSchema()` atual não ganha novas alterações.
- **Backup:** `pg_dump` antes de cada migração em produção. O teste de restauração é feito em staging (teste 10 do plano).
- **Rollback:**
  - Desligar a flag `CRM2_ENABLED`: as telas novas somem e as antigas continuam funcionando.
  - Rodar a migração `down` das tabelas novas, o que é possível porque nenhuma tabela antiga foi alterada de forma destrutiva.
  - Restaurar o dump, em último caso.
- **Segredos:** só no servidor. Logs sem tokens. Gerar nova chave do Omie (achado 2.4.6).
- **LGPD:** os campos pessoais da ficha (time, hobbies, cônjuge) ficam visíveis só para `admin`/`comercial`. Registrar oposição de contato. Não importar dados pessoais desnecessários.

---

## 9. Fases e estimativas

| Fase | Entregas | Estimativa |
|---|---|---|
| 1. Auditoria (este doc) | Arquitetura, riscos, rollback | ✔ |
| 2. Dados | Staging, migrações, importador + relatório, conciliação, import da planilha + Omie | 4–6 dias |
| 3. Inteligência | Visão materializada de métricas, ficha resumida, filtros ABC/RFV/recência, fila de prioridade P0–P4, troca do histórico simulado | 3–5 dias |
| 4. Operação | Tarefas, régua, modelos de mensagem, central da Nathalia, 3 funis + transições, Reconecta, job diário | 6–8 dias |
| 5. Integrações | Webhook Omie → `crm_orders`, cancelamento/devolução, lançamento de representação, Google Agenda, retentativas | 3–4 dias |
| 6. Gestão | Dashboard de indicadores (seção 10), alertas, venda cruzada, manual operacional | 3–4 dias |

**Total: ~19–27 dias de desenvolvimento**, mais piloto e treinamento com a Nathalia e a gestora.

---

## 10. Cobertura dos 12 testes obrigatórios (seção 11 do plano)

| # | Teste | Onde é garantido |
|---|---|---|
| 1 | Mesmo cliente em várias origens/funis = 1 cadastro | `ux_crm_customers_doc` + conciliação |
| 2 | Reimportação não duplica | `import_key` / `UNIQUE (source, supplier, external_id)` |
| 3 | Cancelamento/devolução recalcula | `status` + `returned_value` + refresh da visão |
| 4 | Venda nova cria tarefa 24h só uma vez | `dedupe_key` |
| 5 | Entrega real dispara prazos corretos | reancoragem por `delivered_at` |
| 6 | Pendência bloqueia oferta | regra de bloqueio no motor |
| 7 | Recusa bloqueia campanha | `contact_preference` |
| 8 | Nathalia e gestora veem suas tarefas | `assignee_user_id` + permissões |
| 9 | Histórico e campanhas atuais íntegros | migrações só aditivas |
| 10 | Backup e restauração testados | rotina em staging |
| 11 | Totais conciliados com a origem | relatório do lote |
| 12 | Falha de integração registrada e recuperável | `crm_import_rows` / log de sync + reprocessar |

---

## 11. Decisões pendentes da gestão

1. Resolver as pendências do lote (seção 7).
2. Aprovar as faixas de RFV e ABC propostas no plano ou ajustá-las.
3. Definir a fonte dos **novos** pedidos de representação: lançamento manual no CRM ou planilha periódica.
4. Escolher entre Supabase em segundo projeto e Supabase branching para o staging.
5. Escolher o cron: GitHub Actions ou Render Cron Job.
6. Decidir se o "telefone da Nathalia" nos modelos de mensagem vem do cadastro do usuário (recomendado) ou de um texto fixo.
