# Arquitetura e Mapa do Projeto — Athena Soluções Automotivas (CRM + Loja + Backend)

> **Regra para Agentes:** Sempre consulte este mapa antes de rodar buscas (`grep` ou `find`) no repositório. Ao criar novos módulos importantes, atualize este arquivo com o caminho deles.

---

## Stack
- **Frontend CRM (`crm/`):** React 18 + Vite + Tailwind CSS + Lucide Icons (deploy Vercel — `athena-crm`)
- **Frontend Loja / Catálogo (`src/`):** React + Vite + Tailwind CSS (deploy Vercel — `athena`)
- **Backend API (`backend/`):** Node.js + Express (deploy Render — `athena-backend-hu1m.onrender.com`)
- **Banco de Dados:** PostgreSQL (Supabase — `DATABASE_URL` para Loja + `CRM_DATABASE_URL` para CRM)
- **Integrações:** Omie ERP, Kommo CRM (OAuth + Webhook + Analisador IA Gemini), Google Agenda, Cloudflare R2, SMTP Gmail
- **Memória Compartilhada:** `athena-memory` (PostgreSQL + pgvector em `127.0.0.1:5435`) — ver `AGENTS.md`

---

## Mapa de Arquivos Principais — Backend CRM (`backend/crm/`)

| Domínio | Arquivo | Responsabilidade |
|---|---|---|
| **Rotas CRM (API)** | `backend/crm/crmRoutes.js` | Todas as rotas `/api/crm/*`, middleware de auditoria global, RBAC e inicialização dos 4 schedulers |
| **Schema & Auditoria** | `backend/crm/db.js` | Pool PostgreSQL do CRM, `initCrmSchema()`, `crm_audit_logs`, `crm_stage_transitions`, `crm_sector_tickets`, `recordAuditLog()`, heartbeat Supabase |
| **Autenticação & RBAC** | `backend/crm/crmAuthMiddleware.js` | JWT, papéis (`admin`, `gestor`, `comercial`, `administrativo`, `financeiro`, `tecnico`), `getSubscriptionPermissions()` |
| **Clientes, Funis & Agenda** | `backend/crm/crmService.js` | CRUD de clientes, filiais, funis Kanban, leads, agenda, sync equipamentos Omie |
| **Operações, Régua & Tarefas** | `backend/crm/crmOperationsService.js` | Central de Tarefas (`fila_ativa` + `aguardando_resposta`), Régua 12 passos, Reconecta (D0→D7→90d), Fila Setor `assistencia_montagem` (Henrique / pool futuro), Templates versionados |
| **Inteligência ABC / RFV / P0–P4** | `backend/crm/crmIntelligenceService.js` | Cálculo ABC (80/95/5), RFV (R/F/V), prioridade `P0–P4` e scheduler diário |
| **Sync & Webhook Omie → CRM** | `backend/crm/crmOmieSyncService.js` | Webhook tempo real (`handleOmieSaleWebhook` em `/api/webhooks/omie`), sync incremental diário e pedidos manuais EAATA/Mahovi |
| **Assinaturas & Visitas Técnicas** | `backend/crm/subscriptionService.js` | Planos, contratos, MRR, série bimestral anual (6 visitas úteis BR+DF), pool de técnicos e gatilho de orçamento de peças na conclusão |
| **Rotas de Assinaturas** | `backend/crm/subscriptionRoutes.js` | Endpoints `/api/crm/subscriptions/*` (criação restrita a Admin/Henrique) |
| **Analisador Kommo × Omie (IA)** | `backend/crm/agentAgencyService.js` | Scheduler 5 min, webhook Kommo, Gemini multimodal, SLA comercial útil, rigor estatístico (`>=30` leads / `>=8` casos) e Copiloto de Cotações |
| **Importador Histórico** | `backend/crm/crmImportService.js` | Importação idempotente de planilhas históricas |
| **Motor v2 (Referência Plano Diretor)** | `backend/crm/v2/taskEngine.js`, `metricsService.js`, `routes.js` | Implementação isolada atrás de `CRM2_ENABLED=1` + migrações em `backend/migrations/crm2/` |

---

## Mapa de Arquivos Principais — Frontend CRM (`crm/src/`)

