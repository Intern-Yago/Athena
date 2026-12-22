# Iris — lógica do atendimento por IA no WhatsApp

Cópia salva em 14/12/2026. Versão editável e original: https://claude.ai/artifact/HfPYJfZCmm69unyc333UXE
Status: em gaveta desde 14/12/2026. O Kommo da Athena está no plano Base, que não tem Salesbot, e sem ele o CRM não consegue enviar mensagens pelo Kommo. Retomar quando houver provedor próprio de WhatsApp.

A Iris assume a conversa quando o cliente fica 10 minutos sem resposta da equipe. Ela coleta os dados e passa preço de EAATA, Sigma, Delta e Mahovi, sempre pelas tabelas oficiais. Chama uma pessoa com urgência quando o cliente quer fechar.

---

## Perguntas para levar aos superiores

Estas decisões ainda estão em aberto:

1. **Antecipação de 1,65%:** é cobrada por mês ou é uma taxa única por venda? A conta do parcelamento abaixo supõe que é por mês. Se for taxa única, o preço no cartão fica menor.
2. **Preço no cartão por bandeira:** um único preço para todas as bandeiras, calculado pela taxa da Elo (a mais alta), ou um preço menor para Mastercard e Visa?
3. **Regras do parcelamento:** o corte de R$ 3.000 entre 6x e 12x e a parcela mínima de R$ 50 estão aprovados?
4. **Validade da tabela EAATA OUT-26:** até quando valem os preços?
5. **Mensagens:** aprovar ou ajustar os textos da seção "Mensagens da Iris".
6. **Envio pelo Kommo:** é preciso confirmar se o plano atual do Kommo permite enviar mensagens pela API (Salesbot ou API de chats). Talvez dependa do fornecedor ou do plano contratado.
7. **Transparência:** a frase de abertura que avisa que é uma IA está aprovada?

## Decidido pelo Yago em 14/12/2026

- **Brief:** a Iris entra depois de 10 minutos sem resposta. Ela coleta informações, passa valores e, se o cliente quiser fechar, chama uma pessoa com urgência. A mensagem de abertura deixa claro que o atendimento é acompanhado por uma IA.
- **Preços que a Iris mostra:** EAATA, Sigma, Delta e Mahovi. Sigma e Delta usam os valores dos catálogos, já atualizados no Omie. (No início Mahovi só coletaria dados; mudou no mesmo dia com as tabelas abaixo.)
- **Mahovi:** à vista = revenda até 3x; cartão = revenda até 6x; boleto = tabela de representação. Omie = representação à vista (até 5x).
- **EAATA:** antes do preço, a Iris anota se o cliente é de SP ou de fora, se compra no CPF ou no CNPJ e, se for CNPJ, se é contribuinte de ICMS (tem Inscrição Estadual).
- **Coluna SP da EAATA:** vale igual para CPF e para CNPJ.
- **Pagamento de Sigma e Delta:** a Iris mostra o valor à vista e o parcelado. Abaixo de um valor de corte, o parcelado vai até 6x; acima, até 12x.
- **Frete:** a Iris cota pela API do Melhor Envio que o site usa e apresenta como estimativa: "por aqui estimo que o frete será de tanto, mas nossa equipe irá confirmar".
- **Estoque:** a Iris não fala de estoque, porque o estoque não está confiável hoje. Se perguntarem, ela diz que está confirmando e notifica a Lidiane com urgência, que entra na conversa e assume (mudou no mesmo dia: era o Yago).
- **Lidiane** é quem recebe as passagens urgentes.
- **Tela de planilhas:** o Yago atualiza as tabelas com frequência e quer uma tela onde ele mesmo sobe a planilha e os valores são atualizados.
- **Mensagens:** o Yago não tinha o texto e pediu para a IA escrever (ver "Mensagens da Iris").

### Taxas da maquininha (imagem enviada pelo Yago)

| Modalidade | Mastercard / Visa (Maestro) | Elo |
| --- | --- | --- |
| Débito | 1,09% | 1,99% |
| Crédito à vista | 1,89% | 2,99% |
| Crédito de 2 a 6x | 1,59% | 3,79% |
| Crédito de 7 a 12x | 1,59% | 3,99% |

- Aluguel por terminal: R$ 58,00.
- Antecipação: automática, 1,65%.
- Trava da antecipação: sim.
- Pix: isento e ilimitado.

---

