import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { wireDisclosure } from '../js/disclosure.js';
import { createDom } from './helpers/dom-env.js';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const css = read('css/app.css');
const html = read('index.html');

test('Início no celular não vaza: a coluna do gráfico pode encolher', () => {
  assert.match(css, /\.rev-body\s*\{\s*grid-template-columns:\s*minmax\(0,\s*1fr\)/);
  assert.doesNotMatch(css, /\.rev-body\s*\{\s*grid-template-columns:\s*1fr;/);
});

test('lupa à direita, botões pequenos com 40 px e quadro compacto no celular', () => {
  assert.match(css, /#open-search-top\s*\{[^}]*margin-left:\s*auto/);
  assert.match(css, /\.btn-xs[^{}]*\{[^}]*min-height:\s*40px/);
  assert.match(css, /\.qd-table \.qd-name\s*\{\s*min-width:\s*110px/);
  assert.match(css, /\.qd-sub\s*\{\s*display:\s*none/);
  assert.match(css, /\.collapsible:not\(\[data-open="true"\]\)\s*\{\s*display:\s*none/);
});

test('seções recolhíveis: o botão abre e fecha os blocos que controla', () => {
  const dom = createDom();
  wireDisclosure(dom.doc, [['mens-more-toggle', ['mens-more-opts']], ['mens-totals-toggle', ['mens-totals']], ['qd-extras-toggle', ['qd-extras', 'qd-legend']]]);
  dom.click('qd-extras-toggle');
  assert.equal(dom.$('qd-extras').getAttribute('data-open'), 'true');
  assert.equal(dom.$('qd-legend').getAttribute('data-open'), 'true');
  assert.equal(dom.$('qd-extras-toggle').getAttribute('aria-expanded'), 'true');
  dom.click('qd-extras-toggle');
  assert.equal(dom.$('qd-legend').getAttribute('data-open'), 'false');
});

test('atalho na tela inicial: manifesto, ícones e CSP', () => {
  assert.match(html, /<link rel="manifest" href="manifest\.webmanifest(\?v=\w+)?">/);
  assert.match(html, /<link rel="apple-touch-icon" href="img\/icone-180\.png(\?v=\w+)?">/);
  assert.match(html, /<meta name="theme-color" content="#161616">/);
  assert.match(html, /manifest-src 'self'/);
  const m = JSON.parse(read('manifest.webmanifest'));
  assert.equal(m.short_name, 'GB Itu');
  assert.equal(m.display, 'standalone');
  assert.equal(m.start_url, './#/inicio');
  assert.deepEqual(m.icons.map((i) => i.sizes), ['192x192', '512x512']);
  m.icons.forEach((i) => assert.ok(existsSync(new URL('../' + i.src, import.meta.url)), i.src));
});