| Tela / Módulo | Arquivo | Responsabilidade |
|---|---|---|
| **App Shell & Rotas** | `crm/src/App.jsx` | Layout principal, sidebar fixa colapsável, rotas, atalho global `Ctrl+K` |
| **Navegação Lateral** | `crm/src/components/SidebarDrawer.jsx` | Menu lateral colapsável, acordeão de funis (`/funil?id=...`), filtro de itens por papel |
| **Busca Global (`Ctrl+K`)** | `crm/src/components/GlobalSearchModal.jsx` | Busca instantânea de clientes e navegação rápida |
| **Painel Inicial** | `crm/src/components/HomeDashboard.jsx` | KPIs executivos clicáveis (Admin) + lista real de tarefas pendentes (Operação) |
| **Base de Clientes** | `crm/src/components/CustomersView.jsx` | Tabela densa (padrão desktop), filtros facetados em popover, toggle Grid/Tabela |
| **Gaveta Lateral do Cliente** | `crm/src/components/CustomerSlideOver.jsx` | Resumo, Origem 1-clique, Pedidos, `+ Registrar pedido`, Cross-Sell, Talks Kommo |
| **Ficha Completa do Cliente** | `crm/src/components/CustomerProfilePage.jsx` | Cadastro completo, filiais, parque de equipamentos, histórico e compras |
| **Central de Tarefas** | `crm/src/components/TasksCenterView.jsx` | Split View, Pós-Venda & Reconecta, Assistência & Visitas (`Pegar visita p/ mim`), Roteiros, `+ Nova Tarefa` |
| **Funis & Kanban** | `crm/src/components/FunnelsListPage.jsx`, `KanbanBoard.jsx`, `FunnelModal.jsx` | Lista Ativos/Arquivados, arquivar/restaurar (3 modos), board drag-and-drop, motivo de perda |
| **Produtos & Vendas** | `crm/src/components/CatalogSalesView.jsx` | Consulta paginada de catálogo e pedidos Omie/manuais dentro do CRM |
| **Agência de Agentes / Kommo** | `crm/src/components/AgentAgencyView.jsx` | Relatório Kommo, Ranking de Produtos (Site + WPP), execução manual com nota de contexto |
| **Assinaturas** | `crm/src/components/SubscriptionsView.jsx`, `SubscriptionDetailView.jsx`, `SubscriptionWizardModal.jsx` | Gestão de contratos recorrentes, equipamentos, cobranças e visitas |
| **Agenda** | `crm/src/components/AgendaView.jsx` | Calendário integrado com visitas técnicas e Google Agenda |
| **Equipe & Auditoria** | `crm/src/components/TeamManagementView.jsx` | Gestão de usuários/permissões + aba `Logs e Auditoria` (Admin) |
| **Design Tokens** | `crm/src/tokens.css`, `crm/src/index.css` | Tokens visuais, tipografia tabular, foco acessível |

---

## Mapa de Arquivos Principais — Loja, Integrações & Testes

- **Busca do Catálogo (Site):** `src/components/SearchBar.jsx`
- **Demanda de Produtos (Admin Site):** `src/components/admin/ProductDemandTab.jsx` (integrada em `src/components/AdminPanel.jsx`)
- **Webhooks & Sync Omie (Loja + CRM Tempo Real):** `backend/server.js` (`/api/webhooks/omie`), `backend/crm/crmOmieSyncService.js`, `backend/services/omieWebhookService.js`, `backend/services/omieOrderService.js`, `backend/services/omieProductSyncService.js`
- **Plano Diretor / Arquitetura:** `docs/CRM_2.0_FASE1_ARQUITETURA.md`
- **Templates Oficiais Google:** `docs/TEMPLATES_RESPOSTAS_AVALIACOES_GOOGLE.md`
- **Suíte de Testes Automatizados (43 testes de produção + suíte v2 PGlite):**
  - `backend/tests/automationsAudit.test.js` (22 testes)
  - `backend/tests/crmPlanoDiretor12.test.js` (12 testes)
  - `backend/tests/crmIntelligence.test.js` (3 testes)
  - `backend/tests/subscriptionRules.test.js` (6 testes)
  - `tests/unit/crm2-plano-diretor.test.js` (suíte isolada PGlite do protótipo `v2`)
