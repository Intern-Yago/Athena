# Athena Soluções Automotivas — contexto extraído da conversa agy 959191a9

Fonte: conversa do Antigravity "Análise Do Arquivo PDF DF 04_08" (18/11 → 04/12/2026, ~685 mensagens do Yago, ~2.300 comandos), mais `AGENTS.md`, `TODO.md` e a estrutura do repositório.

## O negócio
- Distribuidora B2B de equipamentos automotivos no DF (Arniqueira/Guará, Brasília). Dona: **Lidiane Guimarães**; Pedro Henrique (marido, equipe). Equipe: Nathália (administrativo), técnicos.
- Vende **e** faz assistência técnica (Mahovi, linha undercar Sigma). Aluguel de elevador está planejado.
- Marcas: **Sigma Tools / SGT Chemicals**, **EAATA / Thinkcar** (scanners, linha EV nova), **Delta Pro Ferramentas**, **Mahovi**, **StarkX**, Wolfcar, M3 Treinamentos (parceira).
- WhatsApp comercial `(61) 98348-5671` · assistência técnica `(61) 98488-4099`.

## Regras de preço (invioláveis)
| Marca | Tabela | Fórmula / regra |
|---|---|---|
| Sigma + SGT Chemicals | `DF 09_11.pdf` (antes `DF 03_08.pdf`) | `(Lista + IPI + ICMS-ST) × 1,40`. Químicos têm código sem zero à esquerda (101..107) e ICMS-ST de 23,29% |
| EAATA / Thinkcar | `Tabela EAATA OUT-26.pdf` | Site e Omie: o **menor valor**, coluna "FORA SP – CNPJ com IE à vista". Preço 12x é tabelado (não calculado). Produto só para cotação: sem "Comprar agora", sem frete (a EAATA calcula o frete dela) |
| Delta Pro | `Catálogo - Delta Pro 2026.pdf` (03/12) | **Regra nova: só o valor PMA da tabela, sem os 40%.** (A regra anterior em AGENTS.md, `(PMA + IPI) × 1,40`, ficou desatualizada) |
| Mahovi | tabela de fábrica | No site, preço sempre oculto ("Consulte no WhatsApp") |

- **Nunca** baixar preço que já tem markup maior personalizado (só sobe se `atual < calculado`).
- **Nunca** multiplicar `omie.valor_unitario` por 1,40 (ele já é preço de venda; custo é `nCMC`).
- Nunca inventar preço nem pesquisar na internet: só tabelas oficiais.
- Não "sair ativando" preço visível no site sem ordem. Sigma tem tudo visível (01/12).
- Não mexer em EAATA/Mahovi em rotinas automáticas de markup.
- Sem repasse de taxa Asaas (ex.: os R$ 0,99 do PIX) no preço mostrado.
- Atualizar no Omie: achar por SKU → depois nome → senão ignorar. **Não criar** produto sem ordem explícita.

## Stack / repositórios
- `~/Documentos/athena`: site/catálogo (React + Vite + Tailwind, deploy **Vercel**), `backend/` Node (`server.js`, deploy **Render**: athena-backend-hu1m.onrender.com), `crm/` (app React separado, CRM interno), PostgreSQL/Supabase, imagens/vídeos em **Cloudflare R2**, `scripts/graphify.cjs` (grafo do código). Branches `dev` → `main`.
- `~/Documentos/athena-hermes`: **Hermes**, agente Python (Telegram: relatórios semanais e mensais, alertas de erro 500 e segurança, rastreio de NF, Google Analytics via conta de serviço).
- `~/Documentos/athena-memory`: memória compartilhada (Postgres + pgvector, porta 5435, servidor MCP `athena-memory` com search/mistakes/active_tests/record/update). Usada pelo agy e pelo Hermes. **Estava desligada** (porta 5435 fechada em 04/12).
- `~/Documentos/rifa_athena`: LP da rifa (contador adiado para 20/02/2027).
- Integrações: **Omie** (ERP), **Kommo** (só mensagens/WhatsApp+Instagram; o controle fica no CRM interno; OAuth em `/api/kommo/oauth/callback` e webhook), **Asaas** (pagamentos), **Melhor Envio** (frete; o Correios exige venda online vinculada), Clarity, GA4, Google Ads, Meta Pixel/CAPI, Cloudflare (Turnstile, tunnel), Gemini (cadeia de fallback de modelos).

## Funcionalidades recentes (nov–dez/2026)
- Parcelamento manual/tabelado por variante (EAATA). "1 opção" não mostra seletor.
- Frete: ordena "mais econômico" e "mais rápido"; produto sem peso/dimensão mostra o aviso "estimativa por distância".
- Busca: rola até o catálogo, usa `?q=` e sinônimos editáveis no admin. Falta (03/12): buscar o nome do produto dentro de "Categorias" deve filtrar a categoria e mostrar o produto primeiro.
- LPs: distribuidora, assistência técnica (com o número da AT). O consentimento de cookies é aceito ao rolar a página.
- **Agência de Agentes IA** no CRM: *Analisador Kommo × Omie* (classifica conversas, SLA, follow-up, fornecedor/contratação, mensagem "possivelmente veio de status", áudio), *Respondedor de comentários do IG* (não responde Pedro Henrique, ignora posts antigos, análise de intenção, pede preço → DM).
- Permissões por cargo (admin / administrativo / financeiro / técnico / comercial). Só admin vê IA. O menu esconde o que não é permitido e a URL direta redireciona.
- Ficha de cliente: histórico de observações por equipamento, agenda de visitas (só técnicos).

## Marketing
- Google Ads (conta 353-246-4139): campanhas **Distribuidora** (grupos Scanner/Elevador…) e **Assistência Técnica** (~R$10/dia cada). Use correspondência de frase, sem "df/brasília" dentro das aspas; não negativar Vonixx; usar Trends/Planner para as palavras-chave.
- Meta Ads: WhatsApp ("Ganho x Investimento"), Reconhecimento no Guará, carrossel comparativo de scanners. Orçamento ≤ R$10/dia.
- SEO: `docs/PALAVRAS_CHAVE_SEO_GBP.md`, blog com níveis de consciência (Eugene Schwartz), `docs/TEMPLATES_RESPOSTAS_AVALIACOES_GOOGLE.md`, manual de marca em `docs/`.

## Pendências citadas no fim da conversa (04/12)
- Login de `admathenas2026` no CRM ("acesso negado").
- Cadastrar os produtos **EV da EAATA** (catálogo em `~/Transferências/Equipamentos EV - EAATA Brasil - Com preço.pdf`), com agentes paralelos para fotos (R2), descrições e valores.
- Deploy da Vercel falhando: "root directory crm does not exist".
- Conferir se a Meta CAPI está ativa.
- Melhorar a precisão do Analisador Kommo (aprender com as correções).
- Bugs do admin: upload de vídeo (`apiUrl is not defined`), produto que volta à versão anterior ao salvar, e o sumiço de rascunhos em 03/12.

## Como o Yago trabalha (preferências)
- Escreve rápido e informal, em PT-BR. Quer resposta direta e honesta ("sem mentiras").
- Fica irritado com: dados inventados, mudanças fora do pedido (criar produto, apagar rascunho, mexer em marcas protegidas), "disse que corrigiu e não corrigiu", design "com cara de IA".
- Quando diz "me diga primeiro", é **só análise**: não alterar nada.
- Quer aprender (marketing e tráfego): explicar o porquê de cada escolha.
- Segredos nunca vão para o GitHub (`.env`, gitignore nos PDFs de catálogo).
