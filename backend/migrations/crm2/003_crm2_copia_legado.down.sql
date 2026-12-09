-- Desfaz só a cópia no schema crm2. As tabelas antigas (public) nunca foram tocadas pela 003.
DELETE FROM crm2.crm_interactions      WHERE legado IS NOT NULL;
DELETE FROM crm2.crm_task_events       WHERE task_id IN (SELECT id FROM crm2.crm_tasks WHERE legado IS NOT NULL);
DELETE FROM crm2.crm_tasks             WHERE legado IS NOT NULL;
DELETE FROM crm2.crm_message_templates WHERE legado IS NOT NULL;
DELETE FROM crm2.crm_stage_transitions WHERE legado IS NOT NULL;
DELETE FROM crm2.crm_order_items       WHERE legado IS NOT NULL;
DELETE FROM crm2.crm_orders            WHERE legado IS NOT NULL;
DELETE FROM crm2.crm_import_batches    WHERE legado IS NOT NULL;

ALTER TABLE crm2.crm_interactions      DROP COLUMN IF EXISTS legado;
ALTER TABLE crm2.crm_tasks             DROP COLUMN IF EXISTS legado;
ALTER TABLE crm2.crm_message_templates DROP COLUMN IF EXISTS legado;
ALTER TABLE crm2.crm_stage_transitions DROP COLUMN IF EXISTS legado;
ALTER TABLE crm2.crm_order_items       DROP COLUMN IF EXISTS legado;
ALTER TABLE crm2.crm_orders            DROP COLUMN IF EXISTS legado;
ALTER TABLE crm2.crm_import_batches    DROP COLUMN IF EXISTS legado;
