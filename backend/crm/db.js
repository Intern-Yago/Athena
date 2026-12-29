const { Pool } = require('pg');

/**
 * Dedicated PostgreSQL Pool for Athena CRM
 * Uses dedicated CRM_DATABASE_URL if provided, or falls back to main DATABASE_URL / SUPABASE_DB_URL
 * so leads and custom stages are permanently preserved in PostgreSQL and never lost on server restarts.
 */
// Em teste, nunca conecta no banco de produção (ver utils/testRunGuard.js)
require('../utils/testRunGuard').stripRemoteDatabaseUrlsInTests();
const crmDbUrl = process.env.DATABASE_URL || process.env.CRM_DATABASE_URL || process.env.SUPABASE_DB_URL || '';

let crmPool = null;
let isCrmDbAvailable = false;

if (crmDbUrl && crmDbUrl.trim().startsWith('postgres')) {
  try {
    crmPool = new Pool({
      connectionString: crmDbUrl.trim(),
      ssl: crmDbUrl.includes('localhost') ? false : { rejectUnauthorized: false },
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000
    });

    crmPool.on('error', (err) => {
      console.error('[CRM Database] Erro inesperado na pool:', err.message);
    });

    isCrmDbAvailable = true;
    console.log('[CRM Database] Conexão configurada para base dedicada do CRM.');
  } catch (err) {
    console.warn('[CRM Database] Falha ao instanciar Pool do CRM:', err.message);
    crmPool = null;
  }
} else {
  console.log('[CRM Database] CRM_DATABASE_URL não configurada ou vazia. Operando com armazenamento em memória / aguardando URI.');
}

/**
 * Inicializa as tabelas do CRM automaticamente quando a conexão estiver ativa.
 */