## Quando a Iris entra e quando sai

A Iris entra quando a última mensagem da conversa é do cliente e ninguém da equipe respondeu em 10 minutos. Ela sai assim que uma pessoa da equipe escreve na conversa.

Ela entra quando:

- a conversa é de venda (contato novo ou cliente perguntando de produto);
- o cliente não está marcado como "não contatar";
- ninguém da equipe escreveu nos últimos 10 minutos.

Ela não entra em:

- conversas com fornecedor, RH, logística ou em grupos;
- assistência técnica: responde uma única vez com o WhatsApp da Assistência, (61) 98488-4099, e abre uma tarefa;
- cliente com reclamação ou pendência aberta no CRM: chama uma pessoa na hora e não vende nada;
- conversa que já passou para uma pessoa por fechamento (ver "Fechamento").

Ela sai quando:

- alguém da equipe manda qualquer mensagem: a Iris para e deixa um resumo no card;
- o cliente pede para falar com uma pessoa;
- o cliente quer fechar, ou o produto é de marca sem preço: ela avisa que vai chamar alguém e para.

## Apresentação e tom

A primeira mensagem diz que é uma IA e que a equipe acompanha a conversa:

> Oi, [nome]! Aqui é a Iris, assistente virtual da Athena 😊 Nossa equipe acompanha esta conversa e já vem falar com você. Enquanto isso, vou adiantando seu atendimento. Qual equipamento você está procurando?

Regras de tom:

- **Frases curtas e uma pergunta por vez.**
- **Sem jargão fiscal:** a Iris pergunta "tem Inscrição Estadual?" em vez de "é contribuinte de ICMS?" e explica se o cliente não souber.
- **Sem perguntar de novo:** ela usa o nome do cliente e o que ele já disse na conversa.
- **Marcação:** toda mensagem da Iris fica marcada no Kommo e no card como "[Iris]", para a equipe saber o que foi dito por ela.

## O que a Iris faz em cada marca

A Iris mostra preço de EAATA, Sigma, Delta e Mahovi, sempre da tabela oficial. Para as demais marcas, ela coleta os dados e chama uma pessoa.

| Marca | Mostra preço? | De onde vem o valor | O que a Iris pergunta antes do preço |
| --- | --- | --- | --- |
| EAATA / Thinkcar | Sim | Tabela EAATA OUT-26, na coluna que vale para o cliente. A linha EV vem do catálogo EV com preço | Estado, CPF ou CNPJ, Inscrição Estadual e forma de pagamento |
| Sigma Tools e químicos SGT | Sim | Valor do produto no Omie, já atualizado pela tabela DF 09_11 | Nome e cidade/UF |
| Delta Pro | Sim | Valor do produto no Omie, já atualizado pelo catálogo Delta Pro 2026 (coluna PMA) | Nome e cidade/UF |
| Mahovi | Sim | Revenda fora de SP (à vista e cartão) ou representação (boleto) | CPF/CNPJ, cidade/UF e forma de pagamento (seção Mahovi) |
| Lapek, Wolfcar e outras | Não | — | Coleta os dados e chama uma pessoa |

Sigma ou Delta com preço oculto no site (item fora da tabela oficial) também fica sem preço pela Iris: ela coleta os dados e chama uma pessoa.

A Iris nunca calcula preço de produto. Ela lê o valor pronto e, se não encontrar, não responde com número. A única conta que ela faz é a do parcelamento de Sigma e Delta, pela fórmula fixa abaixo.

## Parcelamento de Sigma e Delta

Sigma e Delta aparecem com o valor à vista (Pix ou boleto) e com um valor parcelado no cartão:

- até R$ 2.999,99: em até 6x;
- a partir de R$ 3.000: em até 12x.

A parcela nunca fica abaixo de R$ 50. Se ficaria, a Iris oferece menos parcelas.

O parcelado repassa as taxas da maquininha, para a Athena receber o mesmo que no à vista. A Iris usa a taxa da Elo, a mais alta, para que o preço sirva para qualquer cartão.

**Valor no cartão = valor à vista ÷ (1 − taxa da bandeira − antecipação)**

A antecipação automática de 1,65% foi contada como taxa por mês, sobre o prazo médio das parcelas: 3,5 meses em 6x e 6,5 meses em 12x (ver pergunta 1). Pix é isento.

