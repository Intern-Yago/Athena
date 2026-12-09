-- Reverte 001_crm2_core. Remove apenas objetos criados pelo CRM 2.0 (dados do CRM 2.0 são perdidos).
DROP VIEW IF EXISTS crm2.crm_customer_scores;
DROP MATERIALIZED VIEW IF EXISTS crm2.crm_customer_metrics;
DROP TABLE IF EXISTS crm2.crm_customer_needs;
DROP TABLE IF EXISTS crm2.crm_customer_equipments;
DROP TABLE IF EXISTS crm2.crm_interactions;
DROP TABLE IF EXISTS crm2.crm_task_events;
DROP TABLE IF EXISTS crm2.crm_tasks;
DROP TABLE IF EXISTS crm2.crm_campaign_members;
DROP TABLE IF EXISTS crm2.crm_campaigns;
DROP TABLE IF EXISTS crm2.crm_cadence_rules;
DROP TABLE IF EXISTS crm2.crm_message_templates;
DROP TABLE IF EXISTS crm2.crm_stage_transitions;
DROP TABLE IF EXISTS crm2.crm_order_items;
DROP TABLE IF EXISTS crm2.crm_orders;
DROP TABLE IF EXISTS crm2.crm_import_rows;
DROP TABLE IF EXISTS crm2.crm_import_batches;
DROP TABLE IF EXISTS crm2.crm2_settings;
DROP INDEX IF EXISTS ux_crm_customers_document_norm;
DROP INDEX IF EXISTS idx_crm_customers_phone_norm;
ALTER TABLE crm_customers
  DROP COLUMN IF EXISTS document_norm, DROP COLUMN IF EXISTS document_valid, DROP COLUMN IF EXISTS phone_norm,
  DROP COLUMN IF EXISTS bond, DROP COLUMN IF EXISTS origin, DROP COLUMN IF EXISTS contact_preference,
  DROP COLUMN IF EXISTS owner_user_id, DROP COLUMN IF EXISTS merged_into_id, DROP COLUMN IF EXISTS is_strategic;
ALTER TABLE crm_leads
  DROP COLUMN IF EXISTS product_desired, DROP COLUMN IF EXISTS quantity, DROP COLUMN IF EXISTS expected_date,
  DROP COLUMN IF EXISTS next_action, DROP COLUMN IF EXISTS next_action_at, DROP COLUMN IF EXISTS lost_reason,
  DROP COLUMN IF EXISTS opportunity_origin, DROP COLUMN IF EXISTS source_order_id, DROP COLUMN IF EXISTS campaign_id,
  DROP COLUMN IF EXISTS closed_at;
