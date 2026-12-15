/**
 * Utilidades dos vouchers: datas, situação, e a imagem do voucher (PNG/PDF) para mandar no WhatsApp.
 */

export const STATUS_STYLE = {
  ativo: { label: 'Válido', dark: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40', light: 'bg-emerald-50 text-emerald-700 border-emerald-300' },
  usado: { label: 'Usado', dark: 'bg-sky-500/15 text-sky-300 border-sky-500/40', light: 'bg-sky-50 text-sky-700 border-sky-300' },
  vencido: { label: 'Vencido', dark: 'bg-amber-500/15 text-amber-300 border-amber-500/40', light: 'bg-amber-50 text-amber-700 border-amber-300' },
  cancelado: { label: 'Cancelado', dark: 'bg-red-500/15 text-red-300 border-red-500/40', light: 'bg-red-50 text-red-700 border-red-300' },
};

export function statusClass(status, isDark) {
  const s = STATUS_STYLE[status] || STATUS_STYLE.cancelado;
  return isDark ? s.dark : s.light;
}

export function fmtDate(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
}

export function fmtDateTime(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** Extrai o código de uma leitura do QR (a URL inteira) ou de algo digitado. */
export function extractVoucherCode(text) {
  let raw = String(text || '').trim();
  const m = raw.match(/\/voucher\/([^/?#\s]+)/i);
  if (m) raw = decodeURIComponent(m[1]);
  const compact = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (/^ATH[A-Z0-9]{6}$/.test(compact)) return `ATH-${compact.slice(3, 7)}-${compact.slice(7)}`;
  return raw.toUpperCase().replace(/\s+/g, '');
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function wrapLines(ctx, text, maxWidth, maxLines) {
  const words = String(text || '').replace(/R\$\s+(?=\d)/g, 'R$\u0001').split(/\s+/).filter(Boolean)
    .map((w) => w.replace('\u0001', '\u00a0'));
  const lines = [];
  let line = '';
  let used = 0;
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
      if (lines.length === maxLines) break;
    } else {
      line = test;
    }
    used += 1;
  }
  if (line && lines.length < maxLines) lines.push(line);
  if (used < words.length || (lines.length === maxLines && line && !lines.includes(line))) {
    let last = lines[lines.length - 1];
    while (ctx.measureText(`${last}…`).width > maxWidth && last.length > 1) last = last.slice(0, -1);
    lines[lines.length - 1] = `${last.trim()}…`;
  }
  return lines;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Cores do logo da Athena
const NAVY = '#132148';
const NAVY_DEEP = '#0a1433';
const ORANGE = '#d4502c';
const ORANGE_SOFT = '#f07a4f';
const FONT = '"Plus Jakarta Sans", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const font = (weight, size) => `${weight} ${size}px ${FONT}`;

/** Faixa de greca (a mesma moldura do logo da Athena). */
function drawMeander(ctx, x0, y, width, color, alpha = 1) {
  const P = 44; // um "gancho" a cada 44px
  const h = 26;
  const n = Math.floor(width / P);
  const start = x0 + (width - n * P) / 2;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = 4;
  ctx.lineJoin = 'miter';
  ctx.lineCap = 'square';
  ctx.beginPath();
  ctx.moveTo(start, y + h);
  for (let i = 0; i < n; i += 1) {
    const x = start + i * P;
    ctx.lineTo(x, y);
    ctx.lineTo(x + 30, y);
    ctx.lineTo(x + 30, y + 18);
    ctx.lineTo(x + 12, y + 18);
    ctx.lineTo(x + 12, y + 9);
    ctx.lineTo(x + 21, y + 9);
    ctx.moveTo(x, y + h);
    ctx.lineTo(x + P, y + h);
    ctx.moveTo(x + P, y + h);
  }
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(start - 6, y - 10);
  ctx.lineTo(start + n * P + 6, y - 10);
  ctx.moveTo(start - 6, y + h + 10);
  ctx.lineTo(start + n * P + 6, y + h + 10);
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
}

function spaced(ctx, px) {
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${px}px`;
}

function discountParts(v) {
  const value = Number(v.discountValue || 0);
  if (v.discountType === 'fixed') {
    const [int, cents] = value.toFixed(2).split('.');
    return { prefix: 'R$', main: Number(int).toLocaleString('pt-BR'), suffix: cents === '00' ? '' : `,${cents}` };
  }
  return { prefix: '', main: value.toLocaleString('pt-BR', { maximumFractionDigits: 2 }), suffix: '%' };
}

const STAMP = { usado: 'USADO', cancelado: 'CANCELADO', vencido: 'VENCIDO' };

/**
 * Desenha o voucher da Athena (1080×1350, retrato que o WhatsApp mostra inteiro):
 * fundo marinho com brilho laranja, moldura de greca, logo, desconto em destaque e o "ticket" com QR e código.
 */
export async function renderVoucherCanvas(v, { showStatus = true } = {}) {
  const W = 1080;
  const H = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (document.fonts?.load) {
    // Espera a fonte do CRM no máximo 1,5 s (sem ela, cai na fonte do sistema)
    await Promise.race([
      Promise.all([font(800, 40), font(700, 40), font(600, 40), font(500, 40)].map((f) => document.fonts.load(f).catch(() => null))),
      new Promise((r) => { setTimeout(r, 1500); }),
    ]);
  }
  const [logo, qr] = await Promise.all([
    loadImage('/logo_semfundo.png').catch(() => null),
    v.qrDataUrl ? loadImage(v.qrDataUrl).catch(() => null) : null,
  ]);

  // Fundo
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#16275a');
  bg.addColorStop(0.55, NAVY);
  bg.addColorStop(1, NAVY_DEEP);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W / 2, 170, 20, W / 2, 170, 620);
  glow.addColorStop(0, 'rgba(240,122,79,0.16)');
  glow.addColorStop(1, 'rgba(240,122,79,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  // raios diagonais bem leves
  ctx.save();
  ctx.globalAlpha = 0.03;
  ctx.fillStyle = '#ffffff';
  for (let i = -4; i < 10; i += 1) {
    ctx.beginPath();
    ctx.moveTo(i * 180, 0);
    ctx.lineTo(i * 180 + 70, 0);
    ctx.lineTo(i * 180 - 530, H);
    ctx.lineTo(i * 180 - 600, H);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Moldura
  ctx.strokeStyle = 'rgba(212,80,44,0.75)';
  ctx.lineWidth = 3;
  roundRect(ctx, 26, 26, W - 52, H - 52, 34);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.10)';
  ctx.lineWidth = 1.5;
  roundRect(ctx, 40, 40, W - 80, H - 80, 26);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';

  // Logo num medalhão branco
  const cx = W / 2;
  const cy = 150;
  drawMeander(ctx, 70, cy - 13, 340, ORANGE, 0.9);
  drawMeander(ctx, W - 410, cy - 13, 340, ORANGE, 0.9);
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 30;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(cx, cy, 84, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = ORANGE;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cy, 92, 0, Math.PI * 2);
  ctx.stroke();
  if (logo) ctx.drawImage(logo, cx - 75, cy - 75, 150, 150);

  let y = 300;
  ctx.fillStyle = '#ffffff';
  ctx.font = font(800, 46);
  spaced(ctx, 16);
  ctx.fillText('ATHENA', cx + 8, y);
  ctx.fillStyle = '#9fb0d9';
  ctx.font = font(600, 19);
  spaced(ctx, 7);
  ctx.fillText('SOLUÇÕES AUTOMOTIVAS', cx + 3, y + 36);

  // Selo "vale-desconto"
  y += 74;
  ctx.font = font(800, 21);
  spaced(ctx, 6);
  const tag = 'VALE-DESCONTO';
  const tw = ctx.measureText(tag).width + 56;
  ctx.fillStyle = ORANGE;
  roundRect(ctx, cx - tw / 2, y, tw, 42, 21);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.fillText(tag, cx + 3, y + 29);
  spaced(ctx, 0);

  // Meio da arte: título, desconto, descrição e "para quem". Se o texto for longo, compacta em
  // degraus (descrição em 1 linha, desconto menor, título menor) até caber acima do ticket.
  const ticketTop = H - 120 - 300;
  const forName = String(v.customer?.name || '').trim();
  const LEVELS = [
    { title: 54, titleLh: 62, big: 168, gap: 118, descLines: 2 },
    { title: 50, titleLh: 58, big: 140, gap: 100, descLines: 2 },
    { title: 44, titleLh: 52, big: 124, gap: 92, descLines: 2 },
    { title: 44, titleLh: 52, big: 124, gap: 92, descLines: 1 },
  ];
  const plan = (L) => {
    ctx.font = font(800, L.title);
    const titleLines = wrapLines(ctx, v.title, 880, 2);
    ctx.font = font(500, 28);
    const descLines = v.description ? wrapLines(ctx, v.description, 860, L.descLines) : [];
    const end = y + 108 + titleLines.length * L.titleLh + L.gap + 50
      + (descLines.length ? 22 + descLines.length * 40 : 0) + (forName ? 46 : 0);
    return { L, titleLines, descLines, end };
  };
  let layout = plan(LEVELS[0]);
  for (const L of LEVELS.slice(1)) { if (layout.end <= ticketTop - 36) break; layout = plan(L); }
  const { L, titleLines, descLines } = layout;
  // Texto curto: centraliza o bloco no espaço livre em vez de deixar um vão em cima do ticket
  const free = ticketTop - 36 - layout.end;
  if (free > 0) y += Math.min(Math.round(free / 2), 90);

  y += 108;
  ctx.fillStyle = '#ffffff';
  ctx.font = font(800, L.title);
  for (const l of titleLines) { ctx.fillText(l, cx, y); y += L.titleLh; }

  // Desconto em destaque
  const d = discountParts(v);
  const big = L.big;
  const small = Math.round(big * 0.38);
  const pct = Math.round(big * 0.65);
  y += L.gap;
  ctx.font = font(800, big);
  const mainW = ctx.measureText(d.main).width;
  ctx.font = font(800, small);
  const preW = d.prefix ? ctx.measureText(d.prefix).width + 14 : 0;
  ctx.font = font(800, d.suffix === '%' ? pct : small);
  const sufW = d.suffix ? ctx.measureText(d.suffix).width + 8 : 0;
  let x = cx - (preW + mainW + sufW) / 2;
  const orange = ctx.createLinearGradient(0, y - big * 0.9, 0, y);
  orange.addColorStop(0, ORANGE_SOFT);
  orange.addColorStop(1, ORANGE);
  ctx.fillStyle = orange;
  ctx.textAlign = 'left';
  if (d.prefix) { ctx.font = font(800, small); ctx.fillText(d.prefix, x, y - big * 0.51); x += preW; }
  ctx.font = font(800, big);
  ctx.fillText(d.main, x, y);
  x += mainW + 8;
  if (d.suffix) { ctx.font = font(800, d.suffix === '%' ? pct : small); ctx.fillText(d.suffix, x, d.suffix === '%' ? y : y - big * 0.51); }
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = font(700, 26);
  spaced(ctx, 10);
  ctx.fillText('DE DESCONTO', cx + 5, y + 50);
  spaced(ctx, 0);
  y += 50;

  if (descLines.length) {
    ctx.fillStyle = '#c9d3ee';
    ctx.font = font(500, 28);
    y += 22;
    for (const l of descLines) { y += 40; ctx.fillText(l, cx, y); }
  }
  if (forName) {
    ctx.font = font(600, 26);
    ctx.fillStyle = ORANGE_SOFT;
    y += 46;
    const [line] = wrapLines(ctx, `Especialmente para ${forName}`, 820, 1);
    ctx.fillText(line, cx, y);
  }

  // Ticket com QR e código
  const tx = 84;
  const tW = W - 168;
  const tH = 300;
  const ty = ticketTop;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.4)';
  ctx.shadowBlur = 40;
  ctx.shadowOffsetY = 14;
  ctx.fillStyle = '#ffffff';
  roundRect(ctx, tx, ty, tW, tH, 28);
  ctx.fill();
  ctx.restore();
  const split = tx + 330;
  // recortes do picote (cor do fundo naquela altura)
  ctx.save();
  roundRect(ctx, tx, ty, tW, tH, 28);
  ctx.clip();
  ctx.fillStyle = bg; // mesmo degradê do fundo: parece um recorte no papel
  for (const yy of [ty, ty + tH]) { ctx.beginPath(); ctx.arc(split, yy, 20, 0, Math.PI * 2); ctx.fill(); }
  ctx.restore();
  ctx.save();
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 3;
  ctx.setLineDash([10, 10]);
  ctx.beginPath();
  ctx.moveTo(split, ty + 30);
  ctx.lineTo(split, ty + tH - 30);
  ctx.stroke();
  ctx.restore();
  if (qr) ctx.drawImage(qr, tx + 30, ty + 25, 250, 250);

  const rx = split + 48;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#64748b';
  ctx.font = font(700, 19);
  spaced(ctx, 5);
  ctx.fillText('CÓDIGO DO VOUCHER', rx, ty + 74);
  spaced(ctx, 3);
  ctx.fillStyle = NAVY;
  ctx.font = font(800, 58);
  ctx.fillText(v.code, rx, ty + 140);
  spaced(ctx, 0);
  ctx.fillStyle = ORANGE;
  ctx.fillRect(rx, ty + 162, 64, 5);
  ctx.fillStyle = NAVY;
  ctx.font = font(700, 27);
  ctx.fillText(v.expiresAt ? `Válido até ${fmtDate(v.expiresAt)}` : 'Sem data de validade', rx, ty + 212);
  ctx.fillStyle = '#64748b';
  ctx.font = font(500, 21);
  ctx.fillText('Uso único. Apresente o QR na loja', rx, ty + 248);
  ctx.fillText('ou digite o código no site.', rx, ty + 276);

  // Rodapé
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255,255,255,0.82)';
  ctx.font = font(600, 23);
  ctx.fillText('WhatsApp (61) 98348-5671   •   athenaconsultoria.com.br', cx, H - 66);

  // Carimbo quando não vale mais
  const stamp = showStatus && STAMP[v.status];
  if (stamp) {
    ctx.save();
    ctx.translate(cx, 640);
    ctx.rotate(-0.22);
    ctx.font = font(800, 118);
    spaced(ctx, 12);
    const sw = ctx.measureText(stamp).width + 80;
    ctx.fillStyle = 'rgba(10,20,51,0.55)';
    roundRect(ctx, -sw / 2, -100, sw, 140, 22);
    ctx.fill();
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 8;
    roundRect(ctx, -sw / 2, -100, sw, 140, 22);
    ctx.stroke();
    ctx.fillStyle = '#ef4444';
    ctx.fillText(stamp, 6, 12);
    ctx.restore();
  }

  return canvas;
}

export async function voucherPngBlob(v) {
  const canvas = await renderVoucherCanvas(v);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}

export async function downloadVoucherPng(v) {
  const blob = await voucherPngBlob(v);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `voucher-${v.code}.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Abre a imagem numa janela de impressão: "Salvar como PDF" no próprio navegador. */
export async function printVoucherPdf(v) {
  const canvas = await renderVoucherCanvas(v);
  const dataUrl = canvas.toDataURL('image/png');
  const w = window.open('', '_blank');
  if (!w) throw new Error('O navegador bloqueou a janela de impressão. Libere pop-ups para este site.');
  w.document.write(`<!doctype html><html><head><title>Voucher ${v.code}</title>
    <style>@page{size:A4;margin:12mm}html,body{margin:0;background:#fff}img{display:block;width:100%;max-width:170mm;margin:0 auto}</style>
    </head><body><img src="${dataUrl}" alt="Voucher ${v.code}"></body></html>`);
  w.document.close();
  w.onload = () => { w.focus(); w.print(); };
  setTimeout(() => { try { w.focus(); w.print(); } catch (_) { /* janela fechada */ } }, 600);
}

/** Compartilhar a imagem direto (celular: abre a lista com o WhatsApp). */
export async function shareVoucherImage(v) {
  const blob = await voucherPngBlob(v);
  const file = new File([blob], `voucher-${v.code}.png`, { type: 'image/png' });
  if (!navigator.canShare || !navigator.canShare({ files: [file] })) return false;
  await navigator.share({ files: [file], title: v.title, text: `${v.title} — código ${v.code}` });
  return true;
}

export function canShareFiles() {
  try {
    return typeof navigator !== 'undefined' && Boolean(navigator.canShare)
      && navigator.canShare({ files: [new File([''], 'x.png', { type: 'image/png' })] });
  } catch (_) {
    return false;
  }
}

/** Link do WhatsApp com o texto do voucher para o telefone do cliente. */
export function whatsappLink(v) {
  const digits = String(v.customer?.phone || '').replace(/\D/g, '');
  if (digits.length < 10) return '';
  const phone = digits.startsWith('55') && digits.length >= 12 ? digits : `55${digits}`;
  const lines = [
    `Olá${v.customer?.name ? `, ${v.customer.name.split(' ')[0]}` : ''}! Seu voucher da Athena:`,
    `*${v.title}* — ${v.discountLabel}`,
    v.description || '',
    `Código: *${v.code}*`,
    v.expiresAt ? `Válido até ${fmtDate(v.expiresAt)}` : '',
    v.url,
  ].filter(Boolean);
  return `https://wa.me/${phone}?text=${encodeURIComponent(lines.join('\n'))}`;
}

export const HISTORY_LABEL = {
  gerado: 'Gerado',
  usado: 'Marcado como usado',
  cancelado: 'Cancelado',
};