| Exemplo | À vista | No cartão (taxa Elo) | Parcela |
| --- | --- | --- | --- |
| Item Sigma de R$ 1.000 | R$ 1.000,00 | R$ 1.105,77 em 6x | 6x de R$ 184,30 |
| Equipamento de R$ 5.000 | R$ 5.000,00 | R$ 5.862,70 em 12x | 12x de R$ 488,56 |

A EAATA não usa essa conta: os valores no cartão em 12x e no boleto vêm prontos da tabela OUT-26.

## Mahovi: a tabela muda com a forma de pagamento

Decidido pelo Yago em 14/12/2026. Antes do preço a Iris pergunta CPF ou CNPJ e cidade/UF.

| Forma de pagamento | Tabela | Coluna |
| --- | --- | --- |
| À vista (Pix) | Revenda fora de SP | Revenda até 3x |
| Cartão | Revenda fora de SP | Revenda até 6x |
| Boleto | Representação (venda intermediada) | À vista ou até 5x; acima de 5 parcelas, até 10x |

O Omie e o valor guardado no site usam a representação à vista (até 5x); no site o preço da Mahovi continua oculto. Exemplo, elevador MAH-1001: à vista R$ 15.533,81, cartão R$ 16.776,51, boleto R$ 16.822,06.

Fontes: REVENDAS FORA SP.pdf (08/12/2026) e VENDA INTERMED.pdf (14/12/2026), extraídas em `backend/data/vistoria/2026-12-14/tabela_mahovi_revenda_e_representacao.json`. Item que só existe em uma das tabelas fica sem preço naquela forma de pagamento, e a Iris chama uma pessoa.

## Frete e estoque

**Frete:** a Iris pede o CEP e cota pela mesma integração do Melhor Envio que o site usa (`backend/services/melhorEnvioService.js`, função `calculateShipping`), com o peso e as medidas do produto. Ela informa o valor como estimativa:

> Por aqui, o frete para o seu CEP fica em torno de R$ X, mas nossa equipe confirma o valor final.

Ela não dá número e diz que a equipe confirma quando:

- a integração falha e só resta a conta aproximada de reserva do site;
- o produto não tem peso cadastrado.

**Estoque:** a Iris nunca fala de estoque. Se o cliente perguntar se tem o produto, ela responde que está confirmando e manda um alerta urgente para a Lidiane, que entra na conversa e assume. A partir daí ela para de responder.

## EAATA: as perguntas que escolhem a coluna

Na EAATA, o valor muda com o estado, o tipo de documento e a Inscrição Estadual. Por isso, a Iris só passa o preço depois dessas respostas. Ela pergunta nesta ordem e para assim que a coluna fica definida:

1. Em que estado a nota vai ser emitida? (SP ou outro estado.) Se for SP, a coluna é SP, seja CPF ou CNPJ.
2. Se for fora de SP: a compra é no CPF ou no CNPJ?
3. Se for CNPJ: a empresa tem Inscrição Estadual? MEI normalmente não tem. Na dúvida, a Iris usa a coluna sem IE e avisa que o vendedor confere.

| Cliente | Coluna da tabela OUT-26 | EAATA 90 à vista | Cartão 12x (total) | Boleto |
| --- | --- | --- | --- | --- |
| Nota em SP (CPF ou CNPJ) | SP | R$ 9.990 | R$ 11.400 | R$ 3.000 + 12x R$ 700 |
| Fora de SP, CNPJ com Inscrição Estadual | Fora SP, CNPJ (com IE) | R$ 9.150 | R$ 10.450 | R$ 2.750 + 12x R$ 640 |
| Fora de SP, CPF ou CNPJ sem IE (MEI) | Fora SP, CNPJ (MEI sem IE) e CPF | R$ 10.700 | R$ 12.220 | R$ 3.200 + 12x R$ 750 |

A Iris mostra as três formas de pagamento da coluna escolhida:

- à vista;
- cartão em 12x, com o valor da parcela;
- boleto, com entrada e parcelas.

O formato é o mesmo do card de cotação que o Hermes já manda nas DMs (`athena-hermes/scripts/cotacao_social.py`). A Iris grava no card do Vendas qual coluna usou e o que o cliente respondeu, para o vendedor conferir a Inscrição Estadual no pedido.

O site e o Omie continuam com o menor valor (fora de SP, CNPJ com IE, à vista). A Iris nunca passa esse valor para CPF nem para cliente de SP.

## A ficha que a Iris preenche

