# CRM 2.0 — Ensaio de produção e checklist do Plano Diretor

Ensaio feito em 09/12/2026. A produção foi apenas lida. Todos os testes rodaram numa cópia restaurada num Postgres 17 local, a mesma versão da produção.

> **Decisão do Yago (07/12/2026, confirmada em 09/12/2026): não existe "CRM 2.0" separado.** As regras do Plano Diretor e as combinadas com ele vivem na **Central de Tarefas** (`/tarefas`; `/crm2` abre a mesma tela): cada um vê as próprias tarefas, admin e gestor veem as de todos, página inicial por perfil, central de Assistência & Montagem do Henrique, "aguardando resposta" automático, D7 → pausa de 90 dias, roteiros versionados.
> O motor paralelo no schema `crm2` (este documento) fica **desligado e não deve ser ligado**: `CRM2_ENABLED=1` faria a Central de Tarefas parar de gerar régua e Reconecta. O roteiro da seção 4 só vale se essa decisão mudar.

## 1. Ensaio com a cópia da produção

| Verificação | Resultado |
|---|---|
| Backup (`pg_dump`) e restauração num banco separado | OK: 68 tabelas e 12.883 linhas, sem nenhuma diferença |
| Migrações 001, 002 e 003 no Postgres de verdade | OK, em 1 s |
| Cópia do CRM antigo para o `crm2` | OK: 212 pedidos, 40 modelos, 14 tarefas, 3 interações, 3 trilhas e 2 lotes; 0 faltando |
| Rodar a cópia de novo | OK, sem duplicar nada |
| Tabelas antigas depois das migrações e dos testes | Idênticas à produção (comparação linha a linha) |
| CRM antigo (resumo, clientes, leads, funis, agenda) rodando sobre o banco migrado | OK |
| Indicadores do 2.0 comparados às referências do Plano Diretor | **Batem**: 106 compradores, 212 pedidos, R$ 1.676.543,85 (dist. 669.516,46 / rep. 1.007.027,39), ticket médio R$ 7.908,23, 41 recorrentes, ABC 29/21/56 |
| Pedido novo: tarefa de 24h criada uma única vez, confirmação de entrega sem data e régua até 365 dias | OK |
| Rodar o job diário de novo | OK, sem duplicar |
| Pedido cancelado: tarefas futuras canceladas e indicador recalculado | OK |
| Pedidos antigos sem régua retroativa | OK (0 tarefas) |
| Reconecta com a base real | OK: 70 elegíveis (o Plano Diretor fala em 70 sem comprar há mais de 90 dias); 5 para a Nathalia e 3 para a gestora por dia |

### Corrigido durante o ensaio
1. **Tarefas antigas sem responsável no 2.0.** O CRM antigo guarda o e-mail do responsável; o 2.0 organiza a fila por papel. A migração 003 agora preenche o papel (pós-venda, a não ser que a tarefa seja do comercial) e o id do usuário.
2. **Contato duplicado na Reconecta.** Três clientes ficavam com duas tarefas de contato abertas ao mesmo tempo: a antiga e a da campanha nova. Agora a seleção diária pula quem já tem contato em aberto e passa a vaga para o próximo. Há um teste automático para isso.
3. **Número de pedido da planilha repetido entre pedidos diferentes.** Esse número não vai mais para o campo de ID externo do 2.0, que não aceita repetição; fica guardado no `legado`.

### Segundo ensaio, com o código final (09/12/2026, noite)
Nova cópia da produção (68 tabelas, 13.001 linhas), restaurada em Postgres 17 local. A produção foi apenas lida.

| Verificação | Resultado |
|---|---|
| Migrações 001–003 | OK, 0,4 s |
| Cópia do CRM antigo | 212 pedidos, 40 modelos, 14 tarefas, 3 interações, 3 trilhas, 2 lotes; 0 faltando |
| Job diário unificado (ponte + 2.0), rodado duas vezes | Sem erro e sem duplicar |
| Indicadores | 212 pedidos, 106 compradores, R$ 1.676.543,85, ticket R$ 7.908,23, 41 recorrentes |
| Tabelas do CRM antigo depois do job | Idênticas (hash de todas as linhas) |
| Salvar cliente com aniversário em branco (erro "invalid input syntax for type date") | Corrigido |
| Pedido novo do Omie gravado no CRM antigo | Entra no 2.0, régua criada uma vez só; cancelamento propaga e fecha as tarefas |
| Reconecta (após criar a campanha) | 8 por dia (5 pós-venda + 3 comercial), sem repetir |
| Telas do CRM antigo (funis, leads, clientes, agenda) | OK |

