-- CRM 2.0 · 002 · Dados-base: régua oficial de pós-vendas (seção 06), Reconecta (seção 07),
-- biblioteca de mensagens (seções 12 e 13) e funis (seção 05). Idempotente.
-- Variáveis dos modelos: {{nome}}, {{produto}}, {{telefone_posvenda}}, {{nome_comercial}}.

-- Régua oficial de pós-vendas · v1 --------------------------------------------------------------
INSERT INTO crm2.crm_cadence_rules (cadence, version, step_code, position, anchor, offset_days, offset_hours, action, role, channel, template_code, is_offer, only_if_installation) VALUES
 ('posvenda',1,'24h',        1,'venda',      0, 24,'Agradecer e apresentar a Nathalia','posvenda','whatsapp_comercial','posvenda_24h',false,false),
 ('posvenda',1,'3d',         2,'venda',      3,  0,'Acompanhar entrega','posvenda','whatsapp_posvenda','posvenda_3d',false,false),
 ('posvenda',1,'instalacao', 3,'instalacao', 1,  0,'Confirmar funcionamento após instalação','posvenda','whatsapp_posvenda','posvenda_instalacao',false,true),
 ('posvenda',1,'entrega7',   4,'entrega',    7,  0,'Satisfação','posvenda','whatsapp_posvenda','posvenda_entrega7',false,false),
 ('posvenda',1,'entrega15',  5,'entrega',   15,  0,'Avaliação e indicação','posvenda','whatsapp_posvenda','posvenda_entrega15',false,false),
 ('posvenda',1,'30d',        6,'venda',     30,  0,'Avaliar complemento','comercial','whatsapp_comercial','posvenda_30d',true,false),
 ('posvenda',1,'45d',        7,'venda',     45,  0,'Mapear necessidades','posvenda','whatsapp_posvenda','posvenda_45d',false,false),
 ('posvenda',1,'60d',        8,'venda',     60,  0,'Avaliar oportunidade','comercial','whatsapp_comercial','posvenda_60d',true,false),
 ('posvenda',1,'90d',        9,'venda',     90,  0,'Relacionamento ou visita','comercial','whatsapp_comercial','posvenda_90d',false,false),
 ('posvenda',1,'120d',      10,'venda',    120,  0,'Avaliar reativação','posvenda','whatsapp_posvenda','posvenda_120d',true,false),
 ('posvenda',1,'180d',      11,'venda',    180,  0,'Planejamento de compras','comercial','whatsapp_comercial','posvenda_180d',true,false),
 ('posvenda',1,'365d',      12,'venda',    365,  0,'Aniversário da compra','posvenda','whatsapp_posvenda','posvenda_365d',false,false)
ON CONFLICT (cadence, version, step_code) DO NOTHING;

-- Operação Reconecta · v1 (âncora = primeira abordagem da campanha) -----------------------------
INSERT INTO crm2.crm_cadence_rules (cadence, version, step_code, position, anchor, offset_days, action, role, channel, template_code, is_offer) VALUES
 ('reconecta',1,'d0',  1,'campanha',  0,'Primeira abordagem conforme recência e origem','posvenda','whatsapp_comercial',NULL,false),
 ('reconecta',1,'d7',  2,'campanha',  7,'Tentativa adicional; apresentar contato da Nathalia','posvenda','whatsapp_posvenda','reconecta_sem_resposta',false),
 ('reconecta',1,'d30', 3,'campanha', 30,'Avaliar oferta relacionada à necessidade identificada','comercial','whatsapp_comercial',NULL,true),
 ('reconecta',1,'d60', 4,'campanha', 60,'Atualizar necessidades e previsão de compra','posvenda','whatsapp_posvenda','posvenda_45d',false),
 ('reconecta',1,'d90', 5,'campanha', 90,'Relacionamento ou visita, quando pertinente','comercial','whatsapp_comercial','posvenda_90d',false),
 ('reconecta',1,'d180',6,'campanha',180,'Revisão de necessidades e investimentos','posvenda','whatsapp_posvenda','posvenda_180d',false)
ON CONFLICT (cadence, version, step_code) DO NOTHING;

