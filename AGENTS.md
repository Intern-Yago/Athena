# Athena Soluções Automotivas — Regras Fixas & Protocolo de Memória Compartilhada

## 1. Protocolo Obrigatório do Cérebro Compartilhado (`athena-memory` — PostgreSQL + pgvector)

Este projeto possui um banco de memória permanente compartilhado entre o Antigravity (MCP `athena-memory`) e o Hermes (`node /home/yago/Documentos/athena-memory/memory-cli.mjs`) rodando localmente em `127.0.0.1:5435/athena_memory` (credenciais no `docker-compose.yml` / `.env` local).

### Antes de propor ou executar mudanças (OBRIGATÓRIO):
1. Sempre que o usuário pedir ações ou decisões sobre **Google Ads, Meta Ads, SEO, precificação, Omie, site/LPs, logística ou Hermes**, chame primeiro:
   - `athena_memory_search(query, area)` e/ou `athena_memory_mistakes(area)`.
2. Se existir um registro de **`erro`** ou **`regra_fixa`** aplicável, **CITE-O EXPLICITAMENTE** com a data e a evidência antes de propor o plano (ex.: *"Não faremos X porque em 30/11/2026 testamos Y, deu erro Z, então vamos seguir W."*).
3. Ao iniciar revisões periódicas (ex.: revisão semanal de campanhas), consulte `athena_memory_active_tests()` para checar experimentos em andamento.

### Ao concluir um teste, correção ou decisão relevante (OBRIGATÓRIO):
1. Registre com `athena_memory_record(...)` novos testes (`em_teste`), erros descobertos (`erro`), acertos validados (`sucesso`) ou regras permanentes (`regra_fixa`).
2. Quando um experimento `em_teste` for avaliado posteriormente, atualize-o com `athena_memory_update(id, status, outcome, future_rule)` contendo os números reais.
3. Sempre informe brevemente ao usuário o que foi gravado na memória.

---

## 2. Regras Invioláveis de Negócio da Athena (Backup Rápido)

* **Precificação & Omie (SÓ TABELAS OFICIAIS — NUNCA inventar ou pesquisar preço na internet):**
  * **NUNCA** multiplicar `omie.valor_unitario` por `1,40` achando que é custo! (`valor_unitario` no Omie já é preço de venda; custo contábil real é `nCMC` no `estoque/consulta/` ou o preço de lista da tabela de fábrica).
  * **NUNCA** derrubar preço de produto que já esteja com markup maior personalizado (regra: só subir se `atual < tabela_calculada`).
  * **Mahovi:** segue tabela oficial de fábrica (`mahovi_tabela`). No **site público** permanece 100% com preço oculto (`is_price_visible = false` — "Consulte no WhatsApp"). No **atendimento direto (DM/Messenger/WhatsApp)** PODE passar o valor normalmente após pedir **CPF/CNPJ e localização (cidade/UF)** (não precisa pedir voltagem).
  * **EAATA / Thinkcar:** segue tabela oficial (`Tabela EAATA OUT-26.pdf`). No **site e Omie**, manter sempre o **menor valor da tabela** (`FORA SP - CNPJ com IE À Vista`). No **atendimento direto (DM/Messenger)**, perguntar primeiro **CPF ou CNPJ + localização** e mandar o card formatado via `cotacao_social.py`.
  * **Sigma Tools + Químicos SGT Chemicals:** tabela oficial atual = **`DF 09_11.pdf`**. Fórmula exata: `(Preço de Lista + IPI + ICMS-ST) × 1,40` (atenção: químicos têm código sem zero à esquerda `101..107` no PDF e ICMS-ST de `23,29%` por fora!).
  * **Delta Pro Ferramentas:** tabela oficial atual = **`Catálogo - Delta Pro 2026.pdf`** (desde 03/12/2026). Fórmula exata: **apenas o valor da coluna PMA** — ele já é o preço de venda à vista. **NÃO** somar IPI nem aplicar ×1,40. No site, checkout via WhatsApp. Produto do site (publicado ou rascunho) que não está na tabela fica como rascunho. (Regra antiga, revogada: `(PMA + IPI) × 1,40` sobre a lista de 05.10.26.)
* **Google Ads (Conta `353-246-4139` | Tag `AW-18529036413/etVPCIqb4b4dEP3QqoNF`):**
  * **NÃO** negativar `Vonixx` nem concorrentes de estética automotiva na campanha de Distribuidora (Athena vende químicos/ferramentas Sigma Tools e aceita a competição).
  * **NÃO** usar correspondência ampla (sem aspas) em campanhas de orçamento enxuto — usar correspondência de frase `"termo"`.
  * **NÃO** colocar `"df"` ou `"brasília"` dentro das aspas em palavras-chave de nicho B2B local (o Google bloqueia como *Baixo volume de pesquisas*); travar o local na segmentação geográfica da campanha.
  * Manter `gtag/js?id=AW-18529036413` carregando sem atraso para tráfego pago (`gclid`/`gad_source`/`utm`) e LPs, com `transport_type: 'beacon'` e rastreamento global de links `wa.me`.
* **Canais Oficiais & Operação:**
  * WhatsApp Comercial / Distribuidora: `(61) 98348-5671`
  * WhatsApp Assistência Técnica: `(61) 98488-4099`
  * Rastreio Kamer Cargo: POST `https://ssw.inf.br/2/ssw_resultSSW` (CNPJ Sigma Tools `13031956000283`) | Filial Guará: `(61) 99181-4436` / `(61) 3399-4427`.