Tudo o que o cliente responde vai para o card dele no funil Vendas, para quem assumir não precisar perguntar de novo.

| Campo | Para que serve | Obrigatório antes de chamar a pessoa? |
| --- | --- | --- |
| Nome e empresa | Identificar o cliente e ligar ao cadastro | Sim |
| CPF ou CNPJ | Cadastro e coluna da EAATA | Sim |
| Cidade e UF | Frete e coluna da EAATA | Sim |
| CEP | Estimativa de frete | Não |
| Inscrição Estadual (só CNPJ) | Coluna da EAATA | Só na EAATA |
| Produto, modelo e quantidade | O que cotar | Sim |
| Uso / aplicação (ex.: linha leve ou diesel) | Indicar o modelo certo | Não |
| Forma de pagamento preferida | Escolher o valor certo | Não |
| Prazo para comprar | Prioridade do card | Não |
| Preço informado pela Iris e coluna usada | Conferir o que foi dito | Automático |

Com a ficha, o card ganha o campo "O que o cliente quer comprar" e o valor previsto. Quando a Iris passa preço, o card vai para "Orçamento Enviado".

## Fechamento: passagem urgente para uma pessoa

Quando o cliente diz que quer fechar, a Iris não fecha a venda. Ela confirma o que foi combinado, avisa que uma pessoa vai finalizar e para de responder.

1. O cliente diz que quer comprar ("pode fechar", "manda o pix", "como faço o pedido").
2. A Iris responde: "Perfeito, [nome]! Já chamei a Lidiane para finalizar seu pedido com você agora. Ficou assim: [produto], [forma de pagamento], [valor]."
3. O CRM cria uma tarefa P0 "Fechar venda agora" para o comercial, com a ficha, e manda notificação.
4. O card do Vendas vai para "Negociação" com a nota da Iris.
5. A Lidiane recebe a passagem urgente. Se ela não assumir em 15 minutos, o alerta vai para o Yago.

Marca sem preço e pedido de falar com alguém seguem o mesmo caminho, com prioridade P1 em vez de P0. Pergunta de estoque vai direto para a Lidiane (ver "Frete e estoque").

## O que a Iris nunca faz

- Inventar ou estimar preço, ou dar desconto.
- Falar de estoque ou prometer prazo de entrega. Frete só como estimativa do Melhor Envio, sempre com "a equipe confirma".
- Gerar link de pagamento, aceitar comprovante ou confirmar pedido.
- Responder reclamação, garantia ou cobrança: nesses casos, chama uma pessoa.
- Continuar depois que alguém da equipe entrou na conversa.
- Mandar mais de 8 mensagens seguidas sem resposta do cliente.
- Escrever de novo depois que o cliente sumiu: isso fica com a tarefa de card parado.
- Fingir ser uma pessoa: se perguntarem, confirma que é assistente virtual.

## Mensagens da Iris

Modelos para cada momento. A Iris adapta o texto ao que o cliente já disse, mas não muda o sentido nem os avisos.

| Momento | Mensagem |
| --- | --- |
| Abertura | Oi, [nome]! Aqui é a Iris, assistente virtual da Athena 😊 Nossa equipe acompanha esta conversa e já vem falar com você. Enquanto isso, vou adiantando seu atendimento. Qual equipamento você está procurando? |
| EAATA: estado | Para te passar o valor certo do [produto], preciso de três informações rápidas. A nota vai ser emitida em São Paulo ou em outro estado? |
| EAATA: documento | A compra vai ser no CPF ou no CNPJ? |
| EAATA: Inscrição Estadual | Sua empresa tem Inscrição Estadual? Se for MEI, normalmente não tem. Se não souber, sem problema: te passo o valor sem IE e nossa equipe confere. |
| Preço EAATA | Para [CPF / CNPJ com IE fora de SP / SP], o [produto] fica assim: à vista R$ X; cartão em 12x de R$ Y (total R$ Z); boleto com entrada de R$ E + N parcelas de R$ P. Quer que eu calcule o frete para o seu CEP? |
| Preço Sigma e Delta | O [produto] sai por R$ X à vista no Pix ou boleto, ou em até [6/12]x de R$ Y no cartão. Quer que eu calcule o frete para o seu CEP? |
| Frete | Por aqui, o frete para o CEP [CEP] fica em torno de R$ X, com entrega estimada de N dias úteis. Nossa equipe confirma o valor final no pedido. |
| Estoque | Vou confirmar a disponibilidade para você, só um instante. (Alerta urgente para a Lidiane; a Iris para.) |
| Marcas sem preço | Para esse equipamento, quem passa os valores é nossa equipe. Me confirma seu CPF ou CNPJ e sua cidade? Assim a Lidiane já chega com a cotação pronta. |
| Fechamento | Perfeito, [nome]! Já chamei a Lidiane para finalizar seu pedido com você agora. Ficou assim: [produto], [forma de pagamento], [valor]. |
| Pedido de falar com uma pessoa | Claro! Já avisei a equipe e alguém fala com você em instantes. |
| "Você é robô?" | Sou a Iris, assistente virtual da Athena. Nossa equipe acompanha tudo por aqui e assume sempre que você precisar. |

