import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRoute, formatRoute, createNav } from '../js/router.js';
import { createLayers } from '../js/layers.js';
import { createApp } from '../js/app.js';
import { createDom, flush } from './helpers/dom-env.js';

function fakeWindow(hash = '#/inicio') {
  let onpop;
  const entries = [{ hash, state: null }];
  let i = 0;
  const win = {
    location: { get hash() { return entries[i].hash; } },
    history: {
      get state() { return entries[i].state; },
      pushState: (state, t, h) => { entries.splice(i + 1); entries.push({ hash: h, state }); i += 1; },
      replaceState: (state, t, h) => { entries[i] = { hash: h, state }; },
    },
    addEventListener: (ev, fn) => { onpop = fn; },
  };
  return { win, entries, back: () => { i -= 1; onpop(); }, pos: () => i };
}

test('guarda: cria a entrada de saída uma única vez; restore empilha mesmo com a mesma URL', () => {
  const f = fakeWindow();
  const nav = createNav(f.win);
  const pops = [];
  nav.onPop((info) => pops.push(info.atExit));
  nav.guard({ tab: 'dashboard' });
  nav.guard({ tab: 'dashboard' });
  assert.equal(f.entries.length, 2);
  f.back();
  assert.deepEqual(pops, [true]);
  nav.restore({ tab: 'dashboard' });
  assert.equal(f.entries.length, 2);
  assert.equal(f.pos(), 1);
  nav.replace({ tab: 'students' });
  f.back();
  assert.equal(pops.length, 2);
});

test('visão do Financeiro por aluno vai para a URL', () => {
  assert.equal(formatRoute({ tab: 'alunofull', view: 'grid' }), '#/financeiro?v=quadro');
  assert.deepEqual(parseRoute('#/financeiro?v=familias'), { tab: 'alunofull', view: 'families' });
  assert.deepEqual(parseRoute('#/financeiro?v=xx'), { tab: 'alunofull' });
});

test('camadas: fecha a primeira visível, por Escape ou pelo botão; sem nada aberto devolve false', () => {
  const dom = createDom();
  let escapes = 0;
  const clicked = [];
  ['form-cancel', 'ws-back'].forEach((id) => { dom.$(id).click = () => clicked.push(id); });
  const layers = createLayers(dom.doc, () => { escapes += 1; }, [['search'], ['ws', 'ws-back'], ['student-form-section', 'form-cancel']]);
  dom.$('search').hidden = true; dom.$('ws').hidden = true; dom.$('student-form-section').hidden = true;
  assert.equal(layers.closeTop(), false);
  dom.$('ws').hidden = false;
  assert.equal(layers.closeTop(), true);
  assert.deepEqual(clicked, ['ws-back']);
  dom.$('search').hidden = false;
  layers.closeTop();
  assert.equal(escapes, 1);
  dom.$('search').hidden = true; dom.$('ws').closest = () => ({}); // dentro de uma tela escondida
  assert.equal(layers.closeTop(), false);
});

function setup({ overlay = () => false } = {}) {
  const dom = createDom();
  const f = fakeWindow();
  const toasts = [];
  const timers = [];
  const events = [];
  let onUser;
  const auth = { start: (cb) => { onUser = cb; }, login: async () => {}, logout: async () => true, touch: () => {}, checkIdle: async () => false };
  const api = { call: async () => ({ ok: true, data: { usuario: { nome: 'A', perfil: 'Administrador' } }, error: null, correlationId: 'c' }) };
  const app = createApp({
    doc: dom.doc, auth, api, nav: createNav(f.win), closeOverlay: overlay, notify: (t) => toasts.push(t),
    setTimer: (fn) => { timers.push(fn); return timers.length; }, clearTimer: () => {},
    dashboard: { load: async () => ({ ok: true }), reset: () => {} },
    students: { activate: () => {}, reset: () => {}, showList: () => {} },
    alunofull: { activate: () => {}, reset: () => {}, setView: (v) => events.push(v) },
  });
  app.start();
  const enter = async () => { onUser({ email: 'a@x.com' }); await flush(); await flush(); };
  const tap = () => (dom.docListeners.pointerdown || []).forEach((fn) => fn({}));
  return { dom, f, app, toasts, timers, events, enter, tap };
}

test('na primeira tela o voltar avisa antes de sair e rearma depois do tempo', async () => {
  const s = setup();
  await s.enter();
  s.tap();
  assert.equal(s.f.entries.length, 2);
  s.f.back();
  assert.deepEqual(s.toasts, ['Toque em voltar de novo para sair.']);
  assert.equal(s.f.pos(), 0);
  s.timers.at(-1)();
  assert.equal(s.f.pos(), 1);
});

test('com algo aberto na primeira tela, o voltar fecha e fica no app', async () => {
  let open = true;
  const s = setup({ overlay: () => { const was = open; open = false; return was; } });
  await s.enter();
  s.tap();
  s.f.back();
  assert.deepEqual(s.toasts, []);
  assert.equal(s.f.pos(), 1);
});

test('antes do login nenhum toque cria entrada no histórico', () => {
  const s = setup();
  s.tap();
  assert.equal(s.f.entries.length, 1);
});

test('trocar a visão do financeiro empilha e o voltar restaura a visão anterior', async () => {
  const s = setup();
  await s.enter();
  s.tap();
  s.dom.click('tab-alunofull');
  s.app.viewRoute('list');
  assert.equal(s.f.win.location.hash, '#/financeiro?v=lista');
  s.f.back();
  assert.equal(s.f.win.location.hash, '#/financeiro');
  assert.equal(s.events.at(-1), 'grid');
});
