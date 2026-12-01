/**
 * leadRoutes.js
 * Captura leads das LPs (/distribuidora-df e /assistencia-tecnica) e:
 *  1. Notifica via Telegram (grupo/chat configurado)
 *  2. Envia e-mail marcado como IMPORTANTE para contato@athenaconsultoria.com.br e yago.commercial@gmail.com
 *  3. Registra o lead automaticamente no Athena CRM (funil de expansão/atendimento)
 *
 * Nunca bloqueia o cliente: o front abre o WhatsApp independentemente do resultado desta rota.
 */
const express = require('express');
const rateLimit = require('express-rate-limit');
const { sendTelegramDirectMessage } = require('../services/telegramAlertService');
const crmService = require('../crm/crmService');

const DEFAULT_LEAD_EMAILS = 'contato@athenaconsultoria.com.br,yago.commercial@gmail.com';

module.exports = function buildLeadRoutes({ sendEmail }) {
  const router = express.Router();

  const limiter = rateLimit({
    windowMs: 10 * 60 * 1000,
    max: 12,
    standardHeaders: true,
    legacyHeaders: false,
    message: { ok: false, error: 'Muitas solicitações. Tente novamente em alguns minutos.' }
  });

  const clean = (v, max = 300) =>
    String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
  const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const escMd = (s) => String(s).replace(/[_*`\[\]]/g, '');

  router.post('/', limiter, async (req, res) => {
    try {
      const b = req.body || {};
      if (clean(b.website)) return res.json({ ok: true });

      const phone = clean(b.phone, 30);
      const hasPhone = phone.replace(/\D/g, '').length >= 10;
      const hasTicket = clean(b.equipment) && clean(b.city);
      if (!hasPhone && !hasTicket) {
        return res.status(400).json({ ok: false, error: 'Informe um WhatsApp válido com DDD.' });
      }

      const lead = {
        origem: clean(b.source, 60) || 'Site',
        nome: clean(b.name, 80),
        telefone: hasPhone ? phone : '',
        oficina: clean(b.workshop, 100),
        interesse: clean(b.interest, 120),
        equipamento: clean(b.equipment, 120),
        urgencia: clean(b.urgency, 60),
        cidade: clean(b.city, 80),
        relato: clean(b.message, 500),
        pagina: clean(b.page, 200)
      };

      const rows = [
        ['Origem', lead.origem], ['Nome', lead.nome], ['WhatsApp', lead.telefone],
        ['Oficina', lead.oficina], ['Interesse', lead.interesse], ['Equipamento', lead.equipamento],
        ['Urgência', lead.urgencia], ['Cidade/Região', lead.cidade], ['Relato', lead.relato],
        ['Página', lead.pagina]
      ].filter(([, v]) => v);

      const results = { telegram: false, email: false, crm: false };

      // 1. Telegram (grupo ou chat privado)
      const chatId = process.env.LEAD_TELEGRAM_CHAT_ID || process.env.TELEGRAM_CHAT_ID;
      if (chatId) {
        const text = `🔔 *NOVO LEAD — ${escMd(lead.origem)}*\n\n` +
          rows.map(([k, v]) => `• *${k}:* ${escMd(v)}`).join('\n') +
          (lead.telefone
            ? `\n\n📲 https://wa.me/55${lead.telefone.replace(/\D/g, '').replace(/^55/, '')}`
            : '\n\n(Cliente seguiu para o WhatsApp técnico)');
        const r = await sendTelegramDirectMessage({ chatId, text, disableNotification: false });
        results.telegram = !!r.ok;
      }

      // 2. E-mail marcado como IMPORTANTE para contato@athenaconsultoria.com.br e yago.commercial@gmail.com
      const to = process.env.LEAD_NOTIFY_EMAIL || DEFAULT_LEAD_EMAILS;
      if (to && typeof sendEmail === 'function') {
        const html = `<div style="font-family:Arial,sans-serif;max-width:520px"><h2 style="margin:0 0 12px;color:#b45309">🔔 Novo lead — ${escHtml(lead.origem)}</h2>` +
          `<table cellpadding="6" style="border-collapse:collapse;font-size:14px">` +
          rows.map(([k, v]) => `<tr><td style="color:#64748b"><b>${k}</b></td><td>${escHtml(v)}</td></tr>`).join('') +
          `</table></div>`;
        const r = await sendEmail({
          to,
          subject: `[IMPORTANTE] Novo lead (${lead.origem}) — ${lead.nome || lead.telefone || lead.equipamento}`,
          htmlContent: html,
          headers: {
            'X-Priority': '1 (Highest)',
            'X-MSMail-Priority': 'High',
            Importance: 'high',
            Priority: 'urgent'
          }
        });
        results.email = !!(r && r.success);
      }

      // 3. Registrar automaticamente no Athena CRM (funil ativo)
      try {
        const funnels = await crmService.listFunnels();
        const targetFunnel =
          funnels.find((f) => f.id === 'fun_expansao_df') ||
          funnels[0];
        if (targetFunnel && Array.isArray(targetFunnel.stages) && targetFunnel.stages.length > 0) {
          const firstStage = targetFunnel.stages[0];
          await crmService.createLead({
            funnel_id: targetFunnel.id,
            stage_id: firstStage.id,
            name: lead.nome || lead.oficina || lead.telefone || `${lead.equipamento} (${lead.cidade})`,
            company: lead.oficina || '',
            phone: lead.telefone || '',
            ra_df: lead.cidade || '',
            priority: 'high',
            source: `Site: ${lead.origem}`,
            notes: rows.map(([k, v]) => `${k}: ${v}`).join(' | ')
          });
          results.crm = true;
        }
      } catch (crmErr) {
        // Duplicata no funil ou CRM offline não deve falhar a requisição
        console.warn('[LEAD CRM WARN]', crmErr.message);
      }

      console.log('[LEAD]', lead.origem, lead.telefone || lead.equipamento, JSON.stringify(results));
      return res.json({ ok: true, delivered: results });
    } catch (err) {
      console.warn('[LEAD ERROR]', err.message);
      return res.json({ ok: true, delivered: { telegram: false, email: false, crm: false } });
    }
  });

  return router;
};