Corrigido neste ensaio:
1. Cliente da Reconecta que volta a comprar ficava com dois contatos (Reconecta + régua do pedido). Agora o contato da Reconecta é encerrado com "cliente voltou a comprar".
2. Campos em branco (data, número) quebravam o salvamento em cliente, lead, equipamento, agenda, assinatura, equipamento da assinatura e cobrança. Agora o vazio vira "sem valor" nas colunas que não são de texto.
3. Menu "Pós-vendas 2.0" aparecia mesmo com o 2.0 desligado no servidor. Agora só aparece com `CRM2_ENABLED=1`.

## 2. Testes obrigatórios do Plano Diretor (seção 11)

| # | Teste | Situação |
|---|---|---|
| 1 | Mesmo cliente em duas origens e vários funis mantém um cadastro | ✅ teste automático |
| 2 | Reimportação não duplica pedidos | ✅ teste automático + ensaio |
| 3 | Cancelamento/devolução recalcula indicadores | ✅ teste automático + ensaio |
| 4 | Venda nova cria tarefa de 24h uma única vez | ✅ teste automático + ensaio |
| 5 | Entrega real dispara os prazos corretos | ✅ teste automático |
| 6 | Pendência bloqueia oferta | ✅ teste automático |
| 7 | Recusa bloqueia campanha | ✅ teste automático |
| 8 | Nathalia e gestora veem as próprias tarefas | ✅ teste automático + ensaio |
| 9 | Histórico e campanhas atuais permanecem íntegros | ✅ ensaio (tabelas antigas idênticas) |
| 10 | Backup e restauração testados | ✅ ensaio (`pg_dump` → restauração, 0 diferença) |
| 11 | Totais reconciliados com a origem | ✅ ensaio (bate com a referência) |
| 12 | Falha de integração registrada e recuperável | ✅ ponte Omie→2.0 com erro registrado no job e recuperação na rodada seguinte |

## 3. Pendências do ensaio: o que foi resolvido e o que resta

| Item | Situação |
|---|---|
| Telas do 2.0 desligadas do app | ✅ `/crm2` abre de novo o `Crm2Hub`, com o item "Pós-vendas 2.0" no menu |
| Omie → 2.0 | ✅ Ponte `v2/legacySync.js`. Depois de cada sync incremental, webhook ou pedido manual do Omie, e no job diário, ela traz pedidos novos para o `crm2`. Pedido posterior à instalação segue a régua; cancelamento, entrega, instalação e devolução também são levados |
| Contato duplicado entre os dois CRMs | ✅ Com `CRM2_ENABLED=1`, o CRM antigo para de gerar régua e Reconecta; só o 2.0 gera |
| Agendador do job diário | ✅ O job unificado (`/api/crm/jobs/daily`, chamado pelo GitHub Actions às 07:30) roda o 2.0 e a Agenda Google quando estão ligados |
| Agenda Google | ✅ Refeita pelo servidor (seção 5). Falta configurar no Google Cloud e no Render |
| Falha de integração registrada e recuperável (teste 12) | ✅ Falha da ponte fica no resumo do job e em `last_daily_job`; a próxima rodada recupera. Falha do Google fica em `last_error` da conta e aparece na Agenda |
| Notificações de vencimento, atraso e transferência | Pendente (fora desta rodada) |
| Alertas gerenciais completos e venda cruzada | Pendente (fora desta rodada) |
| Modelos da Reconecta repetidos (texto do 2.0 × texto atual) | Decisão sua: os antigos entraram como versão inativa |
| Funis "Comercial Distribuidora/Representação" e "Assistência Técnica" | Ficam como estão (decisão do Yago: a equipe organiza) |

## 4. Roteiro da virada