## Atualização de preços por planilha

O Yago atualiza as tabelas com frequência. Por isso, os preços que a Iris usa terão uma tela própria no CRM, onde ele sobe a planilha de cada marca. Os valores passam a valer na hora, sem precisar pedir ajuste manual.

- **EAATA:** a planilha traz as três colunas (SP; fora de SP com IE; fora de SP sem IE e CPF), cada uma com à vista, cartão 12x e boleto.
- **Sigma:** o CRM recebe a tabela da fábrica, aplica a fórmula (lista + IPI + ICMS-ST) × 1,10 × 1,40 e atualiza o site e o Omie.
- **Delta:** o CRM recebe a tabela da fábrica, usa a coluna PMA e atualiza o site e o Omie.
- **Conferência:** antes de gravar, a tela mostra o que muda (produto, preço antigo, preço novo) e guarda a versão anterior.
- **Configurações:** as taxas da maquininha e o valor de corte entre 6x e 12x também ficam editáveis nessa tela.

## Como funciona por dentro

Hoje o CRM só lê as conversas do Kommo para analisar. Ele não recebe mensagens na hora nem envia. A Iris precisa das duas coisas.

| Peça | Situação hoje | O que falta |
| --- | --- | --- |
| Saber da mensagem nova | O agente lê as conversas de tempos em tempos (`/talks`) | Webhook do Kommo de mensagem recebida, ou leitura a cada 1–2 minutos |
| Responder no WhatsApp | Não existe | Enviar pelo Kommo (Salesbot disparado pela API ou API de chats). Testar na conta da Athena antes de tudo |
| Preço EAATA | Tabela OUT-26 em PDF. O JSON do projeto (`backend/data/vistoria/2026-12-10/tabela_eaata_out26_fora_sp_cnpj.json`) tem só a coluna "fora de SP com IE" | Extrair as três colunas, com cartão e boleto, para um arquivo que a Iris lê, ou usar a tela de planilhas |
| Preço Sigma e Delta | Valores do Omie já atualizados pelas tabelas. O site marca quais produtos têm preço visível | Ler pelo produto do site (só os de preço visível) ou pelo Omie |
| Frete | O site já cota pelo Melhor Envio (`melhorEnvioService.calculateShipping`) | Chamar a mesma função com o CEP e o produto |
| Ficha e passagem | Card do Vendas, tarefas e notificações já existem | Campos da ficha no card e a tarefa P0 de fechamento |

O modo WhatsApp do Hermes não deve rodar no mesmo número ao mesmo tempo, para não haver duas IAs respondendo. Cada resposta da Iris guarda a fonte do preço (tabela e linha, ou produto do Omie), para auditoria.

## Implantação em fases

Cada fase só avança com zero preço errado e com aprovação do Yago.

| Fase | O que a Iris faz | Duração | Para avançar |
| --- | --- | --- | --- |
| 0. Sombra | Escreve a resposta como nota interna no Kommo, sem enviar ao cliente | 1 semana | A equipe revisa as notas e não acha nenhum preço errado |
| 1. Teste | Responde só para números da equipe | 3 a 5 dias | Fluxos de EAATA, Sigma, Delta, Mahovi e fechamento testados |
| 2. Fora do expediente | Responde clientes à noite e nos fins de semana | 2 semanas | O tempo de primeira resposta cai e não há reclamação |
| 3. Sempre | Responde também no expediente, depois dos 10 minutos | — | — |

O que medimos:

- tempo até a primeira resposta;
- quantas conversas viram passagem para uma pessoa;
- conversão dessas conversas;
- preços informados conferidos (meta: 100% certos).
