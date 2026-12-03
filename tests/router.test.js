import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRoute, formatRoute, createNav } from '../js/router.js';
import { createApp } from '../js/app.js';
import { createDom, flush } from './helpers/dom-env.js';

test('formatar e ler rotas; nome de aluno nunca vai para a URL', () => {
  const cases = [
    [{ tab: 'dashboard' }, '#/inicio'],
    [{ tab: 'students' }, '#/alunos'],
    [{ tab: 'students', id: 'ALU-1' }, '#/alunos/ALU-1'],
    [{ tab: 'mensalidades' }, '#/mensalidades'],
    [{ tab: 'mensalidades', comp: '2026-12' }, '#/mensalidades?m=2026-12'],
    [{ tab: 'alunofull' }, '#/financeiro'],
  ];
  cases.forEach(([r, h]) => { assert.equal(formatRoute(r), h); assert.deepEqual(parseRoute(h), r); });
  assert.equal(formatRoute({ tab: 'mensalidades', comp: '', busca: 'Ana' }), '#/mensalidades');
});

test('rota inválida vira Início; ID e mês fora do formato são descartados', () => {
  ['', '#', '#/nada', 'lixo', '#/financeiro/x/y'].forEach((h) => assert.equal(parseRoute(h).tab === 'dashboard' || h.startsWith('#/financeiro'), true));
  assert.deepEqual(parseRoute('#/nada'), { tab: 'dashboard' });
  assert.deepEqual(parseRoute('#/alunos/<script>'), { tab: 'students' });
  assert.deepEqual(parseRoute('#/mensalidades?m=2026-13'), { tab: 'mensalidades' });
});

test('nav: push não repete a mesma rota; âncoras da página não disparam o voltar', () => {
  const log = [];
  let onpop;
  const win = {
    location: { hash: '#/inicio' },
    history: { state: null, pushState: (s, t, h) => { log.push(['push', h]); win.location.hash = h; }, replaceState: (s, t, h) => { log.push(['replace', h]); win.location.hash = h; } },
    addEventListener: (ev, fn) => { onpop = fn; },
  };
  const nav = createNav(win);
  nav.push({ tab: 'dashboard' });
  nav.push({ tab: 'students' });
  assert.deepEqual(log, [['push', '#/alunos']]);
  let pops = 0;
  nav.onPop(() => { pops += 1; });
  win.location.hash = '#conteudo';
  onpop();
  assert.equal(pops, 0);
  win.location.hash = '#/inicio';
  onpop();
  assert.equal(pops, 1);
});

// ---------- integração com o app ----------
function setup({ hash = '#/inicio', perfil = 'Administrador', overlay = () => false } = {}) {
  const dom = createDom();
  const events = [];
  const stack = [hash];
  let pop;
  const nav = {
    current: () => parseRoute(stack[stack.length - 1]),
    push: (r) => { if (formatRoute(r) !== stack[stack.length - 1]) stack.push(formatRoute(r)); },
    replace: (r) => { stack[stack.length - 1] = formatRoute(r); },
    restore: (r) => stack.push(formatRoute(r)),
    onPop: (fn) => { pop = fn; },
  };
  let onUser;
  const auth = { start: (cb) => { onUser = cb; }, login: async () => {}, logout: async () => { onUser(null); return true; }, touch: () => {}, checkIdle: async () => false };
  const api = { call: async () => ({ ok: true, data: { usuario: { nome: 'A', perfil } }, error: null, correlationId: 'c' }) };
  const rec = (name) => (...a) => events.push([name, ...a]);
  const app = createApp({
    doc: dom.doc, auth, api, nav, closeOverlay: overlay,
    dashboard: { load: async () => ({ ok: true }), reset: () => {} },
    students: { activate: rec('students.activate'), reset: () => {}, open: rec('students.open'), showList: rec('students.showList') },
    mensalidades: { activate: rec('mens.activate'), reset: () => {}, openWith: rec('mens.openWith'), showMonth: rec('mens.showMonth') },
    alunofull: { activate: rec('af.activate'), reset: () => {}, openPackageFor: rec('af.openPackageFor') },
  });
  app.start();
  const enter = async () => { onUser({ email: 'a@x.com' }); await flush(); await flush(); };
  const back = () => { stack.pop(); pop(); };
  return { dom, app, stack, events, enter, back, emit: (u) => onUser(u), top: () => stack[stack.length - 1] };
}

test('depois do login restaura a rota pedida; a tela de login não apaga a rota', async () => {
  const s = setup({ hash: '#/alunos/ALU-7' });
  s.emit(null);
  assert.equal(s.top(), '#/alunos/ALU-7');
  await s.enter();
  assert.deepEqual(s.events.find((e) => e[0] === 'students.open'), ['students.open', 'ALU-7']);
  assert.equal(s.dom.$('view-students').hidden, false);
});

test('perfil sem permissão cai no Início', async () => {
  const s = setup({ hash: '#/financeiro', perfil: 'Recepcao' });
  await s.enter();
  assert.equal(s.dom.$('view-dashboard').hidden, false);
  assert.equal(s.top(), '#/inicio');
});

test('trocar de aba empilha a rota e o voltar retorna à tela anterior', async () => {
  const s = setup();
  await s.enter();
  s.dom.click('tab-students');
  s.dom.click('tab-mensalidades');
  assert.deepEqual(s.stack, ['#/inicio', '#/alunos', '#/mensalidades']);
  s.back();
  assert.equal(s.dom.$('view-students').hidden, false);
  assert.ok(s.events.some((e) => e[0] === 'students.showList'));
  assert.deepEqual(s.stack, ['#/inicio', '#/alunos']);
});

test('com janela aberta, o voltar fecha a janela e fica na mesma tela', async () => {
  let open = true;
  const s = setup({ overlay: () => { const was = open; open = false; return was; } });
  await s.enter();
  s.dom.click('tab-students');
  s.back();
  assert.equal(s.dom.$('view-students').hidden, false);
  assert.equal(s.top(), '#/alunos');
});

test('abrir aluno e mensalidade de outra tela, mês e detalhe atualizam a URL', async () => {
  const s = setup();
  await s.enter();
  s.app.openStudent('ALU-3');
  assert.equal(s.top(), '#/alunos/ALU-3');
  s.app.studentRoute(null);
  assert.equal(s.top(), '#/alunos');
  s.app.openMensalidade({ competencia: '2026-11', busca: 'Ana' });
  assert.equal(s.top(), '#/mensalidades?m=2026-11');
  s.app.monthRoute('2026-12');
  assert.equal(s.top(), '#/mensalidades?m=2026-12');
  s.app.openPackageFor('ALU-3');
  assert.equal(s.top(), '#/financeiro');
  assert.deepEqual(s.events.find((e) => e[0] === 'af.openPackageFor'), ['af.openPackageFor', 'ALU-3']);
});

test('sair pelo botão limpa a rota do usuário anterior', async () => {
  const s = setup();
  await s.enter();
  s.app.openStudent('ALU-3');
  s.dom.click('logout');
  await flush();
  assert.equal(s.top(), '#/inicio');
});
