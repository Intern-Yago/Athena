// Depois do `vite build`: grava a LP /quimicos-df já renderizada em dist/quimicos-df.html,
// para o título e o botão aparecerem antes do JavaScript (melhor LCP e leitura do Google).
// Se falhar, só avisa: a página continua funcionando, renderizada no navegador.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import React from 'react';
import { renderToString } from 'react-dom/server';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = `${ROOT}dist/quimicos-df.html`;

let vite;
try {
  const html = fs.readFileSync(OUT, 'utf8');
  if (!html.includes('<!--ssr-outlet-->')) throw new Error('marcador <!--ssr-outlet--> não encontrado');
  vite = await createServer({ root: ROOT, server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
  const { default: Page } = await vite.ssrLoadModule('/src/pages/QuimicosLpPage.jsx');
  const markup = renderToString(React.createElement(React.StrictMode, null, React.createElement(Page)));
  if (!markup.includes('<h1')) throw new Error('renderização sem <h1>');
  fs.writeFileSync(OUT, html.replace('<!--ssr-outlet-->', markup));
  console.log(`[prerender] quimicos-df.html pré-renderizada (${Math.round(markup.length / 1024)} KB de HTML)`);
} catch (err) {
  console.warn(`[prerender] AVISO: LP /quimicos-df não foi pré-renderizada (${err.message}). Ela segue funcionando no navegador.`);
} finally {
  if (vite) await vite.close();
}
