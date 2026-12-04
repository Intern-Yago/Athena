const { Pool } = require('pg');
require('dotenv').config({ path: 'backend/.env' });

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

async function updateSpecificEngates() {
  const item20 = {
    id: 'prod_omie_11878426149',
    name: 'Engate Rápido de Segurança 1/4" Fêmea Padrão Japonês - Sigma Tools SGT 20SF',
    image: 'https://pub-fd5d45a1dd144e14aa81b6a686385df9.r2.dev/produtos/sigma-0761040601-20sf-hd-bf65fb331b07.webp',
    description: `### Descrição do Produto

O **Engate Rápido de Segurança 1/4" Fêmea Padrão Japonês (Modelo SGT 20SF)** da **Sigma Tools** foi desenvolvido especificamente para atender redes de ar comprimido industriais e automotivas que exigem máxima confiabilidade, estanqueidade absoluta e proteção operacional contra acidentes causados pelo efeito chicote durante a desconexão.

Construído em liga metálica de alta resistência mecânica contra desgaste e corrosões, possui mecanismo de duplo estágio de desengate inteligente: ao primeiro acionamento (puxar), o sistema despressuriza com segurança o ar residual da linha sem projetar a mangueira; ao segundo acionamento (empurrar), o pino é liberado suavemente.

### Principais Benefícios e Diferenciais
- **Sistema de Segurança Anti-Chicote:** Desconexão assistida em dois estágios, prevenindo lesões e danos a veículos ou operadores.
- **Passagem de Ar Otimizada:** Diâmetro nominal de 7,5 mm garantindo vazão contínua sem estrangulamento de pressão para ferramentas pneumáticas de alto consumo (chaves de impacto, lixadeiras e pistolas de pintura).
- **Homologação e Intercambiabilidade:** Compatível com os padrões de conectores japoneses mais exigentes do mercado (Rectus 13, Legris 13, CEJN 315 e Nitto Kohki).
- **Construção Robusta:** Anéis de vedação premium e corpo reforçado para longos ciclos de conexão contínua em ambientes fabris e oficinas mecânicas.

### Aplicações Recomendadas
- Linhas e pontos de tomada de ar comprimido em oficinas mecânicas e centros de reparação automotiva.
- Conexão rápida de chaves de impacto, catracas pneumáticas, politrizes, lixadeiras e bicos de sopro.
- Indústrias automotivas, montadoras e cabines de preparação técnica.`,
    specs: [
      'Marca: Sigma Tools',
      'Linha: SGT Tools - Linha Pneumática Profissional',
      'Modelo Técnico: 20-SF (Padrão Japonês)',
      'Código do Produto (SKU): 0761040601',
      'Código de Barras (EAN): 7908276659140',
      'Tipo de Conexão: Rosca Fêmea de 1/4" NPT/BSP',
      'Diâmetro Nominal de Passagem: 7,5 mm',
      'Compatibilidade: Rectus 13, Legris 13, CEJN 315 e Nitto Kohki',
      'Mecanismo de Liberação: Duplo estágio (alívio de pressão seguido por desacoplamento do pino)',
      'Condição: Novo, 100% Original',
      'Garantia: Oficial Sigma Tools com suporte técnico especializado Athena'
    ],
    custom_tabs: [
      {
        title: 'Instruções de Uso & Segurança',
        content: '• **Para Conectar:** Basta introduzir o pino de engate correspondente até ouvir o travamento automático do anel.\n• **Para Desconectar:** \n  1. Puxe a luva para despressurizar o ar residual da linha em segurança.\n  2. Em seguida, empurre a luva para liberar completamente o pino de conexão.'
      },
      {
        title: 'Compatibilidade & Aplicação',
        content: 'Compatível com pinos de perfil padrão japonês 7,5mm (Rectus 13 / Legris 13 / CEJN 315 / Nitto Kohki). Indicado para chaves de impacto pneumáticas, politrizes rotoeccêntricas, pistolas de pintura e redes de ar sob pressão contínua de até 15 bar.'
      }
    ],
    tags: [
      'sigma tools', 'engate de seguranca', 'engate rapido pneumatico', 'sgt 20sf', 'engate 20sf',
      'engate 1/4 femea', 'engate padrao japones', 'anti chicote', 'conexao pneumatica', 'ar comprimido',
      'linha pneumatica', 'rectus 13', 'cejn 315', 'nitto kohki', 'oficina mecanica', 'ferramentas pneumaticas',
      '0761040601', '7908276659140', 'alta precisao', 'athena solucoes automotivas'
    ]
  };

  const item40 = {
    id: 'prod_omie_11878426559',
    name: 'Engate Rápido de Segurança 1/2" Macho Padrão Japonês - Sigma Tools SGT 40SM',
    image: 'https://pub-fd5d45a1dd144e14aa81b6a686385df9.r2.dev/produtos/sigma-0761040607-40sm-hd-6304106176a0.webp',
    description: `### Descrição do Produto

O **Engate Rápido de Segurança 1/2" Macho Padrão Japonês (Modelo SGT 40SM)** da **Sigma Tools** foi desenvolvido para pontos de alta vazão em tubulações e redes pneumáticas industriais e automotivas, eliminando perdas de carga e oferecendo proteção completa contra desacoplamentos violentos e efeito chicote de mangueiras.

Projetado com rosca macho de 1/2" para acoplamento direto em tubulações principais, coletores ou equipamentos de alto fluxo de ar, conta com o consagrado sistema de liberação em 2 tempos da Sigma Tools, garantindo despressurização total antes da ejeção da ponta macho.

### Principais Benefícios e Diferenciais
- **Conexão Direta Macho 1/2":** Ideal para instalação direta em barramentos de ar, manifolds, filtros reguladores e mangueiras pesadas de grande porte.
- **Segurança Operacional Total:** Evita acidentes de trabalho ao descomprimir a linha pneumática controladamente no primeiro puxão.
- **Passagem Plena (7,5 mm):** Proporciona máxima vazão volumétrica para ferramentas pneumáticas pesadas de 1/2", 3/4" e 1", mantendo o torque máximo das máquinas.
- **Intercambiabilidade Garantida:** Padrão japonês plenamente compatível com os sistemas Rectus 13, Legris 13, CEJN 315 e Nitto Kohki.

### Aplicações Recomendadas
- Pontos de conexão e saídas de ar de 1/2" em oficinas pesadas, concessionárias e indústrias.
- Alimentação pneumática para chaves de impacto de 3/4" e 1", desmontadoras de pneus e compressores industriais.
- Redes principais de ar comprimido com necessidade de conexões rápidas e estanques.`,
    specs: [
      'Marca: Sigma Tools',
      'Linha: SGT Tools - Linha Pneumática Profissional',
      'Modelo Técnico: 40-SM (Padrão Japonês)',
      'Código do Produto (SKU): 0761040607',
      'Código de Barras (EAN): 7908276659171',
      'Tipo de Conexão: Rosca Macho de 1/2" NPT/BSP',
      'Diâmetro Nominal de Passagem: 7,5 mm',
      'Compatibilidade: Rectus 13, Legris 13, CEJN 315 e Nitto Kohki',
      'Mecanismo de Liberação: Duplo estágio (alívio de pressão seguido por desacoplamento do pino)',
      'Condição: Novo, 100% Original',
      'Garantia: Oficial Sigma Tools com suporte técnico especializado Athena'
    ],
    custom_tabs: [
      {
        title: 'Instruções de Uso & Segurança',
        content: '• **Para Conectar:** Insira o pino correspondente até o travamento automático do mecanismo de engate.\n• **Para Desconectar:** \n  1. Puxe a luva de segurança para aliviar e evacuar toda a pressão acumulada da linha.\n  2. Em seguida, empurre a luva para liberar com total suavidade o pino acoplado.'
      },
      {
        title: 'Compatibilidade & Aplicação',
        content: 'Compatível com conectores padrão japonês 7,5mm (Rectus 13 / Legris 13 / CEJN 315 / Nitto Kohki). Conexão macho de 1/2" excelente para chaves de impacto pesadas de alto consumo volumétrico e saídas principais de manifolds de distribuição de ar.'
      }
    ],
    tags: [
      'sigma tools', 'engate de seguranca', 'engate rapido pneumatico', 'sgt 40sm', 'engate 40sm',
      'engate 1/2 macho', 'engate padrao japones', 'anti chicote', 'conexao pneumatica', 'ar comprimido',
      'alta vazao', 'rectus 13', 'cejn 315', 'nitto kohki', 'oficina mecanica', 'truck center',
      '0761040607', '7908276659171', 'alta durabilidade', 'athena solucoes automotivas'
    ]
  };

  const sql = `
    UPDATE products
    SET name = $1,
        image = $2,
        description = $3,
        specs = $4,
        custom_tabs = $5,
        tags = $6,
        updated_at = NOW()
    WHERE id = $7
  `;

  for (const item of [item20, item40]) {
    await pool.query(sql, [
      item.name,
      item.image,
      item.description,
      JSON.stringify(item.specs),
      JSON.stringify(item.custom_tabs),
      JSON.stringify(item.tags),
      item.id
    ]);
    console.log('Successfully updated:', item.name);
  }

  await pool.end();
}

updateSpecificEngates().catch(err => {
  console.error('Update error:', err);
  process.exit(1);
});
