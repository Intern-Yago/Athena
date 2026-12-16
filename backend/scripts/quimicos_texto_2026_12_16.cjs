// Troca o texto genérico de "equipamento/ferramenta" dos químicos SGT Chemicals por uso, diluição e rendimento.
// Fonte: página de cada produto em sigmatools.com.br e o rótulo nas fotos oficiais (16/12/2026).
// Rendimento só onde a Sigma informa a diluição (conta: volume × (1 + partes de água)).
// Simula por padrão; grava com --apply, fazendo backup antes. Não mexe em preço, SKU nem Omie.
const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const { query } = require('../services/db');

const APPLY = process.argv.includes('--apply');
const tab = (id, title, linhas) => ({ id: `tab_${id}_${Date.now()}`, title, content: linhas.map((l) => '• ' + l).join('\n') });

const P = {
  prod_sigma_lava_autos_neutro_concentrado_5l_sgt_wash: {
    ean: '0810231670107', cod: '0103000203', modelo: 'SGT-Wash', tipo: 'Lava autos neutro concentrado', conteudo: '5 L',
    desc: [
      'O Lava Autos Neutro Concentrado SGT-Wash, da linha SGT Chemicals da Sigma Tools, é um shampoo automotivo de pH neutro para a lavagem de manutenção da pintura. Por ser neutro, pode ser usado em veículos com cera, selante ou vitrificação sem agredir a proteção. Os tensoativos e polímeros da fórmula dão alta lubrificação, o que reduz o atrito da luva na pintura, e a espuma densa aumenta o tempo de contato para soltar a sujeira.',
      'A fórmula é super concentrada: no balde, a diluição é de 1:300 a 1:400; no Snow Foam, de 1:10 a 1:30; na shampoozeira, de 1:200 a 1:500. Na diluição de balde, o galão de 5 litros rende de 1.500 a 2.000 litros de solução pronta. Use com o veículo à sombra: depois da pré-lavagem, aplique, esfregue suavemente, enxágue com bastante água e seque.'
    ],
    specs: ['pH: neutro', 'Diluição no balde: 1:300 a 1:400', 'Diluição no Snow Foam: 1:10 a 1:30', 'Diluição na shampoozeira: 1:200 a 1:500', 'Rendimento (balde): 1.500 a 2.000 L de solução'],
    modo: ['Lave o veículo à sombra, com a superfície em temperatura ambiente', 'Faça a pré-lavagem antes', 'Dilua conforme o método: balde 1:300 a 1:400, Snow Foam 1:10 a 1:30, shampoozeira 1:200 a 1:500', 'Aplique, esfregue suavemente, enxágue com bastante água e seque'],
    apl: ['Lavagem de manutenção automotiva', 'Lavagem com balde, Snow Foam ou shampoozeira', 'Veículos com cera, selante ou vitrificação', 'Lava-jatos, estética automotiva e detalhamento']
  },
  prod_sigma_apc_concentrado_5l_sgt_clean_pro: {
    ean: '0810231670206', cod: '0103000402', modelo: 'SGT-Clean Pro', tipo: 'APC (multilimpador) concentrado', conteudo: '5 L',
    desc: [
      'O APC Concentrado SGT-Clean Pro, da linha SGT Chemicals da Sigma Tools, é um multilimpador para a limpeza interna e externa do veículo: plásticos, couro, carpetes, estofados, rodas, caixas de roda e motor. Sua fórmula com tensoativos faz uma limpeza profunda e pode ser usada também em extratoras.',
      'Por ser concentrado, a diluição é ajustada ao nível de sujeira, até 1:60. Na diluição máxima, o galão de 5 litros rende até 305 litros de produto pronto. Aplique com borrifador, tornador, microfibra ou pincel, esfregue se necessário e retire o excesso com microfibra limpa e seca ou enxágue com água.'
    ],
    specs: ['Diluição: até 1:60, conforme o nível de sujeira', 'Rendimento: até 305 L de solução (na diluição 1:60)', 'Uso: superfícies internas e externas; compatível com extratoras'],
    modo: ['Dilua conforme o nível de sujeira, até 1:60', 'Aplique com borrifador, tornador, microfibra ou pincel', 'Esfregue se necessário', 'Remova o excesso com microfibra limpa e seca ou enxágue com água'],
    apl: ['Plásticos e couro', 'Carpetes e estofados (inclusive com extratora)', 'Rodas e caixas de roda', 'Limpeza de motor']
  },
  prod_sigma_lava_autos_desengraxante_5l_sgt_mol: {
    ean: '0810231670176', cod: '0103000503', modelo: 'SGT-Mol', tipo: 'Lava autos desengraxante concentrado', conteudo: '5 L',
    desc: [
      'O Lava Autos Desengraxante SGT-Mol, da linha SGT Chemicals da Sigma Tools, é um detergente automotivo de alta concentração para pré-lavagem e limpeza pesada de veículos leves e pesados, além de motores, máquinas, carrocerias e chassis. Remove a sujeira com eficiência sem agredir a superfície e tem alta formação de espuma.',
      'A diluição segue o nível de sujeira: até 1:10 para sujeira pesada, até 1:40 para sujeira média ou manutenção e até 1:100 na lavagem com balde. Na diluição de balde, o galão de 5 litros rende até 505 litros de solução. Com o veículo à sombra e a superfície em temperatura ambiente, aplique em todo o veículo, deixe agir alguns instantes sem deixar secar, esfregue suavemente e enxágue com bastante água.'
    ],
    specs: ['Diluição sujeira pesada: até 1:10', 'Diluição sujeira média / manutenção: até 1:40', 'Diluição na lavagem com balde: até 1:100', 'Rendimento (balde): até 505 L de solução', 'Validade: 36 meses a partir da fabricação'],
    modo: ['Dilua em água conforme o nível de sujeira: pesada até 1:10, média/manutenção até 1:40, balde até 1:100', 'Com o veículo à sombra e a superfície em temperatura ambiente, aplique em todo o veículo', 'Deixe agir alguns instantes, sem deixar secar', 'Esfregue suavemente até remover a sujeira e enxágue completamente com água', 'Repita se necessário; não aplique sob sol direto nem em superfície quente'],
    apl: ['Pré-lavagem de veículos leves e pesados', 'Limpeza pesada de carrocerias e chassis', 'Motores, máquinas e implementos', 'Lava-jatos e estética automotiva']
  },
  prod_sigma_pneu_pretinho_5l_sgt_jet_black: {
    ean: '0810231670275', cod: '0107000603', modelo: 'SGT-Jet Black', tipo: 'Pneu pretinho', conteudo: '5 L',
    desc: [
      'O Pneu Pretinho SGT-Jet Black, da linha SGT Chemicals da Sigma Tools, é usado na finalização dos pneus após a lavagem, deixando um brilho intenso e com aspecto molhado. Protege e conserva a borracha, com brilho duradouro.',
      'A fórmula tem secagem rápida e alto rendimento. O produto não leva diluição: aplique direto, com o pneu limpo e seco, usando um aplicador próprio para pneus. A embalagem de 5 litros é indicada para lava-jatos e estéticas com alto volume de atendimento.'
    ],
    specs: ['Acabamento: brilho intenso, aspecto molhado', 'Secagem: rápida', 'Uso: aplicação direta, sem diluição'],
    modo: ['Lave e seque bem o pneu antes', 'Aplique o produto com um aplicador próprio para pneus', 'Espalhe de forma uniforme por toda a lateral do pneu', 'Aguarde a secagem antes de rodar com o veículo'],
    apl: ['Finalização de pneus após a lavagem', 'Lava-jatos e estética automotiva', 'Veículos leves e pesados']
  },
  prod_sigma_desengraxante_multiuso_1l_sgt_9_plus: {
    ean: '0810231670060', cod: '0103000602', modelo: 'SGT-9 Plus', tipo: 'Desengraxante multiuso', conteudo: '1 L',
    desc: [
      'O Desengraxante Multiuso SGT-9 Plus, da linha SGT Chemicals da Sigma Tools, é um desengraxante de alto desempenho para limpeza pesada. Remove graxa, óleo e sujeiras difíceis, tem tensoativos biodegradáveis e ajuda a evitar a oxidação.',
      'A diluição segue o nível de sujeira: puro para sujeira pesada, 1:5 para sujeira média e 1:10 para sujeira leve ou manutenção. Na diluição 1:10, 1 litro rende até 11 litros de solução. Aplique direto na área, deixe agir alguns instantes sem secar, esfregue com escova, pincel ou aplicador e enxágue com água ou retire com uma toalha úmida.'
    ],
    specs: ['Diluição sujeira pesada: pronto uso (puro)', 'Diluição sujeira média: 1:5', 'Diluição sujeira leve / manutenção: 1:10', 'Rendimento: até 11 L de solução (na diluição 1:10)', 'Tensoativos biodegradáveis', 'Validade: 36 meses a partir da fabricação'],
    modo: ['Dilua em água conforme a sujeira: pesada puro, média 1:5, leve/manutenção 1:10', 'Com a superfície em temperatura ambiente, aplique direto na área', 'Deixe agir alguns instantes, sem deixar secar', 'Esfregue com escova, pincel ou aplicador até soltar a sujeira', 'Enxágue com água ou retire o excesso com toalha úmida', 'Teste antes numa área pequena; não aplique sob sol direto nem em superfície quente'],
    apl: ['Remoção de graxa e óleo', 'Motores, chassis e caixas de roda', 'Peças, máquinas e pisos de oficina', 'Limpeza pesada em geral']
  },
  prod_sigma_limpador_de_pneu_e_borracha_15l_sgt_duon_sgt_: {
    ean: '0810231670343', cod: '0103000702', modelo: 'SGT-Duon', tipo: 'Limpador de pneus e borrachas', conteudo: '1,5 L',
    desc: [
      'O Limpador de Pneus e Borrachas SGT-Duon, da linha SGT Chemicals da Sigma Tools, remove sujeira pesada, resíduos antigos de produtos e contaminantes de pneus e borrachas. A limpeza profunda devolve o aspecto original da borracha.',
      'Ele prepara o pneu para receber pretinho, selante ou coating, que ficam mais duradouros sobre a superfície limpa. Com a superfície fria, aplique sobre o pneu ou a borracha, esfregue com uma escova apropriada até soltar a sujeira e os resíduos antigos e enxágue completamente com água. Agite bem antes de usar.'
    ],
    specs: ['Uso: preparação de pneus e borrachas para pretinho, selante ou coating', 'Validade: 36 meses a partir da fabricação'],
    modo: ['Agite bem antes de usar', 'Com a superfície fria, aplique sobre o pneu ou a borracha', 'Esfregue com uma escova apropriada até remover a sujeira e os resíduos antigos', 'Enxágue completamente com água e repita se necessário', 'Não aplique sob sol direto nem em superfície quente'],
    apl: ['Limpeza profunda de pneus', 'Borrachas externas do veículo', 'Preparação antes de pretinho, selante ou coating', 'Lava-jatos e estética automotiva']
  },
  prod_sigma_removedor_de_cola_e_piche_1_5l_sgt_flash: {
    ean: '0810231670138', cod: '0103000102', modelo: 'SGT-Flash', tipo: 'Removedor de cola e piche', conteudo: '1,5 L',
    desc: [
      'O Removedor de Cola e Piche SGT-Flash, da linha SGT Chemicals da Sigma Tools, solta contaminações difíceis: piche, cola de adesivos, resíduos de etiquetas, fita dupla face, graxa, óleo, tinta de caneta, goma e chiclete. Pode ser usado em pintura com verniz, vidros, plásticos, metais, rodas e fórmica.',
      'O produto é pronto para uso e age em 30 a 60 segundos. Borrife direto na área e aguarde conforme o tanto de resíduo. Depois, esfregue suavemente com pincel ou microfibra, enxágue com bastante água e seque. Faça antes um teste numa área pequena.'
    ],
    specs: ['Uso: pronto para uso', 'Tempo de ação: 30 a 60 segundos'],
    modo: ['Faça antes um teste numa área pequena', 'Borrife direto sobre o resíduo', 'Aguarde de 30 a 60 segundos, conforme o resíduo', 'Esfregue suavemente com pincel ou microfibra', 'Enxágue com bastante água, seque e repita se necessário'],
    apl: ['Piche e resíduos de asfalto', 'Cola de adesivos, etiquetas e fita dupla face', 'Graxa, óleo, tinta de caneta e chiclete', 'Pintura com verniz, vidros, plásticos, metais, rodas e fórmica']
  },
  prod_sigma_verniz_de_motor_1_5l_sgt_shield: {
    ean: '0810231670305', cod: '0107000302', modelo: 'SGT-Shield', tipo: 'Verniz de motor', conteudo: '1,5 L',
    desc: [
      'O Verniz de Motor SGT-Shield, da linha SGT Chemicals da Sigma Tools, protege e revitaliza plásticos, borrachas e componentes do cofre do motor, além de caixas de roda e chassi. Deixa um brilho equilibrado, tem ação hidrorrepelente com proteção UV e suporta altas temperaturas.',
      'Aplique com o motor frio, em temperatura ambiente, usando um pulverizador para cobrir todo o cofre do motor por igual. Aguarde em média 15 minutos para o produto aderir à superfície e, se necessário, retire o excesso com uma toalha de microfibra. Não aplique com o motor quente ou em funcionamento.'
    ],
    specs: ['Proteção: hidrorrepelente, com proteção UV', 'Resiste a altas temperaturas', 'Tempo de aderência: cerca de 15 minutos', 'Aplicação: com pulverizador'],
    modo: ['Agite bem antes de usar', 'Com o motor frio, em temperatura ambiente, pulverize por todo o cofre do motor', 'Aguarde em média 15 minutos para o produto aderir', 'Se necessário, retire o excesso com toalha de microfibra', 'Não aplique com o motor quente ou em funcionamento'],
    apl: ['Cofre do motor: plásticos, borrachas e componentes', 'Caixas de roda e chassi', 'Finalização após a lavagem do motor']
  },
  prod_sigma_composto_polidor_3_em_1_1kg_sgt_speed_cut: {
    ean: '0810231670053', cod: '0101000102', modelo: 'SGT-Speed Cut', tipo: 'Composto polidor 3 em 1', conteudo: '1 kg',
    desc: [
      'O Composto Polidor 3 em 1 SGT-Speed Cut, da linha SGT Chemicals da Sigma Tools, é para correção de pintura automotiva. Tem alto poder de corte, remove marcas de lixa grão 1200, gera pouco pó e deixa alto brilho. Serve para repinturas e pinturas originais.',
      'Os microabrasivos se ajustam à dureza da pintura, com corte rápido, boa lubrificação e acabamento uniforme. É pronto para uso, sem diluir. Com a superfície limpa, seca e descontaminada, aplique um pouco na boina (lã, espuma ou híbrida), espalhe em baixa rotação numa área de cerca de 60 × 60 cm, trabalhe em média rotação com leve pressão e retire o excesso com microfibra.'
    ],
    specs: ['Ação: corte rápido e acabamento', 'Remove: marcas de lixa grão 1200', 'Uso: pronto para uso (não misturar com água ou diluentes)', 'Boinas: lã, espuma ou híbrida', 'Politriz: rotativa ou roto-orbital'],
    modo: ['Superfície limpa, seca, descontaminada e em temperatura ambiente', 'Aplique pequenas quantidades sobre a boina', 'Espalhe em baixa rotação numa área de cerca de 60 × 60 cm', 'Trabalhe em média rotação com leve pressão', 'Retire o excesso com toalha de microfibra', 'Não misture com água ou diluentes e não aplique sob sol ou em superfície quente'],
    apl: ['Correção de pintura automotiva', 'Remoção de marcas de lixa grão 1200', 'Repinturas e pinturas originais', 'Polimento com politriz rotativa ou roto-orbital']
  },
  prod_sigma_composto_polidor_4_em_1_500g_sgt_one_step_pro: {
    ean: '0810231670114', cod: '0101000201', modelo: 'SGT-One Step Protect', tipo: 'Composto polidor 4 em 1 (one-step)', conteudo: '500 g',
    desc: [
      'O Composto Polidor 4 em 1 SGT-One Step Protect, da linha SGT Chemicals da Sigma Tools, faz o polimento em uma única etapa: corte, refino e lustro com o mesmo composto, só trocando a boina. Remove marcas de lixa grão 1500 e microrriscos e deixa uma camada protetora à base de água que dura até 3 meses.',
      'A alta lubrificação deixa o polimento mais seguro. Aplique um pouco na boina escolhida, espalhe em baixa rotação numa área de cerca de 60 × 60 cm, trabalhe em média rotação com leve pressão e finalize retirando o excesso com microfibra. A cura parcial leva 3 horas e a total, 48 horas. Não aplique sob o sol nem em superfície quente.'
    ],
    specs: ['Processo: one-step (corte, refino e lustro)', 'Remove: marcas de lixa grão 1500 e microrriscos', 'Proteção: à base de água, até 3 meses', 'Cura: parcial em 3 h, total em 48 h'],
    modo: ['Aplique pequenas quantidades sobre a boina escolhida', 'Espalhe em baixa rotação numa área de cerca de 60 × 60 cm', 'Trabalhe em média rotação com leve pressão', 'Finalize retirando o excesso com microfibra', 'Cura parcial em 3 horas e total em 48 horas; não aplique sob sol ou em superfície quente'],
    apl: ['Polimento automotivo em etapa única', 'Remoção de marcas de lixa grão 1500', 'Correção de microrriscos', 'Acabamento e proteção da pintura']
  },
  prod_sigma_massa_de_polir_no_2_1kg_sgt_correct: {
    ean: '0810231670022', cod: '0101000301', modelo: 'SGT-Correct', tipo: 'Massa de polir nº 2', conteudo: '1 kg',
    desc: [
      'A Massa de Polir nº 2 SGT-Correct, da linha SGT Chemicals da Sigma Tools, remove riscos mais profundos, marcas de lixamento grão 1200 e outros defeitos da pintura, com acabamento de alto brilho. A fórmula é à base de água, livre de cera e gera pouco pó. Serve para repinturas e pinturas originais.',
      'É pronta para uso, sem diluir. Com a superfície limpa, seca e descontaminada, aplique um pouco na boina adequada, espalhe em baixa rotação, trabalhe em média rotação com leve pressão e retire o excesso com microfibra. Pode ser usada com politriz rotativa ou roto-orbital. Não aplique sob o sol nem em superfície quente.'
    ],
    specs: ['Base: água, livre de cera', 'Remove: marcas de lixa grão 1200', 'Uso: pronto para uso (não misturar com água ou diluentes)', 'Politriz: rotativa ou roto-orbital'],
    modo: ['Superfície limpa, seca e descontaminada', 'Aplique pequenas quantidades sobre a boina adequada', 'Espalhe em baixa rotação e trabalhe em média rotação com leve pressão', 'Retire o excesso com microfibra', 'Não misture com água ou diluentes e não aplique sob sol ou em superfície quente'],
    apl: ['Correção de pintura automotiva', 'Remoção de marcas de lixa grão 1200', 'Repinturas e pinturas originais']
  },
  prod_sigma_restaurador_de_plasticos_externos_500ml_sgt_r: {
    ean: '0810231670237', cod: '0107000501', modelo: 'SGT-Restore', tipo: 'Restaurador de plásticos externos', conteudo: '500 ml',
    desc: [
      'O Restaurador de Plásticos Externos SGT-Restore, da linha SGT Chemicals da Sigma Tools, é indicado para renovar o aspecto dos plásticos externos do veículo que ficaram ressecados ou desbotados pelo tempo. É de uso externo.',
      'Agite bem antes de usar. Aplique com a superfície limpa, seca e em temperatura ambiente, espalhando uma camada fina e uniforme com aplicador ou microfibra. Não aplique sob sol direto nem em superfície quente.'
    ],
    specs: ['Uso: externo', 'Superfícies: plásticos automotivos externos'],
    modo: ['Agite bem antes de usar', 'Com a superfície limpa, seca e em temperatura ambiente, aplique uma camada fina com aplicador ou microfibra', 'Espalhe de forma uniforme', 'Não aplique sob sol direto nem em superfície quente'],
    apl: ['Plásticos externos do veículo', 'Plásticos ressecados ou desbotados', 'Estética automotiva e detalhamento']
  },
  prod_sigma_revelador_de_holograma_500ml_sgt_check: {
    ean: '0810231670121', cod: '0103000901', modelo: 'SGT-Check', tipo: 'Revelador de hologramas e preparador de superfície', conteudo: '500 ml',
    desc: [
      'O Revelador de Holograma SGT-Check, da linha SGT Chemicals da Sigma Tools, mostra hologramas e swirls que ficam escondidos durante o polimento com ceras, compostos polidores ou selantes. Assim, dá para conferir o resultado real da correção antes de finalizar.',
      'Também prepara a superfície antes de vitrificação, selante ou cera, removendo oleosidade e impurezas. Vem pronto para uso, em embalagem com borrifador: borrife sobre o painel polido e retire com uma toalha de microfibra limpa. Agite bem antes de usar.'
    ],
    specs: ['Uso: pronto para uso, com borrifador', 'Função: revelar hologramas e swirls; preparar e descontaminar a superfície'],
    modo: ['Agite bem antes de usar', 'Borrife sobre o painel polido', 'Retire com toalha de microfibra limpa', 'Confira a pintura sob boa iluminação antes de finalizar'],
    apl: ['Conferência do polimento (hologramas e swirls)', 'Preparação antes de vitrificação, selante ou cera', 'Remoção de oleosidade e impurezas da pintura']
  },
  prod_sigma_selante_de_pneus_acetinado_500ml_sgt_lock: {
    ean: '0810231670268', cod: '0107000101', modelo: 'SGT-Lock', tipo: 'Selante para pneus acetinado', conteudo: '500 ml',
    desc: [
      'O Selante de Pneus Acetinado SGT-Lock, da linha SGT Chemicals da Sigma Tools, deixa os pneus com acabamento acetinado e realça o tom natural da borracha. É resistente à água e tem toque seco, que reduz o acúmulo de pó e sujeira.',
      'Com o pneu limpo e seco, aplique o produto num aplicador próprio e espalhe por igual. Aguarde cerca de 30 minutos para a ancoragem completa. Em pneus muito ressecados, ou para reforçar o acabamento, repita a aplicação.'
    ],
    specs: ['Acabamento: acetinado, toque seco', 'Resistente à água', 'Tempo de ancoragem: cerca de 30 minutos'],
    modo: ['Com o pneu limpo e seco, coloque o produto num aplicador próprio', 'Espalhe de forma uniforme', 'Aguarde cerca de 30 minutos para a ancoragem completa', 'Em pneus muito ressecados, repita a aplicação'],
    apl: ['Pneus automotivos', 'Finalização após a lavagem', 'Estética automotiva e detalhamento']
  }
};

