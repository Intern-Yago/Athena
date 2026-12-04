
const fs = require('fs');
const { uploadToR2 } = require('../backend/r2Service');
const { Pool } = require('pg');
require('dotenv').config({ path: '/home/yago/Documentos/athena/backend/.env' });

async function run() {
  const p1 = '/home/yago/.gemini/antigravity-cli/brain/dbbbdead-bc50-42e2-b389-69f03d444be8/athena_blog_topologia_eaata90_v2_1795005396324.jpg';
  const p2 = '/home/yago/.gemini/antigravity-cli/brain/dbbbdead-bc50-42e2-b389-69f03d444be8/athena_blog_estabilizador_epd002_v3_1795005452394.jpg';

  const buf1 = fs.readFileSync(p1);
  const up1 = await uploadToR2({ file: buf1, folder: 'uploads', filename: 'blog-cover-topologia-eaata90' });
  console.log('Cover 1 URL:', up1.url);

  const buf2 = fs.readFileSync(p2);
  const up2 = await uploadToR2({ file: buf2, folder: 'uploads', filename: 'blog-cover-estabilizador-epd002' });
  console.log('Cover 2 URL:', up2.url);

  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false }
  });

  // Verify categories
  const catRes = await pool.query("SELECT id, slug FROM blog_categories");
  console.log('Categories:', catRes.rows);

  const adminRes = await pool.query("SELECT id FROM users WHERE role = 'admin' LIMIT 1");
  const authorId = adminRes.rows[0]?.id || 'user_admin_default';

  // Insert Post 1
  const post1 = {
    title: 'Topologia de Rede vs. Varredura Tradicional: Como o EAATA 90 Revolucionou o Diagnóstico CAN-FD e DoIP na Oficina',
    slug: 'topologia-de-rede-vs-varredura-tradicional-scanner-eaata-90',
    excerpt: 'Descubra como a visualização em topologia de rede colorida do scanner EAATA 90 identifica interrupções em barramentos CAN-FD e DoIP em segundos, evitando horas de desmontagem inútil no chicote elétrico.',
    cover_image_key: up1.url,
    reading_time_minutes: 8,
    status: 'published',
    author_id: authorId,
    meta_title: 'Topologia de Rede vs. Varredura Tradicional: Scanner EAATA 90 | Athena',
    meta_description: 'Entenda como o mapeamento por topologia de rede do scanner EAATA 90 localiza falhas em módulos CAN-FD e DoIP em tempo recorde. Veja na Athena.',
    content_html: `<p>Durante décadas, o diagnóstico eletrônico em oficinas mecânicas seguiu o mesmo roteiro previsível: conectar o scanner à tomada OBD-II, aguardar uma lista vertical monocromática de códigos de falha (DTCs) e começar a testar sensor por sensor com multímetro. No entanto, com a chegada em massa de veículos equipados com redes <strong>CAN-FD</strong> (5 a 8 Mbps) e protocolos Ethernet automotivos <strong>DoIP</strong> (100 Mbps), essa metodologia tradicional tornou-se lenta, imprecisa e propensa a diagnósticos equivocados.</p>

<h2>1. O Limite da Varredura Tradicional em Linha</h2>
<p>Na varredura convencional, se um módulo de porta ou o sensor de ângulo de direção (SAS) derrubar o barramento de alta velocidade, o scanner tradicional apenas exibe dezenas de códigos genéricos de <em>"Comunicação Perdida" (U0100, U0121, U0140)</em> em todos os módulos da lista. O reparador não consegue visualizar <strong>onde o sinal foi interrompido</strong> nem a relação física entre as centrais.</p>

<h2>2. Como Funciona a Topologia de Rede Colorida do EAATA 90</h2>
<p>O <strong>Scanner Automotivo EAATA 90</strong> adota uma abordagem revolucionária: a <strong>Topologia Gráfica Dinâmica</strong>. Ao escanear o veículo, a tela desenha a arquitetura elétrica real do carro em forma de mapa visual ramificado:</p>
<ul>
  <li><strong style="color:#22c55e;">Verde:</strong> Módulos operando perfeitamente e sem códigos de avaria na memória.</li>
  <li><strong style="color:#ef4444;">Vermelho:</strong> Módulos que registraram falhas ativas ou intermitentes, com atalho de 1 toque para o relatório de diagnóstico guiado por IA.</li>
  <li><strong style="color:#94a3b8;">Cinza / Desconectado:</strong> Módulos sem resposta no barramento, permitindo identificar instantaneamente se há fusível queimado, falta de aterramento ou cabo de rede rompido antes daquele nó.</li>
</ul>

<div class="athena-blog-product-card" style="margin:32px 0;padding:24px;border-radius:16px;background:linear-gradient(135deg,#0f172a 0%,#1e293b 100%);color:#ffffff;border:1px solid #334155;box-shadow:0 10px 25px -5px rgba(0,0,0,0.3);">
  <span style="display:inline-block;padding:4px 12px;border-radius:999px;background:rgba(245,158,11,0.15);color:#fbbf24;font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:0.08em;margin-bottom:10px;">Diagnóstico de Alta Performance</span>
  <h4 style="margin:0 0 10px 0;font-size:20px;font-weight:800;color:#ffffff;">Scanner Automotivo Profissional EAATA 90 – Topologia de Rede & IA</h4>
  <p style="margin:0 0 16px 0;font-size:14px;color:#cbd5e1;line-height:1.6;">Mapeamento visual completo de barramentos CAN-FD, DoIP e mais de 35 funções especiais de calibração e codificação com suporte técnico oficial Athena.</p>
  <a href="/produto/scanner-automotivo-eaata-90-com-diagnostico-por-topologia-e-ia-eaata" style="display:inline-flex;align-items:center;gap:8px;padding:12px 24px;border-radius:10px;background:#f59e0b;color:#020617;font-weight:800;font-size:13px;text-decoration:none;">Ver Ficha Técnica do EAATA 90 na Athena →</a>
</div>

<h2>3. Redução de Tempo e Lucratividade no Box</h2>
<p>Em falhas elétricas complexas (como rede adormecida em modelos Audi, BMW, Mercedes, Volvo, Stellantis ou novas linhas elétricas BYD e GWM), a identificação visual poupa até 3 horas de desmontagem de chicote, gerando laudos profissionais com envio em PDF via QR Code diretamente para o WhatsApp do proprietário do veículo.</p>`
  };

  // Insert Post 2
  const post2 = {
    title: 'Estabilizador de Tensão para Oficinas: Por Que o EAATA EPD002 (70A) É Obrigatório na Reprogramação e Clonagem de Módulos',
    slug: 'estabilizador-de-tensao-oficina-eaata-epd002-reprogramacao-ecu',
    excerpt: 'Quedas milimétricas de voltagem durante a reprogramação de ECU podem transformar um módulo de R$ 15.000 em sucata. Entenda por que fontes automotivas de 70A estabilizadas são essenciais.',
    cover_image_key: up2.url,
    reading_time_minutes: 7,
    status: 'published',
    author_id: authorId,
    meta_title: 'Estabilizador de Tensão para Oficinas: EAATA EPD002 70A | Athena',
    meta_description: 'Evite corrupção de memórias Flash e perda de centrais em clonagens e pass-thru com o estabilizador inteligente EAATA EPD002 70A. Conheça na Athena.',
    content_html: `<p>A reprogramação eletrônica de centrais (chip tuning, atualizações de calibração via Pass-Thru J2534 e clonagens de ECU/TCU com programadoras como a <strong>EAATA PROG 5</strong>) é um dos serviços de maior rentabilidade em uma oficina moderna. Porém, ela esconde o maior risco financeiro do segmento: <strong>a oscilação ou queda de tensão da bateria durante a gravação da memória Flash</strong>.</p>

<h2>1. O Perigo da Queda de Tensão Durante a Gravação</h2>
<p>Durante o procedimento de escrita em uma ECU ou módulo mecatrônico de câmbio (como DSG ou ZF), o veículo mantém a linha de ignição ligada (Linha 15). Nesse momento, ventoinhas do radiador, faróis de condução diurna e bombas elétricas de combustível podem ser acionadas automaticamente pelo sistema, drenando instantaneamente mais de 40 a 50 Amperes da bateria.</p>
<p>Se a tensão cair abaixo de 12.2V durante o ciclo de gravação, o microprocessador interrompe o fluxo de dados na metade. O resultado é o temido <strong>"brick" (travamento irreversível)</strong> do módulo, exigindo a substituição da peça a um custo de milhares de reais.</p>

<h2>2. Por Que Carregadores Convencionais Não Servem?</h2>
<p>Muitas oficinas tentam usar carregadores de bateria tradicionais de oficina ou fontes automotivas de som. Isso é um erro gravíssimo:</p>
<ul>
  <li>Carregadores comuns têm alta ondulação residual (<em>ripple</em> AC), que injeta ruído na linha de dados e corrompe pacotes CAN.</li>
  <li>Fontes de som não possuem corte milimétrico contra sobretensão e podem descarregar picos de até 15.5V, queimando transistores e capacitores sensíveis da placa.</li>
</ul>

<div class="athena-blog-product-card" style="margin:32px 0;padding:24px;border-radius:16px;background:linear-gradient(135deg,#0f172a 0%,#1e293b 100%);color:#ffffff;border:1px solid #334155;box-shadow:0 10px 25px -5px rgba(0,0,0,0.3);">
  <span style="display:inline-block;padding:4px 12px;border-radius:999px;background:rgba(245,158,11,0.15);color:#fbbf24;font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:0.08em;margin-bottom:10px;">Proteção Elétrica Crítica</span>
  <h4 style="margin:0 0 10px 0;font-size:20px;font-weight:800;color:#ffffff;">Estabilizador e Carregador Inteligente de Bateria EAATA EPD002 – 70A</h4>
  <p style="margin:0 0 16px 0;font-size:14px;color:#cbd5e1;line-height:1.6;">Tensão contínua ultraestabilizada de 13.8V sem ripple, compatível com baterias Chumbo-Ácido, AGM, EFB, GEL e Lítio (LFP) com alarme de proteção ativa.</p>
  <a href="/produto/estabilizador-de-bateria-12v-70a-eaata-epd002" style="display:inline-flex;align-items:center;gap:8px;padding:12px 24px;border-radius:10px;background:#f59e0b;color:#020617;font-weight:800;font-size:13px;text-decoration:none;">Ver Ficha Técnica do EAATA EPD002 na Athena →</a>
</div>

<h2>3. Vantagens do EAATA EPD002</h2>
<p>O <strong>EAATA EPD002</strong> entrega 70 Amperes reais contínuos regulados a 13.8V, garantindo que mesmo com todas as cargas elétricas do carro ligadas em modo diagnóstico profundo, a central permaneça energizada com máxima pureza de sinal.</p>`
  };

  for (const post of [post1, post2]) {
    const existing = await pool.query("SELECT id FROM blog_posts WHERE slug = $1", [post.slug]);
    let postId;
    if (existing.rows.length > 0) {
      postId = existing.rows[0].id;
      await pool.query(`
        UPDATE blog_posts SET
          title = $1, excerpt = $2, content_html = $3, cover_image_key = $4,
          reading_time_minutes = $5, meta_title = $6, meta_description = $7,
          updated_at = NOW()
        WHERE id = $8
      `, [post.title, post.excerpt, post.content_html, post.cover_image_key, post.reading_time_minutes, post.meta_title, post.meta_description, postId]);
      console.log('Updated existing post:', post.slug);
    } else {
      const ins = await pool.query(`
        INSERT INTO blog_posts (
          title, slug, excerpt, content, content_html, status, author_id,
          cover_image_key, meta_title, meta_description, reading_time_minutes, published_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW())
        RETURNING id
      `, [post.title, post.slug, post.excerpt, '[]', post.content_html, post.status, post.author_id, post.cover_image_key, post.meta_title, post.meta_description, post.reading_time_minutes]);
      postId = ins.rows[0].id;
      console.log('Inserted new post:', post.slug, postId);
    }

    // Link category
    const cat = catRes.rows.find(c => c.slug === 'equipamentos-tecnologia') || catRes.rows[0];
    if (cat) {
      await pool.query(`
        INSERT INTO blog_post_categories (post_id, category_id)
        VALUES ($1, $2)
        ON CONFLICT DO NOTHING
      `, [postId, cat.id]);
    }
  }

  await pool.end();
  console.log('All posts inserted and published successfully!');
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
