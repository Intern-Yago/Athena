-- Reverte 002_crm2_seed. Só remove os funis do CRM 2.0 se não tiverem cards.
DELETE FROM crm_stages WHERE funnel_id IN ('crm2-comercial','crm2-posvenda','crm2-reconecta')
  AND NOT EXISTS (SELECT 1 FROM crm_leads l WHERE l.stage_id = crm_stages.id);
DELETE FROM crm_funnels f WHERE f.id IN ('crm2-comercial','crm2-posvenda','crm2-reconecta')
  AND NOT EXISTS (SELECT 1 FROM crm_stages s WHERE s.funnel_id = f.id);
DELETE FROM crm2.crm_message_templates WHERE version = 1 AND created_by IS NULL;
DELETE FROM crm2.crm_cadence_rules WHERE version = 1;