(async () => {
  const ids = Object.keys(P);
  const { rows } = await query('SELECT id, name, description, specs, custom_tabs FROM products WHERE id = ANY($1)', [ids]);
  if (rows.length !== ids.length) throw new Error('Faltou produto: ' + ids.filter((i) => !rows.find((r) => r.id === i)).join(', '));
  const plano = rows.map((r) => {
    const p = P[r.id];
    return {
      id: r.id, name: r.name,
      description: p.desc.join('\n\n'),
      specs: [`Modelo: ${p.modelo}`, `Tipo: ${p.tipo}`, `Conteúdo: ${p.conteudo}`, ...p.specs, 'Marca: SGT Chemicals (Sigma Tools)', `Código do produto: ${p.cod}`, `Código de barras (EAN): ${p.ean}`],
      custom_tabs: [tab('uso', 'Modo de Uso', p.modo), tab('app', 'Aplicações', p.apl)]
    };
  });
  if (!APPLY) { console.log(JSON.stringify(plano.slice(0, 2), null, 1)); console.log(`\nSIMULAÇÃO: ${plano.length} produtos. Rode com --apply.`); process.exit(0); }
  const dir = path.join(__dirname, '..', 'data', 'vistoria', '2026-12-16');
  fs.mkdirSync(dir, { recursive: true });
  const b = path.join(dir, `backup_quimicos_texto_${Date.now()}.json`);
  fs.writeFileSync(b, JSON.stringify(rows, null, 1));
  console.log('Backup:', b);
  for (const x of plano) {
    await query('UPDATE products SET description = $2, specs = $3::jsonb, custom_tabs = $4::jsonb, updated_at = NOW() WHERE id = $1',
      [x.id, x.description, JSON.stringify(x.specs), JSON.stringify(x.custom_tabs)]);
  }
  console.log('Atualizados:', plano.length);
  process.exit(0);
})().catch((e) => { console.error('ERRO:', e.message); process.exit(1); });