async function initCrmSchema() {
  if (!crmPool) return false;

  const client = await crmPool.connect();
  try {
    try {
      await client.query('CREATE EXTENSION IF NOT EXISTS unaccent;');
    } catch (_) {}

    await client.query('BEGIN');

    // 1. Funis do CRM
    await client.query(`
      CREATE TABLE IF NOT EXISTS crm_funnels (
        id VARCHAR(64) PRIMARY KEY,
        name VARCHAR(120) NOT NULL,
        slug VARCHAR(120),
        description TEXT,
        color VARCHAR(32) DEFAULT '#f59e0b',
        is_default BOOLEAN DEFAULT false,
        funnel_type VARCHAR(32) DEFAULT 'cliente',
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
      ALTER TABLE crm_funnels DROP CONSTRAINT IF EXISTS crm_funnels_slug_key;
      ALTER TABLE crm_funnels ADD COLUMN IF NOT EXISTS funnel_type VARCHAR(32) DEFAULT 'cliente';
    `);

    // 2. Etapas / Colunas do Kanban
    await client.query(`
      CREATE TABLE IF NOT EXISTS crm_stages (
        id VARCHAR(64) PRIMARY KEY,
        funnel_id VARCHAR(64) NOT NULL REFERENCES crm_funnels(id) ON DELETE CASCADE,
        title VARCHAR(120) NOT NULL,
        color VARCHAR(32) DEFAULT '#64748b',
        "order" INT DEFAULT 0,
        is_won BOOLEAN DEFAULT false,
        is_lost BOOLEAN DEFAULT false,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
    `);

    // 3. Leads / Clientes nos Funis
    await client.query(`
      CREATE TABLE IF NOT EXISTS crm_leads (
        id VARCHAR(64) PRIMARY KEY,
        funnel_id VARCHAR(64) NOT NULL REFERENCES crm_funnels(id) ON DELETE CASCADE,
        stage_id VARCHAR(64) NOT NULL REFERENCES crm_stages(id) ON DELETE CASCADE,
        document VARCHAR(40),
        name VARCHAR(180) NOT NULL,
        phone VARCHAR(40),
        phone2 VARCHAR(40),
        email VARCHAR(180),
        company VARCHAR(180),
        address TEXT,
        ra_df VARCHAR(100),
        estimated_value NUMERIC(12, 2) DEFAULT 0,
        priority VARCHAR(32) DEFAULT 'medium',
        status VARCHAR(32) DEFAULT 'active',
        notes TEXT,
        assigned_to VARCHAR(120),
        "order" INT DEFAULT 0,
        source VARCHAR(64) DEFAULT 'manual',
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
      ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS document VARCHAR(40);
      ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS phone2 VARCHAR(40);
      ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS negotiated_price NUMERIC(12, 2) DEFAULT 0;
      ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS lost_reason TEXT;
      ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS source_order_id VARCHAR(64);
      ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS closed_at TIMESTAMP WITH TIME ZONE;
      -- O que o cliente quer comprar (card ligado às vendas do cliente; a venda vinculada fica em source_order_id)
      ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS desired_product TEXT;
      -- Modalidade da oportunidade no funil Vendas (único): distribuição (Athena) ou representação (EAATA, MAHOVI, Lapek)
      ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS sale_mode VARCHAR(20);
      ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS supplier VARCHAR(40);
      ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS omie_order_code BIGINT;
      ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS kommo_talk_id BIGINT;

      CREATE TABLE IF NOT EXISTS crm_stage_transitions (
        id BIGSERIAL PRIMARY KEY,
        lead_id VARCHAR(64) NOT NULL,
        funnel_id VARCHAR(64),
        from_stage_id VARCHAR(64),
        to_stage_id VARCHAR(64) NOT NULL,
        user_id VARCHAR(100),
        reason TEXT,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
      DO $$ BEGIN CREATE INDEX IF NOT EXISTS idx_crm_stage_transitions_lead ON crm_stage_transitions (lead_id, created_at); EXCEPTION WHEN undefined_column THEN NULL; END $$; -- tabela também existe no formato do CRM 2.0
    `);

    // 4. Histórico e Atividades dos Leads
    await client.query(`
      CREATE TABLE IF NOT EXISTS crm_activities (
        id VARCHAR(64) PRIMARY KEY,
        lead_id VARCHAR(64) NOT NULL REFERENCES crm_leads(id) ON DELETE CASCADE,
        type VARCHAR(40) NOT NULL,
        description TEXT NOT NULL,
        created_by VARCHAR(120),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
    `);

    // 5. Equipamentos (Omie Sync + Dimensões + 4 Valores de Venda)
    await client.query(`
      CREATE TABLE IF NOT EXISTS crm_equipments (
        id VARCHAR(64) PRIMARY KEY,
        omie_code VARCHAR(64),
        omie_codigo_produto BIGINT,
        name VARCHAR(255) NOT NULL,
        sku VARCHAR(100),
        image_url TEXT,
        stock INT DEFAULT 0,
        cmc_cost NUMERIC(12,2) DEFAULT 0,
        price_fora_df_cnpj NUMERIC(12,2) DEFAULT 0,
        price_fora_df_cpf NUMERIC(12,2) DEFAULT 0,
        price_dentro_df_cnpj NUMERIC(12,2) DEFAULT 0,
        price_dentro_df_cpf NUMERIC(12,2) DEFAULT 0,
        product_height NUMERIC(8,2) DEFAULT 0,
        product_width NUMERIC(8,2) DEFAULT 0,
        product_depth NUMERIC(8,2) DEFAULT 0,
        product_weight NUMERIC(8,2) DEFAULT 0,
        package_height NUMERIC(8,2) DEFAULT 0,
        package_width NUMERIC(8,2) DEFAULT 0,
        package_depth NUMERIC(8,2) DEFAULT 0,
        package_weight NUMERIC(8,2) DEFAULT 0,
        sync_batch INT DEFAULT 0,
        last_synced_at TIMESTAMP WITH TIME ZONE,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
    `);

    // 6. Base Central de Clientes do CRM
    await client.query(`
      CREATE TABLE IF NOT EXISTS crm_customers (
        id VARCHAR(64) PRIMARY KEY,
        name VARCHAR(180) NOT NULL,
        fantasy_name VARCHAR(180),
        cpf VARCHAR(20),
        cnpj VARCHAR(25),
        phone VARCHAR(40),
        phone2 VARCHAR(40),
        email VARCHAR(180),
        birthday DATE,
        address TEXT,
        city VARCHAR(100) DEFAULT 'Brasília',
        state VARCHAR(10) DEFAULT 'DF',
        cep VARCHAR(20),
        marital_status VARCHAR(40) DEFAULT 'Solteiro(a)',
        spouse_works_in_shop BOOLEAN DEFAULT false,
        spouse_birthday DATE,
        football_team VARCHAR(80),
        hobbies TEXT,
        category VARCHAR(60) DEFAULT 'Mecânica Geral',
        pipeline_stage VARCHAR(60) DEFAULT 'lead',
        notes TEXT,
        equipments JSONB DEFAULT '[]'::jsonb,
        is_inactive BOOLEAN DEFAULT false,
        inactivity_reason VARCHAR(60) DEFAULT NULL,
        inactivity_notes TEXT DEFAULT NULL,
        allow_marketing_campaigns BOOLEAN DEFAULT false,
        inactivated_at TIMESTAMP WITH TIME ZONE DEFAULT NULL,
        inactivated_by VARCHAR(120) DEFAULT NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS crm_customer_branches (
        id VARCHAR(64) PRIMARY KEY,
        customer_id VARCHAR(64) NOT NULL REFERENCES crm_customers(id) ON DELETE CASCADE,
        label VARCHAR(100) NOT NULL,
        address TEXT NOT NULL,
        neighborhood VARCHAR(100),
        city VARCHAR(100),
        state VARCHAR(10),
        cep VARCHAR(20),
        phone VARCHAR(40),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS crm_customer_history (
        id VARCHAR(64) PRIMARY KEY,
        customer_id VARCHAR(64) NOT NULL REFERENCES crm_customers(id) ON DELETE CASCADE,
        type VARCHAR(50) NOT NULL,
        title VARCHAR(180) NOT NULL,
        details JSONB DEFAULT '{}'::jsonb,
        occurred_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
    `);

    // 7. Agenda de Visitas e Compromissos
    await client.query(`
      CREATE TABLE IF NOT EXISTS crm_appointments (
        id VARCHAR(64) PRIMARY KEY,
        customer_id VARCHAR(64) REFERENCES crm_customers(id) ON DELETE SET NULL,
        title VARCHAR(180) NOT NULL,
        description TEXT,
        start_time TIMESTAMP WITH TIME ZONE NOT NULL,
        end_time TIMESTAMP WITH TIME ZONE NOT NULL,
        type VARCHAR(50) DEFAULT 'visita',
        status VARCHAR(40) DEFAULT 'agendado',
        location TEXT,
        google_event_id VARCHAR(120),
        created_by VARCHAR(120),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
    `);

    // 8. Opções e Modelos de Equipamentos para a Ficha do Cliente
    await client.query(`
      CREATE TABLE IF NOT EXISTS crm_customer_equipment_options (
        id VARCHAR(64) PRIMARY KEY,
        category VARCHAR(120) NOT NULL UNIQUE,
        models JSONB DEFAULT '[]'::jsonb,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
      ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS customer_id VARCHAR(64) REFERENCES crm_customers(id) ON DELETE SET NULL;
      ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS equipment_id VARCHAR(64) REFERENCES crm_equipments(id) ON DELETE SET NULL;
    `);

    // Semente padrão de tipos de equipamentos
    const defaultEquipmentTypes = [
      'Elevador',
      'Scanner automotivo',
      'Alinhamento',
      'ATF (troca de fluido)',
      'Recuperadora de gás',
      'Troca de líquido de arrefecimento'
    ];
    for (const eqCat of defaultEquipmentTypes) {
      await client.query(`
        INSERT INTO crm_customer_equipment_options (id, category, models)
        VALUES ($1, $2, '[]'::jsonb)
        ON CONFLICT (category) DO NOTHING
      `, [`eq_opt_${Buffer.from(eqCat).toString('hex').slice(0, 16)}`, eqCat]);
    }

    // Índices de performance
    await client.query(`CREATE INDEX IF NOT EXISTS idx_crm_stages_funnel ON crm_stages(funnel_id);`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_crm_leads_funnel ON crm_leads(funnel_id);`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_crm_leads_stage ON crm_leads(stage_id);`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_crm_leads_ra ON crm_leads(ra_df);`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_crm_equipments_sku ON crm_equipments(sku);`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_crm_customers_doc ON crm_customers(cpf, cnpj);`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_crm_customers_phone ON crm_customers(phone);`);
    await client.query(`ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS phone2 VARCHAR(40);`);
    await client.query(`ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS is_inactive BOOLEAN DEFAULT false;`);
    await client.query(`ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS inactivity_reason VARCHAR(60) DEFAULT NULL;`);
    await client.query(`ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS inactivity_notes TEXT DEFAULT NULL;`);
    await client.query(`ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS allow_marketing_campaigns BOOLEAN DEFAULT false;`);
    await client.query(`ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS inactivated_at TIMESTAMP WITH TIME ZONE DEFAULT NULL;`);
    await client.query(`ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS inactivated_by VARCHAR(120) DEFAULT NULL;`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_crm_customers_inactive ON crm_customers(is_inactive);`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_crm_customers_inactive_mkt ON crm_customers(is_inactive, allow_marketing_campaigns);`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_crm_appointments_time ON crm_appointments(start_time);`);
    const checkWorkshops = await client.query("SELECT 1 FROM information_schema.tables WHERE table_name = 'crm_workshops'");
    if (checkWorkshops.rows.length > 0) {
      await client.query(`CREATE INDEX IF NOT EXISTS idx_crm_workshops_status ON crm_workshops(status_visita);`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_crm_workshops_ra ON crm_workshops(regiao_administrativa);`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_crm_workshops_name ON crm_workshops(nome_fantasia);`);
      await client.query(`CREATE INDEX IF NOT EXISTS idx_crm_workshops_cnpj ON crm_workshops(cnpj);`);
    }

    // 11. Agência de Agentes (Personas, Cadeia de Modelos, Execuções e Cache Kommo)
    await client.query(`
      CREATE TABLE IF NOT EXISTS crm_agents (
        id VARCHAR(64) PRIMARY KEY,
        name VARCHAR(120) NOT NULL,
        role VARCHAR(180) NOT NULL,
        agent_type VARCHAR(64) NOT NULL DEFAULT 'custom',
        modality VARCHAR(40) NOT NULL DEFAULT 'text',
        personality TEXT,
        system_prompt TEXT NOT NULL,
        model_chain JSONB NOT NULL DEFAULT '["gemini-3.5-flash-lite","gemini-3.1-flash-lite","gemini-3.8-flash","gemini-3.6-flash","gemini-3-flash-preview","gemini-4-hydrogen","gemini-2.5-flash-lite"]'::jsonb,
        is_active BOOLEAN NOT NULL DEFAULT true,
        auto_run BOOLEAN NOT NULL DEFAULT false,
        interval_minutes INT NOT NULL DEFAULT 15,
        config JSONB NOT NULL DEFAULT '{}'::jsonb,
        source VARCHAR(32) DEFAULT 'custom',
        last_run_at TIMESTAMP WITH TIME ZONE,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS crm_agent_runs (
        id VARCHAR(64) PRIMARY KEY,
        agent_id VARCHAR(64) NOT NULL REFERENCES crm_agents(id) ON DELETE CASCADE,
        trigger_type VARCHAR(32) NOT NULL DEFAULT 'manual',
        target_ref VARCHAR(120),
        status VARCHAR(32) NOT NULL DEFAULT 'success',
        model_used VARCHAR(80),
        tokens_used INT DEFAULT 0,
        summary TEXT,
        payload JSONB DEFAULT '{}'::jsonb,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_crm_agent_runs_agent_created ON crm_agent_runs(agent_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS crm_kommo_analyzed_talks (
        talk_id BIGINT PRIMARY KEY,
        lead_id BIGINT,
        contact_id BIGINT,
        last_msg_ts BIGINT NOT NULL DEFAULT 0,
        customer_id VARCHAR(64),
        omie_client_id BIGINT,
        analysis JSONB DEFAULT '{}'::jsonb,
        analyzed_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
    `);

    // 12. Expansão da Agenda Central para suportar Visitas Técnicas de Assinaturas (Fonte Única)
    await client.query(`
      ALTER TABLE crm_appointments ADD COLUMN IF NOT EXISTS source VARCHAR(40) DEFAULT 'manual';
      ALTER TABLE crm_appointments ADD COLUMN IF NOT EXISTS subscription_id VARCHAR(64);
      ALTER TABLE crm_appointments ADD COLUMN IF NOT EXISTS technician_id VARCHAR(64);
      ALTER TABLE crm_appointments ADD COLUMN IF NOT EXISTS technician_name VARCHAR(150);
      ALTER TABLE crm_appointments ADD COLUMN IF NOT EXISTS lead_id VARCHAR(64);
      ALTER TABLE crm_appointments ADD COLUMN IF NOT EXISTS workshop_id VARCHAR(64);
      CREATE INDEX IF NOT EXISTS idx_crm_appointments_source ON crm_appointments(source, subscription_id);
      CREATE INDEX IF NOT EXISTS idx_crm_appointments_tech ON crm_appointments(technician_id, start_time);
    `);

    // 13. Módulo de Assinaturas e Gestão de Manutenção Recorrente
    await client.query(`
      CREATE TABLE IF NOT EXISTS subscription_plans (
        id VARCHAR(64) PRIMARY KEY,
        name VARCHAR(120) NOT NULL,
        description TEXT,
        suggested_price NUMERIC(12,2) NOT NULL DEFAULT 0,
        billing_cycle VARCHAR(32) NOT NULL DEFAULT 'mensal',
        visit_frequency_days INT NOT NULL DEFAULT 30,
        max_equipments INT,
        included_services JSONB NOT NULL DEFAULT '[]'::jsonb,
        excluded_services JSONB NOT NULL DEFAULT '[]'::jsonb,
        special_conditions TEXT,
        is_active BOOLEAN NOT NULL DEFAULT true,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS subscriptions (
        id VARCHAR(64) PRIMARY KEY,
        contract_code VARCHAR(40) UNIQUE,
        customer_id VARCHAR(64) NOT NULL REFERENCES crm_customers(id) ON DELETE RESTRICT,
        plan_id VARCHAR(64) REFERENCES subscription_plans(id) ON DELETE SET NULL,
        status VARCHAR(32) NOT NULL DEFAULT 'active',
        monthly_value NUMERIC(12,2) NOT NULL DEFAULT 0,
        billing_cycle VARCHAR(32) NOT NULL DEFAULT 'mensal',
        visit_frequency_days INT NOT NULL DEFAULT 30,
        due_day INT NOT NULL DEFAULT 5,
        payment_method VARCHAR(60) DEFAULT 'boleto',
        payment_status VARCHAR(32) DEFAULT 'em_dia',
        auto_renew BOOLEAN NOT NULL DEFAULT true,
        start_date DATE NOT NULL DEFAULT CURRENT_DATE,
        end_date DATE,
        next_billing_date DATE,
        special_conditions TEXT,
        notes TEXT,
        deleted_at TIMESTAMP WITH TIME ZONE DEFAULT NULL,
        created_by VARCHAR(120),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_subscriptions_customer ON subscriptions(customer_id);
      CREATE INDEX IF NOT EXISTS idx_subscriptions_status ON subscriptions(status) WHERE deleted_at IS NULL;

      CREATE TABLE IF NOT EXISTS subscription_equipment (
        id VARCHAR(64) PRIMARY KEY,
        subscription_id VARCHAR(64) NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
        equipment_id VARCHAR(64) REFERENCES crm_equipments(id) ON DELETE SET NULL,
        customer_id VARCHAR(64) REFERENCES crm_customers(id) ON DELETE SET NULL,
        equipment_type VARCHAR(100) DEFAULT 'Elevador automotivo',
        model VARCHAR(180) NOT NULL,
        serial_number VARCHAR(120),
        location_label VARCHAR(180),
        installation_date DATE,
        warranty_until DATE,
        conservation_state VARCHAR(60) DEFAULT 'Bom',
        operational_status VARCHAR(60) DEFAULT 'Operacional',
        next_maintenance_date DATE,
        notes TEXT,
        is_active BOOLEAN NOT NULL DEFAULT true,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_sub_equipment_sub ON subscription_equipment(subscription_id);
      CREATE INDEX IF NOT EXISTS idx_sub_equipment_eq ON subscription_equipment(equipment_id);

      CREATE TABLE IF NOT EXISTS subscription_billing (
        id VARCHAR(64) PRIMARY KEY,
        subscription_id VARCHAR(64) NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
        competence VARCHAR(20),
        amount NUMERIC(12,2) NOT NULL DEFAULT 0,
        due_date DATE NOT NULL,
        paid_at DATE,
        payment_method VARCHAR(60),
        receipt_url TEXT,
        status VARCHAR(32) NOT NULL DEFAULT 'pendente',
        notes TEXT,
        created_by VARCHAR(120),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_sub_billing_sub ON subscription_billing(subscription_id, due_date DESC);

      CREATE TABLE IF NOT EXISTS maintenance_visits (
        id VARCHAR(64) PRIMARY KEY,
        subscription_id VARCHAR(64) NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
        appointment_id VARCHAR(64) REFERENCES crm_appointments(id) ON DELETE SET NULL,
        customer_id VARCHAR(64) REFERENCES crm_customers(id) ON DELETE SET NULL,
        technician_id VARCHAR(64),
        technician_name VARCHAR(150),
        maintenance_type VARCHAR(40) NOT NULL DEFAULT 'preventiva',
        scheduled_start TIMESTAMP WITH TIME ZONE NOT NULL,
        scheduled_end TIMESTAMP WITH TIME ZONE NOT NULL,
        equipment_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
        equipment_summary TEXT,
        status VARCHAR(32) NOT NULL DEFAULT 'agendada',
        notes TEXT,
        created_by VARCHAR(120),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_maint_visits_sub ON maintenance_visits(subscription_id, scheduled_start DESC);
      CREATE INDEX IF NOT EXISTS idx_maint_visits_apt ON maintenance_visits(appointment_id);

      CREATE TABLE IF NOT EXISTS maintenance_records (
        id VARCHAR(64) PRIMARY KEY,
        subscription_id VARCHAR(64) NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
        visit_id VARCHAR(64) REFERENCES maintenance_visits(id) ON DELETE SET NULL,
        subscription_equipment_id VARCHAR(64) REFERENCES subscription_equipment(id) ON DELETE SET NULL,
        technician_id VARCHAR(64),
        technician_name VARCHAR(150),
        maintenance_type VARCHAR(40) NOT NULL DEFAULT 'preventiva',
        performed_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
        description TEXT NOT NULL,
        diagnosis TEXT,
        parts_used TEXT,
        services_performed TEXT,
        photos_before JSONB NOT NULL DEFAULT '[]'::jsonb,
        photos_after JSONB NOT NULL DEFAULT '[]'::jsonb,
        client_confirmation VARCHAR(180),
        report_url TEXT,
        notes TEXT,
        status VARCHAR(32) NOT NULL DEFAULT 'concluida',
        created_by VARCHAR(120),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_maint_records_sub ON maintenance_records(subscription_id, performed_at DESC);

      CREATE TABLE IF NOT EXISTS subscription_notes (
        id VARCHAR(64) PRIMARY KEY,
        subscription_id VARCHAR(64) NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
        subscription_equipment_id VARCHAR(64) REFERENCES subscription_equipment(id) ON DELETE CASCADE,
        title VARCHAR(180) NOT NULL,
        content TEXT NOT NULL,
        author_name VARCHAR(120),
        author_id VARCHAR(64),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
      ALTER TABLE subscription_notes ADD COLUMN IF NOT EXISTS subscription_equipment_id VARCHAR(64) REFERENCES subscription_equipment(id) ON DELETE CASCADE;

      CREATE TABLE IF NOT EXISTS subscription_documents (
        id VARCHAR(64) PRIMARY KEY,
        subscription_id VARCHAR(64) NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
        customer_id VARCHAR(64) REFERENCES crm_customers(id) ON DELETE SET NULL,
        subscription_equipment_id VARCHAR(64) REFERENCES subscription_equipment(id) ON DELETE SET NULL,
        doc_type VARCHAR(50) NOT NULL DEFAULT 'contrato',
        title VARCHAR(180) NOT NULL,
        file_url TEXT NOT NULL,
        mime_type VARCHAR(100),
        uploaded_by VARCHAR(120),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS subscription_notifications (
        id VARCHAR(64) PRIMARY KEY,
        subscription_id VARCHAR(64) REFERENCES subscriptions(id) ON DELETE CASCADE,
        visit_id VARCHAR(64) REFERENCES maintenance_visits(id) ON DELETE CASCADE,
        user_id VARCHAR(64) NOT NULL DEFAULT 'all',
        alert_level VARCHAR(40) NOT NULL,
        dedupe_key VARCHAR(160) NOT NULL,
        title VARCHAR(180) NOT NULL,
        message TEXT NOT NULL,
        is_read BOOLEAN NOT NULL DEFAULT false,
        is_dismissed BOOLEAN NOT NULL DEFAULT false,
        scheduled_for TIMESTAMP WITH TIME ZONE,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        UNIQUE(dedupe_key, user_id)
      );

      CREATE TABLE IF NOT EXISTS subscription_audit_logs (
        id VARCHAR(64) PRIMARY KEY,
        subscription_id VARCHAR(64) REFERENCES subscriptions(id) ON DELETE CASCADE,
        action VARCHAR(80) NOT NULL,
        actor_id VARCHAR(64),
        actor_name VARCHAR(120),
        details JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS crm_user_permissions (
        user_id VARCHAR(64) PRIMARY KEY,
        permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS crm_role_permissions (
        role VARCHAR(64) PRIMARY KEY,
        permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS crm_audit_logs (
        id VARCHAR(64) PRIMARY KEY,
        actor_id VARCHAR(64),
        actor_name VARCHAR(120),
        actor_email VARCHAR(160),
        actor_role VARCHAR(40),
        action VARCHAR(64) NOT NULL,
        target_id VARCHAR(64),
        target_name VARCHAR(160),
        details JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_crm_audit_logs_created ON crm_audit_logs(created_at DESC);

      -- =========================================================================
      -- ATHENA CRM 2.0 — MIGRAÇÕES ADITIVAS (PEDIDOS, ABC/RFV, TAREFAS, RÉGUA)
      -- =========================================================================
      ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS relationship_type VARCHAR(30) DEFAULT 'prospect';
      ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS commercial_origin VARCHAR(30);
      ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS contact_preference VARCHAR(30) DEFAULT 'permitido';
      ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS document_pending_review BOOLEAN DEFAULT false;
      ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS abc_class VARCHAR(4);
      ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS rfv_r_days INTEGER;
      ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS rfv_f_count INTEGER DEFAULT 0;
      ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS rfv_v_total NUMERIC(14,2) DEFAULT 0;
      ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS rfv_r_score INTEGER;
      ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS rfv_f_score INTEGER;
      ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS rfv_v_score INTEGER;
      ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS rfv_code VARCHAR(10);
      ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS priority_band VARCHAR(10);
      ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS metrics_updated_at TIMESTAMP WITH TIME ZONE;
      ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS acquisition_origin VARCHAR(40) DEFAULT 'em_analise';
      ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS acquisition_origin_detail TEXT;
      ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS acquisition_origin_source VARCHAR(30) DEFAULT 'auto';

      ALTER TABLE crm_funnels ADD COLUMN IF NOT EXISTS is_archived BOOLEAN DEFAULT false;
      ALTER TABLE crm_funnels ADD COLUMN IF NOT EXISTS archived_at TIMESTAMP WITH TIME ZONE;

      ALTER TABLE crm_kommo_analyzed_talks ADD COLUMN IF NOT EXISTS operator_note TEXT;
      ALTER TABLE crm_kommo_analyzed_talks ADD COLUMN IF NOT EXISTS detected_origin VARCHAR(40);
      ALTER TABLE crm_kommo_analyzed_talks ADD COLUMN IF NOT EXISTS detected_origin_detail TEXT;

      CREATE TABLE IF NOT EXISTS crm_import_batches (
        id VARCHAR(64) PRIMARY KEY,
        source_file VARCHAR(255) NOT NULL,
        mode VARCHAR(20) NOT NULL DEFAULT 'commit',
        accepted_count INTEGER NOT NULL DEFAULT 0,
        skipped_count INTEGER NOT NULL DEFAULT 0,
        rejected_count INTEGER NOT NULL DEFAULT 0,
        total_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
        report JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_by VARCHAR(120),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS crm_orders (
        id VARCHAR(64) PRIMARY KEY,
        customer_id VARCHAR(64) NOT NULL REFERENCES crm_customers(id) ON DELETE CASCADE,
        origin VARCHAR(30) NOT NULL,
        supplier VARCHAR(80) NOT NULL DEFAULT 'Athena',
        external_id VARCHAR(120),
        dedup_key VARCHAR(180) NOT NULL UNIQUE,
        order_date DATE NOT NULL,
        delivery_date DATE,
        installation_date DATE,
        status VARCHAR(30) NOT NULL DEFAULT 'valido',
        gross_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
        discount_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
        return_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
        net_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
        commission_amount NUMERIC(14,2),
        import_batch_id VARCHAR(64) REFERENCES crm_import_batches(id) ON DELETE SET NULL,
        notes TEXT,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
      -- crm_orders do CRM 2.0 (migrations/crm2) usa ordered_at/source: só indexa colunas do formato antigo se existirem
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'crm_orders' AND column_name = 'order_date') THEN
          CREATE INDEX IF NOT EXISTS idx_crm_orders_customer ON crm_orders(customer_id, order_date DESC);
        END IF;
        IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'crm_orders' AND column_name = 'origin') THEN
          CREATE INDEX IF NOT EXISTS idx_crm_orders_origin ON crm_orders(origin, status);
        END IF;
      END $$;
      ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS reconecta_paused_until DATE;
      ALTER TABLE crm_orders ADD COLUMN IF NOT EXISTS needs_installation BOOLEAN NOT NULL DEFAULT false;
      ALTER TABLE crm_orders ADD COLUMN IF NOT EXISTS installation_status VARCHAR(40) NOT NULL DEFAULT 'nao_aplicavel';

      CREATE TABLE IF NOT EXISTS crm_order_items (
        id VARCHAR(64) PRIMARY KEY,
        order_id VARCHAR(64) NOT NULL REFERENCES crm_orders(id) ON DELETE CASCADE,
        product_name VARCHAR(255) NOT NULL,
        brand VARCHAR(100),
        model VARCHAR(120),
        sku VARCHAR(100),
        quantity NUMERIC(10,2) NOT NULL DEFAULT 1,
        unit_price NUMERIC(14,2) NOT NULL DEFAULT 0,
        total_price NUMERIC(14,2) NOT NULL DEFAULT 0,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS crm_opportunities (
        id VARCHAR(64) PRIMARY KEY,
        customer_id VARCHAR(64) NOT NULL REFERENCES crm_customers(id) ON DELETE CASCADE,
        source_order_id VARCHAR(64) REFERENCES crm_orders(id) ON DELETE SET NULL,
        funnel_slug VARCHAR(64) NOT NULL DEFAULT 'comercial_athena',
        stage VARCHAR(64) NOT NULL DEFAULT 'novo_lead',
        desired_product VARCHAR(255) NOT NULL,
        quantity NUMERIC(10,2) DEFAULT 1,
        estimated_value NUMERIC(14,2),
        expected_date DATE,
        priority VARCHAR(10) DEFAULT 'P3',
        origin VARCHAR(60) DEFAULT 'comercial',
        assigned_to VARCHAR(64),
        assigned_name VARCHAR(120),
        next_action TEXT,
        loss_reason TEXT,
        status VARCHAR(30) NOT NULL DEFAULT 'aberta',
        created_by VARCHAR(120),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_crm_opportunities_customer ON crm_opportunities(customer_id, status);
      ALTER TABLE crm_opportunities ADD COLUMN IF NOT EXISTS lead_id VARCHAR(64);
      ALTER TABLE crm_opportunities ADD COLUMN IF NOT EXISTS context TEXT;
      ALTER TABLE crm_opportunities ADD COLUMN IF NOT EXISTS closed_at TIMESTAMP WITH TIME ZONE;
      CREATE INDEX IF NOT EXISTS idx_crm_opportunities_lead ON crm_opportunities(lead_id);
      CREATE TABLE IF NOT EXISTS crm_settings (
        key VARCHAR(80) PRIMARY KEY,
        value JSONB NOT NULL,
        updated_by VARCHAR(120),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS crm_notifications (
        id VARCHAR(64) PRIMARY KEY,
        user_email VARCHAR(160) NOT NULL,
        kind VARCHAR(40) NOT NULL,
        title VARCHAR(200) NOT NULL,
        message TEXT,
        task_id VARCHAR(64),
        route VARCHAR(200),
        dedup_key VARCHAR(200) UNIQUE,
        read_at TIMESTAMP WITH TIME ZONE,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_crm_notifications_user ON crm_notifications(user_email, read_at, created_at);

      CREATE TABLE IF NOT EXISTS crm_message_templates (
        id VARCHAR(64) PRIMARY KEY,
        code VARCHAR(64) NOT NULL UNIQUE,
        category VARCHAR(30) NOT NULL DEFAULT 'pos_vendas',
        title VARCHAR(180) NOT NULL,
        channel VARCHAR(30) NOT NULL DEFAULT 'nathalia',
        default_owner VARCHAR(40) NOT NULL DEFAULT 'nathalia',
        trigger_days INTEGER,
        body TEXT NOT NULL,
        version INTEGER NOT NULL DEFAULT 1,
        is_active BOOLEAN NOT NULL DEFAULT true,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS crm_tasks (
        id VARCHAR(64) PRIMARY KEY,
        customer_id VARCHAR(64) NOT NULL REFERENCES crm_customers(id) ON DELETE CASCADE,
        order_id VARCHAR(64) REFERENCES crm_orders(id) ON DELETE SET NULL,
        opportunity_id VARCHAR(64) REFERENCES crm_opportunities(id) ON DELETE SET NULL,
        task_type VARCHAR(64) NOT NULL,
        task_category VARCHAR(30) NOT NULL DEFAULT 'contato',
        campaign VARCHAR(64),
        channel VARCHAR(30) NOT NULL DEFAULT 'nathalia',
        template_id VARCHAR(64) REFERENCES crm_message_templates(id) ON DELETE SET NULL,
        title VARCHAR(200) NOT NULL,
        due_date DATE NOT NULL,
        assigned_to VARCHAR(64),
        assigned_name VARCHAR(120),
        priority VARCHAR(10) NOT NULL DEFAULT 'P3',
        status VARCHAR(30) NOT NULL DEFAULT 'pendente',
        outcome TEXT,
        next_action TEXT,
        dedup_key VARCHAR(180) UNIQUE,
        completed_at TIMESTAMP WITH TIME ZONE,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
      DO $$ BEGIN CREATE INDEX IF NOT EXISTS idx_crm_tasks_due ON crm_tasks(status, due_date, assigned_to); EXCEPTION WHEN undefined_column THEN NULL; END $$; -- tabela também existe no formato do CRM 2.0
      DO $$ BEGIN CREATE INDEX IF NOT EXISTS idx_crm_tasks_customer ON crm_tasks(customer_id); EXCEPTION WHEN undefined_column THEN NULL; END $$; -- tabela também existe no formato do CRM 2.0
      ALTER TABLE crm_tasks ADD COLUMN IF NOT EXISTS assigned_sector VARCHAR(60);
      ALTER TABLE crm_tasks ADD COLUMN IF NOT EXISTS sector_ticket_id VARCHAR(64);
      ALTER TABLE crm_tasks ADD COLUMN IF NOT EXISTS template_version INTEGER;
      ALTER TABLE crm_tasks ADD COLUMN IF NOT EXISTS sent_at TIMESTAMP WITH TIME ZONE;
      -- Reagendamento manual com motivo (pedido do Yago, 29/12/2026); o histórico completo fica em crm_interactions
      ALTER TABLE crm_tasks ADD COLUMN IF NOT EXISTS reschedule_count INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE crm_tasks ADD COLUMN IF NOT EXISTS last_reschedule_reason TEXT;
      ALTER TABLE crm_tasks ADD COLUMN IF NOT EXISTS last_rescheduled_at TIMESTAMP WITH TIME ZONE;
      ALTER TABLE crm_tasks ADD COLUMN IF NOT EXISTS last_rescheduled_by VARCHAR(120);

      CREATE TABLE IF NOT EXISTS crm_sector_tickets (
        id VARCHAR(64) PRIMARY KEY,
        sector VARCHAR(60) NOT NULL DEFAULT 'assistencia_montagem',
        ticket_type VARCHAR(40) NOT NULL DEFAULT 'instalacao_montagem',
        customer_id VARCHAR(64) NOT NULL REFERENCES crm_customers(id) ON DELETE CASCADE,
        order_id VARCHAR(64) REFERENCES crm_orders(id) ON DELETE CASCADE,
        task_id VARCHAR(64) REFERENCES crm_tasks(id) ON DELETE SET NULL,
        equipment_summary TEXT,
        status VARCHAR(40) NOT NULL DEFAULT 'aguardando_agendamento',
        assignment_mode VARCHAR(30) NOT NULL DEFAULT 'auto_unico_setor',
        assigned_to VARCHAR(120),
        assigned_name VARCHAR(120),
        distributed_by VARCHAR(120),
        scheduled_for DATE,
        completed_at TIMESTAMP WITH TIME ZONE,
        notes TEXT,
        dedup_key VARCHAR(180) UNIQUE,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_crm_sector_tickets_queue ON crm_sector_tickets(sector, status, scheduled_for);

      CREATE TABLE IF NOT EXISTS crm_interactions (
        id VARCHAR(64) PRIMARY KEY,
        customer_id VARCHAR(64) NOT NULL REFERENCES crm_customers(id) ON DELETE CASCADE,
        task_id VARCHAR(64) REFERENCES crm_tasks(id) ON DELETE SET NULL,
        order_id VARCHAR(64) REFERENCES crm_orders(id) ON DELETE SET NULL,
        author_name VARCHAR(120),
        channel VARCHAR(40) DEFAULT 'whatsapp',
        summary TEXT NOT NULL,
        customer_reply TEXT,
        satisfaction_score INTEGER,
        is_issue BOOLEAN NOT NULL DEFAULT false,
        issue_status VARCHAR(30),
        resolution TEXT,
        occurred_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
      DO $$ BEGIN CREATE INDEX IF NOT EXISTS idx_crm_interactions_customer ON crm_interactions(customer_id, occurred_at DESC); EXCEPTION WHEN undefined_column THEN NULL; END $$; -- tabela também existe no formato do CRM 2.0
    `);

    // Semente inicial de planos padrão configuráveis (sem criar clientes fictícios em produção)
    const plansCount = await client.query('SELECT COUNT(*) FROM subscription_plans');
    if (parseInt(plansCount.rows[0].count, 10) === 0) {
      await client.query(`
        INSERT INTO subscription_plans (id, name, description, suggested_price, billing_cycle, visit_frequency_days, max_equipments, included_services, excluded_services, special_conditions, is_active)
        VALUES
          ('plan_essencial', 'Essencial', 'Plano base de manutenção preventiva periódica conforme condições definidas em contrato.', 950.00, 'mensal', 60, 2, '["Manutenção preventiva periódica", "Inspeção de cabos, travas e lubrificação", "Relatório técnico digital"]'::jsonb, '["Peças de reposição fora de garantia", "Atendimento emergencial fora de horário comercial"]'::jsonb, 'Cobertura e limites configuráveis por contrato.', true),
          ('plan_premium', 'Premium', 'Plano completo com visitas mensais, prioridade técnica e acompanhamento contínuo dos equipamentos.', 1800.00, 'mensal', 30, 5, '["Manutenção preventiva mensal", "Prioridade de atendimento técnico", "Acompanhamento de estado operacional", "Relatórios técnicos antes/depois"]'::jsonb, '["Reforma estrutural ou troca completa de motor sem orçamento"]'::jsonb, 'Condições comerciais específicas definidas na contratação.', true)
        ON CONFLICT (id) DO NOTHING;
      `);
    }

    // Vouchers do CRM: o cupom vive na tabela "coupons" do site (o mesmo código vale no checkout);
    // aqui ficam título, cliente, quem gerou e o histórico. A definição de coupons é a mesma do server.js.
    await client.query(`
      CREATE TABLE IF NOT EXISTS coupons (
        id VARCHAR(100) PRIMARY KEY,
        code VARCHAR(100) UNIQUE NOT NULL,
        description TEXT,
        discount_type VARCHAR(20) DEFAULT 'percentage',
        discount_value NUMERIC(12,2) NOT NULL,
        max_discount NUMERIC(12,2),
        scope_type VARCHAR(20) DEFAULT 'all',
        target_product_ids JSONB DEFAULT '[]',
        target_category_ids JSONB DEFAULT '[]',
        target_brand_ids JSONB DEFAULT '[]',
        min_order_amount NUMERIC(12,2) DEFAULT 0,
        min_item_quantity INTEGER DEFAULT 0,
        customer_type VARCHAR(30) DEFAULT 'all',
        specific_email VARCHAR(255),
        max_usage_total INTEGER DEFAULT 0,
        max_usage_per_customer INTEGER DEFAULT 1,
        used_count INTEGER DEFAULT 0,
        used_by JSONB DEFAULT '[]',
        expires_at TIMESTAMP,
        status VARCHAR(20) DEFAULT 'active',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS crm_vouchers (
        id VARCHAR(64) PRIMARY KEY,
        coupon_id VARCHAR(100) NOT NULL,
        code VARCHAR(100) UNIQUE NOT NULL,
        title VARCHAR(160) NOT NULL,
        description TEXT,
        discount_type VARCHAR(20) NOT NULL,
        discount_value NUMERIC(12,2) NOT NULL,
        expires_at TIMESTAMP WITH TIME ZONE,
        customer_id VARCHAR(64),
        customer_name VARCHAR(180),
        customer_phone VARCHAR(40),
        status VARCHAR(20) NOT NULL DEFAULT 'ativo',
        created_by_id VARCHAR(64),
        created_by_name VARCHAR(180),
        created_by_email VARCHAR(180),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        used_at TIMESTAMP WITH TIME ZONE,
        used_by_name VARCHAR(180),
        used_by_email VARCHAR(180),
        order_ref VARCHAR(80),
        cancelled_at TIMESTAMP WITH TIME ZONE,
        cancelled_by_name VARCHAR(180),
        cancelled_by_email VARCHAR(180),
        cancel_reason TEXT,
        history JSONB NOT NULL DEFAULT '[]'::jsonb,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_crm_vouchers_customer ON crm_vouchers(customer_id);
      CREATE INDEX IF NOT EXISTS idx_crm_vouchers_created ON crm_vouchers(created_at DESC);
      -- Modelos de voucher: título, desconto, descrição e validade padrão (em dias) para não preencher toda vez
      CREATE TABLE IF NOT EXISTS crm_voucher_templates (
        id VARCHAR(64) PRIMARY KEY,
        name VARCHAR(120) NOT NULL,
        title VARCHAR(160) NOT NULL,
        description TEXT,
        discount_type VARCHAR(20) NOT NULL,
        discount_value NUMERIC(12,2) NOT NULL,
        validity_days INT,
        created_by_name VARCHAR(180),
        created_by_email VARCHAR(180),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
    `);

    // Ativação mandatória de Row Level Security (RLS) nas tabelas do CRM (Segurança Supabase)
    const rlsTables = [
      'crm_funnels', 'crm_stages', 'crm_leads', 'crm_activities',
      'crm_equipments', 'crm_customers', 'crm_customer_branches',
      'crm_customer_history', 'crm_appointments', 'crm_customer_equipment_options',
      'crm_agents', 'crm_agent_runs', 'crm_kommo_analyzed_talks',
      'subscription_plans', 'subscriptions', 'subscription_equipment',
      'subscription_billing', 'maintenance_visits', 'maintenance_records',
      'subscription_notes', 'subscription_documents', 'subscription_notifications',
      'subscription_audit_logs', 'crm_user_permissions', 'crm_role_permissions',
      'crm_import_batches', 'crm_orders', 'crm_order_items', 'crm_opportunities',
      'crm_message_templates', 'crm_tasks', 'crm_interactions', 'crm_sector_tickets',
      'crm_vouchers', 'crm_voucher_templates'
    ];
    if (checkWorkshops.rows.length > 0) {
      rlsTables.push('crm_workshops');
    }
    for (const tbl of rlsTables) {
      await client.query(`ALTER TABLE ${tbl} ENABLE ROW LEVEL SECURITY;`);
    }

    // Semente inicial de Funis padrões se a tabela estiver vazia
    const countCheck = await client.query('SELECT COUNT(*) FROM crm_funnels');
    if (parseInt(countCheck.rows[0].count, 10) === 0) {
      console.log('[CRM Database] Populando funis e etapas padrão (Cursos, Rifas, Expansão DF)...');

      // Funil 1: Cursos & Treinamentos
      const f1Id = 'fun_cursos_athena';
      await client.query(`
        INSERT INTO crm_funnels (id, name, slug, description, color, is_default)
        VALUES ($1, 'Cursos & Treinamentos', 'cursos', 'Funil de matrículas e interessados nos cursos de diagnóstico automotivo Athena', '#3b82f6', true)
      `, [f1Id]);

      const f1Stages = [
        { id: 'stg_cur_1', title: 'Interesse / Lead Novo', color: '#64748b', order: 0 },
        { id: 'stg_cur_2', title: 'Primeiro Contato Feito', color: '#0ea5e9', order: 1 },
        { id: 'stg_cur_3', title: 'Proposta / Ementa Enviada', color: '#f59e0b', order: 2 },
        { id: 'stg_cur_4', title: 'Aguardando Pagamento', color: '#8b5cf6', order: 3 },
        { id: 'stg_cur_5', title: 'Matrícula Concluída (Ganho)', color: '#10b981', order: 4, is_won: true },
        { id: 'stg_cur_6', title: 'Perdido / Desistência', color: '#ef4444', order: 5, is_lost: true }
      ];

      for (const s of f1Stages) {
        await client.query(`
          INSERT INTO crm_stages (id, funnel_id, title, color, "order", is_won, is_lost)
          VALUES ($1, $2, $3, $4, $5, $6, $7)
        `, [s.id, f1Id, s.title, s.color, s.order, Boolean(s.is_won), Boolean(s.is_lost)]);
      }

      // Funil 2: Rifa Elevador Automotivo
      const f2Id = 'fun_rifa_elevador';
      await client.query(`
        INSERT INTO crm_funnels (id, name, slug, description, color)
        VALUES ($1, 'Grande Rifa do Elevador', 'rifa-elevador', 'Prospecção e vendas de cotas da rifa do elevador Mahovi', '#f59e0b')
      `, [f2Id]);

      const f2Stages = [
        { id: 'stg_rif_clientes', title: 'Clientes', color: '#10b981', order: 0, is_won: false, is_lost: false },
        { id: 'stg_rif_contato1', title: 'Primeiro Contato', color: '#0ea5e9', order: 1, is_won: false, is_lost: false },
        { id: 'stg_rif_contato2', title: 'Segundo Contato', color: '#3b82f6', order: 2, is_won: false, is_lost: false },
        { id: 'stg_rif_interessados', title: 'Interessados', color: '#f59e0b', order: 3, is_won: false, is_lost: false },
        { id: 'stg_rif_paga', title: 'Cota Paga', color: '#22c55e', order: 4, is_won: true, is_lost: false },
        { id: 'stg_rif_seminteresse', title: 'Sem Interesse', color: '#ef4444', order: 5, is_won: false, is_lost: true }
      ];

      for (const s of f2Stages) {
        await client.query(`
          INSERT INTO crm_stages (id, funnel_id, title, color, "order", is_won, is_lost)
          VALUES ($1, $2, $3, $4, $5, $6, $7)
        `, [s.id, f2Id, s.title, s.color, s.order, Boolean(s.is_won), Boolean(s.is_lost)]);
      }

      // Funil 3: Expansão de Oficinas DF (Radar)
      const f3Id = 'fun_expansao_df';
      await client.query(`
        INSERT INTO crm_funnels (id, name, slug, description, color)
        VALUES ($1, 'Expansão de Oficinas DF', 'expansao-df', 'Roteiro de visitas e parcerias com centros automotivos do Distrito Federal', '#8b5cf6')
      `, [f3Id]);

      const f3Stages = [
        { id: 'stg_exp_1', title: 'Oficinas no Radar (A Visitar)', color: '#64748b', order: 0 },
        { id: 'stg_exp_2', title: 'Visita Agendada', color: '#0ea5e9', order: 1 },
        { id: 'stg_exp_3', title: 'Visita Realizada', color: '#f59e0b', order: 2 },
        { id: 'stg_exp_4', title: 'Negociação em Aberto', color: '#ec4899', order: 3 },
        { id: 'stg_exp_5', title: 'Parceria Fechada (Cliente Ativo)', color: '#10b981', order: 4, is_won: true }
      ];

      for (const s of f3Stages) {
        await client.query(`
          INSERT INTO crm_stages (id, funnel_id, title, color, "order", is_won, is_lost)
          VALUES ($1, $2, $3, $4, $5, $6, false)
        `, [s.id, f3Id, s.title, s.color, s.order, Boolean(s.is_won)]);
      }
    }

    await client.query('COMMIT');
    console.log('[CRM Database] Esquema de tabelas do CRM inicializado com sucesso.');
    return true;
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[CRM Database] Erro ao inicializar esquema do CRM:', err.message);
    return false;
  } finally {
    client.release();
  }
}

// Inicia schema se o pool estiver configurado
if (crmPool) {
  initCrmSchema().catch(e => console.warn('[CRM Database] Aviso na checagem de schema:', e.message));
}

/**
 * Heartbeat do Supabase: Executa pings recorrentes e mantém os pools ativos,
 * impedindo que instâncias gratuitas do Supabase pausem por inatividade.
 */
async function pingSupabaseHeartbeat() {
  const results = { crm: false, timestamp: new Date().toISOString() };
  if (crmPool) {
    try {
      await crmPool.query('SELECT 1 as heartbeat');
      results.crm = true;
      console.log(`[Supabase Heartbeat] Ping executado com sucesso no CRM Supabase às ${results.timestamp}`);
    } catch (e) {
      console.warn('[Supabase Heartbeat] Falha no ping CRM:', e.message);
    }
  }
  return results;
}

// Dispara heartbeat a cada 4 horas
const heartbeatInterval = setInterval(pingSupabaseHeartbeat, 4 * 60 * 60 * 1000);
if (heartbeatInterval.unref) heartbeatInterval.unref();

async function recordAuditLog({ actor = {}, action, targetId = null, targetName = null, details = {} } = {}) {
  if (!crmPool || !action) return;
  try {
    const id = `aud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    await crmPool.query(
      `INSERT INTO crm_audit_logs (id, actor_id, actor_name, actor_email, actor_role, action, target_id, target_name, details, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,NOW())`,
      [
        id,
        actor.id || null,
        actor.name || actor.email || 'Sistema',
        actor.email || null,
        actor.role || null,
        action,
        targetId,
        targetName,
        JSON.stringify(details || {}),
      ]
    );
  } catch (_) {}
}

module.exports = {
  crmPool,
  isCrmDbAvailable,
  initCrmSchema,
  pingSupabaseHeartbeat,
  recordAuditLog,
};