1. **Backup.** `pg_dump` da produção, guardado fora do servidor. Conferir que restaura (o ensaio acima mostra como).
2. **Deploy do código** com `CRM2_ENABLED` **desligado**. O CRM antigo segue igual.
3. **Migrações.** `CRM2_ALLOW_REMOTE=1 node backend/scripts/crm2_migrate.cjs up`. São aditivas, não mexem nos dados antigos e levam cerca de 1 segundo.
4. **Conferência.** `CRM2_ALLOW_REMOTE=1 node backend/scripts/crm2_copiar_legado.cjs`, que deve terminar com "OK: toda linha do CRM antigo existe no crm2".
5. **Ligar o 2.0.** `CRM2_ENABLED=1` no Render (o job diário do GitHub Actions já chama `/api/crm/jobs/daily`).
6. **Criar a campanha Reconecta** na aba Reconecta do 2.0 (gestora). Sem ela o job não seleciona ninguém.
7. **Período de convivência.** A ponte traz sozinha os pedidos do Omie e do CRM antigo (a cada sync e no job diário). `crm2_copiar_legado.cjs` serve só para conferir.
8. **Desligar o antigo.** Uma última cópia com conferência e, a partir daí, a equipe usa só o 2.0. As tabelas antigas ficam guardadas (não apagar).

**Como voltar atrás:** desligar `CRM2_ENABLED` (o 2.0 some e o antigo continua). Para limpar, `crm2_migrate.cjs down --to=002` desfaz só a cópia. Nada do CRM antigo é alterado em nenhum passo.

## 5. Agenda Google (refeita em 09/12/2026)

**Como funciona agora**
- **Conexão uma vez só.** O login do Google pede acesso permanente (offline). O acesso fica no banco, criptografado, e é renovado sozinho; não expira em 1 hora.
- **Automática, sem abrir o CRM.** O servidor atualiza o Google na hora em que alguém cria, edita, cancela ou apaga uma visita, de qualquer computador. A cada 10 minutos (e no job diário) roda uma conferência completa, que pega também as visitas criadas por assinaturas ou automações.
- **Sem duplicar.** O id do evento de cada pessoa fica salvo (`crm_google_event_links`), e o evento leva o id da visita. Editar atualiza o mesmo evento; cancelar ou apagar a visita remove o evento.
- **"Só minhas visitas" ou "Toda a equipe".** A escolha é de cada pessoa, fica salva no servidor e vale para tudo. "Minhas" são as visitas em que a pessoa é o técnico ou que ela criou.
- **Direção:** do CRM para o Google. Eventos criados direto no Google não entram no CRM, que continua sendo a fonte oficial, como o Plano Diretor pede.
- **Na Agenda do CRM** aparecem a conta conectada, a hora da última atualização, os erros e os botões "Desconectar" e "Atualizar agora".

**Configuração necessária (uma vez)**
1. No Google Cloud (projeto `calcium-market-507318-r7`, cliente "CRM ATHENA"):
   - em "URIs de redirecionamento autorizados", adicionar `https://interno.athenaconsultoria.com.br/api/crm/google/callback` (o domínio interno repassa `/api` ao Render);
   - deixar a API Google Calendar ativada;
   - público **Externo** e **Em produção** (há gente que usa Gmail). O branding usa a página inicial `https://www.athenaconsultoria.com.br/athena-crm.html` (explica o app e o uso dos dados do Google) e a política de privacidade, que tem a seção "Athena CRM e integração com o Google Agenda";
   - escopos: `calendar.events` e `userinfo.email`. Sem a verificação do Google, o login mostra "app não verificado" (Avançado → Acessar) e o limite é de 100 usuários.
2. No Render (backend), definir:
   - `GOOGLE_CLIENT_ID` (o mesmo cliente);
   - `GOOGLE_CLIENT_SECRET`;
   - `GOOGLE_OAUTH_REDIRECT_URI` (a URL acima, idêntica);
   - `CRM_APP_URL=https://interno.athenaconsultoria.com.br`;
   - opcional: `GOOGLE_TOKEN_KEY`, uma chave própria para criptografar o acesso. Sem ela, usa o `JWT_SECRET`.
3. Cada pessoa clica em **Conectar Google Agenda** uma vez. Quem estava conectado no modelo antigo precisa conectar de novo.