-- Biblioteca de mensagens oficiais (v1) ----------------------------------------------------------
INSERT INTO crm2.crm_message_templates (code, version, title, channel, body) VALUES
('posvenda_24h',1,'24 horas — Agradecimento e apresentação','whatsapp_comercial',
'Olá, {{nome}}! Tudo bem?

Aqui é a Nathalia, da equipe da Athena Soluções.

Estou passando para agradecer pela sua compra e apresentar nosso canal de atendimento administrativo e pós-vendas.

Nosso compromisso com você vai muito além da venda!

Para facilitar seu atendimento, salve nossos contatos:

Nathalia | Administrativo e Pós-vendas
Notas fiscais, pagamentos, pedidos, entregas e acompanhamento da sua compra.
{{telefone_posvenda}}

{{nome_comercial}} | Comercial
Orçamentos, negociações, ferramentas e equipamentos.
Este número.

Sempre que precisar, conte com nossa equipe.

Obrigada pela confiança e por escolher a Athena Soluções!'),
('posvenda_3d',1,'3 dias — Acompanhamento da entrega','whatsapp_posvenda',
'Olá, {{nome}}! Tudo bem?

Aqui é a Nathalia, da Athena Soluções. Falei com você anteriormente pelo nosso WhatsApp comercial.

Este é meu número de atendimento administrativo e pós-vendas. Já pode salvar meu contato!

Estou passando para confirmar se recebeu seu {{produto}} e se está tudo certinho com a entrega.

Precisando de alguma coisa, estou à disposição!'),
('posvenda_instalacao',1,'Após a instalação — Acompanhamento do equipamento','whatsapp_posvenda',
'Olá, {{nome}}! Tudo certo?

Estou passando para acompanhar a instalação do seu {{produto}}.

Já conseguiu colocá-lo em funcionamento? Está tudo conforme esperado?

Caso tenha alguma dificuldade ou dúvida, me avise para que eu possa encaminhar sua solicitação e acompanhar a resolução.

Conte com a Athena Soluções!'),
('posvenda_entrega7',1,'7 dias após a entrega — Satisfação','whatsapp_posvenda',
'Olá, {{nome}}! Tudo bem por aí?

Já conseguiu colocar seu {{produto}} para trabalhar?

Queremos saber como está sendo sua experiência e se o produto está atendendo às suas expectativas.

Existe alguma dúvida ou algo em que possamos te ajudar?

Estamos à disposição!'),
('posvenda_entrega15',1,'15 dias após a entrega — Avaliação e indicação','whatsapp_posvenda',
'Olá, {{nome}}! Tudo bem?

Aqui na Athena Soluções, estamos sempre buscando melhorar nosso atendimento, e sua opinião é muito importante para nós.

De 0 a 10, qual nota você daria para sua experiência de compra com a gente?

Se puder compartilhar uma foto ou vídeo do equipamento em funcionamento, vamos adorar conhecer um pouco mais da sua rotina!

E, se conhecer algum amigo mecânico ou dono de oficina que esteja precisando de ferramentas e equipamentos, ficaremos felizes com sua indicação.

Obrigada pela parceria!'),
('posvenda_30d',1,'30 dias — Venda complementar','whatsapp_comercial',
'Olá, {{nome}}! Tudo certo?

Como está sendo a experiência com o {{produto}} que você adquiriu com a gente?

Estava analisando algumas ferramentas que complementam muito bem esse equipamento e lembrei de você.

Acredito que elas possam trazer ainda mais praticidade e produtividade para o seu dia a dia.

Posso te apresentar algumas opções?'),
('posvenda_45d',1,'45 dias — Mapeamento de necessidades','whatsapp_posvenda',
'Olá, {{nome}}! Tudo bem?

Estamos realizando um levantamento das necessidades dos nossos clientes para buscar melhores condições e oportunidades junto aos nossos fornecedores.

Me conta uma coisa: existe alguma ferramenta ou equipamento que você gostaria de adquirir nos próximos meses?

Posso deixar registrado aqui na Athena Soluções para te avisarmos quando surgir uma boa oportunidade.'),
('posvenda_60d',1,'60 dias — Oportunidade comercial','whatsapp_comercial',
'Olá, {{nome}}! Tudo certo por aí?

A Nathalia me comentou sobre seu interesse no {{produto}}.

Queria saber se essa aquisição ainda está nos seus planos.

Posso te ajudar a encontrar uma opção que atenda às suas necessidades e ao seu orçamento, buscando a melhor condição possível para você.

Vamos conversar?'),
('posvenda_90d',1,'90 dias — Relacionamento e visita presencial','whatsapp_comercial',
'Olá, {{nome}}! Como estão as coisas aí na oficina?

Estou organizando uma rota de visitas aos clientes da Athena Soluções aqui no DF e gostaria de passar por aí.

Quero conhecer melhor sua estrutura, acompanhar os equipamentos que você adquiriu com a gente e entender como podemos contribuir para melhorar sua produtividade.

Qual seria o melhor dia para te visitar?'),
('posvenda_120d',1,'120 dias — Reativação de cliente inativo','whatsapp_posvenda',
'Olá, {{nome}}! Tudo bem? Faz um tempinho que não conversamos!

Aqui é a Nathalia, da Athena Soluções.

Queria saber como estão as coisas por aí e se está precisando de alguma ferramenta ou equipamento.

Temos recebido novidades e gostaríamos de entender suas necessidades para apresentar oportunidades que realmente façam sentido para você.

Tem algum produto que esteja procurando atualmente?'),
('posvenda_180d',1,'180 dias — Planejamento de novas aquisições','whatsapp_comercial',
'Olá, {{nome}}! Tudo certo?

Queria saber quais são seus planos para a oficina nos próximos meses.

Está pensando em ampliar os serviços, modernizar algum equipamento ou investir em novas ferramentas?

Posso te ajudar a montar um planejamento de aquisição por etapas, respeitando suas prioridades e seu orçamento.

Assim, conseguimos buscar as melhores oportunidades para o crescimento do seu negócio.

Conte comigo!'),
('posvenda_365d',1,'365 dias — Aniversário da compra','whatsapp_posvenda',
'Olá, {{nome}}! Tudo bem?

Hoje faz um ano que você adquiriu seu {{produto}} com a Athena Soluções!

Queremos agradecer novamente pela confiança e saber como está sendo sua experiência durante esse período.

O equipamento continua atendendo às suas necessidades? Está precisando de algum acessório, orientação ou nova ferramenta?

Queremos continuar fazendo parte da evolução do seu negócio.

Obrigada pela confiança e pela parceria!'),
('reconecta_a',1,'Reconexão A — até 30 dias','whatsapp_comercial',
'Olá, {{nome}}! Aqui é a Nathalia, da Athena Soluções. Gostaria de saber como está sendo sua experiência com o {{produto}}. Está tudo funcionando conforme esperado? Meu contato direto de pós-vendas é {{telefone_posvenda}}. Conte com a gente!'),
('reconecta_b',1,'Reconexão B — 31 a 90 dias','whatsapp_comercial',
'Olá, {{nome}}! Aqui é a Nathalia, da Athena Soluções. O {{produto}} está atendendo bem às suas necessidades? Existe alguma ferramenta que esteja fazendo falta no dia a dia? Meu contato de pós-vendas é {{telefone_posvenda}}.'),
('reconecta_c',1,'Reconexão C — 91 a 180 dias','whatsapp_comercial',
'Olá, {{nome}}! Aqui é a Nathalia, da Athena Soluções. Como está a experiência com o {{produto}}? Existe algum equipamento que planeja comprar nos próximos meses? Estamos mapeando necessidades para buscar oportunidades. Meu contato é {{telefone_posvenda}}.'),
('reconecta_d',1,'Reconexão D — 181 a 365 dias','whatsapp_comercial',
'Olá, {{nome}}! Faz um tempinho que não conversamos. Aqui é a Nathalia, da Athena Soluções. Como estão as coisas por aí? Tem algum equipamento ou ferramenta de que esteja precisando atualmente? Meu contato direto é {{telefone_posvenda}}.'),
('reconecta_e',1,'Reconexão E — mais de 365 dias / estratégicos','whatsapp_comercial',
'Oi, {{nome}}! Quanto tempo! Estava revisando o histórico da Athena e lembrei de você. Como estão os equipamentos que adquiriu conosco? Tem algum projeto ou ferramenta nos seus planos? Aproveito para apresentar a Nathalia, responsável pelo pós-vendas: {{telefone_posvenda}}. Conte comigo!'),
('reconecta_evoluiu',1,'Athena Evoluiu — exclusivos da representação','whatsapp_comercial',
'Olá, {{nome}}! Aqui é a Nathalia, da Athena Soluções. Hoje contamos também com distribuição própria de ferramentas e equipamentos automotivos. Como está sua experiência com os equipamentos adquiridos conosco? Existe alguma ferramenta de que esteja precisando? Meu contato direto é {{telefone_posvenda}}.'),
('reconecta_sem_resposta',1,'Sem resposta — D7','whatsapp_posvenda',
'Olá, {{nome}}! Aqui é a Nathalia, da Athena Soluções. Passando para deixar meu contato à disposição. Caso precise de informações sobre compras anteriores, ferramentas ou equipamentos, conte com nossa equipe. Um excelente dia de trabalho!')
ON CONFLICT (code, version) DO NOTHING;

-- Funis oficiais (seção 05) ----------------------------------------------------------------------
INSERT INTO crm_funnels (id, name, slug, description, color, is_default, funnel_type) VALUES
 ('crm2-comercial','Comercial Athena','comercial-athena','Novo lead até venda ganha ou perdida. Permite várias oportunidades por cliente.','#f59e0b',false,'crm2_comercial'),
 ('crm2-posvenda','Pós-vendas Athena','posvendas-athena','Da venda nova ao relacionamento contínuo. Pendência é exceção com retorno após resolução.','#10b981',false,'crm2_posvenda'),
 ('crm2-reconecta','Reconecta Athena','reconecta-athena','Resgate de compradores históricos.','#6366f1',false,'crm2_reconecta')
ON CONFLICT (id) DO NOTHING;

INSERT INTO crm_stages (id, funnel_id, title, color, "order", is_won, is_lost) VALUES
 ('crm2-com-novo','crm2-comercial','Novo lead','#64748b',1,false,false),
 ('crm2-com-qualif','crm2-comercial','Qualificação','#0ea5e9',2,false,false),
 ('crm2-com-orc','crm2-comercial','Orçamento enviado','#f59e0b',3,false,false),
 ('crm2-com-neg','crm2-comercial','Negociação','#a855f7',4,false,false),
 ('crm2-com-ganha','crm2-comercial','Venda ganha','#10b981',5,true,false),
 ('crm2-com-perdida','crm2-comercial','Venda perdida','#ef4444',6,false,true),
 ('crm2-pos-nova','crm2-posvenda','Nova venda','#64748b',1,false,false),
 ('crm2-pos-entrega','crm2-posvenda','Aguardando entrega','#0ea5e9',2,false,false),
 ('crm2-pos-acomp','crm2-posvenda','Acompanhamento','#f59e0b',3,false,false),
 ('crm2-pos-satisf','crm2-posvenda','Cliente satisfeito','#10b981',4,false,false),
 ('crm2-pos-relac','crm2-posvenda','Relacionamento contínuo','#14b8a6',5,false,false),
 ('crm2-pos-pend','crm2-posvenda','Pendência de atendimento','#ef4444',6,false,false),
 ('crm2-rec-sel','crm2-reconecta','Selecionado','#64748b',1,false,false),
 ('crm2-rec-aguard','crm2-reconecta','Contato realizado / aguardando retorno','#0ea5e9',2,false,false),
 ('crm2-rec-recon','crm2-reconecta','Reconectado','#14b8a6',3,false,false),
 ('crm2-rec-nec','crm2-reconecta','Necessidade mapeada','#f59e0b',4,false,false),
 ('crm2-rec-oport','crm2-reconecta','Oportunidade comercial','#10b981',5,true,false),
 ('crm2-rec-enc','crm2-reconecta','Encerrado (sem resposta / sem interesse / recusa)','#ef4444',6,false,true)
ON CONFLICT (id) DO NOTHING;
